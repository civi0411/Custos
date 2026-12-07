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
        let mut ws_path_fallback: Option<String> = None;
        if let Some(ref store) = self.sqlite_store {
            if let Ok(Some(run)) = store.runs().get_run(&ctx.run_id) {
                if let Some(root) = run
                    .metadata
                    .get("workspace_root")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                {
                    ws_path_fallback = Some(root.to_string());
                } else if let Some(ws_id) = run
                    .metadata
                    .get("workspace_id")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                {
                    if let Some(ref coord) = self.workspace_coordinator {
                        if let Ok(Some(ws)) = coord
                            .get_workspace(&custos_contracts::WorkspaceId::new(ws_id))
                            .await
                        {
                            ws_path_fallback = Some(ws.path);
                        }
                    }
                }
            }
        }
        if let Some(obj) = proof.as_object_mut() {
            obj.entry("task_id".to_string())
                .or_insert_with(|| serde_json::json!(ctx.task_id));
            if let Some(ws_path) = ws_path_fallback {
                obj.entry("workspace_path".to_string())
                    .or_insert_with(|| serde_json::json!(ws_path));
            }
            if let Some(tf) = obj.get("test_filter").cloned() {
                obj.entry("filter".to_string()).or_insert(tf);
            }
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
