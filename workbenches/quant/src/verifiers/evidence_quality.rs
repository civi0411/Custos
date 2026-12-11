//! QuantEvidenceQualityVerifier — evaluates coverage, freshness, and cross-source conflict.

use async_trait::async_trait;
use custos_engine::contracts::pack::{PackVerifier, VerificationContext, VerificationResult};

pub struct QuantEvidenceQualityVerifier;

#[async_trait]
impl PackVerifier for QuantEvidenceQualityVerifier {
    fn verifier_id(&self) -> &'static str {
        "quant_evidence_assess"
    }

    fn description(&self) -> &'static str {
        "Computes coverage, freshness, and cross-source conflict quality score for quant evidence"
    }

    fn supported_evidence_kinds(&self) -> &'static [custos_contracts::EvidenceKind] {
        &[custos_contracts::EvidenceKind::TestResult]
    }

    async fn verify(&self, ctx: &VerificationContext) -> VerificationResult {
        let Ok(observations) = ctx
            .metadata
            .get("observations")
            .cloned()
            .ok_or(())
            .and_then(|v| {
                serde_json::from_value::<Vec<crate::domain::EvidenceObservation>>(v).map_err(|_| ())
            })
        else {
            return VerificationResult::Unknown {
                reason: "Missing or invalid 'observations' array in proof metadata".into(),
            };
        };
        let required_metrics: Vec<String> = ctx
            .metadata
            .get("required_metrics")
            .and_then(|v| serde_json::from_value(v.clone()).ok())
            .unwrap_or_default();
        let retrieved_at_ts = ctx
            .metadata
            .get("retrieved_at_ts")
            .and_then(|v| v.as_i64())
            .unwrap_or_else(|| chrono::Utc::now().timestamp());
        let report = crate::domain::assess_evidence_quality(
            &observations,
            &required_metrics,
            retrieved_at_ts,
        );
        if report.confidence_cap >= 55.0 && report.quality_score >= 0.50 {
            VerificationResult::Pass {
                detail: format!(
                    "Evidence quality {:.2} (confidence_cap={:.0})",
                    report.quality_score, report.confidence_cap
                ),
            }
        } else {
            VerificationResult::Fail {
                reason: format!(
                    "Evidence quality {:.2} below threshold (confidence_cap={:.0})",
                    report.quality_score, report.confidence_cap
                ),
            }
        }
    }
}
