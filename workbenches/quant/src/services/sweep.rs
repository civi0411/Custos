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

const MAX_SWEEP_CANDIDATES: usize = 16;
const MAX_SWEEP_PERIOD_VALUES: usize = 64;
const MAX_COST_STRESS_MULTIPLIERS: usize = 16;
const MAX_SWEEP_FORMULA_BYTES: usize = 4 * 1024;
const MAX_COST_STRESS_MULTIPLIER: f64 = 100.0;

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
    /// Content digest of the canonical train/validation input; holdout bars are excluded.
    pub dataset_revision: String,
    /// Content digest of the exact formula/grid and execution-cost parameters.
    pub candidate_revision: String,
    /// Content digest of the validation/holdout boundary and split policy.
    pub split_revision: String,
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
    specs
}

fn validate_sweep_request(req: &RunStrategySweepRequest) -> Result<(), DomainError> {
    if req.symbol.trim().is_empty() {
        return Err(DomainError::Validation(
            "Missing or empty 'symbol' parameter".into(),
        ));
    }
    if req.formulas.len() > MAX_SWEEP_CANDIDATES {
        return Err(DomainError::Validation(format!(
            "Strategy sweep accepts at most {MAX_SWEEP_CANDIDATES} formulas; received {}",
            req.formulas.len()
        )));
    }
    if req
        .formulas
        .iter()
        .any(|formula| formula.len() > MAX_SWEEP_FORMULA_BYTES)
    {
        return Err(DomainError::Validation(format!(
            "Strategy sweep formulas must be at most {MAX_SWEEP_FORMULA_BYTES} bytes"
        )));
    }
    let formula_count = req
        .formulas
        .iter()
        .filter(|formula| !formula.trim().is_empty())
        .count();
    if req.fast_periods.len() > MAX_SWEEP_PERIOD_VALUES
        || req.slow_periods.len() > MAX_SWEEP_PERIOD_VALUES
    {
        return Err(DomainError::Validation(format!(
            "Strategy sweep accepts at most {MAX_SWEEP_PERIOD_VALUES} values per period list"
        )));
    }
    for (name, values) in [
        ("fast_periods", req.fast_periods.as_slice()),
        ("slow_periods", req.slow_periods.as_slice()),
    ] {
        let unique: std::collections::HashSet<_> = values.iter().collect();
        if unique.len() != values.len() {
            return Err(DomainError::Validation(format!(
                "{name} must not contain duplicate period values"
            )));
        }
        if values.contains(&0) {
            return Err(DomainError::Validation(format!(
                "{name} values must be greater than zero"
            )));
        }
    }
    if req.cost_multipliers.len() > MAX_COST_STRESS_MULTIPLIERS {
        return Err(DomainError::Validation(format!(
            "Strategy sweep accepts at most {MAX_COST_STRESS_MULTIPLIERS} cost-stress multipliers"
        )));
    }
    if !req.walk_forward_split.is_finite() || !(0.5..=0.7).contains(&req.walk_forward_split) {
        return Err(DomainError::Validation(
            "walk_forward_split must be finite and between 0.5 and 0.7".into(),
        ));
    }
    if !req.initial_capital.is_finite() || req.initial_capital <= 0.0 {
        return Err(DomainError::Validation(
            "initial_capital must be finite and greater than zero".into(),
        ));
    }
    if !req.leverage.is_finite() || req.leverage <= 0.0 {
        return Err(DomainError::Validation(
            "leverage must be finite and greater than zero".into(),
        ));
    }
    if !req.target_weight.is_finite() {
        return Err(DomainError::Validation(
            "target_weight must be finite".into(),
        ));
    }
    if !req.commission.is_finite() || req.commission < 0.0 {
        return Err(DomainError::Validation(
            "commission must be finite and non-negative".into(),
        ));
    }
    if !req.slippage_bps.is_finite() || req.slippage_bps < 0.0 {
        return Err(DomainError::Validation(
            "slippage_bps must be finite and non-negative".into(),
        ));
    }
    if req.cost_multipliers.iter().any(|multiplier| {
        !multiplier.is_finite() || *multiplier < 0.0 || *multiplier > MAX_COST_STRESS_MULTIPLIER
    }) {
        return Err(DomainError::Validation(format!(
            "cost_multipliers must be finite values between 0 and {MAX_COST_STRESS_MULTIPLIER}"
        )));
    }
    if formula_count == 0 {
        let fasts = if req.fast_periods.is_empty() {
            &[5, 10, 15][..]
        } else {
            req.fast_periods.as_slice()
        };
        let slows = if req.slow_periods.is_empty() {
            &[20, 40, 60][..]
        } else {
            req.slow_periods.as_slice()
        };
        let candidate_count = fasts
            .iter()
            .flat_map(|fast| slows.iter().map(move |slow| (fast, slow)))
            .filter(|(fast, slow)| fast < slow)
            .count();
        if candidate_count > MAX_SWEEP_CANDIDATES {
            return Err(DomainError::Validation(format!(
                "Strategy sweep grid expands to {candidate_count} candidates; maximum is {MAX_SWEEP_CANDIDATES}"
            )));
        }
    }
    Ok(())
}

fn compute_sweep_revisions(
    req: &RunStrategySweepRequest,
    bars: &[OhlcvBar],
) -> Result<(usize, usize, String, String, String), DomainError> {
    if bars.len() < 15 {
        return Err(DomainError::Validation(format!(
            "Insufficient real market bars for '{}' ({}): need at least 15 bars for train, validation, and holdout windows, found {}",
            req.symbol,
            req.timeframe,
            bars.len()
        )));
    }
    let split = req.walk_forward_split.clamp(0.5, 0.7);
    let explicit_bounds = match (req.train_end_idx, req.validation_end_idx) {
        (Some(t), Some(v)) => {
            if t < 6 || v < t + 5 || v >= bars.len() {
                return Err(DomainError::Validation(format!(
                    "Invalid explicit split bounds (train_end_idx={t}, validation_end_idx={v}, bars={}): require train_end_idx >= 6, validation_end_idx >= train_end_idx + 5, and validation_end_idx < bars.len()",
                    bars.len()
                )));
            }
            Some((t, v))
        }
        (None, None) => None,
        _ => {
            return Err(DomainError::Validation(
                "Both train_end_idx and validation_end_idx must be specified together".into(),
            ));
        }
    };
    let (validation_idx, holdout_idx) = explicit_bounds.unwrap_or_else(|| {
        let v_idx = ((bars.len() as f64) * split)
            .round()
            .clamp(6.0, (bars.len() - 10) as f64) as usize;
        let h_idx = ((bars.len() as f64) * 0.8)
            .round()
            .clamp((v_idx + 5) as f64, (bars.len() - 5) as f64) as usize;
        (v_idx, h_idx)
    });
    let candidate_revision = revision_digest(&serde_json::json!({
        "schema": "custos.quant.candidate.v1",
        "strategy_id": req.strategy_id,
        "symbol": req.symbol,
        "timeframe": req.timeframe,
        "formulas": req.formulas,
        "fast_periods": req.fast_periods,
        "slow_periods": req.slow_periods,
        "slippage_bps": req.slippage_bps,
        "commission": req.commission,
        "leverage": req.leverage,
        "initial_capital": req.initial_capital,
        "target_weight": req.target_weight,
        "cost_multipliers": req.cost_multipliers,
    }))?;
    let dataset_revision = revision_digest(&serde_json::to_value(&bars[..holdout_idx]).map_err(
        |error| {
            DomainError::Validation(format!(
                "Could not encode quant validation input snapshot: {error}"
            ))
        },
    )?)?;
    let split_revision = revision_digest(&if explicit_bounds.is_some() {
        serde_json::json!({
            "schema": "custos.quant.split.explicit-bounds.v1",
            "train_end_exclusive": validation_idx,
            "validation_end_exclusive": holdout_idx,
            "holdout_start_inclusive": holdout_idx,
            "selection_uses_holdout": false,
        })
    } else {
        serde_json::json!({
            "schema": "custos.quant.split.validation-holdout.v1",
            "requested_ratio": req.walk_forward_split,
            "effective_ratio": split,
            "bar_count": bars.len(),
            "train_end_exclusive": validation_idx,
            "validation_end_exclusive": holdout_idx,
            "holdout_start_inclusive": holdout_idx,
            "selection_uses_holdout": false,
        })
    })?;
    Ok((
        validation_idx,
        holdout_idx,
        candidate_revision,
        dataset_revision,
        split_revision,
    ))
}

pub struct SweepService;

impl SweepService {
    pub async fn run_sweep(
        req: RunStrategySweepRequest,
        quant_port: &dyn QuantPort,
    ) -> Result<StrategySweepResult, DomainError> {
        validate_sweep_request(&req)?;
        let bars = quant_port
            .get_market_bars(&req.symbol, &req.timeframe, 2000)
            .await?;
        Self::run_sweep_on_bars(req, &bars)
    }

    /// Evaluate only when the caller pins the candidate, dataset and split revisions.
    /// This fences mutable latest-bar reads and request edits between preview and evaluation.
    pub async fn evaluate_pinned(
        req: RunStrategySweepRequest,
        quant_port: &dyn QuantPort,
    ) -> Result<StrategySweepResult, DomainError> {
        validate_sweep_request(&req)?;
        let expected = [
            req.expected_candidate_revision.as_deref(),
            req.expected_dataset_revision.as_deref(),
            req.expected_split_revision.as_deref(),
        ];
        if expected.iter().any(|revision| {
            !revision.is_some_and(|value| {
                value.strip_prefix("sha256:").is_some_and(|digest| {
                    digest.len() == 64 && digest.bytes().all(|b| b.is_ascii_hexdigit())
                })
            })
        }) {
            return Err(DomainError::Validation(
                "Pinned quant evaluation requires valid expected_candidate_revision, expected_dataset_revision, and expected_split_revision digests".into(),
            ));
        }
        let bars = quant_port
            .get_market_bars(&req.symbol, &req.timeframe, 2000)
            .await?;
        let (_, _, candidate_revision, dataset_revision, split_revision) =
            compute_sweep_revisions(&req, &bars)?;
        verify_pinned_revisions([
            (
                "candidate",
                req.expected_candidate_revision.as_deref(),
                candidate_revision.as_str(),
            ),
            (
                "dataset",
                req.expected_dataset_revision.as_deref(),
                dataset_revision.as_str(),
            ),
            (
                "split",
                req.expected_split_revision.as_deref(),
                split_revision.as_str(),
            ),
        ])?;
        Self::run_sweep_on_bars(req, &bars)
    }

    pub fn run_sweep_on_bars(
        req: RunStrategySweepRequest,
        bars: &[OhlcvBar],
    ) -> Result<StrategySweepResult, DomainError> {
        validate_sweep_request(&req)?;
        let candidates_spec = build_candidates(&req);
        if candidates_spec.is_empty() {
            return Err(DomainError::Validation(
                "No valid sweep candidates provided (supply formulas or fast_periods < slow_periods)".into(),
            ));
        }
        if candidates_spec.len() > MAX_SWEEP_CANDIDATES {
            return Err(DomainError::Validation(format!(
                "Strategy sweep expands to {} candidates; maximum is {MAX_SWEEP_CANDIDATES}",
                candidates_spec.len()
            )));
        }
        let split = req.walk_forward_split.clamp(0.5, 0.7);
        let (validation_idx, holdout_idx, candidate_revision, dataset_revision, split_revision) =
            compute_sweep_revisions(&req, bars)?;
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
            dataset_revision,
            candidate_revision,
            split_revision,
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

fn revision_digest(value: &serde_json::Value) -> Result<String, DomainError> {
    let bytes = serde_json::to_vec(value)
        .map_err(|e| DomainError::Validation(format!("Could not encode quant revision: {e}")))?;
    Ok(format!("sha256:{}", custos_contracts::digest(&bytes)))
}

fn verify_pinned_revisions(revisions: [(&str, Option<&str>, &str); 3]) -> Result<(), DomainError> {
    for (name, expected, actual) in revisions {
        if expected != Some(actual) {
            return Err(DomainError::Validation(format!(
                "Pinned quant {name} revision changed; expected {}, current {}",
                expected.unwrap_or("missing"),
                actual
            )));
        }
    }
    Ok(())
}

#[cfg(test)]
#[path = "sweep_tests.rs"]
mod tests;
