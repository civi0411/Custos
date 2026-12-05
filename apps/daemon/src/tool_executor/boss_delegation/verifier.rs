//! Team Bot discovery (`list_team_bots`) and deterministic Rust verifier execution (`run_verifier`).

use custos_contracts::oi::PersonaRoleTier;
use custos_contracts::{DomainError, EvidenceBundle, PersonaRegistryPort};

use super::super::DaemonGovernedToolExecutor;

impl DaemonGovernedToolExecutor {
    pub(super) async fn execute_list_team_bots(&self) -> Result<serde_json::Value, DomainError> {
        let store = self.sqlite_store.as_ref().ok_or_else(|| {
            DomainError::Validation("SqliteTaskStore is not configured on tool executor".into())
        })?;
        let personas = store.personas().list_personas().await?;
        let bots: Vec<serde_json::Value> = personas
            .into_iter()
            .filter(|p| p.enabled && p.role_tier == PersonaRoleTier::Specialist)
            .map(|p| {
                serde_json::json!({
                    "id": p.id,
                    "name": p.name,
                    "role": p.role,
                    "workbench": p.default_workbench.as_str(),
                    "autonomy_level": p.autonomy_level.as_str(),
                    "allowed_workbenches": p.acts_for.allowed_workbenches.iter().map(|w| w.as_str()).collect::<Vec<_>>(),
                    "allowed_capabilities": p.acts_for.allowed_capabilities,
                    "max_autonomous_risk": format!("{:?}", p.acts_for.max_autonomous_risk),
                })
            })
            .collect();
        Ok(serde_json::json!({ "bots": bots, "count": bots.len() }))
    }

    pub(super) async fn execute_run_verifier(
        &self,
        ctx: &custos_engine::agent::runtime_port::InvocationContext,
        params: &serde_json::Value,
    ) -> Result<serde_json::Value, DomainError> {
        let verifier_id = params
            .get("verifier_id")
            .and_then(|v| v.as_str())
            .filter(|s| !s.trim().is_empty())
            .ok_or_else(|| DomainError::Validation("run_verifier requires 'verifier_id'".into()))?;
        let claim_statement = params
            .get("claim_statement")
            .and_then(|v| v.as_str())
            .filter(|s| !s.trim().is_empty())
            .ok_or_else(|| {
                DomainError::Validation("run_verifier requires 'claim_statement'".into())
            })?;
        let mut proof = params
            .get("proof")
            .cloned()
            .unwrap_or_else(|| serde_json::json!({}));

        // Enforce formula presence for lookahead_bias_checker so it cannot rely on a self-asserted flag.
        if verifier_id == "lookahead_bias_checker" {
            let has_formula = proof
                .get("formula")
                .and_then(|v| v.as_str())
                .map(|s| !s.trim().is_empty())
                .unwrap_or(false);
            if !has_formula {
                return Err(DomainError::Validation(
                    "lookahead_bias_checker requires non-empty proof.formula".into(),
                ));
            }
        }
        if let Some(obj) = proof.as_object_mut() {
            obj.entry("task_id".to_string())
                .or_insert_with(|| serde_json::json!(ctx.task_id));
        }

        let bundle = EvidenceBundle::new(
            ctx.task_id.clone(),
            verifier_id.to_string(),
            claim_statement.to_string(),
            proof,
        );
        let claim = self.kernel.verify_evidence(&bundle).await?;
        let claim_val =
            serde_json::to_value(&claim).map_err(|e| DomainError::Validation(e.to_string()))?;
        // Proof receipts are recorded onto the single owned `Run` inside TaskRuntime::execute_model_turn
        // to avoid bumping SQLite runs.state_version out-of-band.
        Ok(claim_val)
    }
}
