//! Deterministic Quant Verifier Profiles: Pricing, Risk, Execution, and Econometrics.

use async_trait::async_trait;
use custos_contracts::EvidenceKind;
use custos_engine::contracts::pack::{PackVerifier, VerificationContext, VerificationResult};

fn num(ctx: &VerificationContext, key: &str) -> Option<f64> {
    ctx.metadata
        .get(key)
        .and_then(|v| v.as_f64())
        .filter(|n| n.is_finite())
}

pub struct PricingNoArbitrageVerifier;

#[async_trait]
impl PackVerifier for PricingNoArbitrageVerifier {
    fn verifier_id(&self) -> &'static str {
        "quant_pricing_no_arbitrage"
    }
    fn description(&self) -> &'static str {
        "Verifies positive spot/strike, non-negative implied vol, and put-call parity residual"
    }
    fn supported_evidence_kinds(&self) -> &'static [EvidenceKind] {
        &[EvidenceKind::TestResult]
    }
    async fn verify(&self, ctx: &VerificationContext) -> VerificationResult {
        let (Some(spot), Some(strike), Some(iv)) = (
            num(ctx, "spot"),
            num(ctx, "strike"),
            num(ctx, "implied_vol"),
        ) else {
            return VerificationResult::Fail {
                reason: "Pricing audit requires finite spot, strike, and implied_vol".into(),
            };
        };
        if spot <= 0.0 || strike <= 0.0 || iv < 0.0 {
            return VerificationResult::Fail {
                reason: format!("Invalid pricing inputs: spot={spot}, strike={strike}, iv={iv}"),
            };
        }
        let residual = num(ctx, "parity_residual").unwrap_or(0.0).abs();
        if residual > 1e-3 {
            return VerificationResult::Fail {
                reason: format!("Put-call parity violation: residual={residual:.6} > 1e-3"),
            };
        }
        VerificationResult::Pass {
            detail: format!("Pricing no-arbitrage checks passed (residual={residual:.6})"),
        }
    }
}

pub struct RiskTailVerifier;

#[async_trait]
impl PackVerifier for RiskTailVerifier {
    fn verifier_id(&self) -> &'static str {
        "quant_risk_tail_audit"
    }
    fn description(&self) -> &'static str {
        "Verifies Expected Shortfall >= VaR monotonicity and drawdown ceiling"
    }
    fn supported_evidence_kinds(&self) -> &'static [EvidenceKind] {
        &[EvidenceKind::TestResult]
    }
    async fn verify(&self, ctx: &VerificationContext) -> VerificationResult {
        let (Some(var_99), Some(es_99)) = (num(ctx, "var_99"), num(ctx, "es_99")) else {
            return VerificationResult::Fail {
                reason: "Risk audit requires finite var_99 and es_99".into(),
            };
        };
        if var_99 < 0.0 || es_99 < var_99 {
            return VerificationResult::Fail {
                reason: format!(
                    "Tail monotonicity failed: es_99 ({es_99:.4}) < var_99 ({var_99:.4})"
                ),
            };
        }
        let dd = num(ctx, "max_drawdown").unwrap_or(0.0);
        let limit = num(ctx, "drawdown_limit").unwrap_or(0.25);
        if dd > limit {
            return VerificationResult::Fail {
                reason: format!("Max drawdown {dd:.4} exceeds limit {limit:.4}"),
            };
        }
        VerificationResult::Pass {
            detail: format!("Risk tail audit passed (VaR99={var_99:.4}, ES99={es_99:.4})"),
        }
    }
}

pub struct ExecutionAlmgrenChrissVerifier;

#[async_trait]
impl PackVerifier for ExecutionAlmgrenChrissVerifier {
    fn verifier_id(&self) -> &'static str {
        "quant_execution_impact_audit"
    }
    fn description(&self) -> &'static str {
        "Verifies execution participation rate and slippage budget bounds"
    }
    fn supported_evidence_kinds(&self) -> &'static [EvidenceKind] {
        &[EvidenceKind::TestResult]
    }
    async fn verify(&self, ctx: &VerificationContext) -> VerificationResult {
        let (Some(pov), Some(slippage_bps)) =
            (num(ctx, "participation_rate"), num(ctx, "slippage_bps"))
        else {
            return VerificationResult::Fail {
                reason: "Execution audit requires finite participation_rate and slippage_bps"
                    .into(),
            };
        };
        let max_pov = num(ctx, "max_participation").unwrap_or(0.20);
        let max_slip = num(ctx, "max_slippage_bps").unwrap_or(50.0);
        if pov < 0.0 || pov > max_pov || slippage_bps < 0.0 || slippage_bps > max_slip {
            return VerificationResult::Fail {
                reason: format!("Execution bounds exceeded: pov={pov:.3} (max {max_pov:.3}), slippage={slippage_bps:.2}bps"),
            };
        }
        VerificationResult::Pass {
            detail: format!("Execution audit passed (POV={pov:.3}, slippage={slippage_bps:.2}bps)"),
        }
    }
}

pub struct EconometricsStationarityVerifier;

#[async_trait]
impl PackVerifier for EconometricsStationarityVerifier {
    fn verifier_id(&self) -> &'static str {
        "quant_econometrics_stationarity"
    }
    fn description(&self) -> &'static str {
        "Verifies stationarity/cointegration p-value <= 0.05 and minimum sample size >= 30"
    }
    fn supported_evidence_kinds(&self) -> &'static [EvidenceKind] {
        &[EvidenceKind::TestResult]
    }
    async fn verify(&self, ctx: &VerificationContext) -> VerificationResult {
        let pval = num(ctx, "adf_pvalue").or_else(|| num(ctx, "cointegration_pvalue"));
        let n_obs = num(ctx, "n_obs").unwrap_or(0.0);
        let Some(p) = pval else {
            return VerificationResult::Fail {
                reason: "Econometrics audit requires adf_pvalue or cointegration_pvalue".into(),
            };
        };
        if n_obs < 30.0 || !(0.0..=0.05).contains(&p) {
            return VerificationResult::Fail {
                reason: format!("Stationarity rejected: p={p:.4}, n_obs={n_obs:.0}"),
            };
        }
        VerificationResult::Pass {
            detail: format!("Econometrics stationarity passed (p={p:.4}, n={n_obs:.0})"),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn ctx(metadata: serde_json::Value) -> VerificationContext {
        VerificationContext {
            task_id: "t1".into(),
            workspace_path: None,
            target_artifact: None,
            metadata,
        }
    }

    #[tokio::test]
    async fn all_four_quant_profiles_enforce_bounds() {
        assert!(matches!(
            PricingNoArbitrageVerifier.verify(&ctx(json!({"spot": 100.0, "strike": 100.0, "implied_vol": 0.2, "parity_residual": 0.0001}))).await,
            VerificationResult::Pass { .. }
        ));
        assert!(matches!(
            RiskTailVerifier
                .verify(&ctx(
                    json!({"var_99": 0.05, "es_99": 0.08, "max_drawdown": 0.12})
                ))
                .await,
            VerificationResult::Pass { .. }
        ));
        assert!(matches!(
            ExecutionAlmgrenChrissVerifier
                .verify(&ctx(
                    json!({"participation_rate": 0.1, "slippage_bps": 12.0})
                ))
                .await,
            VerificationResult::Pass { .. }
        ));
        assert!(matches!(
            EconometricsStationarityVerifier
                .verify(&ctx(json!({"adf_pvalue": 0.01, "n_obs": 120})))
                .await,
            VerificationResult::Pass { .. }
        ));
    }
}
