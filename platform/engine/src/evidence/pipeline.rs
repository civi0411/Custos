//! Evidence Pipeline & Requirement Evaluation
//!
//! Coordinates verifier execution and evaluates if tasks meet all required verification criteria.

use super::bundle::EvidenceBundle;
use super::verifier::{
    CitationVerifier, CommandExitCodeVerifier, DiffVerifier, ExactMatchVerifier, HashVerifier,
    PatchPreviewVerifier, SemanticSupportEvaluator, Verifier,
};
use custos_contracts::{DomainError, EvidenceRequirement, VerificationClaim};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Arc, RwLock};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RequirementEvaluation {
    pub all_satisfied: bool,
    pub total_requirements: usize,
    pub satisfied_count: usize,
    pub unsatisfied_requirements: Vec<String>,
}

pub struct EvidencePipeline {
    verifiers: RwLock<HashMap<String, Arc<dyn Verifier>>>,
}

impl Default for EvidencePipeline {
    fn default() -> Self {
        Self::with_standard_verifiers()
    }
}

impl EvidencePipeline {
    pub fn new() -> Self {
        Self {
            verifiers: RwLock::new(HashMap::new()),
        }
    }

    /// Pre-registers standard built-in verifiers (command_exit_code, hash, exact_match, citation, semantic_support, patch_preview, diff).
    pub fn with_standard_verifiers() -> Self {
        let mut pipeline = Self::new();
        pipeline.register_verifier(Arc::new(CommandExitCodeVerifier));
        pipeline.register_verifier(Arc::new(HashVerifier));
        pipeline.register_verifier(Arc::new(ExactMatchVerifier));
        pipeline.register_verifier(Arc::new(CitationVerifier::new()));
        pipeline.register_verifier(Arc::new(SemanticSupportEvaluator));
        pipeline.register_verifier(Arc::new(PatchPreviewVerifier));
        pipeline.register_verifier(Arc::new(DiffVerifier));
        pipeline
    }

    /// Pre-registers standard verifiers with trusted source acquisition injected for citations.
    pub fn with_source_acquisition(
        source_acquisition: Arc<dyn crate::contracts::source_acquisition::SourceAcquisitionPort>,
    ) -> Self {
        let mut pipeline = Self::with_standard_verifiers();
        pipeline.register_verifier(Arc::new(CitationVerifier::with_source_acquisition(
            source_acquisition,
        )));
        pipeline
    }

    /// Registers a custom verifier.
    pub fn register_verifier(&mut self, verifier: Arc<dyn Verifier>) {
        self.register_verifier_shared(verifier);
    }

    /// Registers a custom verifier through a shared reference (used after workbench bootstrap).
    pub fn register_verifier_shared(&self, verifier: Arc<dyn Verifier>) {
        if let Ok(mut guard) = self.verifiers.write() {
            guard.insert(verifier.verifier_id().to_string(), verifier);
        }
    }

    /// Replaces all non-standard (pack-contributed) verifiers atomically so disabled or
    /// uninstalled workbenches never leave sticky verifiers resident in the pipeline.
    pub fn replace_pack_verifiers_shared(&self, pack_verifiers: Vec<Arc<dyn Verifier>>) {
        const BUILTIN_IDS: &[&str] = &[
            "command_exit_code",
            "hash",
            "exact_match",
            "citation",
            "semantic_support",
            "patch_preview",
            "diff",
        ];
        if let Ok(mut guard) = self.verifiers.write() {
            guard.retain(|id, _| BUILTIN_IDS.contains(&id.as_str()));
            for verifier in pack_verifiers {
                guard.insert(verifier.verifier_id().to_string(), verifier);
            }
        }
    }

    /// Verifies a single evidence bundle using the appropriate registered verifier.
    pub async fn verify_bundle(
        &self,
        bundle: &EvidenceBundle,
    ) -> Result<VerificationClaim, DomainError> {
        let verifier = {
            let guard = self
                .verifiers
                .read()
                .map_err(|_| DomainError::Validation("EvidencePipeline lock poisoned".into()))?;
            guard.get(&bundle.verifier_type).cloned().ok_or_else(|| {
                DomainError::Validation(format!(
                    "No verifier registered for type '{}'",
                    bundle.verifier_type
                ))
            })?
        };

        verifier.verify(bundle).await
    }

    /// Evaluates a list of evidence requirements against accumulated verification claims.
    pub fn evaluate_requirements(
        &self,
        requirements: &[EvidenceRequirement],
        claims: &[VerificationClaim],
    ) -> RequirementEvaluation {
        let mut satisfied_count = 0;
        let mut unsatisfied = Vec::new();

        for req in requirements {
            if !req.required {
                satisfied_count += 1;
                continue;
            }

            // Find a passing claim matching requirement kind or description
            let is_satisfied = claims.iter().any(|claim| {
                claim.passed
                    && (claim.claim_statement.contains(&req.description)
                        || claim.verifier_id == req.kind)
            });

            if is_satisfied {
                satisfied_count += 1;
            } else {
                unsatisfied.push(req.description.clone());
            }
        }

        let total = requirements.len();
        RequirementEvaluation {
            all_satisfied: satisfied_count == total,
            total_requirements: total,
            satisfied_count,
            unsatisfied_requirements: unsatisfied,
        }
    }
}
