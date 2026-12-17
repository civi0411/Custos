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

        let valid_trial_sharpes: Vec<f64> = ctx
            .metadata
            .get("trial_sharpes")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|x| x.as_f64())
                    .filter(|v| v.is_finite())
                    .collect()
            })
            .unwrap_or_default();

        let periods_per_year = ctx
            .metadata
            .get("periods_per_year")
            .and_then(|v| v.as_f64())
            .filter(|v| v.is_finite() && *v > 0.0)
            .unwrap_or(252.0);
        let per_period_sharpe = sharpe / periods_per_year.sqrt();
        let trials = if !valid_trial_sharpes.is_empty() {
            valid_trial_sharpes.len()
        } else {
            ctx.metadata
                .get("trials_count")
                .and_then(|v| v.as_u64())
                .unwrap_or(2)
                .max(1) as usize
        };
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
        let computed_variance = if valid_trial_sharpes.len() > 1 {
            let n = valid_trial_sharpes.len() as f64;
            let mean = valid_trial_sharpes.iter().sum::<f64>() / n;
            let var = valid_trial_sharpes
                .iter()
                .map(|s| (s - mean).powi(2))
                .sum::<f64>()
                / (n - 1.0);
            var.max(1e-6)
        } else {
            1.0
        };
        let annualized_variance = ctx
            .metadata
            .get("variance_of_trials")
            .and_then(|v| v.as_f64())
            .filter(|v| v.is_finite() && *v > 0.0)
            .unwrap_or(computed_variance);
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
