//! Stateful HITL Resume & Batched Continuation Builder (`personas/triage_resume.rs`).
//!
//! Restores full agent working memory (`checkpoint_messages`, `[SOVEREIGN_INSTRUCTIONS]` in
//! `cmd.system_prompt`, original task goal + Blackboard `spill_refs`, and batched tool outputs /
//! owner answers) and coalesces multiple resolved items per `(persona_id, room_id)` into a single
//! conflict-free continuation run.

use crate::api::contexts::DaemonBroadcastEvent;
use crate::api::*;
use crate::custos_local_api::ResolvePersonaItemParams;
use chrono::Utc;
use custos_contracts::oi::{PendingDispatchPayload, PersonaItem, PersonaItemKind};
use custos_contracts::{PersonaTriagePort, Run};
use std::collections::BTreeMap;

pub(super) struct ValidatedResolution {
    pub params: ResolvePersonaItemParams,
    pub item: PersonaItem,
    pub is_accept: bool,
}

pub(super) struct ContinuationPiece {
    pub item_id: String,
    pub item_title: String,
    pub task_id: Option<String>,
    pub prev_run: Option<Run>,
    pub workspace_id: Option<String>,
    pub workspace_root: Option<String>,
    pub pending_payload: Option<PendingDispatchPayload>,
    pub fragment: String,
}

#[derive(Default, Clone)]
pub(super) struct SpawnedContinuation {
    pub task_id: Option<String>,
    pub run_id: Option<String>,
    pub session_id: Option<String>,
    pub item_ids: Vec<String>,
}

impl LocalApiDispatcher {
    pub(super) async fn resolve_triage_batch(
        &self,
        req_id: &str,
        store: &custos_storage::SqliteTaskStore,
        resolutions: Vec<ResolvePersonaItemParams>,
        is_batch: bool,
    ) -> ApiResponse {
        if resolutions.is_empty() {
            return ApiResponse::error(req_id, "resolutions array must not be empty");
        }
        if resolutions.len() > 50 {
            return ApiResponse::error(req_id, "At most 50 triage items may be resolved per batch");
        }

        // 1. Validate all items & decisions before mutating state.
        let mut validated = Vec::with_capacity(resolutions.len());
        for params in resolutions {
            let item = match store.personas().get_item(&params.item_id).await {
                Ok(Some(i)) => i,
                Ok(None) => {
                    return ApiResponse::error(
                        req_id,
                        format!("Persona item '{}' not found", params.item_id),
                    )
                }
                Err(e) => return ApiResponse::error(req_id, e.to_string()),
            };
            let decision = params.decision.as_str();
            if !matches!(
                decision,
                "accept" | "approve" | "dismiss" | "reject" | "start" | "answer"
            ) {
                return ApiResponse::error(
                    req_id,
                    format!(
                        "Invalid triage decision '{}'; expected accept, dismiss, start, or answer",
                        params.decision
                    ),
                );
            }
            if decision == "answer" && params.selected_options.is_empty() {
                return ApiResponse::error(
                    req_id,
                    "Decision 'answer' requires non-empty selected_options",
                );
            }
            let is_accept = matches!(decision, "accept" | "approve");
            validated.push(ValidatedResolution {
                params,
                item,
                is_accept,
            });
        }

        let mut grouped: BTreeMap<(String, String), Vec<ContinuationPiece>> = BTreeMap::new();
        let mut standalone_spawns: BTreeMap<String, SpawnedContinuation> = BTreeMap::new();
        let mut item_group_key: BTreeMap<String, (String, String)> = BTreeMap::new();

        // 2. Settle linked sources, mark items handled, and collect stateful continuation pieces.
        for entry in &validated {
            let item = &entry.item;
            let params = &entry.params;
            let decision = params.decision.as_str();
            let is_accept = entry.is_accept;

            let mut outbox_tool_resume: Option<(String, String)> = None;
            if let Some(ref src) = item.source_ref {
                if src.source_kind == "memory_proposal" {
                    if let Err(e) = store.memory().resolve_proposal(&src.source_id, is_accept) {
                        return ApiResponse::error(req_id, e.to_string());
                    }
                    let _ =
                        self.kernel
                            .event_bus
                            .send(DaemonBroadcastEvent::MemoryProposalResolved {
                                proposal_id: src.source_id.clone(),
                                accept: is_accept,
                            });
                } else if src.source_kind == "hook_permission" {
                    if let Err(e) =
                        self.kernel
                            .hook_channel
                            .resolve(&src.source_id, is_accept, None)
                    {
                        return ApiResponse::error(req_id, e.to_string());
                    }
                    let _ =
                        self.kernel
                            .event_bus
                            .send(DaemonBroadcastEvent::HookPermissionResolved {
                                request_id: src.source_id.clone(),
                                allow: is_accept,
                            });
                } else if src.source_kind == "outbox_entry" {
                    #[cfg(feature = "custos-workbench-assistant")]
                    {
                        match crate::application::assistant::outbox_dispatch::settle_triage_outbox_entry(
                            self,
                            store,
                            req_id,
                            &src.source_id,
                            is_accept,
                        )
                        .await
                        {
                            Ok(resume) => outbox_tool_resume = resume,
                            Err(err_resp) => return err_resp,
                        }
                    }
                }
            }

            let pending_payload = if (is_accept || decision == "answer")
                && item.kind == PersonaItemKind::PermitApproval
                && outbox_tool_resume.is_none()
            {
                let loaded = store
                    .personas()
                    .load_pending_payload_sync(&params.item_id)
                    .ok()
                    .flatten();
                if loaded.is_some() {
                    let _ = store
                        .personas()
                        .delete_pending_payload_sync(&params.item_id);
                }
                loaded
            } else {
                if item.kind == PersonaItemKind::PermitApproval {
                    let _ = store
                        .personas()
                        .delete_pending_payload_sync(&params.item_id);
                }
                None
            };

            let is_ask_question = item
                .source_ref
                .as_ref()
                .is_some_and(|s| s.source_kind == "ask_user")
                || !item.ask_questions.is_empty();

            if (is_accept || decision == "answer")
                && (outbox_tool_resume.is_some()
                    || pending_payload.is_some()
                    || (decision == "answer" && is_ask_question))
            {
                let prev_run = item
                    .run_id
                    .as_deref()
                    .and_then(|rid| store.runs().get_run(rid).ok().flatten());
                let room_id = resolve_item_room_id(item, prev_run.as_ref());
                let ws_id = prev_run
                    .as_ref()
                    .and_then(|r| {
                        r.metadata
                            .get("workspace_id")
                            .and_then(|v| v.as_str())
                            .map(String::from)
                    })
                    .or_else(|| {
                        pending_payload
                            .as_ref()
                            .and_then(|p| p.workspace_id.clone())
                    })
                    .or_else(|| {
                        item.payload_json
                            .get("workspace_id")
                            .and_then(|v| v.as_str())
                            .map(String::from)
                    });
                let ws_root = prev_run.as_ref().and_then(|r| {
                    r.metadata
                        .get("workspace_root")
                        .and_then(|v| v.as_str())
                        .map(String::from)
                });
                let fragment = if let Some((tool_name, tool_out)) = outbox_tool_resume {
                    let truncated: String = tool_out.chars().take(6000).collect();
                    let ans_suffix = if !params.selected_options.is_empty() {
                        format!("\nOwner note: {}", params.selected_options.join(", "))
                    } else {
                        String::new()
                    };
                    format!(
                        "[Approved Tool Execution: {tool_name}]\nOutput:\n{truncated}{ans_suffix}"
                    )
                } else if let Some(ref payload) = pending_payload {
                    if !params.selected_options.is_empty() {
                        format!(
                            "{}\n\n[Owner Answer]\n{}",
                            strip_sovereign_prefix(&payload.prompt_snapshot),
                            params.selected_options.join(", ")
                        )
                    } else {
                        strip_sovereign_prefix(&payload.prompt_snapshot)
                    }
                } else {
                    format!(
                        "[Owner Answer to '{}']\nSelected: {}",
                        item.title,
                        params.selected_options.join(", ")
                    )
                };

                let key = (item.persona_id.clone(), room_id);
                item_group_key.insert(params.item_id.clone(), key.clone());
                grouped.entry(key).or_default().push(ContinuationPiece {
                    item_id: params.item_id.clone(),
                    item_title: item.title.clone(),
                    task_id: item.task_id.clone(),
                    prev_run,
                    workspace_id: ws_id,
                    workspace_root: ws_root,
                    pending_payload,
                    fragment,
                });
            } else if matches!(decision, "dismiss" | "reject")
                && item.kind == PersonaItemKind::PermitApproval
            {
                if let (Some(ref run_id), Some(ref wf)) = (&item.run_id, &self.kernel.workflow) {
                    let _ = wf
                        .request_cancel(run_id, "Approval dismissed by owner")
                        .await;
                }
            } else if (decision == "start" || is_accept)
                && item.kind == PersonaItemKind::LookAroundFinding
            {
                let spawned = self.start_look_around_finding_run(store, item).await;
                standalone_spawns.insert(params.item_id.clone(), spawned);
            }

            let now = Utc::now().to_rfc3339();
            let resolve_res = if !params.selected_options.is_empty() {
                store.personas().resolve_item_with_answer_sync(
                    &params.item_id,
                    &now,
                    &params.selected_options,
                )
            } else {
                store.personas().resolve_item(&params.item_id, &now).await
            };
            if let Err(e) = resolve_res {
                return ApiResponse::error(req_id, e.to_string());
            }
            let _ = self
                .kernel
                .event_bus
                .send(DaemonBroadcastEvent::PersonaItemUpdated {
                    persona_id: item.persona_id.clone(),
                    item_id: params.item_id.clone(),
                    bucket: "handled".into(),
                });
        }

        // 3. Spawn ONE combined stateful continuation run per `(persona_id, room_id)`.
        let mut group_spawns: BTreeMap<(String, String), SpawnedContinuation> = BTreeMap::new();
        for ((persona_id, room_id), pieces) in grouped {
            match self
                .spawn_grouped_continuation(req_id, store, &persona_id, &room_id, pieces)
                .await
            {
                Ok(spawned) => {
                    group_spawns.insert((persona_id, room_id), spawned);
                }
                Err(err_resp) => return err_resp,
            }
        }

        if !is_batch && validated.len() == 1 {
            let v = &validated[0];
            let spawned = item_group_key
                .get(&v.params.item_id)
                .and_then(|k| group_spawns.get(k))
                .or_else(|| standalone_spawns.get(&v.params.item_id));
            return ApiResponse::success(
                req_id,
                serde_json::json!({
                    "item_id": v.params.item_id,
                    "decision": v.params.decision,
                    "selected_options": v.params.selected_options,
                    "started_task_id": spawned.and_then(|s| s.task_id.clone()),
                    "started_run_id": spawned.and_then(|s| s.run_id.clone()),
                    "session_id": spawned.and_then(|s| s.session_id.clone()),
                    "status": "handled"
                }),
            );
        }

        let resolved_json: Vec<serde_json::Value> = validated
            .iter()
            .map(|v| {
                let key = item_group_key.get(&v.params.item_id);
                let spawned = key
                    .and_then(|k| group_spawns.get(k))
                    .or_else(|| standalone_spawns.get(&v.params.item_id));
                serde_json::json!({
                    "item_id": v.params.item_id,
                    "persona_id": v.item.persona_id,
                    "room_id": key.map(|(_, r)| r.clone()),
                    "decision": v.params.decision,
                    "selected_options": v.params.selected_options,
                    "started_task_id": spawned.and_then(|s| s.task_id.clone()),
                    "started_run_id": spawned.and_then(|s| s.run_id.clone()),
                    "session_id": spawned.and_then(|s| s.session_id.clone()),
                    "status": "handled"
                })
            })
            .collect();
        let runs_json: Vec<serde_json::Value> = group_spawns
            .into_iter()
            .map(|((persona_id, room_id), sp)| {
                serde_json::json!({
                    "persona_id": persona_id,
                    "room_id": room_id,
                    "task_id": sp.task_id,
                    "run_id": sp.run_id,
                    "session_id": sp.session_id,
                    "batched_item_ids": sp.item_ids,
                })
            })
            .collect();

        ApiResponse::success(
            req_id,
            serde_json::json!({
                "resolved": resolved_json,
                "continuation_runs": runs_json,
            }),
        )
    }
}

fn resolve_item_room_id(item: &PersonaItem, prev_run: Option<&Run>) -> String {
    prev_run
        .and_then(|r| {
            r.metadata
                .get("room_id")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
                .map(String::from)
        })
        .or_else(|| {
            item.payload_json
                .get("room_id")
                .or_else(|| item.payload_json.get("thread_id"))
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
                .map(String::from)
        })
        .unwrap_or_else(|| format!("dm:{}", item.persona_id))
}

fn strip_sovereign_prefix(snapshot: &str) -> String {
    if !snapshot.starts_with("[SOVEREIGN_INSTRUCTIONS]") {
        return snapshot.to_string();
    }
    snapshot
        .split_once("\n\n")
        .map(|(_, rest)| rest.to_string())
        .unwrap_or_else(|| snapshot.to_string())
}
