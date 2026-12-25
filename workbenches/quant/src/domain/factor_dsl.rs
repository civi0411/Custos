//! Safe Zero-I/O Factor Expression Evaluator & Strategy Rule Bridge
//!
//! Compiles validated lookahead-free factor formulas into executable `FactorAst` / `StrategyRule`
//! instances and cross-sectional factor series without arbitrary code execution.

use super::engine::{DualMovingAverageRule, OhlcvBar, SignalAction, StrategyRule};
use super::factor::detect_lookahead_bias;
use super::factor_ast::{try_parse_ast, BarField, BinOp, FactorAst};
use custos_contracts::DomainError;

#[derive(Debug, Clone, PartialEq)]
pub enum FactorExpr {
    Momentum { period: usize },
    Volatility { period: usize },
    MeanReversionZScore { period: usize },
    RsiMeanReversion { period: usize },
    DualMaCrossover { fast: usize, slow: usize },
    VolumeMomentum { period: usize },
    Ast(FactorAst),
}

impl FactorExpr {
    /// Parses a lookahead-checked formula string into a deterministic zero-I/O `FactorExpr`.
    pub fn parse(formula: &str) -> Result<Self, DomainError> {
        detect_lookahead_bias(formula)?;
        let trimmed = formula.trim();
        if let Ok(ast) = try_parse_ast(trimmed) {
            if let FactorAst::Binary {
                op: BinOp::Gt,
                ref lhs,
                ref rhs,
            } = ast
            {
                if let (FactorAst::Sma(lf, fast), FactorAst::Sma(rf, slow)) =
                    (lhs.as_ref(), rhs.as_ref())
                {
                    if **lf == FactorAst::Field(BarField::Close)
                        && **rf == FactorAst::Field(BarField::Close)
                        && fast < slow
                    {
                        return Ok(Self::DualMaCrossover {
                            fast: *fast,
                            slow: *slow,
                        });
                    }
                }
            }
            if let FactorAst::Rsi(period) = ast {
                return Ok(Self::RsiMeanReversion { period });
            }
            return Ok(Self::Ast(ast));
        }

        Err(DomainError::Validation(format!(
            "Invalid or unsupported factor expression syntax: '{trimmed}'"
        )))
    }

    /// Evaluate the factor value at index `idx` using strictly `history[..=idx]`.
    pub fn eval_at(&self, idx: usize, history: &[OhlcvBar]) -> Option<f64> {
        if idx >= history.len() {
            return None;
        }
        match self {
            Self::Ast(ast) => ast.eval_at(idx, history),
            Self::Momentum { period } => {
                if idx < *period || history[idx - *period].close.abs() < 1e-12 {
                    None
                } else {
                    Some(history[idx].close / history[idx - *period].close - 1.0)
                }
            }
            Self::Volatility { period } => FactorAst::Binary {
                op: BinOp::Div,
                lhs: Box::new(FactorAst::Std(
                    Box::new(FactorAst::Field(BarField::Close)),
                    *period,
                )),
                rhs: Box::new(FactorAst::Sma(
                    Box::new(FactorAst::Field(BarField::Close)),
                    *period,
                )),
            }
            .eval_at(idx, history),
            Self::MeanReversionZScore { period } => FactorAst::Neg(Box::new(FactorAst::ZScore(
                Box::new(FactorAst::Field(BarField::Close)),
                *period,
            )))
            .eval_at(idx, history),
            Self::RsiMeanReversion { period } => {
                let rsi = FactorAst::Rsi(*period).eval_at(idx, history)?;
                Some((50.0 - rsi) / 50.0)
            }
            Self::DualMaCrossover { fast, slow } => {
                if idx + 1 < *slow {
                    return None;
                }
                let f_sma = FactorAst::Sma(Box::new(FactorAst::Field(BarField::Close)), *fast)
                    .eval_at(idx, history)?;
                let s_sma = FactorAst::Sma(Box::new(FactorAst::Field(BarField::Close)), *slow)
                    .eval_at(idx, history)?;
                (s_sma.abs() >= 1e-12).then_some((f_sma - s_sma) / s_sma)
            }
            Self::VolumeMomentum { period } => {
                if idx < *period || history[idx - *period].close.abs() < 1e-12 {
                    return None;
                }
                let roc = history[idx].close / history[idx - *period].close - 1.0;
                let avg_vol = FactorAst::Sma(Box::new(FactorAst::Field(BarField::Volume)), *period)
                    .eval_at(idx, history)
                    .unwrap_or(0.0);
                let rel_vol = if avg_vol > 1e-12 {
                    (history[idx].volume / avg_vol).clamp(0.2, 5.0)
                } else {
                    1.0
                };
                Some(roc * rel_vol)
            }
        }
    }

    /// Evaluate factor values across all bars, returning aligned `(bar_idx, value)` pairs.
    pub fn eval_series(&self, bars: &[OhlcvBar]) -> Vec<(usize, f64)> {
        (0..bars.len())
            .filter_map(|i| self.eval_at(i, bars).map(|v| (i, v)))
            .collect()
    }
}

/// Converts any parsed `FactorExpr` into a deterministic zero-lookahead `StrategyRule`.
pub struct FormulaStrategyRule {
    expr: FactorExpr,
    target_pct: f64,
    allow_short: bool,
}

impl FormulaStrategyRule {
    pub fn from_formula(
        formula: &str,
        target_pct: f64,
        allow_short: bool,
    ) -> Result<Box<dyn StrategyRule>, DomainError> {
        let expr = FactorExpr::parse(formula)?;
        if let FactorExpr::DualMaCrossover { fast, slow } = expr {
            if !allow_short {
                return Ok(Box::new(DualMovingAverageRule::new(fast, slow, target_pct)));
            }
        }
        Ok(Box::new(Self {
            expr,
            target_pct: target_pct.clamp(0.05, 1.0),
            allow_short,
        }))
    }
}

impl StrategyRule for FormulaStrategyRule {
    fn on_bar(&mut self, bar_idx: usize, history: &[OhlcvBar]) -> SignalAction {
        let Some(score) = self.expr.eval_at(bar_idx, history) else {
            return SignalAction::Hold;
        };
        if score > 0.002 {
            SignalAction::TargetPercent(self.target_pct)
        } else if score < -0.002 {
            if self.allow_short {
                SignalAction::TargetPercent(-self.target_pct)
            } else {
                SignalAction::TargetPercent(0.0)
            }
        } else {
            SignalAction::Hold
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_factor_expr_rejects_lookahead() {
        assert!(FactorExpr::parse("close.shift(-1) / close").is_err());
        assert!(FactorExpr::parse("lead(close, 2)").is_err());
        assert!(FactorExpr::parse("totally_invalid_factor_xyz()").is_err());
        assert!(FactorExpr::parse("rsi_broken(((").is_err());
        assert!(FactorExpr::parse("sma(close, 5").is_err());
    }

    #[test]
    fn test_factor_expr_parses_and_evaluates_variants_and_compound_ast() {
        let bars: Vec<OhlcvBar> = (0..30)
            .map(|i| {
                OhlcvBar::new(
                    i * 86400,
                    100.0 + i as f64,
                    102.0 + i as f64,
                    99.0 + i as f64,
                    100.0 + (i as f64) * 2.0,
                    1000.0 + (i as f64) * 10.0,
                )
            })
            .collect();
        for formula in [
            "close / delay(close, 5) - 1",
            "std(close, 10) / sma(close, 10)",
            "zscore(close, 15)",
            "rsi(14)",
            "sma(5) > sma(15)",
            "volume_momentum(8)",
            "((high - low) / close) * 10.0 - delta(close, 2) / ema(close, 5)",
        ] {
            let expr = FactorExpr::parse(formula).expect("valid formula");
            assert!(
                !expr.eval_series(&bars).is_empty(),
                "empty series for {formula}"
            );
        }
        let exact = FactorExpr::parse("close - delay(close, 2)").unwrap();
        assert!((exact.eval_at(5, &bars).unwrap() - 4.0).abs() < 1e-9);
    }
}
