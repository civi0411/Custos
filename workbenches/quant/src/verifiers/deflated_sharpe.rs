//! Deflated Sharpe Ratio Verifier
//! Reference: Bailey & de Prado (2016) "The Deflated Sharpe Ratio"

use crate::domain::calculate_dsr;
use async_trait::async_trait;
use custos_engine::contracts::pack::{PackVerifier, VerificationContext, VerificationResult};

pub struct DeflatedSharpeVerifier;

#[async_trait]
impl PackVerifier for DeflatedSharpeVerifier {
    fn verifier_id(&self) -> &'static str {
        "deflated_sharpe_verifier"
    }

    fn description(&self) -> &'static str {
        "Validates that algorithmic strategies demonstrate statistically significant Deflated Sharpe Ratio (DSR > 0.5)"
    }

    fn supported_evidence_kinds(&self) -> &'static [custos_contracts::EvidenceKind] {
        &[custos_contracts::EvidenceKind::TestResult]
    }

    async fn verify(&self, ctx: &VerificationContext) -> VerificationResult {
        let sharpe = ctx
            .metadata
            .get("annualized_sharpe")
            .or_else(|| ctx.metadata.get("sharpe_ratio"))
            .and_then(|v| v.as_f64())
            .unwrap_or(0.0);

        if !sharpe.is_finite() {
            return VerificationResult::Fail {
                reason: "DSR verification failed: non-finite Sharpe ratio".into(),
            };
        }

        let periods_per_year = ctx
            .metadata
            .get("periods_per_year")
            .and_then(|v| v.as_f64())
            .filter(|v| v.is_finite() && *v > 0.0)
            .unwrap_or(252.0);
        let per_period_sharpe = sharpe / periods_per_year.sqrt();
        let trials = ctx
            .metadata
            .get("trials_count")
            .and_then(|v| v.as_u64())
            .unwrap_or(2)
            .max(1) as usize;
        let sample_len = ctx
            .metadata
            .get("sample_length")
            .and_then(|v| v.as_u64())
            .unwrap_or(252) as usize;
        let skewness = ctx
            .metadata
            .get("skewness")
            .and_then(|v| v.as_f64())
            .unwrap_or(0.0);
        let kurtosis = ctx
            .metadata
            .get("kurtosis")
            .and_then(|v| v.as_f64())
            .unwrap_or(3.0);
        let annualized_variance = ctx
            .metadata
            .get("variance_of_trials")
            .and_then(|v| v.as_f64())
            .filter(|v| v.is_finite() && *v > 0.0)
            .unwrap_or(1.0);
        let per_period_variance = annualized_variance / periods_per_year;
        let dsr = calculate_dsr(
            per_period_sharpe,
            trials,
            sample_len,
            skewness,
            kurtosis,
            per_period_variance,
        );

        // DSR threshold: must be > 0.5 (better than random luck after multiple testing)
        if dsr > 0.5 && sharpe > 0.0 {
            VerificationResult::Pass {
                detail: format!("DSR/Sharpe passed: sharpe={sharpe:.3}, dsr={dsr:.4}"),
            }
        } else {
            VerificationResult::Fail {
                reason: format!(
                    "DSR verification failed: sharpe={sharpe:.3}, dsr={dsr:.4}. \
                     Strategy must show statistically significant positive returns (DSR > 0.50) after multiple testing correction."
                ),
            }
        }
    }
}
