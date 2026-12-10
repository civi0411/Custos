//! Boss-only `spawn_candidate_race` multi-agent CoW worktree race dispatcher.

use chrono::Utc;
use custos_contracts::oi::{PersonaItem, PersonaItemBucket, PersonaItemKind, PersonaRoleTier};
use custos_contracts::{
    DomainError, ExecutionWorkspace, PersonaRegistryPort, RunStatus, StartRunCommand, WorkflowPort,
    WorkspaceId, WorkspaceKind, WorkspaceLineage,
};
use custos_engine::workspace::{CreateWorkspaceRequest, WorkspaceCoordinator};
use custos_integrations::host::workspace::git_ops;
use serde::Deserialize;
use std::collections::HashSet;
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};

use super::child_runner::{extract_run_summary, truncate};
use super::worker_dispatch::slugify;
use super::{MAX_DELEGATION_TIMEOUT_SECS, SUBAGENT_ACTOR_PREFIX};
use crate::api::contexts::{DaemonBroadcastEvent, GlobalEventBus};
use crate::application::personas::blackboard::{
    load_blackboard_spill_refs, publish_blackboard_artifact_record, upsert_persona_item_compat,
    PublishBlackboardInput,
};
use crate::application::personas::model_routing::assemble_split_persona_prompt;
use crate::tool_executor::DaemonGovernedToolExecutor;

#[derive(Debug, Clone, Deserialize)]
struct RaceCandidateSpec {
    label: String,
    approach: String,
    #[serde(default)]
    persona_id: Option<String>,
}

async fn resolve_git_repo_info(
    ws: &ExecutionWorkspace,
) -> Option<(String, String, Option<String>)> {
    match &ws.kind {
        WorkspaceKind::Git {
            repo_path,
            branch,
            base_commit,
        } => {
            let b = git_ops::current_branch(Path::new(repo_path))
                .await
                .ok()
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| branch.clone());
            let c = git_ops::rev_parse(Path::new(repo_path), "HEAD")
                .await
                .or_else(|| base_commit.clone());
            Some((repo_path.clone(), b, c))
        }
        WorkspaceKind::Folder { path } => {
            let b = git_ops::current_branch(Path::new(path))
                .await
                .ok()
                .filter(|s| !s.is_empty())?;
            Some((
                path.clone(),
                b,
                git_ops::rev_parse(Path::new(path), "HEAD").await,
            ))
        }
        WorkspaceKind::RemoteSsh { .. } => None,
    }
}

async fn resolve_race_parent_workspace(
    store: &custos_storage::SqliteTaskStore,
    coord: &WorkspaceCoordinator,
    explicit_ws_id: Option<&str>,
    parent_ws_id: Option<&str>,
) -> Result<(ExecutionWorkspace, String, String, Option<String>), DomainError> {
    if let Some(wid) = explicit_ws_id.map(str::trim).filter(|s| !s.is_empty()) {
        let ws = coord
            .get_workspace(&WorkspaceId::new(wid))
            .await?
            .ok_or_else(|| DomainError::NotFound {
                kind: "workspace".into(),
                id: wid.into(),
            })?;
        let (r, b, c) = resolve_git_repo_info(&ws).await.ok_or_else(|| {
            DomainError::Validation(format!("Workspace '{}' is not a Git repository", ws.name))
        })?;
        return Ok((ws, r, b, c));
    }
    if let Some(pwid) = parent_ws_id.map(str::trim).filter(|s| !s.is_empty()) {
        if let Ok(Some(ws)) = coord.get_workspace(&WorkspaceId::new(pwid)).await {
            if ws.is_ready() {
                if let Some((r, b, c)) = resolve_git_repo_info(&ws).await {
                    return Ok((ws, r, b, c));
                }
            }
        }
    }
    let all: Vec<ExecutionWorkspace> = store
        .workspaces()
        .list_workspaces()?
        .into_iter()
        .filter(|w| w.is_ready())
        .collect();
    for primary_only in [true, false] {
        for ws in &all {
            if primary_only && ws.lineage.parent_workspace_id.is_some() {
                continue;
            }
            if let Some((r, b, c)) = resolve_git_repo_info(ws).await {
                return Ok((ws.clone(), r, b, c));
            }
        }
    }
    Err(DomainError::Validation(
        "No active Git workspace available for spawn_candidate_race".into(),
    ))
}

async fn settle_race_item(
    store: &custos_storage::SqliteTaskStore,
    bus: Option<&GlobalEventBus>,
    mut item: PersonaItem,
    bucket: PersonaItemBucket,
    worker_status: &str,
    summary: String,
) {
    let now = Utc::now().to_rfc3339();
    let (bucket_str, resolved) = match bucket {
        PersonaItemBucket::NeedsYou => ("needs_you", false),
        PersonaItemBucket::Working => ("working", false),
        PersonaItemBucket::UpNext => ("up_next", false),
        PersonaItemBucket::Handled => ("handled", true),
    };
    item.bucket = bucket;
    item.summary = summary;
    item.updated_at = now.clone();
    item.resolved_at = resolved.then_some(now);
    if let Some(obj) = item.payload_json.as_object_mut() {
        obj.insert("worker_status".into(), serde_json::json!(worker_status));
    }
    let _ = upsert_persona_item_compat(store, &item).await;
    if let Some(b) = bus {
        let _ = b.send(DaemonBroadcastEvent::PersonaItemUpdated {
            persona_id: item.persona_id,
            item_id: item.id,
            bucket: bucket_str.into(),
        });
    }
}

fn spawn_race_candidate_watcher(
    store: Arc<custos_storage::SqliteTaskStore>,
    workflow: Arc<dyn WorkflowPort>,
    event_bus: Option<GlobalEventBus>,
    work_item: PersonaItem,
    run_id: String,
) {
    tokio::spawn(async move {
        let mut rx = event_bus.as_ref().map(|b| b.subscribe());
        let deadline = Instant::now() + Duration::from_secs(MAX_DELEGATION_TIMEOUT_SECS);
        loop {
            if let Ok(Some(run)) = store.runs().get_run(&run_id) {
                match run.status {
                    RunStatus::Completed => {
                        let s = truncate(&extract_run_summary(&run.metadata), 240);
                        settle_race_item(
                            &store,
                            event_bus.as_ref(),
                            work_item,
                            PersonaItemBucket::Handled,
                            "completed",
                            s,
                        )
                        .await;
                        return;
                    }
                    RunStatus::Suspended => {
                        let s = "Candidate paused awaiting owner approval in Needs You.".into();
                        settle_race_item(
                            &store,
                            event_bus.as_ref(),
                            work_item,
                            PersonaItemBucket::NeedsYou,
                            "suspended",
                            s,
                        )
                        .await;
                        return;
                    }
                    RunStatus::Failed | RunStatus::Cancelled => {
                        let s = format!(
                            "Failed: {}",
                            truncate(&extract_run_summary(&run.metadata), 200)
                        );
                        settle_race_item(
                            &store,
                            event_bus.as_ref(),
                            work_item,
                            PersonaItemBucket::Handled,
                            "failed",
                            s,
                        )
                        .await;
                        return;
                    }
                    _ => {}
                }
            }
            let remaining = deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                let _ = workflow
                    .request_cancel(&run_id, "Candidate race worker timed out")
                    .await;
                settle_race_item(
                    &store,
                    event_bus.as_ref(),
                    work_item,
                    PersonaItemBucket::Handled,
                    "timed_out",
                    "Candidate race run timed out.".into(),
                )
                .await;
                return;
            }
            let step = remaining.min(Duration::from_millis(250));
            if let Some(ref mut bus_rx) = rx {
                let _ = tokio::time::timeout(step, bus_rx.recv()).await;
            } else {
                tokio::time::sleep(step).await;
            }
        }
    });
}

impl DaemonGovernedToolExecutor {
    pub(crate) async fn authorize_boss_race_if_needed(
        &self,
        actor: &str,
        action_name: &str,
    ) -> Result<(), DomainError> {
        if action_name != "spawn_candidate_race" {
            return Ok(());
        }
        if actor.starts_with(SUBAGENT_ACTOR_PREFIX) || actor.starts_with("look_around:") {
            return Err(DomainError::Unauthorized(
                "spawn_candidate_race is restricted to top-level Boss actors".into(),
            ));
        }
        let Some(ref store) = self.sqlite_store else {
            return Err(DomainError::Unauthorized(
                "Only a Boss-tier persona may invoke spawn_candidate_race".into(),
            ));
        };
        let pid = actor.strip_prefix("persona:").unwrap_or("");
        if pid.is_empty()
            || !store
                .personas()
                .get_persona(pid)
                .await?
                .is_some_and(|p| p.role_tier == PersonaRoleTier::Boss)
        {
            return Err(DomainError::Unauthorized(
                "Only a Boss-tier persona may invoke spawn_candidate_race".into(),
            ));
        }
        Ok(())
    }

    pub(crate) async fn execute_spawn_candidate_race(
        &self,
        ctx: &custos_engine::agent::runtime_port::InvocationContext,
        params: &serde_json::Value,
    ) -> Result<serde_json::Value, DomainError> {
        self.authorize_boss_race_if_needed(&ctx.actor, "spawn_candidate_race")
            .await?;
        let store = self
            .sqlite_store
            .as_ref()
            .ok_or_else(|| DomainError::Validation("SqliteTaskStore is not configured".into()))?;
        let caller_id = ctx.actor.strip_prefix("persona:").unwrap_or("");
        let caller_profile = store
            .personas()
            .get_persona(caller_id)
            .await?
            .ok_or_else(|| {
                DomainError::Unauthorized(
                    "Only a Boss-tier persona may invoke spawn_candidate_race".into(),
                )
            })?;

        let goal = params
            .get("goal")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| {
                DomainError::Validation("spawn_candidate_race requires a non-empty 'goal'".into())
            })?;
        let raw_cands = params.get("candidates").ok_or_else(|| {
            DomainError::Validation("spawn_candidate_race requires 'candidates' array".into())
        })?;
        let specs: Vec<RaceCandidateSpec> = serde_json::from_value(raw_cands.clone())
            .map_err(|e| DomainError::Validation(format!("Invalid candidates array: {e}")))?;
        if !(2..=4).contains(&specs.len()) {
            return Err(DomainError::Validation(
                "spawn_candidate_race requires between 2 and 4 candidates".into(),
            ));
        }
        if specs
            .iter()
            .any(|s| s.label.trim().is_empty() || s.approach.trim().is_empty())
        {
            return Err(DomainError::Validation(
                "Each race candidate requires non-empty 'label' and 'approach'".into(),
            ));
        }

        let coord = self.workspace_coordinator.as_ref().ok_or_else(|| {
            DomainError::Validation("WorkspaceCoordinator is not configured".into())
        })?;
        let workflow = self
            .workflow
            .get()
            .and_then(|w| w.upgrade())
            .ok_or_else(|| DomainError::Validation("WorkflowPort is not attached".into()))?;

        let parent_meta = store
            .runs()
            .get_run(&ctx.run_id)
            .ok()
            .flatten()
            .map(|r| r.metadata)
            .unwrap_or(serde_json::Value::Null);
        let parent_ws_id = parent_meta.get("workspace_id").and_then(|v| v.as_str());
        let parent_room_id = parent_meta
            .get("room_id")
            .and_then(|v| v.as_str())
            .map(String::from);
        let parent_model = parent_meta
            .get("requested_model")
            .and_then(|v| v.as_str())
            .map(String::from);
        let parent_account = parent_meta
            .get("provider_account_id")
            .and_then(|v| v.as_str())
            .map(String::from);

        let (base_ws, repo_path, target_branch, base_commit) = resolve_race_parent_workspace(
            store,
            coord,
            params.get("workspace_id").and_then(|v| v.as_str()),
            parent_ws_id,
        )
        .await?;

        let race_group_id = custos_contracts::new_id("race");
        let short_race: String = race_group_id
            .split(['_', '-'])
            .next_back()
            .unwrap_or(&race_group_id)
            .chars()
            .filter(|c| c.is_ascii_alphanumeric())
            .take(8)
            .collect();
        let effective_thread_id = parent_room_id
            .clone()
            .unwrap_or_else(|| format!("dm:{}", caller_profile.id));
        let spill_refs =
            load_blackboard_spill_refs(store, Some(&ctx.task_id), parent_room_id.as_deref(), 10);
        let repo_name = Path::new(&repo_path)
            .file_name()
            .unwrap_or_else(|| std::ffi::OsStr::new("repo"));

        let mut used_slugs = HashSet::new();
        let mut launched = Vec::with_capacity(specs.len());
        let mut bb_lines = vec![
            format!("Goal: {goal}"),
            format!("Target branch: `{target_branch}`"),
            String::new(),
        ];

        for (idx, spec) in specs.into_iter().enumerate() {
            let (label, approach) = (
                spec.label.trim().to_string(),
                spec.approach.trim().to_string(),
            );
            let runner = if let Some(pid) = spec
                .persona_id
                .as_deref()
                .map(|s| s.trim().trim_start_matches('@'))
                .filter(|s| !s.is_empty())
            {
                let p = store.personas().get_persona(pid).await?.ok_or_else(|| {
                    DomainError::NotFound {
                        kind: "persona".into(),
                        id: pid.into(),
                    }
                })?;
                if !p.enabled {
                    return Err(DomainError::Unauthorized(format!(
                        "Specialist Bot '{}' is currently paused",
                        p.id
                    )));
                }
                p
            } else {
                caller_profile.clone()
            };

            let mut slug_label = slugify(&label);
            if !used_slugs.insert(slug_label.clone()) {
                slug_label = format!("{slug_label}-{}", idx + 1);
                used_slugs.insert(slug_label.clone());
            }
            let branch_name = format!("race/{short_race}/{slug_label}");
            let child_task = self
                .kernel
                .create_task(format!("[Race: {label}] {goal}"))
                .await?;
            let wt_path = custos_protocol::profile::custos_home_dir()
                .join("worktrees")
                .join(repo_name)
                .join(format!("race-{short_race}-{slug_label}"));
            let child_ws = coord.create_workspace(CreateWorkspaceRequest {
                name: format!("{} · {label}", base_ws.name),
                kind: WorkspaceKind::Git { repo_path: repo_path.clone(), branch: branch_name.clone(), base_commit: base_commit.clone() },
                path: wt_path.to_string_lossy().into_owned(),
                lineage: Some(WorkspaceLineage { parent_workspace_id: Some(base_ws.id.clone()), base_commit: base_commit.clone(), target_branch: Some(target_branch.clone()), head_commit: None }),
                owner_task_id: Some(child_task.id.clone()),
                metadata: Some(serde_json::json!({ "ephemeral": false, "race_group_id": race_group_id, "candidate_label": label, "bot_owner": runner.id, "thread_id": effective_thread_id })),
                setup_script: None,
            }).await?;

            let actor = format!("{SUBAGENT_ACTOR_PREFIX}{}", runner.id);
            let race_prompt = format!("[CANDIDATE_RACE_ASSIGNMENT]\nRace Group: {race_group_id}\nCandidate: {label}\nShared Goal: {goal}\nAssigned Approach: {approach}\nWorktree: {} (branch {branch_name})", child_ws.path);
            let mem_scope = custos_contracts::context::memory::MemoryScope {
                include_personal: false,
                persona_scope: Some(runner.memory_scope.as_str().to_string()),
                ..Default::default()
            };
            let memories: Vec<String> =
                custos_contracts::contracts::memory::MemoryPort::recall_context(
                    store.memory(),
                    &custos_contracts::context::memory::RecallQuery {
                        text: goal.to_string(),
                        limit: 6,
                        token_budget: Some(768),
                    },
                    &mem_scope,
                )
                .await
                .map(|entries| entries.into_iter().map(|e| e.content).collect())
                .unwrap_or_default();
            let (static_sys, dynamic_prompt, _) =
                assemble_split_persona_prompt(&runner, &memories, &spill_refs, &race_prompt, false);
            let mut cmd = StartRunCommand::new(child_task.id.clone(), actor)
                .with_preferred_mode("model")
                .with_workspace_id(child_ws.id.as_str().to_string())
                .with_workspace_root(child_ws.path.clone());
            cmd.system_prompt = Some(static_sys);
            cmd.prompt = Some(dynamic_prompt);
            cmd.allocated_budget_tokens = Some(64_000);
            cmd.persona_id = Some(runner.id.clone());
            cmd.model = runner
                .preferred_model
                .clone()
                .or_else(|| parent_model.clone());
            cmd.provider_account_id = runner
                .preferred_account_id
                .clone()
                .or_else(|| parent_account.clone());
            cmd.reasoning_effort = runner.preferred_effort.clone();
            cmd.room_id = parent_room_id.clone();

            let handle = workflow.start_run_background(cmd).await?;
            let now = Utc::now().to_rfc3339();
            let item = PersonaItem {
                id: custos_contracts::new_id("pitem"),
                persona_id: caller_profile.id.clone(),
                bucket: PersonaItemBucket::Working,
                kind: PersonaItemKind::Deliverable,
                title: format!("[Race: {label}] {}", truncate(goal, 48)),
                summary: format!("Racing '{label}' on branch '{branch_name}'"),
                ask_questions: Vec::new(),
                source_ref: None,
                task_id: Some(child_task.id.clone()),
                run_id: Some(handle.run_id.clone()),
                priority: 65,
                payload_json: serde_json::json!({
                    "workspace_id": child_ws.id.as_str(), "workspace_name": child_ws.name, "workspace_path": child_ws.path,
                    "branch": branch_name, "target_branch": target_branch, "race_group_id": race_group_id, "candidate_label": label,
                    "assigned_persona_id": runner.id, "thread_id": effective_thread_id, "room_id": parent_room_id, "isolated_worktree": true, "worker_status": "running",
                }),
                created_at: now.clone(),
                updated_at: now,
                resolved_at: None,
            };
            upsert_persona_item_compat(store, &item).await?;
            if let Some(ref bus) = self.event_bus {
                let _ = bus.send(DaemonBroadcastEvent::PersonaItemUpdated {
                    persona_id: item.persona_id.clone(),
                    item_id: item.id.clone(),
                    bucket: "working".into(),
                });
            }
            bb_lines.push(format!(
                "- **{label}** (`@{}` · `{branch_name}` · `{}`): {approach}",
                runner.id,
                child_ws.id.as_str()
            ));
            launched.push(serde_json::json!({
                "label": label, "approach": approach, "persona_id": runner.id, "task_id": child_task.id, "run_id": handle.run_id,
                "item_id": item.id, "workspace_id": child_ws.id.as_str(), "workspace_name": child_ws.name, "branch": branch_name, "target_branch": target_branch, "status": "running",
            }));
            spawn_race_candidate_watcher(
                store.clone(),
                workflow.clone(),
                self.event_bus.clone(),
                item,
                handle.run_id,
            );
        }

        let bb = publish_blackboard_artifact_record(
            store,
            self.event_bus.as_ref(),
            PublishBlackboardInput {
                artifact_id: None,
                kind: "plan_spec".into(),
                title: format!("Candidate Race: {}", truncate(goal, 64)),
                summary: format!(
                    "Racing {} candidates on '{}' ({race_group_id})",
                    launched.len(),
                    base_ws.name
                ),
                content: bb_lines.join("\n"),
                task_id: Some(ctx.task_id.clone()),
                room_id: parent_room_id,
                author_persona_id: Some(caller_profile.id),
                workspace_id: Some(base_ws.id.as_str().to_string()),
            },
        )?;

        Ok(serde_json::json!({
            "status": "racing", "race_group_id": race_group_id, "goal": goal, "base_workspace_id": base_ws.id.as_str(),
            "target_branch": target_branch, "blackboard_artifact_id": bb.get("id"), "candidates": launched,
        }))
    }
}
