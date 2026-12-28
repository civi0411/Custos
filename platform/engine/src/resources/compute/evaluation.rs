//! Model Evaluation Runner and Held-Out Validation Coordinator (GPU-C)
//!
//! Evaluates candidate checkpoints against held-out datasets with admission
//! arbitration, preventing duplicate model loads or VRAM collisions when training
//! is actively holding an exclusive accelerator.

use std::sync::Arc;

use custos_contracts::contracts::compute::WorkloadAdmissionPort;
use custos_contracts::{
    ComputeWorkloadKind, DomainError, ModelEvaluationReport, ModelEvaluationSpec,
    WorkloadAdmissionRequest, WorkloadAdmissionVerdict,
};

/// Model Evaluation Runner
#[derive(Clone)]
pub struct ModelEvaluationRunner {
    admission: Arc<dyn WorkloadAdmissionPort>,
}

impl ModelEvaluationRunner {
    pub fn new(admission: Arc<dyn WorkloadAdmissionPort>) -> Self {
        Self { admission }
    }

    /// Evaluates a candidate checkpoint on a held-out dataset, strictly coordinating
    /// with the hardware admission arbiter to avoid VRAM collision with training.
    pub async fn execute_evaluation(
        &self,
        spec: &ModelEvaluationSpec,
    ) -> Result<ModelEvaluationReport, DomainError> {
        // 1. Check resource admission
        let admission_req = WorkloadAdmissionRequest {
            workload_kind: ComputeWorkloadKind::EvaluationRun,
            owner_id: spec.eval_id.clone(),
            preferred_device_id: spec.target_device_id.clone(),
            require_exclusive: false,
            required_memory_mb: Some(4096),
            lane: Some(custos_contracts::ExecutionLane::Batch),
        };

        let verdict = self.admission.admit_workload(&admission_req).await?;
        let lease = match verdict {
            WorkloadAdmissionVerdict::Admitted { lease } => lease,
            WorkloadAdmissionVerdict::Queued { reason, .. } => {
                return Err(DomainError::Conflict(format!(
                    "Evaluation blocked: accelerator busy or queued: {reason}"
                )));
            }
            WorkloadAdmissionVerdict::Rejected { reason } => {
                return Err(DomainError::Validation(format!(
                    "Evaluation admission rejected: {reason}"
                )));
            }
        };

        // 2. Reject simulated hardcoded evaluation metrics in production (CW12 anti-fake invariant).
        let _ = self.admission.release_lease(&lease.lease_id).await;
        Err(DomainError::Validation(format!(
            "ModelEvaluationRunner cannot return simulated metrics for eval '{}'; configure a real evaluator or remote worker",
            spec.eval_id
        )))
    }
}
