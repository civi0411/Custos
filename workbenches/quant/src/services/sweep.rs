//! Quantitative Walk-Forward & Cost-Stress Sweep Service
//!
//! Runs deterministic multi-candidate simulations on real ingested OHLCV bars,
//! computing in-sample vs out-of-sample (walk-forward) Sharpe stability,
//! 1x/2x/3x transaction-cost stress sensitivity, CSCV PBO, and Deflated Sharpe Ratio.

use super::dto::RunStrategySweepRequest;
use crate::domain::backtest::calculate_dsr;
use crate::domain::engine::{
    BacktestConfig, DualMovingAverageRule, NativeBacktestEngine, OhlcvBar, StrategyRule,
};
use crate::domain::pbo::{calculate_pbo_cscv, PboResult};
use crate::{FormulaStrategyRule, QuantPort};
use custos_contracts::DomainError;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CostStressPoint {
    pub multiplier: f64,
    pub commission_rate: f64,
    pub slippage_bps: f64,
    pub sharpe: f64,
    pub total_return: f64,
    pub max_drawdown: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SweepCandidateResult {
    pub label: String,
    pub formula: String,
    pub in_sample_sharpe: f64,
    /// Validation score used to select the winner. Kept under the legacy wire name.
    pub out_of_sample_sharpe: f64,
    /// Final holdout score for the selected candidate only.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub holdout_sharpe: Option<f64>,
    /// Validation score retained under the legacy wire name.
    pub full_sharpe: f64,
    pub total_return: f64,
    pub max_drawdown: f64,
    pub trades_count: usize,
    pub cost_stress: Vec<CostStressPoint>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StrategySweepResult {
    pub symbol: String,
    pub timeframe: String,
    pub bars_count: usize,
    pub walk_forward_split: f64,
    pub in_sample_bars: usize,
    pub out_of_sample_bars: usize,
    pub best_candidate_label: String,
    pub best_formula: String,
    /// Validation score used to select the winner.
    pub best_oos_sharpe: f64,
    /// Final holdout score for the selected candidate.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub best_holdout_sharpe: Option<f64>,
    pub deflated_sharpe: f64,
    pub pbo: PboResult,
    pub candidates: Vec<SweepCandidateResult>,
}

#[derive(Clone)]
enum CandidateSpec {
    Formula { label: String, formula: String },
    DualMa { fast: usize, slow: usize },
}

impl CandidateSpec {
    fn label(&self) -> String {
        match self {
            Self::Formula { label, .. } => label.clone(),
            Self::DualMa { fast, slow } => format!("dual_ma({fast},{slow})"),
        }
    }

    fn formula(&self) -> String {
        match self {
            Self::Formula { formula, .. } => formula.clone(),
            Self::DualMa { fast, slow } => format!("dual_ma({fast}, {slow})"),
        }
    }

    fn build_rule(&self, target_weight: f64) -> Result<Box<dyn StrategyRule>, DomainError> {
        match self {
            Self::Formula { formula, .. } => {
                FormulaStrategyRule::from_formula(formula, target_weight, false)
            }
            Self::DualMa { fast, slow } => Ok(Box::new(DualMovingAverageRule::new(
                *fast,
                *slow,
                target_weight,
            ))),
        }
    }
}

fn bucket_period_returns(returns: &[f64], target_blocks: usize) -> Vec<f64> {
    if returns.len() <= 10 {
        return returns.to_vec();
    }
    let blocks = target_blocks.clamp(4, 10).min(returns.len());
    let chunk_size = (returns.len() / blocks).max(1);
    returns
        .chunks(chunk_size)
        .take(blocks)
        .map(|chunk| chunk.iter().fold(1.0_f64, |acc, r| acc * (1.0 + r)) - 1.0)
        .collect()
}

fn build_candidates(req: &RunStrategySweepRequest) -> Vec<CandidateSpec> {
    let mut specs = Vec::new();
    for (idx, formula) in req.formulas.iter().enumerate() {
        let trimmed = formula.trim();
        if !trimmed.is_empty() {
            specs.push(CandidateSpec::Formula {
                label: format!("formula_{}", idx + 1),
                formula: trimmed.to_string(),
            });
        }
    }
    if specs.is_empty() {
        let fasts = if req.fast_periods.is_empty() {
            vec![5, 10, 15]
        } else {
            req.fast_periods.clone()
        };
        let slows = if req.slow_periods.is_empty() {
            vec![20, 40, 60]
        } else {
            req.slow_periods.clone()
        };
        for &fast in &fasts {
            for &slow in &slows {
                if fast > 0 && slow > fast {
                    specs.push(CandidateSpec::DualMa { fast, slow });
                }
            }
        }
    }
    specs.truncate(16);
    specs
}

pub struct SweepService;

impl SweepService {
    pub async fn run_sweep(
        req: RunStrategySweepRequest,
        quant_port: &dyn QuantPort,
    ) -> Result<StrategySweepResult, DomainError> {
        if req.symbol.trim().is_empty() {
            return Err(DomainError::Validation(
                "Missing or empty 'symbol' parameter".into(),
            ));
        }
        let bars = quant_port
            .get_market_bars(&req.symbol, &req.timeframe, 2000)
            .await?;
        Self::run_sweep_on_bars(req, &bars)
    }

    pub fn run_sweep_on_bars(
        req: RunStrategySweepRequest,
        bars: &[OhlcvBar],
    ) -> Result<StrategySweepResult, DomainError> {
        if bars.len() < 15 {
            return Err(DomainError::Validation(format!(
                "Insufficient real market bars for '{}' ({}): need at least 15 bars for train, validation, and holdout windows, found {}",
                req.symbol,
                req.timeframe,
                bars.len()
            )));
        }

        let candidates_spec = build_candidates(&req);
        if candidates_spec.is_empty() {
            return Err(DomainError::Validation(
                "No valid sweep candidates provided (supply formulas or fast_periods < slow_periods)".into(),
            ));
        }

        let split = req.walk_forward_split.clamp(0.5, 0.7);
        let validation_idx = ((bars.len() as f64) * split)
            .round()
            .clamp(6.0, (bars.len() - 10) as f64) as usize;
        let holdout_idx = ((bars.len() as f64) * 0.8)
            .round()
            .clamp((validation_idx + 5) as f64, (bars.len() - 5) as f64)
            as usize;
        let is_bars = &bars[..validation_idx];
        let validation_bars = &bars[validation_idx..holdout_idx];

        let multipliers = if req.cost_multipliers.is_empty() {
            vec![1.0, 2.0, 3.0]
        } else {
            req.cost_multipliers.clone()
        };

        let mut results = Vec::with_capacity(candidates_spec.len());
        let mut pbo_matrix: Vec<Vec<f64>> = Vec::with_capacity(candidates_spec.len());

        for spec in &candidates_spec {
            let base_cfg = BacktestConfig {
                initial_capital: req.initial_capital,
                commission_rate: req.commission,
                slippage_bps: req.slippage_bps,
                leverage: req.leverage,
                protection: None,
            };
            let is_out = NativeBacktestEngine::run_detailed(
                &req.strategy_id,
                &req.symbol,
                is_bars,
                &base_cfg,
                spec.build_rule(req.target_weight)?,
                candidates_spec.len(),
            )?;
            let validation_out = NativeBacktestEngine::run_detailed(
                &req.strategy_id,
                &req.symbol,
                validation_bars,
                &base_cfg,
                spec.build_rule(req.target_weight)?,
                candidates_spec.len(),
            )?;

            pbo_matrix.push(bucket_period_returns(&validation_out.period_returns, 8));

            let mut stress = Vec::with_capacity(multipliers.len());
            for &mult in &multipliers {
                let m = mult.max(0.0);
                let stress_cfg = BacktestConfig {
                    initial_capital: req.initial_capital,
                    commission_rate: req.commission * m,
                    slippage_bps: req.slippage_bps * m,
                    leverage: req.leverage,
                    protection: None,
                };
                let stress_out = NativeBacktestEngine::run_detailed(
                    &req.strategy_id,
                    &req.symbol,
                    validation_bars,
                    &stress_cfg,
                    spec.build_rule(req.target_weight)?,
                    candidates_spec.len(),
                )?;
                stress.push(CostStressPoint {
                    multiplier: m,
                    commission_rate: stress_cfg.commission_rate,
                    slippage_bps: stress_cfg.slippage_bps,
                    sharpe: stress_out.tearsheet.annualized_sharpe,
                    total_return: stress_out.tearsheet.total_return,
                    max_drawdown: stress_out.tearsheet.max_drawdown,
                });
            }

            results.push(SweepCandidateResult {
                label: spec.label(),
                formula: spec.formula(),
                in_sample_sharpe: is_out.tearsheet.annualized_sharpe,
                out_of_sample_sharpe: validation_out.tearsheet.annualized_sharpe,
                holdout_sharpe: None,
                full_sharpe: validation_out.tearsheet.annualized_sharpe,
                total_return: validation_out.tearsheet.total_return,
                max_drawdown: validation_out.tearsheet.max_drawdown,
                trades_count: validation_out.fills.len(),
                cost_stress: stress,
            });
        }

        let pbo = calculate_pbo_cscv(&pbo_matrix, 500)?;
        let best = results
            .iter()
            .max_by(|a, b| {
                a.out_of_sample_sharpe
                    .partial_cmp(&b.out_of_sample_sharpe)
                    .unwrap_or(std::cmp::Ordering::Equal)
            })
            .cloned()
            .ok_or_else(|| DomainError::Validation("Empty sweep output".into()))?;
        let n = results.len().max(1) as f64;
        let mean_sr = results.iter().map(|c| c.full_sharpe).sum::<f64>() / n;
        let var_sr = if results.len() > 1 {
            results
                .iter()
                .map(|c| (c.full_sharpe - mean_sr).powi(2))
                .sum::<f64>()
                / (n - 1.0)
        } else {
            0.25
        };
        let dsr = calculate_dsr(
            best.out_of_sample_sharpe / 252.0_f64.sqrt(),
            results.len().max(1),
            validation_bars.len(),
            0.0,
            3.0,
            (var_sr / 252.0).max(1e-6),
        );

        Ok(StrategySweepResult {
            symbol: req.symbol,
            timeframe: req.timeframe,
            bars_count: bars.len(),
            walk_forward_split: split,
            in_sample_bars: is_bars.len(),
            out_of_sample_bars: validation_bars.len(),
            best_candidate_label: best.label,
            best_formula: best.formula,
            best_oos_sharpe: best.out_of_sample_sharpe,
            best_holdout_sharpe: None,
            deflated_sharpe: dsr,
            pbo,
            candidates: results,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sweep_computes_walk_forward_pbo_and_cost_stress() {
        let bars: Vec<OhlcvBar> = (0..48)
            .map(|i| {
                let base = 100.0 + (i as f64) * 0.4 + ((i as f64) * 0.35).sin() * 2.5;
                OhlcvBar::new(
                    1_700_000_000 + i * 86_400,
                    base - 0.5,
                    base + 1.2,
                    base - 1.0,
                    base,
                    1_000.0,
                )
            })
            .collect();
        let req = RunStrategySweepRequest {
            strategy_id: "strat_test".into(),
            symbol: "AAPL".into(),
            timeframe: "1d".into(),
            formulas: Vec::new(),
            fast_periods: vec![3, 5],
            slow_periods: vec![8, 12],
            slippage_bps: 2.0,
            commission: 0.0005,
            leverage: 1.0,
            initial_capital: 100_000.0,
            target_weight: 1.0,
            walk_forward_split: 0.7,
            cost_multipliers: vec![1.0, 2.0, 3.0],
        };
        let out = SweepService::run_sweep_on_bars(req, &bars).expect("sweep passes");
        assert_eq!(out.candidates.len(), 4);
        assert_eq!(out.candidates[0].cost_stress.len(), 3);
        assert!(out.best_holdout_sharpe.is_none());
        assert!(out
            .candidates
            .iter()
            .all(|candidate| candidate.holdout_sharpe.is_none()));
        assert!(out.pbo.available);
        assert!(out.deflated_sharpe.is_finite());
    }

    #[test]
    fn holdout_values_cannot_change_sweep_selection_or_validation_metrics() {
        let bars: Vec<OhlcvBar> = (0..48)
            .map(|i| {
                let close = 90.0 + i as f64 * 0.7 + (i as f64 * 0.42).sin() * 3.0;
                OhlcvBar::new(
                    1_710_000_000 + i * 86_400,
                    close - 0.4,
                    close + 1.0,
                    close - 1.2,
                    close,
                    2_000.0,
                )
            })
            .collect();
        let req = RunStrategySweepRequest {
            strategy_id: "holdout-isolation".into(),
            symbol: "AAPL".into(),
            timeframe: "1d".into(),
            formulas: Vec::new(),
            fast_periods: vec![3, 5],
            slow_periods: vec![8, 12],
            slippage_bps: 2.0,
            commission: 0.0005,
            leverage: 1.0,
            initial_capital: 100_000.0,
            target_weight: 1.0,
            walk_forward_split: 0.7,
            cost_multipliers: vec![1.0, 2.0],
        };
        let mut changed_holdout = bars.clone();
        for (offset, bar) in changed_holdout.iter_mut().enumerate().skip(38) {
            let close = if offset % 2 == 0 { 10_000.0 } else { 1.0 };
            *bar = OhlcvBar::new(
                1_710_000_000 + offset as i64 * 86_400,
                close,
                close * 1.5,
                close * 0.5,
                close,
                9_000_000.0,
            );
        }

        let original = SweepService::run_sweep_on_bars(req.clone(), &bars).unwrap();
        let mutated = SweepService::run_sweep_on_bars(req, &changed_holdout).unwrap();
        assert_eq!(
            serde_json::to_value(original).unwrap(),
            serde_json::to_value(mutated).unwrap()
        );
    }
}
