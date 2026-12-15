//! Lookahead Bias Checker
//! Lookahead bias = strategy accidentally uses future info during historical simulation.

use crate::domain::detect_lookahead_bias;
use async_trait::async_trait;
use custos_engine::contracts::pack::{PackVerifier, VerificationContext, VerificationResult};

pub struct LookaheadBiasChecker;

#[async_trait]
impl PackVerifier for LookaheadBiasChecker {
    fn verifier_id(&self) -> &'static str {
        "lookahead_bias_checker"
    }

    fn description(&self) -> &'static str {
        "Validates that alpha signals do not exhibit lookahead bias or future data leakage"
    }

    fn supported_evidence_kinds(&self) -> &'static [custos_contracts::EvidenceKind] {
        &[custos_contracts::EvidenceKind::TestResult]
    }

    async fn verify(&self, ctx: &VerificationContext) -> VerificationResult {
        // If formula or code is present in metadata, perform static syntax scan
        let formula_candidate = ctx
            .metadata
            .get("formula")
            .or_else(|| ctx.metadata.get("signal_formula"))
            .or_else(|| ctx.metadata.get("signal_hypothesis"))
            .and_then(|v| v.as_str());

        let Some(formula) = formula_candidate.filter(|s| !s.trim().is_empty()) else {
            return VerificationResult::Fail {
                reason: "Lookahead bias audit requires a non-empty formula/signal_formula in metadata (self-asserted lookahead_clean is rejected).".into(),
            };
        };

        match detect_lookahead_bias(formula) {
            Ok(()) => VerificationResult::Pass {
                detail: "Lookahead bias audit confirmed clean".into(),
            },
            Err(e) => VerificationResult::Fail {
                reason: format!("Lookahead bias audit rejected formula: {e}"),
            },
        }
    }
}
