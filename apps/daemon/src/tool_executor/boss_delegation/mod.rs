//! Boss-only delegation (`delegate_to_bot`), team discovery (`list_team_bots`),
//! and deterministic proof verification (`run_verifier`).
//!
//! Enforces CaMeL-style control/data separation (INV-04), Delegation Diminishment
//! (INV-08), deadlock-free child task execution via `Weak<dyn WorkflowPort>`, and
//! `Drop`-based cancellation guards so parent cancellation never leaks child claims.

mod child_runner;
mod verifier;

use custos_contracts::oi::PersonaRoleTier;
use custos_contracts::{DomainError, PersonaRegistryPort};
use serde::Deserialize;

use super::DaemonGovernedToolExecutor;
use child_runner::run_single_delegation;

pub(super) const MAX_PARALLEL_DELEGATIONS: usize = 4;
pub(super) const DEFAULT_DELEGATION_TIMEOUT_SECS: u64 = 120;
pub(super) const MAX_DELEGATION_TIMEOUT_SECS: u64 = 300;
pub(super) const SUBAGENT_ACTOR_PREFIX: &str = "persona_sub:";

#[derive(Debug, Deserialize)]
pub(super) struct SingleDelegationSpec {
    pub persona_id: String,
    pub prompt: String,
    #[serde(default)]
    pub timeout_secs: Option<u64>,
}

pub(crate) fn boss_and_read_tool_schemas() -> Vec<serde_json::Value> {
    vec![
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "read_file",
                "description": "Read a file inside the active workspace (read-only).",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "path": { "type": "string", "description": "Workspace-relative file path" }
                    },
                    "required": ["path"]
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "list_dir",
                "description": "List files and directories inside the active workspace (read-only).",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "path": { "type": "string", "description": "Workspace-relative directory path (default '.')" }
                    }
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "list_team_bots",
                "description": "List available enabled specialist Bots (local Agent Cards) with their roles, workbenches, autonomy levels, and capabilities.",
                "parameters": { "type": "object", "properties": {} }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "delegate_to_bot",
                "description": "Boss-only: delegate one task (or up to 4 independent tasks in parallel via `delegations`) to specialist Bots in isolated child tasks. Returns compressed, taint-fenced summaries or Suspended approval references.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "persona_id": { "type": "string", "description": "Target specialist Bot ID (single delegation)" },
                        "prompt": { "type": "string", "description": "Clear, self-contained instructions for the specialist Bot" },
                        "timeout_secs": { "type": "integer", "description": "Optional timeout per delegation (10-300s)" },
                        "delegations": {
                            "type": "array",
                            "description": "Optional parallel batch of up to 4 independent delegations",
                            "items": {
                                "type": "object",
                                "properties": {
                                    "persona_id": { "type": "string" },
                                    "prompt": { "type": "string" },
                                    "timeout_secs": { "type": "integer" }
                                },
                                "required": ["persona_id", "prompt"]
                            }
                        }
                    }
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "run_verifier",
                "description": "Run a real deterministic Rust verifier oracle (e.g. cargo_test_oracle, citation_coverage_oracle, user_acceptance_oracle, deflated_sharpe_verifier, pbo_overfitting_verifier, lookahead_bias_checker, quant_evidence_assess, citation) and return a VerificationClaim proof receipt.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "verifier_id": { "type": "string", "description": "Registered oracle verifier_id" },
                        "claim_statement": { "type": "string", "description": "Concrete claim being verified" },
                        "proof": { "type": "object", "description": "Verifier-specific proof payload (e.g. formula, test_filter, assessment_records, returns)" }
                    },
                    "required": ["verifier_id", "claim_statement", "proof"]
                }
            }
        }),
    ]
}

impl DaemonGovernedToolExecutor {
    pub(crate) async fn filter_tools_for_actor(
        &self,
        actor: &str,
        mut tools: Vec<serde_json::Value>,
    ) -> Vec<serde_json::Value> {
        let is_boss = if let Some(persona_id) = actor.strip_prefix("persona:") {
            if let Some(ref store) = self.sqlite_store {
                store
                    .personas()
                    .get_persona(persona_id)
                    .await
                    .ok()
                    .flatten()
                    .map(|p| p.role_tier == PersonaRoleTier::Boss)
                    .unwrap_or(false)
            } else {
                false
            }
        } else {
            false
        };
        if !is_boss {
            tools.retain(|tool| {
                let name = tool
                    .get("function")
                    .and_then(|f| f.get("name"))
                    .and_then(|n| n.as_str())
                    .unwrap_or("");
                !matches!(name, "delegate_to_bot" | "list_team_bots")
            });
        }
        tools
    }

    pub(crate) async fn execute_boss_or_verifier_tool(
        &self,
        ctx: &custos_engine::agent::runtime_port::InvocationContext,
        name: &str,
        params: &serde_json::Value,
    ) -> Result<serde_json::Value, DomainError> {
        match name {
            "list_team_bots" => self.execute_list_team_bots().await,
            "delegate_to_bot" => self.execute_delegate_to_bot(ctx, params).await,
            "run_verifier" => self.execute_run_verifier(ctx, params).await,
            other => Err(DomainError::Validation(format!(
                "Unknown boss/verifier tool: {other}"
            ))),
        }
    }

    async fn execute_delegate_to_bot(
        &self,
        ctx: &custos_engine::agent::runtime_port::InvocationContext,
        params: &serde_json::Value,
    ) -> Result<serde_json::Value, DomainError> {
        // 1. Strictly prohibit recursion (depth == 0 only)
        if ctx.actor.starts_with(SUBAGENT_ACTOR_PREFIX) {
            return Err(DomainError::Unauthorized(
                "Delegation depth limit reached: specialist Bots cannot recursively call delegate_to_bot".into(),
            ));
        }

        let store = self.sqlite_store.as_ref().ok_or_else(|| {
            DomainError::Validation("SqliteTaskStore is not configured on tool executor".into())
        })?;

        // 2. Verify caller is Boss (INV-08 authority gate)
        let caller_persona_id = ctx.actor.strip_prefix("persona:").unwrap_or("");
        let caller_profile = if !caller_persona_id.is_empty() {
            store.personas().get_persona(caller_persona_id).await?
        } else {
            None
        };
        if caller_profile
            .as_ref()
            .map(|p| p.role_tier != PersonaRoleTier::Boss)
            .unwrap_or(true)
        {
            return Err(DomainError::Unauthorized(
                "Only a Boss-tier persona may invoke delegate_to_bot".into(),
            ));
        }

        let workflow = self
            .workflow
            .get()
            .and_then(|w| w.upgrade())
            .ok_or_else(|| {
                DomainError::Validation("WorkflowPort is not attached for Boss delegation".into())
            })?;

        // 3. Parse either single delegation or parallel batch (up to 4)
        let specs: Vec<SingleDelegationSpec> = if let Some(arr) = params.get("delegations") {
            let parsed: Vec<SingleDelegationSpec> = serde_json::from_value(arr.clone())
                .map_err(|e| DomainError::Validation(format!("Invalid delegations array: {e}")))?;
            if parsed.is_empty() {
                return Err(DomainError::Validation(
                    "delegations array must contain at least one item".into(),
                ));
            }
            if parsed.len() > MAX_PARALLEL_DELEGATIONS {
                return Err(DomainError::Validation(format!(
                    "At most {MAX_PARALLEL_DELEGATIONS} parallel delegations are allowed per turn"
                )));
            }
            parsed
        } else {
            let persona_id = params
                .get("persona_id")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
                .ok_or_else(|| {
                    DomainError::Validation("delegate_to_bot requires 'persona_id'".into())
                })?;
            let prompt = params
                .get("prompt")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
                .ok_or_else(|| {
                    DomainError::Validation("delegate_to_bot requires 'prompt'".into())
                })?;
            vec![SingleDelegationSpec {
                persona_id: persona_id.to_string(),
                prompt: prompt.to_string(),
                timeout_secs: params.get("timeout_secs").and_then(|v| v.as_u64()),
            }]
        };

        let parent_meta = store
            .runs()
            .get_run(&ctx.run_id)
            .ok()
            .flatten()
            .map(|r| r.metadata)
            .unwrap_or(serde_json::Value::Null);
        let parent_ws_id = parent_meta
            .get("workspace_id")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        let parent_ws_root = parent_meta
            .get("workspace_root")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        let parent_model = parent_meta
            .get("requested_model")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        let parent_account = parent_meta
            .get("provider_account_id")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        let parent_room_id = parent_meta
            .get("room_id")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        let parent_room_seq = parent_meta.get("room_seq").and_then(|v| v.as_i64());

        let mut join_set = tokio::task::JoinSet::new();
        for (idx, spec) in specs.into_iter().enumerate() {
            let kernel = self.kernel.clone();
            let store_c = store.clone();
            let workflow_c = workflow.clone();
            let bus_c = self.event_bus.clone();
            let p_ws_id = parent_ws_id.clone();
            let p_ws_root = parent_ws_root.clone();
            let p_model = parent_model.clone();
            let p_account = parent_account.clone();
            let p_room_id = parent_room_id.clone();
            join_set.spawn(async move {
                (
                    idx,
                    run_single_delegation(
                        kernel,
                        store_c,
                        workflow_c,
                        bus_c,
                        spec,
                        p_ws_id,
                        p_ws_root,
                        p_model,
                        p_account,
                        p_room_id,
                        parent_room_seq,
                    )
                    .await,
                )
            });
        }
        let mut ordered: Vec<(usize, Result<serde_json::Value, DomainError>)> = Vec::new();
        while let Some(joined) = join_set.join_next().await {
            match joined {
                Ok(pair) => ordered.push(pair),
                Err(e) => ordered.push((
                    usize::MAX,
                    Err(DomainError::Validation(format!(
                        "Delegation task panicked: {e}"
                    ))),
                )),
            }
        }
        ordered.sort_by_key(|(idx, _)| *idx);
        let results: Vec<Result<serde_json::Value, DomainError>> =
            ordered.into_iter().map(|(_, r)| r).collect();

        let mut items = Vec::with_capacity(results.len());
        let mut any_suspended = false;
        for res in results {
            match res {
                Ok(val) => {
                    if val
                        .get("suspended")
                        .and_then(|v| v.as_bool())
                        .unwrap_or(false)
                    {
                        any_suspended = true;
                    }
                    items.push(val);
                }
                Err(err) => items.push(serde_json::json!({
                    "status": "error",
                    "error": err.to_string(),
                })),
            }
        }

        if items.len() == 1 {
            Ok(items.remove(0))
        } else {
            Ok(serde_json::json!({
                "delegations": items,
                "any_suspended": any_suspended,
            }))
        }
    }
}
