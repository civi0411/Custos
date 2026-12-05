//! RunCompletionObserver: closes the feedback loop after a persona run finishes.
//!
//! - Writes `PersonaItem(TaskResult)` into `handled` (on success) or `needs_you` (on failure).
//! - If the run originated from a `PersonaRoom`, posts the bot's 2-way reply into `persona_room_messages`
//!   (unless the output carries `CUSTOS_QUIET_MARKER`).
//! - Emits `DaemonBroadcastEvent` so Desktop/Mobile UI updates live.

use crate::api::contexts::DaemonBroadcastEvent;
use chrono::Utc;
use custos_contracts::oi::{
    PersonaItem, PersonaItemBucket, PersonaItemKind, PersonaRoomMessage, PersonaRoomSenderKind,
    CUSTOS_QUIET_MARKER,
};
use custos_contracts::{new_id, PersonaRoomPort, PersonaTriagePort};
use custos_storage::SqliteTaskStore;
use tokio::sync::broadcast;

#[derive(Debug, Clone)]
pub struct ObservedRunOutcome {
    pub persona_id: String,
    pub task_id: String,
    pub run_id: String,
    pub succeeded: bool,
    pub summary: String,
    pub room_id: Option<String>,
    pub root_request_id: Option<String>,
}

use async_trait::async_trait;
use custos_contracts::{
    MemoryPort, MemoryScope, PersonaRegistryPort, RecallQuery, RunCompletionHook,
    RunCompletionOutcome, RunStatus, StartRunCommand, WorkflowPort,
};
use custos_engine::orchestration::oi::{
    GroupMentionParser, PersonaContextAssembler, RoomGuardVerdict,
};
use custos_engine::TaskService;
use std::sync::{Arc, OnceLock, Weak};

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
        let all_personas = self.store.personas().list_personas().await.unwrap_or_default();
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
                root_request_id.map_or(false, |rid| m.root_request_id.as_deref() == Some(rid))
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

        let hist: Vec<String> = recent
            .iter()
            .rev()
            .take(8)
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .map(|m| format!("{}: {}", m.sender, m.content))
            .collect();
        let handoff_prompt = format!(
            "[Recent Room Conversation]\n{}\n\n[Handoff {}/{} from @{}]\n{}",
            hist.join("\n"),
            current_depth.saturating_add(1),
            room.max_handoff_depth,
            sender_persona_id,
            summary
        );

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
            if !profile.enabled
                || profile.role_tier == custos_contracts::oi::PersonaRoleTier::Boss
            {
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
            let assembled = PersonaContextAssembler::assemble(
                profile,
                &memory_lines,
                &[],
                &handoff_prompt,
                true,
            );
            if let Ok(task) = task_svc
                .create_task(format!("[Room: {}] @{} (handoff)", room.title, target_id))
                .await
            {
                let mut cmd =
                    StartRunCommand::new(task.id, format!("persona:{target_id}"))
                        .with_prompt(assembled.prompt)
                        .with_room_id(room_id.to_string())
                        .with_preferred_mode("model");
                if let Some(rid) = root_request_id {
                    cmd = cmd.with_root_request_id(rid.to_string());
                }
                if let Some(ref sid) = room.active_session_id {
                    cmd = cmd.with_session_id(sid.clone());
                }
                cmd.persona_id = Some(target_id.clone());
                cmd.room_seq = Some(next_seq);
                cmd.model = parent_model.clone();
                cmd.provider_account_id = parent_account.clone();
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
        if let Some(ref persona_id) = outcome.persona_id {
            // Internal Boss subagent delegations report back directly to Boss, not as top-level owner triage items.
            if outcome.actor.starts_with("persona_sub:") {
                let _ = self.event_bus.send(DaemonBroadcastEvent::RunUpdated {
                    run_id: outcome.run_id.clone(),
                    task_id: outcome.task_id.clone(),
                    status: if outcome.succeeded {
                        "success".into()
                    } else {
                        "error".into()
                    },
                });
                return;
            }
            // LookAround proactive patrol runs emit Up Next suggestions rather than Handled TaskResults.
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
                // User-cancelled runs should not flood Needs You with false-alarm failure items.
                let _ = self.event_bus.send(DaemonBroadcastEvent::RunUpdated {
                    run_id: outcome.run_id.clone(),
                    task_id: outcome.task_id.clone(),
                    status: "cancelled".into(),
                });
            } else {
                let mut suppress_room_reply = false;
                if !suppress_room_reply {
                    if let Some(ref room_id) = outcome.room_id {
                        if let Ok(Some(run)) = self.store.runs().get_run(&outcome.run_id) {
                            if let Some(seq) = run.metadata.get("room_seq").and_then(|v| v.as_i64())
                            {
                                if let Ok(stopped) =
                                    self.store.personas().get_stopped_sequence_sync(room_id)
                                {
                                    if seq <= stopped {
                                        suppress_room_reply = true;
                                    }
                                }
                            }
                        }
                    }
                }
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

pub struct RunCompletionObserver;

impl RunCompletionObserver {
    pub async fn record_outcome(
        store: &SqliteTaskStore,
        event_bus: &broadcast::Sender<DaemonBroadcastEvent>,
        outcome: ObservedRunOutcome,
    ) -> Result<PersonaItem, String> {
        let now = Utc::now().to_rfc3339();
        let bucket = if outcome.succeeded {
            PersonaItemBucket::Handled
        } else {
            PersonaItemBucket::NeedsYou
        };
        let bucket_str = if outcome.succeeded {
            "handled"
        } else {
            "needs_you"
        };

        let run_meta = store
            .runs()
            .get_run(&outcome.run_id)
            .ok()
            .flatten()
            .map(|r| r.metadata);
        let proof_receipts = run_meta
            .as_ref()
            .and_then(|m| m.get("proof_receipts").cloned())
            .filter(|v| v.is_array())
            .unwrap_or_else(|| serde_json::json!([]));
        let projected_message_meta = run_meta.as_ref().and_then(|meta| {
            let activities = meta
                .get("activities")
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();
            let ui_surfaces: Vec<serde_json::Value> = activities
                .iter()
                .filter(|a| a.get("kind").and_then(|k| k.as_str()) == Some("ui_surface"))
                .filter_map(|a| a.get("payload").cloned())
                .take(32)
                .collect();
            let delegations: Vec<serde_json::Value> = activities
                .iter()
                .filter(|a| a.get("kind").and_then(|k| k.as_str()) == Some("tool_output"))
                .filter_map(|a| a.get("payload"))
                .filter(|p| {
                    p.get("name")
                        .or_else(|| p.get("tool"))
                        .and_then(|v| v.as_str())
                        .map(|s| s.eq_ignore_ascii_case("delegate_to_bot"))
                        .unwrap_or(false)
                })
                .cloned()
                .take(16)
                .collect();
            let has_proofs = proof_receipts
                .as_array()
                .map(|a| !a.is_empty())
                .unwrap_or(false);
            let oi_explain = meta.get("oi_explain").cloned();
            if ui_surfaces.is_empty() && delegations.is_empty() && !has_proofs && oi_explain.is_none()
            {
                return None;
            }
            let mut obj = serde_json::Map::new();
            if !ui_surfaces.is_empty() {
                obj.insert("ui_surfaces".into(), serde_json::Value::Array(ui_surfaces));
            }
            if !delegations.is_empty() {
                obj.insert("delegations".into(), serde_json::Value::Array(delegations));
            }
            if has_proofs {
                obj.insert("proofs".into(), proof_receipts.clone());
            }
            if let Some(ex) = oi_explain {
                obj.insert("oi_explain".into(), ex);
            }
            Some(serde_json::Value::Object(obj))
        });

        let item = PersonaItem {
            id: new_id("pitem"),
            persona_id: outcome.persona_id.clone(),
            bucket,
            kind: PersonaItemKind::TaskResult,
            title: if outcome.succeeded {
                format!("Completed task {}", outcome.task_id)
            } else {
                format!("Run failed for task {}", outcome.task_id)
            },
            summary: outcome.summary.clone(),
            ask_questions: Vec::new(),
            source_ref: None,
            task_id: Some(outcome.task_id.clone()),
            run_id: Some(outcome.run_id.clone()),
            priority: if outcome.succeeded { 10 } else { 90 },
            payload_json: serde_json::json!({
                "succeeded": outcome.succeeded,
                "room_id": outcome.room_id,
                "proof_receipts": proof_receipts,
            }),
            created_at: now.clone(),
            updated_at: now.clone(),
            resolved_at: if outcome.succeeded { Some(now.clone()) } else { None },
        };

        store
            .personas()
            .upsert_item(&item)
            .await
            .map_err(|e| e.to_string())?;

        let _ = event_bus.send(DaemonBroadcastEvent::PersonaItemUpdated {
            persona_id: outcome.persona_id.clone(),
            item_id: item.id.clone(),
            bucket: bucket_str.into(),
        });
        let _ = event_bus.send(DaemonBroadcastEvent::RunUpdated {
            run_id: outcome.run_id.clone(),
            task_id: outcome.task_id.clone(),
            status: if outcome.succeeded {
                "success".into()
            } else {
                "error".into()
            },
        });

        // 2-way Group Room reply (suppress if bot returned CUSTOS_QUIET_MARKER)
        if let Some(room_id) = outcome.room_id {
            if !outcome.summary.contains(CUSTOS_QUIET_MARKER) {
                let mut final_meta = projected_message_meta;
                if !room_id.starts_with("dm:") {
                    if let Some(ref root_id) = outcome.root_request_id {
                        if let Ok(recent) = store.personas().list_room_messages(&room_id, 16).await {
                            let chain_bots: Vec<_> = recent
                                .iter()
                                .filter(|m| {
                                    m.root_request_id.as_deref() == Some(root_id)
                                        && m.sender_kind == PersonaRoomSenderKind::Persona
                                })
                                .collect();
                            if let Some(prev) = chain_bots.last() {
                                let mentioned = GroupMentionParser::parse_mentions(
                                    &prev.content,
                                    &[outcome.persona_id.clone()],
                                );
                                if mentioned.iter().any(|m| m.eq_ignore_ascii_case(&outcome.persona_id)) {
                                    let max_hops = store
                                        .personas()
                                        .get_room_sync(&room_id)
                                        .ok()
                                        .flatten()
                                        .map(|r| r.max_handoff_depth)
                                        .unwrap_or(3);
                                    let mut obj = final_meta
                                        .and_then(|v| v.as_object().cloned())
                                        .unwrap_or_default();
                                    obj.insert("handoff_from".into(), serde_json::json!(prev.sender));
                                    obj.insert("handoff_step".into(), serde_json::json!(chain_bots.len()));
                                    obj.insert("handoff_max".into(), serde_json::json!(max_hops));
                                    final_meta = Some(serde_json::Value::Object(obj));
                                }
                            }
                        }
                    }
                }
                let msg = PersonaRoomMessage {
                    id: new_id("pmsg"),
                    room_id: room_id.clone(),
                    sender: outcome.persona_id.clone(),
                    sender_kind: PersonaRoomSenderKind::Persona,
                    target_persona_id: None,
                    root_request_id: outcome.root_request_id,
                    content: outcome.summary,
                    task_id: Some(outcome.task_id),
                    run_id: Some(outcome.run_id),
                    metadata: final_meta,
                    created_at: now,
                };
                store
                    .personas()
                    .append_room_message(&msg)
                    .await
                    .map_err(|e| e.to_string())?;
                let _ = event_bus.send(DaemonBroadcastEvent::PersonaRoomMessageAdded {
                    room_id,
                    message_id: msg.id,
                    persona_id: outcome.persona_id,
                });
            }
        }

        Ok(item)
    }
}

