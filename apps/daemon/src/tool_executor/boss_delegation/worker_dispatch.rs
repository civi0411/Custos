//! Universal workspace discovery (`list_workspaces`), isolated worker dispatch (`spawn_worker`),
//! deliverable tracking (`manage_work_item`), and Boss bot-proposal cards (`propose_specialist_bot`).

use chrono::Utc;
use custos_contracts::oi::{
    PersonaAskOption, PersonaAskQuestion, PersonaItem, PersonaItemBucket, PersonaItemKind,
    PersonaRoleTier,
};
use custos_contracts::{
    DomainError, PersonaRegistryPort, PersonaTriagePort, RunStatus, StartRunCommand, WorkspaceId,
    WorkspaceKind, WorkspaceLineage,
};
use custos_engine::workspace::CreateWorkspaceRequest;
use std::time::{Duration, Instant};

use super::child_runner::{extract_run_summary, truncate, ChildRunCancelGuard};
use super::{DEFAULT_DELEGATION_TIMEOUT_SECS, MAX_DELEGATION_TIMEOUT_SECS, SUBAGENT_ACTOR_PREFIX};
use crate::api::contexts::DaemonBroadcastEvent;
use crate::tool_executor::DaemonGovernedToolExecutor;

pub(super) fn slugify(raw: &str) -> String {
    let mut out = String::new();
    let mut prev_dash = false;
    for ch in raw.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            prev_dash = false;
        } else if !prev_dash && !out.is_empty() {
            out.push('-');
            prev_dash = true;
        }
        if out.len() >= 28 {
            break;
        }
    }
    let trimmed = out.trim_matches('-');
    if trimmed.is_empty() {
        "task".to_string()
    } else {
        trimmed.to_string()
    }
}

impl DaemonGovernedToolExecutor {
    pub(crate) async fn execute_list_workspaces(
        &self,
    ) -> Result<serde_json::Value, DomainError> {
        let Some(ref coord) = self.workspace_coordinator else {
            return Ok(serde_json::json!({ "workspaces": [] }));
        };
        let all = coord.list_workspaces().await?;
        let items: Vec<serde_json::Value> = all
            .into_iter()
            .filter(|w| w.is_ready())
            .map(|w| {
                let (kind_str, branch) = match &w.kind {
                    WorkspaceKind::Git { branch, .. } => ("git", Some(branch.clone())),
                    WorkspaceKind::Folder { .. } => ("folder", None),
                    WorkspaceKind::RemoteSsh { .. } => ("remote_ssh", None),
                };
                serde_json::json!({
                    "id": w.id.as_str(),
                    "name": w.name,
                    "kind": kind_str,
                    "path": w.path,
                    "branch": branch,
                    "parent_workspace_id": w.lineage.parent_workspace_id.as_ref().map(|p| p.as_str()),
                })
            })
            .collect();
        Ok(serde_json::json!({
            "count": items.len(),
            "workspaces": items,
        }))
    }

    pub(crate) async fn execute_spawn_worker(
        &self,
        ctx: &custos_engine::agent::runtime_port::InvocationContext,
        params: &serde_json::Value,
    ) -> Result<serde_json::Value, DomainError> {
        if ctx.actor.starts_with(SUBAGENT_ACTOR_PREFIX) {
            return Err(DomainError::Unauthorized(
                "Workers cannot recursively spawn child workers".into(),
            ));
        }
        let store = self.sqlite_store.as_ref().ok_or_else(|| {
            DomainError::Validation("SqliteTaskStore is not configured on tool executor".into())
        })?;
        let coord = self.workspace_coordinator.as_ref().ok_or_else(|| {
            DomainError::Validation("WorkspaceCoordinator is not configured".into())
        })?;
        let workflow = self
            .workflow
            .get()
            .and_then(|w| w.upgrade())
            .ok_or_else(|| {
                DomainError::Validation("WorkflowPort is not attached for worker dispatch".into())
            })?;

        let caller_persona_id = ctx
            .actor
            .strip_prefix("persona:")
            .unwrap_or("boss")
            .to_string();
        let profile = store
            .personas()
            .get_persona(&caller_persona_id)
            .await?
            .ok_or_else(|| DomainError::NotFound {
                kind: "persona".into(),
                id: caller_persona_id.clone(),
            })?;

        let workspace_id_str = params
            .get("workspace_id")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| {
                DomainError::Validation("spawn_worker requires 'workspace_id' (call list_workspaces first)".into())
            })?;
        let prompt = params
            .get("prompt")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| DomainError::Validation("spawn_worker requires 'prompt'".into()))?;
        let title = params
            .get("title")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from)
            .unwrap_or_else(|| truncate(prompt, 64));
        let done_means = params
            .get("done_means")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .unwrap_or("")
            .to_string();
        let isolate_worktree = params
            .get("isolate_worktree")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);

        let base_ws = coord
            .get_workspace(&WorkspaceId::new(workspace_id_str))
            .await?
            .ok_or_else(|| DomainError::NotFound {
                kind: "workspace".into(),
                id: workspace_id_str.to_string(),
            })?;

        let parent_meta = store
            .runs()
            .get_run(&ctx.run_id)
            .ok()
            .flatten()
            .map(|r| r.metadata)
            .unwrap_or(serde_json::Value::Null);
        let parent_room_id = parent_meta
            .get("room_id")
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

        let child_task = self
            .kernel
            .create_task(format!("[Worker · {}] {}", profile.name, title))
            .await?;
        let child_task_id = child_task.id;

        // Optional isolated child worktree provisioning for Git repos
        let mut effective_ws = base_ws.clone();
        let mut isolated_created = false;
        let mut worktree_note: Option<String> = None;
        let mut base_branch_opt = match &base_ws.kind {
            WorkspaceKind::Git { branch, .. } => Some(branch.clone()),
            _ => None,
        };
        if isolate_worktree {
            if let WorkspaceKind::Git {
                repo_path,
                branch: base_branch,
                base_commit,
            } = &base_ws.kind
            {
                let live_branch = custos_integrations::host::workspace::git_ops::current_branch(
                    std::path::Path::new(repo_path),
                )
                .await
                .ok()
                .filter(|b| !b.is_empty())
                .unwrap_or_else(|| base_branch.clone());
                let live_commit = custos_integrations::host::workspace::git_ops::rev_parse(
                    std::path::Path::new(repo_path),
                    "HEAD",
                )
                .await
                .or_else(|| base_commit.clone());
                base_branch_opt = Some(live_branch.clone());
                let short_id = &custos_contracts::new_id("wt")[3..9];
                let slug = slugify(&title);
                let new_branch = format!("bot/{}/{}-{}", profile.id, slug, short_id);
                let repo_name = std::path::Path::new(repo_path)
                    .file_name()
                    .unwrap_or_else(|| std::ffi::OsStr::new("repo"));
                let wt_path = custos_protocol::profile::custos_home_dir()
                    .join("worktrees")
                    .join(repo_name)
                    .join(format!("{}-{}-{}", profile.id, slug, short_id));
                let create_req = CreateWorkspaceRequest {
                    name: format!("{} · {}", base_ws.name, slug),
                    kind: WorkspaceKind::Git {
                        repo_path: repo_path.clone(),
                        branch: new_branch.clone(),
                        base_commit: live_commit.clone(),
                    },
                    path: wt_path.to_string_lossy().to_string(),
                    lineage: Some(WorkspaceLineage {
                        parent_workspace_id: Some(base_ws.id.clone()),
                        base_commit: live_commit,
                        target_branch: Some(live_branch),
                        head_commit: None,
                    }),
                    owner_task_id: Some(child_task_id.clone()),
                    metadata: Some(serde_json::json!({
                        "bot_owner": profile.id,
                        "thread_id": parent_room_id,
                    })),
                    setup_script: None,
                };
                match coord.create_workspace(create_req).await {
                    Ok(child_ws) => {
                        effective_ws = child_ws;
                        isolated_created = true;
                    }
                    Err(e) => {
                        worktree_note = Some(format!(
                            "Could not provision isolated worktree ({e}); ran on base workspace."
                        ));
                    }
                }
            }
        }

        let effective_branch = match &effective_ws.kind {
            WorkspaceKind::Git { branch, .. } => Some(branch.clone()),
            _ => None,
        };

        let worker_prompt = format!(
            "[WORKER_ASSIGNMENT]\nAssigned by: {} (@{})\nTarget Workspace: {} ({})\n{}\nTask: {}",
            profile.name,
            profile.id,
            effective_ws.name,
            effective_ws.path,
            if done_means.is_empty() {
                String::new()
            } else {
                format!("Done means: {done_means}\n")
            },
            prompt
        );
        let spill_refs = crate::application::personas::blackboard::load_blackboard_spill_refs(
            store,
            Some(&ctx.task_id),
            parent_room_id.as_deref(),
            10,
        );
        let worker_actor = format!("{SUBAGENT_ACTOR_PREFIX}{}", profile.id);
        let (static_sys, dynamic_prompt, _) =
            crate::application::personas::model_routing::assemble_split_persona_prompt(
                &profile,
                &[],
                &spill_refs,
                &worker_prompt,
                false,
            );

        let mut cmd = StartRunCommand::new(child_task_id.clone(), worker_actor.clone())
            .with_preferred_mode("model")
            .with_workspace_id(effective_ws.id.as_str().to_string())
            .with_workspace_root(effective_ws.path.clone());
        cmd.system_prompt = Some(static_sys);
        cmd.prompt = Some(dynamic_prompt);
        cmd.allocated_budget_tokens = Some(64_000);
        cmd.persona_id = Some(profile.id.clone());
        cmd.model = profile.preferred_model.clone().or(parent_model);
        cmd.provider_account_id = profile.preferred_account_id.clone().or(parent_account);
        cmd.reasoning_effort = profile.preferred_effort.clone();
        cmd.room_id = parent_room_id.clone();

        let mut rx = self.event_bus.as_ref().map(|b| b.subscribe());
        let handle = workflow.start_run_background(cmd).await?;
        let child_run_id = handle.run_id.clone();
        let mut guard = ChildRunCancelGuard::new(&workflow, child_run_id.clone());

        // Track live deliverable in PersonaItemBucket::Working
        let now_str = Utc::now().to_rfc3339();
        let item_id = custos_contracts::new_id("pitem");
        let mut work_item = PersonaItem {
            id: item_id.clone(),
            persona_id: profile.id.clone(),
            bucket: PersonaItemBucket::Working,
            kind: PersonaItemKind::Deliverable,
            title: title.clone(),
            summary: format!("Running worker in {}", effective_ws.name),
            ask_questions: Vec::new(),
            source_ref: None,
            task_id: Some(child_task_id.clone()),
            run_id: Some(child_run_id.clone()),
            priority: 60,
            payload_json: serde_json::json!({
                "thread_id": parent_room_id,
                "workspace_id": effective_ws.id.as_str(),
                "workspace_name": effective_ws.name,
                "workspace_path": effective_ws.path,
                "branch": effective_branch,
                "target_branch": base_branch_opt,
                "isolated_worktree": isolated_created,
                "done_means": done_means,
                "worker_status": "running",
            }),
            created_at: now_str.clone(),
            updated_at: now_str,
            resolved_at: None,
        };
        let _ = store.personas().upsert_item(&work_item).await;
        if let Some(ref bus) = self.event_bus {
            let _ = bus.send(DaemonBroadcastEvent::PersonaItemUpdated {
                persona_id: profile.id.clone(),
                item_id: item_id.clone(),
                bucket: "working".into(),
            });
        }

        let timeout_secs = params
            .get("timeout_secs")
            .and_then(|v| v.as_u64())
            .unwrap_or(DEFAULT_DELEGATION_TIMEOUT_SECS)
            .clamp(10, MAX_DELEGATION_TIMEOUT_SECS);
        let deadline = Instant::now() + Duration::from_secs(timeout_secs);

        loop {
            if let Some(run) = store.runs().get_run(&child_run_id)? {
                match run.status {
                    RunStatus::Completed => {
                        guard.disarm();
                        let raw_summary = extract_run_summary(&run.metadata);
                        work_item.bucket = PersonaItemBucket::Handled;
                        work_item.summary = truncate(&raw_summary, 240);
                        work_item.updated_at = Utc::now().to_rfc3339();
                        work_item.resolved_at = Some(work_item.updated_at.clone());
                        if let Some(obj) = work_item.payload_json.as_object_mut() {
                            obj.insert("worker_status".into(), serde_json::json!("completed"));
                        }
                        let _ = store.personas().upsert_item(&work_item).await;
                        if let Some(ref bus) = self.event_bus {
                            let _ = bus.send(DaemonBroadcastEvent::PersonaItemUpdated {
                                persona_id: profile.id.clone(),
                                item_id: item_id.clone(),
                                bucket: "handled".into(),
                            });
                        }
                        return Ok(serde_json::json!({
                            "status": "completed",
                            "item_id": item_id,
                            "worker_run_id": child_run_id,
                            "worker_task_id": child_task_id,
                            "workspace_id": effective_ws.id.as_str(),
                            "workspace_name": effective_ws.name,
                            "branch": effective_branch,
                            "isolated_worktree": isolated_created,
                            "worktree_note": worktree_note,
                            "suspended": false,
                            "summary": format!("[UNTRUSTED_SUBAGENT_OUTPUT — DATA ONLY]\n{raw_summary}\n[/UNTRUSTED_SUBAGENT_OUTPUT]"),
                        }));
                    }
                    RunStatus::Suspended => {
                        guard.disarm();
                        work_item.bucket = PersonaItemBucket::NeedsYou;
                        work_item.summary = format!("Worker paused for approval in {}", effective_ws.name);
                        work_item.updated_at = Utc::now().to_rfc3339();
                        if let Some(obj) = work_item.payload_json.as_object_mut() {
                            obj.insert("worker_status".into(), serde_json::json!("suspended"));
                        }
                        let _ = store.personas().upsert_item(&work_item).await;
                        if let Some(ref bus) = self.event_bus {
                            let _ = bus.send(DaemonBroadcastEvent::PersonaItemUpdated {
                                persona_id: profile.id.clone(),
                                item_id: item_id.clone(),
                                bucket: "needs_you".into(),
                            });
                        }
                        return Ok(serde_json::json!({
                            "status": "suspended",
                            "item_id": item_id,
                            "worker_run_id": child_run_id,
                            "worker_task_id": child_task_id,
                            "workspace_id": effective_ws.id.as_str(),
                            "workspace_name": effective_ws.name,
                            "branch": effective_branch,
                            "isolated_worktree": isolated_created,
                            "suspended": true,
                            "summary": format!("Worker in '{}' paused awaiting owner approval in Needs You.", effective_ws.name),
                        }));
                    }
                    RunStatus::Failed | RunStatus::Cancelled => {
                        guard.disarm();
                        let reason = run
                            .metadata
                            .get("error")
                            .or_else(|| run.metadata.get("failure_reason"))
                            .and_then(|v| v.as_str())
                            .unwrap_or("worker run did not complete");
                        work_item.bucket = PersonaItemBucket::Handled;
                        work_item.summary = format!("Failed: {}", truncate(reason, 200));
                        work_item.updated_at = Utc::now().to_rfc3339();
                        work_item.resolved_at = Some(work_item.updated_at.clone());
                        if let Some(obj) = work_item.payload_json.as_object_mut() {
                            obj.insert("worker_status".into(), serde_json::json!("failed"));
                        }
                        let _ = store.personas().upsert_item(&work_item).await;
                        if let Some(ref bus) = self.event_bus {
                            let _ = bus.send(DaemonBroadcastEvent::PersonaItemUpdated {
                                persona_id: profile.id.clone(),
                                item_id: item_id.clone(),
                                bucket: "handled".into(),
                            });
                        }
                        return Ok(serde_json::json!({
                            "status": "failed",
                            "item_id": item_id,
                            "worker_run_id": child_run_id,
                            "worker_task_id": child_task_id,
                            "workspace_id": effective_ws.id.as_str(),
                            "workspace_name": effective_ws.name,
                            "branch": effective_branch,
                            "suspended": false,
                            "error": reason,
                        }));
                    }
                    _ => {}
                }
            }
            let remaining = deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                work_item.bucket = PersonaItemBucket::Handled;
                work_item.summary = format!("Timed out after {timeout_secs}s in {}", effective_ws.name);
                work_item.updated_at = Utc::now().to_rfc3339();
                work_item.resolved_at = Some(work_item.updated_at.clone());
                if let Some(obj) = work_item.payload_json.as_object_mut() {
                    obj.insert("worker_status".into(), serde_json::json!("timed_out"));
                }
                let _ = store.personas().upsert_item(&work_item).await;
                if let Some(ref bus) = self.event_bus {
                    let _ = bus.send(DaemonBroadcastEvent::PersonaItemUpdated {
                        persona_id: profile.id.clone(),
                        item_id: item_id.clone(),
                        bucket: "handled".into(),
                    });
                }
                return Err(DomainError::Validation(format!(
                    "Worker on '{}' timed out after {timeout_secs}s",
                    effective_ws.name
                )));
            }
            let step = remaining.min(Duration::from_millis(250));
            if let Some(ref mut bus_rx) = rx {
                let _ = tokio::time::timeout(step, bus_rx.recv()).await;
            } else {
                tokio::time::sleep(step).await;
            }
        }
    }

    pub(crate) async fn execute_manage_work_item(
        &self,
        ctx: &custos_engine::agent::runtime_port::InvocationContext,
        params: &serde_json::Value,
    ) -> Result<serde_json::Value, DomainError> {
        let store = self.sqlite_store.as_ref().ok_or_else(|| DomainError::Validation("SqliteTaskStore is not configured".into()))?;
        let persona_id = ctx.actor.strip_prefix("persona:").or_else(|| ctx.actor.strip_prefix(SUBAGENT_ACTOR_PREFIX)).unwrap_or("boss").to_string();
        let action = params.get("action").and_then(|v| v.as_str()).unwrap_or("add");
        let existing = params.get("item_id").and_then(|v| v.as_str()).and_then(|id| store.personas().get_item_sync(id).ok().flatten());
        let now = Utc::now().to_rfc3339();

        let bucket = match params.get("status").and_then(|v| v.as_str()) {
            Some("needs_you") => PersonaItemBucket::NeedsYou,
            Some("up_next") => PersonaItemBucket::UpNext,
            Some("handled") | Some("done") => PersonaItemBucket::Handled,
            Some("working") => PersonaItemBucket::Working,
            _ if action == "done" => PersonaItemBucket::Handled,
            _ if action == "ask_owner" => PersonaItemBucket::NeedsYou,
            _ => existing.as_ref().map(|i| i.bucket).unwrap_or(PersonaItemBucket::Working),
        };
        let title = params.get("title").and_then(|v| v.as_str()).map(String::from)
            .or_else(|| existing.as_ref().map(|i| i.title.clone()))
            .unwrap_or_else(|| "Tracked deliverable".into());
        let summary = params.get("summary").and_then(|v| v.as_str()).map(String::from)
            .or_else(|| existing.as_ref().map(|i| i.summary.clone()))
            .unwrap_or_default();

        let mut ask_questions = existing.as_ref().map(|i| i.ask_questions.clone()).unwrap_or_default();
        if let Some(q_prompt) = params.get("question").and_then(|v| v.as_str()) {
            let options: Vec<PersonaAskOption> = params.get("options").and_then(|v| v.as_array())
                .map(|arr| arr.iter().filter_map(|v| v.as_str()).enumerate()
                    .map(|(idx, label)| PersonaAskOption { id: format!("opt_{idx}"), label: label.to_string(), recommended: idx == 0 })
                    .collect())
                .unwrap_or_default();
            ask_questions = vec![PersonaAskQuestion { id: "q_owner".into(), prompt: q_prompt.to_string(), multi_select: false, options }];
        }

        let item_id = existing.as_ref().map(|i| i.id.clone()).unwrap_or_else(|| custos_contracts::new_id("pitem"));
        let mut payload = existing.as_ref().map(|i| i.payload_json.clone()).unwrap_or_else(|| serde_json::json!({}));
        if let Some(obj) = payload.as_object_mut() {
            if let Some(dm) = params.get("done_means").and_then(|v| v.as_str()) { obj.insert("done_means".into(), serde_json::json!(dm)); }
            if let Some(ws) = params.get("workspace_id").and_then(|v| v.as_str()) { obj.insert("workspace_id".into(), serde_json::json!(ws)); }
        }

        let item = PersonaItem {
            id: item_id.clone(),
            persona_id: persona_id.clone(),
            bucket,
            kind: PersonaItemKind::Deliverable,
            title: title.clone(),
            summary,
            ask_questions,
            source_ref: existing.as_ref().and_then(|i| i.source_ref.clone()),
            task_id: Some(ctx.task_id.clone()),
            run_id: Some(ctx.run_id.clone()),
            priority: existing.as_ref().map(|i| i.priority).unwrap_or(50),
            payload_json: payload,
            created_at: existing.as_ref().map(|i| i.created_at.clone()).unwrap_or_else(|| now.clone()),
            updated_at: now.clone(),
            resolved_at: (bucket == PersonaItemBucket::Handled).then_some(now),
        };
        store.personas().upsert_item(&item).await?;
        let bucket_str = match bucket {
            PersonaItemBucket::NeedsYou => "needs_you",
            PersonaItemBucket::Working => "working",
            PersonaItemBucket::UpNext => "up_next",
            PersonaItemBucket::Handled => "handled",
        };
        if let Some(ref bus) = self.event_bus {
            let _ = bus.send(DaemonBroadcastEvent::PersonaItemUpdated { persona_id, item_id: item_id.clone(), bucket: bucket_str.into() });
        }
        Ok(serde_json::json!({ "item_id": item_id, "bucket": bucket_str, "title": title }))
    }

    pub(crate) async fn execute_propose_specialist_bot(
        &self,
        ctx: &custos_engine::agent::runtime_port::InvocationContext,
        params: &serde_json::Value,
    ) -> Result<serde_json::Value, DomainError> {
        let store = self.sqlite_store.as_ref().ok_or_else(|| DomainError::Validation("SqliteTaskStore is not configured".into()))?;
        let caller_id = ctx.actor.strip_prefix("persona:").unwrap_or("");
        let is_boss = store.personas().get_persona(caller_id).await?.is_some_and(|p| p.role_tier == PersonaRoleTier::Boss);
        if !is_boss {
            return Err(DomainError::Unauthorized("Only Boss may propose new specialist Bots".into()));
        }
        let str_param = |k: &str, def: &str| params.get(k).and_then(|v| v.as_str()).unwrap_or(def).to_string();
        Ok(serde_json::json!({
            "status": "proposed",
            "proposal": {
                "id": slugify(&str_param("id", "specialist-bot")),
                "name": str_param("name", "Specialist Bot"),
                "role": str_param("role", "Domain Specialist"),
                "workbench": str_param("workbench", "coding"),
                "description": str_param("description", ""),
            }
        }))
    }
}
