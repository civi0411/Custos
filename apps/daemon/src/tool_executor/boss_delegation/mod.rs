//! Boss-only delegation (`delegate_to_bot`), team discovery (`list_team_bots`),
//! and deterministic proof verification (`run_verifier`).
//!
//! Enforces CaMeL-style control/data separation (INV-04), Delegation Diminishment
//! (INV-08), deadlock-free child task execution via `Weak<dyn WorkflowPort>`, and
//! `Drop`-based cancellation guards so parent cancellation never leaks child claims.

mod child_runner;
mod race_dispatch;
mod verifier;
mod worker_dispatch;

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
    pub workspace_id: Option<String>,
    #[serde(default)]
    pub isolate_worktree: Option<bool>,
    #[serde(default)]
    pub timeout_secs: Option<u64>,
}

pub(crate) fn boss_delegation_tool_declarations() -> Vec<serde_json::Value> {
    vec![
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "propose_specialist_bot",
                "description": "Boss-only: propose creating a new Specialist Bot for recurring domain work. Nothing is created until the owner clicks Create.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "id": { "type": "string", "description": "Slug ID (e.g. 'security-auditor')" },
                        "name": { "type": "string" },
                        "role": { "type": "string" },
                        "workbench": { "type": "string", "enum": ["coding", "research", "quant", "assistant"] },
                        "description": { "type": "string" }
                    },
                    "required": ["id", "name", "role", "workbench", "description"]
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
                        "workspace_id": { "type": "string", "description": "Optional target workspace ID (auto-resolved to primary active workspace for coding Bots when omitted)" },
                        "isolate_worktree": { "type": "boolean", "description": "Optional: provision an isolated Git worktree branch for this specialist" },
                        "timeout_secs": { "type": "integer", "description": "Optional timeout per delegation (10-300s)" },
                        "delegations": {
                            "type": "array",
                            "description": "Optional parallel batch of up to 4 independent delegations",
                            "items": {
                                "type": "object",
                                "properties": {
                                    "persona_id": { "type": "string" },
                                    "prompt": { "type": "string" },
                                    "workspace_id": { "type": "string" },
                                    "isolate_worktree": { "type": "boolean" },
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
                "name": "spawn_candidate_race",
                "description": "Boss-only: race 2 to 4 candidate approaches/specialists in parallel isolated Copy-on-Write Git worktrees for a shared goal, pin a plan_spec summary to the Shared Blackboard, and surface all branches in the Parallel Worktree Comparison Matrix.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "goal": { "type": "string", "description": "Shared objective all candidates race to solve" },
                        "candidates": {
                            "type": "array",
                            "description": "2 to 4 distinct candidate strategies or specialists to race in isolated CoW worktrees",
                            "minItems": 2,
                            "maxItems": 4,
                            "items": {
                                "type": "object",
                                "properties": {
                                    "label": { "type": "string", "description": "Short candidate label" },
                                    "approach": { "type": "string", "description": "Distinct strategy for this candidate" },
                                    "persona_id": { "type": "string", "description": "Optional specialist Bot ID" }
                                },
                                "required": ["label", "approach"]
                            }
                        },
                        "workspace_id": { "type": "string", "description": "Optional target Git workspace ID (auto-resolves primary active Git workspace if omitted)" }
                    },
                    "required": ["goal", "candidates"]
                }
            }
        }),
    ]
}

pub(crate) fn boss_and_read_tool_schemas() -> Vec<serde_json::Value> {
    let mut tools = vec![
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "read_file",
                "description": "Read a file inside the active workspace (read-only). Pass optional 1-based start_line and end_line to inspect targeted slices of large files.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "path": { "type": "string", "description": "Workspace-relative file path" },
                        "start_line": { "type": "integer", "description": "Optional 1-based inclusive start line" },
                        "end_line": { "type": "integer", "description": "Optional 1-based inclusive end line" }
                    },
                    "required": ["path"]
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "grep_search",
                "description": "Search files or directories inside the active workspace for a literal text or regex pattern with line numbers (read-only).",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "pattern": { "type": "string", "description": "Literal string or regex pattern to search for" },
                        "path": { "type": "string", "description": "Workspace-relative file or directory path (default '.')" },
                        "is_regex": { "type": "boolean", "description": "Interpret pattern as regular expression (default false)" },
                        "max_matches": { "type": "integer", "description": "Maximum matches to return (1-250, default 80)" }
                    },
                    "required": ["pattern"]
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
                "name": "list_workspaces",
                "description": "List all registered Custos Projects, Git Worktrees, Research Studies, and Quant Strategies with their IDs, paths, and branches. Always call this before spawning a worker when the target project is not yet known.",
                "parameters": { "type": "object", "properties": {} }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "spawn_worker",
                "description": "Dispatch an isolated Worker Agent into a specific Custos workspace_id (from list_workspaces) to perform repo investigation, code edits, tests, or analysis. Set isolate_worktree=true for Git code changes so concurrent tasks stay isolated on separate branches. Automatically tracks a Working deliverable item.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "workspace_id": { "type": "string", "description": "Target workspace ID from list_workspaces" },
                        "title": { "type": "string", "description": "Short human-readable deliverable title (e.g. 'Fix SSE suspend loop')" },
                        "prompt": { "type": "string", "description": "Self-contained instructions for the worker agent" },
                        "done_means": { "type": "string", "description": "Optional concrete acceptance criterion" },
                        "isolate_worktree": { "type": "boolean", "description": "When true on a Git repo, provisions an isolated child worktree branch (bot/<bot>/<slug>)" },
                        "timeout_secs": { "type": "integer", "description": "Optional timeout (10-300s)" }
                    },
                    "required": ["workspace_id", "prompt"]
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "manage_work_item",
                "description": "Track or update a deliverable Work Item (status: working | needs_you | up_next | done). Keep work state in Items, not in MEMORY.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "action": { "type": "string", "enum": ["add", "update", "done", "ask_owner"] },
                        "item_id": { "type": "string", "description": "Existing item ID when updating or closing" },
                        "title": { "type": "string" },
                        "summary": { "type": "string" },
                        "done_means": { "type": "string" },
                        "status": { "type": "string", "enum": ["working", "needs_you", "up_next", "handled"] },
                        "workspace_id": { "type": "string" },
                        "question": { "type": "string", "description": "Optional 1-line decision question for the owner (sets Needs You)" },
                        "options": { "type": "array", "items": { "type": "string" }, "description": "Quick-reply choices for the owner" }
                    },
                    "required": ["action"]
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
    ];
    tools.extend(boss_delegation_tool_declarations());
    tools
}

impl DaemonGovernedToolExecutor {
    pub(crate) async fn filter_tools_for_actor(
        &self,
        actor: &str,
        mut tools: Vec<serde_json::Value>,
    ) -> Vec<serde_json::Value> {
        if actor.starts_with("look_around:") {
            tools.retain(|tool| {
                let name = tool
                    .get("function")
                    .and_then(|f| f.get("name"))
                    .and_then(|n| n.as_str())
                    .unwrap_or("");
                if name.contains("__") {
                    return !crate::tool_executor::mcp_tool_search::is_mcp_mutation_tool(name);
                }
                matches!(
                    name,
                    "read_file"
                        | "list_dir"
                        | "grep_search"
                        | "list_workspaces"
                        | "list_notes"
                        | "recall_memory"
                        | "mcp_search_tools"
                        | "mcp_call_tool"
                        | "quant_bars_read"
                        | "quant_positions_read"
                )
            });
            return tools;
        }
        let persona_profile = if let Some(persona_id) = actor
            .strip_prefix("persona:")
            .or_else(|| actor.strip_prefix("persona_sub:"))
        {
            if let Some(ref store) = self.sqlite_store {
                store.personas().get_persona(persona_id).await.ok().flatten()
            } else {
                None
            }
        } else {
            None
        };
        let is_boss = persona_profile
            .as_ref()
            .is_some_and(|p| p.role_tier == PersonaRoleTier::Boss);
        if !is_boss {
            tools.retain(|tool| {
                let name = tool
                    .get("function")
                    .and_then(|f| f.get("name"))
                    .and_then(|n| n.as_str())
                    .unwrap_or("");
                !matches!(
                    name,
                    "delegate_to_bot"
                        | "list_team_bots"
                        | "propose_specialist_bot"
                        | "spawn_candidate_race"
                )
            });
        }
        if actor.starts_with(SUBAGENT_ACTOR_PREFIX) {
            tools.retain(|tool| {
                let name = tool
                    .get("function")
                    .and_then(|f| f.get("name"))
                    .and_then(|n| n.as_str())
                    .unwrap_or("");
                !matches!(
                    name,
                    "spawn_worker" | "spawn_candidate_race" | "delegate_to_bot"
                )
            });
        }
        if let Some(ref profile) = persona_profile {
            if profile.role_tier != PersonaRoleTier::Boss {
                let wbs: Vec<&str> = profile
                    .acts_for
                    .allowed_workbenches
                    .iter()
                    .map(|w| w.as_str())
                    .collect();
                let allow_coding = wbs.contains(&"coding");
                let allow_research = wbs.contains(&"research");
                let allow_quant = wbs.contains(&"quant");
                let allow_assistant = wbs.contains(&"assistant") || wbs.contains(&"copilot");
                tools.retain(|tool| {
                    let name = tool
                        .get("function")
                        .and_then(|f| f.get("name"))
                        .and_then(|n| n.as_str())
                        .unwrap_or("");
                    if matches!(name, "bash" | "edit_file" | "write_file" | "patch_preview") {
                        return allow_coding;
                    }
                    if name.starts_with("quant_") {
                        return allow_quant;
                    }
                    if name.starts_with("research_") {
                        return allow_research;
                    }
                    if matches!(name, "save_note" | "list_notes" | "save_draft" | "queue_outbox") {
                        return allow_assistant;
                    }
                    true
                });
            }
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
            "list_workspaces" => self.execute_list_workspaces().await,
            "spawn_worker" => self.execute_spawn_worker(ctx, params).await,
            "spawn_candidate_race" => self.execute_spawn_candidate_race(ctx, params).await,
            "manage_work_item" => self.execute_manage_work_item(ctx, params).await,
            "propose_specialist_bot" => self.execute_propose_specialist_bot(ctx, params).await,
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

        // 3. Parse either non-empty parallel batch (up to 4) or single delegation, stripping optional leading '@'
        let default_ws_id = params
            .get("workspace_id")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from);
        let default_isolate = params.get("isolate_worktree").and_then(|v| v.as_bool());
        let mut specs: Vec<SingleDelegationSpec> = if let Some(arr) = params
            .get("delegations")
            .filter(|v| v.as_array().is_some_and(|a| !a.is_empty()))
        {
            let parsed: Vec<SingleDelegationSpec> = serde_json::from_value(arr.clone())
                .map_err(|e| DomainError::Validation(format!("Invalid delegations array: {e}")))?;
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
                .filter(|s| !s.trim().trim_start_matches('@').is_empty())
                .ok_or_else(|| {
                    DomainError::Validation("delegate_to_bot requires 'persona_id' or non-empty 'delegations'".into())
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
                workspace_id: default_ws_id.clone(),
                isolate_worktree: default_isolate,
                timeout_secs: params.get("timeout_secs").and_then(|v| v.as_u64()),
            }]
        };
        for spec in &mut specs {
            spec.persona_id = spec.persona_id.trim().trim_start_matches('@').to_string();
            if spec.workspace_id.as_deref().map(str::trim).unwrap_or("").is_empty() {
                spec.workspace_id = default_ws_id.clone();
            }
            if spec.isolate_worktree.is_none() {
                spec.isolate_worktree = default_isolate;
            }
        }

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
            let ws_coord_c = self.workspace_coordinator.clone();
            let bus_c = self.event_bus.clone();
            let p_task_id = ctx.task_id.clone();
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
                        ws_coord_c,
                        bus_c,
                        spec,
                        p_task_id,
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
