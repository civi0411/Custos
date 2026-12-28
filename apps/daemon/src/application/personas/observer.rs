//! RunCompletionObserver: closes the feedback loop after a persona run finishes.
//!
//! - Writes `PersonaItem(TaskResult)` into `handled` (on success) or `needs_you` (on failure).
//! - If the run originated from a `PersonaRoom`, posts the bot's 2-way reply into `persona_room_messages`
//!   (unless the output carries `CUSTOS_QUIET_MARKER`).
//! - Emits `DaemonBroadcastEvent` so Desktop/Mobile UI updates live.

use super::observer_outcome::{ObservedRunOutcome, RunCompletionObserver};
use crate::api::contexts::DaemonBroadcastEvent;
use async_trait::async_trait;
use chrono::Utc;
use custos_contracts::oi::PersonaRoomSenderKind;
use custos_contracts::{
    MemoryPort, MemoryScope, PersonaRegistryPort, PersonaRoomPort, RecallQuery, RunCompletionHook,
    RunCompletionOutcome, RunStatus, StartRunCommand, WorkflowPort,
};
use custos_engine::orchestration::oi::{GroupMentionParser, RoomGuardVerdict};
use custos_engine::TaskService;
use custos_storage::SqliteTaskStore;
use std::sync::{Arc, OnceLock, Weak};
use tokio::sync::broadcast;

pub struct DaemonRunCompletionHook {
    store: Arc<SqliteTaskStore>,
    event_bus: broadcast::Sender<DaemonBroadcastEvent>,
    workflow: OnceLock<Weak<dyn WorkflowPort>>,
    task_service: OnceLock<Arc<TaskService>>,
}

impl DaemonRunCompletionHook {
    pub fn new(
        store: Arc<SqliteTaskStore>,
        event_bus: broadcast::Sender<DaemonBroadcastEvent>,
    ) -> Self {
        Self {
            store,
            event_bus,
            workflow: OnceLock::new(),
            task_service: OnceLock::new(),
        }
    }

    pub fn attach_runtime(&self, workflow: &Arc<dyn WorkflowPort>, task_service: Arc<TaskService>) {
        let _ = self.workflow.set(Arc::downgrade(workflow));
        let _ = self.task_service.set(task_service);
    }

    async fn maybe_dispatch_room_handoff(
        &self,
        room_id: &str,
        sender_persona_id: &str,
        parent_run_id: &str,
        summary: &str,
        root_request_id: Option<&str>,
    ) {
        let (Some(wf), Some(task_svc)) = (
            self.workflow.get().and_then(|w| w.upgrade()),
            self.task_service.get(),
        ) else {
            return;
        };
        let Ok(Some(room)) = self.store.personas().get_room(room_id).await else {
            return;
        };
        if !room.allow_bot_handoff {
            return;
        }
        let all_personas = self
            .store
            .personas()
            .list_personas()
            .await
            .unwrap_or_default();
        let mut normalized = summary.to_string();
        for member_id in &room.member_persona_ids {
            if let Some(p) = all_personas.iter().find(|p| &p.id == member_id) {
                let name_tag = format!("@{}", p.name);
                if normalized.contains(&name_tag) {
                    normalized = normalized.replace(&name_tag, &format!("@{}", p.id));
                }
            }
        }
        let recent = self
            .store
            .personas()
            .list_room_messages(room_id, 16)
            .await
            .unwrap_or_default();
        let visited_senders: Vec<String> = recent
            .iter()
            .filter(|m| {
                root_request_id.is_some_and(|rid| m.root_request_id.as_deref() == Some(rid))
                    && m.sender_kind == PersonaRoomSenderKind::Persona
            })
            .map(|m| m.sender.clone())
            .collect();
        let current_depth = u8::try_from(visited_senders.len()).unwrap_or(u8::MAX);
        let targets = match GroupMentionParser::evaluate_handoff_guarded(
            &normalized,
            Some(sender_persona_id),
            &room.member_persona_ids,
            current_depth,
            room.max_handoff_depth,
            &visited_senders,
        ) {
            RoomGuardVerdict::Allow { targets } if !targets.is_empty() => targets,
            _ => return,
        };

        let parent_meta = self
            .store
            .runs()
            .get_run(parent_run_id)
            .ok()
            .flatten()
            .map(|r| r.metadata)
            .unwrap_or(serde_json::Value::Null);
        let parent_model = parent_meta
            .get("requested_model")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        let parent_account = parent_meta
            .get("provider_account_id")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        let next_seq = self
            .store
            .personas()
            .next_room_sequence_sync(room_id)
            .unwrap_or(1);

        let clean_recent: Vec<_> = recent
            .iter()
            .filter(|m| !super::model_routing::is_error_room_message(m))
            .collect();
        let hist = super::model_routing::format_pruned_room_transcript(&clean_recent, 6, 12_000);
        let handoff_prompt = format!(
            "[Recent Room Conversation]\n{}\n\n[Handoff {}/{} from @{}]\n{}",
            hist.join("\n"),
            current_depth.saturating_add(1),
            room.max_handoff_depth,
            sender_persona_id,
            summary
        );
        let spill_refs =
            super::blackboard::load_blackboard_spill_refs(&self.store, None, Some(room_id), 10);

        let effective_ws_id = room.workspace_id.clone().or_else(|| {
            parent_meta
                .get("workspace_id")
                .and_then(|v| v.as_str())
                .map(str::to_string)
        });
        let parent_ws_root = parent_meta
            .get("workspace_root")
            .and_then(|v| v.as_str())
            .map(str::to_string);

        for target_id in targets {
            let stopped = self
                .store
                .personas()
                .get_stopped_sequence_sync(room_id)
                .unwrap_or(0);
            if next_seq <= stopped {
                break;
            }
            let Some(profile) = all_personas.iter().find(|p| p.id == target_id) else {
                continue;
            };
            if !profile.enabled {
                continue;
            }
            let recalled = self
                .store
                .memory()
                .recall_context(
                    &RecallQuery {
                        text: summary.to_string(),
                        limit: 5,
                        token_budget: Some(1024),
                    },
                    &MemoryScope {
                        persona_scope: Some(profile.memory_scope.0.clone()),
                        ..Default::default()
                    },
                )
                .await
                .unwrap_or_default();
            let memory_lines: Vec<String> = recalled.into_iter().map(|m| m.content).collect();
            let actor_id = format!("persona:{target_id}");
            let (static_sys, dynamic_prompt, _) =
                super::model_routing::assemble_split_persona_prompt(
                    profile,
                    &memory_lines,
                    &spill_refs,
                    &handoff_prompt,
                    false,
                );
            if let Ok(task) = task_svc
                .create_task(format!("[Room: {}] @{} (handoff)", room.title, target_id))
                .await
            {
                let mut cmd = StartRunCommand::new(task.id, actor_id.clone())
                    .with_prompt(dynamic_prompt)
                    .with_room_id(room_id.to_string())
                    .with_preferred_mode("model");
                cmd.system_prompt = Some(static_sys);
                cmd.allocated_budget_tokens = Some(
                    super::model_routing::default_persona_budget_tokens(Some(profile), &actor_id),
                );
                if let Some(rid) = root_request_id {
                    cmd = cmd.with_root_request_id(rid.to_string());
                }
                if let Some(ref sid) = room.active_session_id {
                    cmd = cmd.with_session_id(sid.clone());
                }
                if let Some(ref ws_id) = effective_ws_id {
                    cmd = cmd.with_workspace_id(ws_id.clone());
                }
                if let Some(ref ws_root) = parent_ws_root {
                    // Never leak Bot A's private isolated worktree path into Bot B on room handoff.
                    if !ws_root.contains("/worktrees/") && !ws_root.contains("\\worktrees\\") {
                        cmd = cmd.with_workspace_root(ws_root.clone());
                    }
                }
                cmd.persona_id = Some(target_id.clone());
                cmd.room_seq = Some(next_seq);
                cmd.model = profile
                    .preferred_model
                    .clone()
                    .or_else(|| parent_model.clone());
                cmd.provider_account_id = profile
                    .preferred_account_id
                    .clone()
                    .or_else(|| parent_account.clone());
                cmd.reasoning_effort = profile.preferred_effort.clone();
                let _ = wf.start_run_background(cmd).await;
            }
        }
    }
}

#[async_trait]
impl RunCompletionHook for DaemonRunCompletionHook {
    async fn on_run_finished(&self, outcome: RunCompletionOutcome) {
        if outcome.status == RunStatus::Suspended {
            let _ = self.event_bus.send(DaemonBroadcastEvent::RunUpdated {
                run_id: outcome.run_id.clone(),
                task_id: outcome.task_id.clone(),
                status: "suspended".into(),
            });
            return;
        }

        let is_dag_step = self
            .store
            .runs()
            .get_run(&outcome.run_id)
            .ok()
            .flatten()
            .and_then(|r| r.metadata.get("node_id").cloned())
            .is_some();

        // Close ephemeral one-shot tasks (chat turns, persona asks, scheduled jobs) and failed runs cleanly.
        // Never close a parent task prematurely when an intermediate multi-node DAG wave step finishes.
        if !is_dag_step {
            if let Ok(Some(mut task)) = self.store.tasks().get_task(&outcome.task_id) {
                if task.status == custos_contracts::TaskStatus::Running {
                    let is_ephemeral = task.metadata.get("kind").and_then(|v| v.as_str())
                        == Some("conversation_chat_turn")
                        || task.metadata.get("turn_task").and_then(|v| v.as_bool()) == Some(true)
                        || task.title.starts_with("Chat turn:")
                        || task.title.starts_with("Scheduled:")
                        || outcome.persona_id.is_some()
                        || outcome.actor.starts_with("persona")
                        || outcome.actor.starts_with("scheduler:")
                        || outcome.actor.starts_with("automation:");
                    let next = if outcome.status == RunStatus::Cancelled {
                        Some(custos_contracts::TaskStatus::Cancelled)
                    } else if !outcome.succeeded {
                        Some(custos_contracts::TaskStatus::Failed)
                    } else if is_ephemeral {
                        Some(custos_contracts::TaskStatus::Succeeded)
                    } else {
                        None
                    };
                    if let Some(st) = next {
                        task.status = st;
                        task.updated_at = Utc::now();
                        if let Err(err) = self.store.tasks().save_task(&task) {
                            tracing::warn!(
                                task_id = %task.id,
                                status = %st,
                                error = %err,
                                "Skipped stale or failed task status update in observer"
                            );
                        }
                    }
                }
            }
        }
        if let Some(ref persona_id) = outcome.persona_id {
            if outcome.actor.starts_with("persona_sub:") {
                let status = if outcome.succeeded {
                    "success"
                } else {
                    "error"
                }
                .into();
                if let Ok(child_artifacts) = self
                    .store
                    .sovereign_spine()
                    .list_artifact_versions_by_run(&outcome.run_id)
                {
                    for art in child_artifacts {
                        let _ = self
                            .event_bus
                            .send(DaemonBroadcastEvent::DomainDataUpdated {
                                workbench_id: art.workbench_id.unwrap_or_else(|| "copilot".into()),
                                topic: "stage".into(),
                                workspace_id: art.workspace_id,
                                task_id: Some(outcome.task_id.clone()),
                                actor: Some(outcome.actor.clone()),
                            });
                    }
                }
                let _ = self.event_bus.send(DaemonBroadcastEvent::RunUpdated {
                    run_id: outcome.run_id.clone(),
                    task_id: outcome.task_id.clone(),
                    status,
                });
                return;
            }
            if outcome.actor.starts_with("look_around:") {
                if outcome.succeeded
                    && !custos_engine::orchestration::oi::GroupMentionParser::is_quiet_response(
                        &outcome.summary,
                    )
                {
                    if let Ok(Some(profile)) = custos_contracts::PersonaRegistryPort::get_persona(
                        self.store.personas(),
                        persona_id,
                    )
                    .await
                    {
                        let suggestions = parse_look_around_suggestions(&outcome.summary);
                        if !suggestions.is_empty() {
                            let _ = super::PersonaLookAroundService::record_suggestions(
                                &self.store,
                                &self.event_bus,
                                &profile,
                                suggestions,
                            )
                            .await;
                        }
                    }
                }
            } else if outcome.status == RunStatus::Cancelled {
                let _ = self.event_bus.send(DaemonBroadcastEvent::RunUpdated {
                    run_id: outcome.run_id.clone(),
                    task_id: outcome.task_id.clone(),
                    status: "cancelled".into(),
                });
            } else {
                let suppress_room_reply = outcome.room_id.as_ref().is_some_and(|room_id| {
                    self.store
                        .runs()
                        .get_run(&outcome.run_id)
                        .ok()
                        .flatten()
                        .and_then(|run| run.metadata.get("room_seq").and_then(|v| v.as_i64()))
                        .is_some_and(|seq| {
                            self.store
                                .personas()
                                .get_stopped_sequence_sync(room_id)
                                .is_ok_and(|stopped| seq <= stopped)
                        })
                });
                let room_id = if suppress_room_reply {
                    None
                } else {
                    outcome.room_id.clone()
                };
                let _ = RunCompletionObserver::record_outcome(
                    &self.store,
                    &self.event_bus,
                    ObservedRunOutcome {
                        persona_id: persona_id.clone(),
                        task_id: outcome.task_id.clone(),
                        run_id: outcome.run_id.clone(),
                        succeeded: outcome.succeeded,
                        summary: outcome.summary.clone(),
                        room_id: room_id.clone(),
                        root_request_id: outcome.root_request_id.clone(),
                    },
                )
                .await;
                if outcome.succeeded {
                    if let Some(ref rid) = room_id {
                        if !rid.starts_with("dm:") {
                            self.maybe_dispatch_room_handoff(
                                rid,
                                persona_id,
                                &outcome.run_id,
                                &outcome.summary,
                                outcome.root_request_id.as_deref(),
                            )
                            .await;
                        }
                    }
                }
            }
        }

        let job_id_opt = outcome
            .actor
            .strip_prefix("automation:")
            .or_else(|| outcome.actor.strip_prefix("look_around:"));
        if let Some(job_id) = job_id_opt {
            if let Ok(Some(mut job)) = self.store.fleet_automation().get_headless_job(job_id) {
                job.status = if outcome.succeeded {
                    custos_contracts::HeadlessJobStatus::Completed
                } else {
                    custos_contracts::HeadlessJobStatus::Failed
                };
                job.completed_at = Some(Utc::now().timestamp_millis());
                if !outcome.summary.is_empty() {
                    job.output_log = outcome.summary.clone();
                }
                let _ = self.store.fleet_automation().save_headless_job(&job);
            }
        }
    }
}

fn parse_look_around_suggestions(
    summary: &str,
) -> Vec<custos_engine::orchestration::oi::LookAroundSuggestion> {
    let trimmed = summary.trim();
    if let Ok(items) = serde_json::from_str(trimmed) {
        return items;
    }
    if let (Some(start), Some(end)) = (trimmed.find('['), trimmed.rfind(']')) {
        if start < end {
            if let Ok(items) = serde_json::from_str(&trimmed[start..=end]) {
                return items;
            }
        }
    }
    Vec::new()
}
