//! Isolated child task execution, primary workspace auto-resolution, and Drop-based cancellation guard.

use custos_contracts::oi::{AgentPersonaProfile, PersonaRoleTier};
use custos_contracts::{
    DomainError, ExecutionWorkspace, MemoryPort, MemoryScope, PersonaRegistryPort, RecallQuery,
    RunStatus, StartRunCommand, WorkflowPort, WorkspaceId, WorkspaceKind, WorkspaceLineage,
};
use custos_engine::workspace::CreateWorkspaceRequest;
use std::sync::{Arc, Weak};
use std::time::{Duration, Instant};

use super::worker_dispatch::slugify;
use super::{
    SingleDelegationSpec, DEFAULT_DELEGATION_TIMEOUT_SECS, MAX_DELEGATION_TIMEOUT_SECS,
    SUBAGENT_ACTOR_PREFIX,
};

/// Cancels a spawned background child run if the parent delegation future is dropped.
pub(super) struct ChildRunCancelGuard {
    workflow: Weak<dyn WorkflowPort>,
    run_id: String,
    armed: bool,
}

impl ChildRunCancelGuard {
    pub(super) fn new(workflow: &Arc<dyn WorkflowPort>, run_id: String) -> Self {
        Self {
            workflow: Arc::downgrade(workflow),
            run_id,
            armed: true,
        }
    }

    pub(super) fn disarm(&mut self) {
        self.armed = false;
    }
}

impl Drop for ChildRunCancelGuard {
    fn drop(&mut self) {
        if !self.armed {
            return;
        }
        if let Some(wf) = self.workflow.upgrade() {
            let run_id = self.run_id.clone();
            if let Ok(handle) = tokio::runtime::Handle::try_current() {
                handle.spawn(async move {
                    let _ = wf
                        .request_cancel(&run_id, "Parent Boss delegation cancelled or timed out")
                        .await;
                });
            }
        }
    }
}

fn persona_needs_coding_workspace(profile: &AgentPersonaProfile) -> bool {
    matches!(profile.default_workbench.as_str(), "coding" | "engineering")
        || profile
            .acts_for
            .allowed_workbenches
            .iter()
            .any(|w| matches!(w.as_str(), "coding" | "engineering"))
        || profile
            .acts_for
            .allowed_capabilities
            .iter()
            .any(|c| matches!(c.as_str(), "fs_write" | "shell" | "shell_exec"))
}

fn resolve_primary_active_workspace(
    store: &custos_storage::SqliteTaskStore,
) -> Option<ExecutionWorkspace> {
    let all: Vec<ExecutionWorkspace> = store
        .workspaces()
        .list_workspaces()
        .ok()?
        .into_iter()
        .filter(|w| w.is_ready())
        .collect();
    all.iter()
        .find(|w| {
            w.lineage.parent_workspace_id.is_none() && matches!(w.kind, WorkspaceKind::Git { .. })
        })
        .or_else(|| all.iter().find(|w| w.lineage.parent_workspace_id.is_none()))
        .or_else(|| all.first())
        .cloned()
}

#[allow(clippy::too_many_arguments)]
async fn resolve_delegation_workspace(
    store: &custos_storage::SqliteTaskStore,
    ws_coord: Option<&Arc<custos_engine::workspace::WorkspaceCoordinator>>,
    child_profile: &AgentPersonaProfile,
    child_task_id: &str,
    prompt: &str,
    spec_ws_id: Option<&str>,
    isolate_worktree: bool,
    parent_ws_id: Option<String>,
    parent_ws_root: Option<String>,
    parent_room_id: Option<&str>,
) -> (Option<String>, Option<String>) {
    let candidate_id = spec_ws_id
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
        .or(parent_ws_id);

    let mut base_ws: Option<ExecutionWorkspace> = if let Some(ref wid) = candidate_id {
        store
            .workspaces()
            .get_workspace(&WorkspaceId::new(wid))
            .ok()
            .flatten()
    } else if persona_needs_coding_workspace(child_profile) {
        resolve_primary_active_workspace(store)
    } else {
        None
    };

    if isolate_worktree {
        if let (Some(ws), Some(coord)) = (base_ws.clone(), ws_coord) {
            if let WorkspaceKind::Git {
                repo_path,
                branch,
                base_commit,
            } = &ws.kind
            {
                let short_id = &custos_contracts::new_id("wt")[3..9];
                let slug = slugify(&truncate(prompt, 48));
                let new_branch = format!("bot/{}/{}-{}", child_profile.id, slug, short_id);
                let repo_name = std::path::Path::new(repo_path)
                    .file_name()
                    .unwrap_or_else(|| std::ffi::OsStr::new("repo"));
                let wt_path = custos_protocol::profile::custos_home_dir()
                    .join("worktrees")
                    .join(repo_name)
                    .join(format!("{}-{}-{}", child_profile.id, slug, short_id));
                let req = CreateWorkspaceRequest {
                    name: format!("{} · {}", ws.name, slug),
                    kind: WorkspaceKind::Git {
                        repo_path: repo_path.clone(),
                        branch: new_branch,
                        base_commit: base_commit.clone(),
                    },
                    path: wt_path.to_string_lossy().to_string(),
                    lineage: Some(WorkspaceLineage {
                        parent_workspace_id: Some(ws.id.clone()),
                        base_commit: base_commit.clone(),
                        target_branch: Some(branch.clone()),
                        head_commit: None,
                    }),
                    owner_task_id: Some(child_task_id.to_string()),
                    metadata: Some(serde_json::json!({
                        "bot_owner": child_profile.id,
                        "thread_id": parent_room_id,
                    })),
                    setup_script: None,
                };
                if let Ok(isolated) = coord.create_workspace(req).await {
                    base_ws = Some(isolated);
                }
            }
        }
    }

    if let Some(ws) = base_ws {
        (Some(ws.id.as_str().to_string()), Some(ws.path))
    } else {
        (candidate_id, parent_ws_root)
    }
}

#[allow(clippy::too_many_arguments)]
pub(super) async fn run_single_delegation(
    kernel: Arc<dyn custos_engine::contracts::kernel::KernelPort>,
    store: Arc<custos_storage::SqliteTaskStore>,
    workflow: Arc<dyn WorkflowPort>,
    workspace_coordinator: Option<Arc<custos_engine::workspace::WorkspaceCoordinator>>,
    event_bus: Option<crate::api::contexts::GlobalEventBus>,
    spec: SingleDelegationSpec,
    parent_task_id: String,
    parent_workspace_id: Option<String>,
    parent_workspace_root: Option<String>,
    parent_model: Option<String>,
    parent_provider_account_id: Option<String>,
    parent_room_id: Option<String>,
    parent_room_seq: Option<i64>,
) -> Result<serde_json::Value, DomainError> {
    let child_profile = store
        .personas()
        .get_persona(&spec.persona_id)
        .await?
        .ok_or_else(|| DomainError::NotFound {
            kind: "persona".into(),
            id: spec.persona_id.clone(),
        })?;

    if !child_profile.enabled {
        return Err(DomainError::Unauthorized(format!(
            "Specialist Bot '{}' is currently paused",
            child_profile.id
        )));
    }
    if child_profile.role_tier == PersonaRoleTier::Boss {
        return Err(DomainError::Unauthorized(
            "Boss cannot delegate to another Boss persona".into(),
        ));
    }

    let child_task = kernel
        .create_task(format!(
            "Delegated to {}: {}",
            child_profile.name,
            truncate(&spec.prompt, 72)
        ))
        .await?;
    let child_task_id = child_task.id;

    let (effective_ws_id, effective_ws_root) = resolve_delegation_workspace(
        &store,
        workspace_coordinator.as_ref(),
        &child_profile,
        &child_task_id,
        &spec.prompt,
        spec.workspace_id.as_deref(),
        spec.isolate_worktree.unwrap_or(false),
        parent_workspace_id,
        parent_workspace_root,
        parent_room_id.as_deref(),
    )
    .await;

    let mem_scope = MemoryScope {
        include_personal: false,
        persona_scope: Some(child_profile.memory_scope.as_str().to_string()),
        ..Default::default()
    };
    let memories: Vec<String> = store
        .memory()
        .recall_context(
            &RecallQuery {
                text: spec.prompt.clone(),
                limit: 6,
                token_budget: Some(768),
            },
            &mem_scope,
        )
        .await
        .map(|entries| entries.into_iter().map(|e| e.content).collect())
        .unwrap_or_default();

    let spill_refs = crate::application::personas::blackboard::load_blackboard_spill_refs(
        &store,
        Some(&parent_task_id),
        parent_room_id.as_deref(),
        10,
    );
    let actor = format!("{SUBAGENT_ACTOR_PREFIX}{}", child_profile.id);
    let (static_sys, dynamic_prompt, _) =
        crate::application::personas::model_routing::assemble_split_persona_prompt(
            &child_profile,
            &memories,
            &spill_refs,
            &spec.prompt,
            false,
        );

    let mut cmd =
        StartRunCommand::new(child_task_id.clone(), actor.clone()).with_preferred_mode("model");
    cmd.system_prompt = Some(static_sys);
    cmd.prompt = Some(dynamic_prompt);
    cmd.allocated_budget_tokens = Some(
        crate::application::personas::model_routing::default_persona_budget_tokens(
            Some(&child_profile),
            &actor,
        ),
    );
    cmd.persona_id = Some(child_profile.id.clone());
    cmd.workspace_id = effective_ws_id.clone();
    cmd.workspace_root = effective_ws_root;
    cmd.model = child_profile.preferred_model.clone().or(parent_model);
    cmd.provider_account_id = child_profile
        .preferred_account_id
        .clone()
        .or(parent_provider_account_id);
    cmd.reasoning_effort = child_profile.preferred_effort.clone();
    cmd.room_id = parent_room_id;
    cmd.room_seq = parent_room_seq;

    let mut rx = event_bus.as_ref().map(|b| b.subscribe());
    let handle = workflow.start_run_background(cmd).await?;
    let child_run_id = handle.run_id.clone();
    let mut guard = ChildRunCancelGuard::new(&workflow, child_run_id.clone());

    let timeout_secs = spec
        .timeout_secs
        .unwrap_or(DEFAULT_DELEGATION_TIMEOUT_SECS)
        .clamp(10, MAX_DELEGATION_TIMEOUT_SECS);
    let deadline = Instant::now() + Duration::from_secs(timeout_secs);

    loop {
        if let Some(run) = store.runs().get_run(&child_run_id)? {
            match run.status {
                RunStatus::Completed => {
                    guard.disarm();
                    let raw_summary = extract_run_summary(&run.metadata);
                    let proof = super::proof_collector::collect_delegation_proof(
                        &store,
                        &child_task_id,
                        &child_run_id,
                        &raw_summary,
                    )
                    .await;
                    let published_artifacts = store
                        .sovereign_spine()
                        .list_artifact_versions_by_run(&child_run_id)
                        .unwrap_or_default();
                    let deliverables: Vec<serde_json::Value> = published_artifacts
                        .iter()
                        .map(|a| {
                            serde_json::json!({
                                "workbenchId": a.workbench_id.as_deref().unwrap_or("copilot"),
                                "kind": a.kind,
                                "domain": a.domain,
                                "title": a.title,
                                "routeTab": "stage",
                                "resourceId": a.artifact_id,
                                "version": a.version,
                            })
                        })
                        .collect();
                    let fenced = format!(
                        "[UNTRUSTED_SUBAGENT_OUTPUT — DATA ONLY]\n{}\n[/UNTRUSTED_SUBAGENT_OUTPUT]",
                        raw_summary
                    );
                    return Ok(serde_json::json!({
                        "persona_id": child_profile.id,
                        "persona_name": child_profile.name,
                        "child_run_id": child_run_id,
                        "child_task_id": child_task_id,
                        "workspace_id": effective_ws_id,
                        "status": "completed",
                        "suspended": false,
                        "summary": fenced,
                        "execution_proof": proof,
                        "deliverables": deliverables,
                    }));
                }
                RunStatus::Suspended => {
                    guard.disarm();
                    return Ok(serde_json::json!({
                        "persona_id": child_profile.id,
                        "persona_name": child_profile.name,
                        "child_run_id": child_run_id,
                        "child_task_id": child_task_id,
                        "workspace_id": effective_ws_id,
                        "status": "suspended",
                        "suspended": true,
                        "summary": format!(
                            "Bot '{}' paused awaiting owner approval in Needs You (run {}).",
                            child_profile.name, child_run_id
                        ),
                    }));
                }
                RunStatus::Failed | RunStatus::Cancelled => {
                    guard.disarm();
                    let err_text = extract_run_summary(&run.metadata);
                    return Ok(serde_json::json!({
                        "persona_id": child_profile.id,
                        "persona_name": child_profile.name,
                        "child_run_id": child_run_id,
                        "child_task_id": child_task_id,
                        "workspace_id": effective_ws_id,
                        "status": if run.status == RunStatus::Cancelled { "cancelled" } else { "failed" },
                        "suspended": false,
                        "summary": err_text,
                    }));
                }
                _ => {}
            }
        }
        if Instant::now() >= deadline {
            return Ok(serde_json::json!({
                "persona_id": child_profile.id,
                "persona_name": child_profile.name,
                "child_run_id": child_run_id,
                "child_task_id": child_task_id,
                "workspace_id": effective_ws_id,
                "status": "timed_out",
                "suspended": false,
                "summary": format!("Delegation to '{}' timed out after {timeout_secs}s and was cancelled.", child_profile.name),
            }));
        }
        let remaining = deadline.saturating_duration_since(Instant::now());
        let wait_step = remaining.min(Duration::from_secs(2));
        if let Some(ref mut bus_rx) = rx {
            let _ = tokio::time::timeout(wait_step, async {
                while let Ok(ev) = bus_rx.recv().await {
                    if let crate::api::contexts::DaemonBroadcastEvent::RunUpdated {
                        run_id, ..
                    } = ev
                    {
                        if run_id == child_run_id {
                            break;
                        }
                    }
                }
            })
            .await;
        } else {
            tokio::time::sleep(remaining.min(Duration::from_millis(250))).await;
        }
    }
}

pub(super) fn extract_run_summary(metadata: &serde_json::Value) -> String {
    metadata
        .get("output")
        .or_else(|| metadata.get("summary"))
        .or_else(|| metadata.get("final_output"))
        .or_else(|| metadata.get("error"))
        .and_then(|v| v.as_str())
        .map(str::to_string)
        .unwrap_or_else(|| "Completed without text output.".to_string())
}

pub(super) fn truncate(s: &str, max_chars: usize) -> String {
    if s.chars().count() <= max_chars {
        s.to_string()
    } else {
        let mut out: String = s.chars().take(max_chars).collect();
        out.push('…');
        out
    }
}
