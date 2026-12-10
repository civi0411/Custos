use super::room_isolation::normalize_room_mentions_for_names;
use crate::api::contexts::DaemonBroadcastEvent;
use crate::api::*;
use crate::custos_local_api::*;
use chrono::Utc;
use custos_contracts::authority::action::RiskLevel;
use custos_contracts::oi::{
    CallerIdentity, PersonaRoom, PersonaRoomMessage, PersonaRoomSenderKind,
};
use custos_contracts::{
    new_id, MemoryPort, MemoryScope, PersonaRegistryPort, PersonaRoomPort, RecallQuery,
};
use custos_engine::orchestration::oi::{
    ActsForTrustGuard, GroupMentionParser, RoomGuardVerdict, WhoCanAskGuard,
};

impl LocalApiDispatcher {
    pub(super) async fn handle_persona_rooms(
        &self,
        req: ApiRequest,
        store: &custos_storage::SqliteTaskStore,
    ) -> ApiResponse {
        match req.method.as_str() {
            METHOD_PERSONAS_ROOMS_CREATE => {
                let params: CreatePersonaRoomParams = match serde_json::from_value(req.params) {
                    Ok(p) => p,
                    Err(e) => {
                        return ApiResponse::error(req.id, format!("Invalid room params: {e}"))
                    }
                };
                let room_sess = self
                    .kernel
                    .session_manager
                    .create_session(custos_contracts::SessionMode::Assisted)
                    .await;
                let now = Utc::now().to_rfc3339();
                let room = PersonaRoom {
                    id: new_id("proom"),
                    title: params.title,
                    member_persona_ids: params.member_persona_ids,
                    default_workbench: params.default_workbench,
                    workspace_id: params.workspace_id.filter(|s| !s.trim().is_empty()),
                    active_session_id: Some(room_sess.id.0),
                    allow_bot_handoff: params.allow_bot_handoff.unwrap_or(false),
                    max_handoff_depth: params.max_handoff_depth.unwrap_or(3).clamp(1, 4),
                    created_at: now.clone(),
                    updated_at: now,
                };
                match store.personas().create_room(&room).await {
                    Ok(()) => ApiResponse::success(req.id, serde_json::json!({ "room": room })),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_PERSONAS_ROOMS_UPDATE => {
                let params: UpdatePersonaRoomParams = match serde_json::from_value(req.params) {
                    Ok(p) => p,
                    Err(e) => {
                        return ApiResponse::error(
                            req.id,
                            format!("Invalid room update params: {e}"),
                        )
                    }
                };
                let now = Utc::now().to_rfc3339();
                match store.personas().update_room_sync(
                    &params.room_id,
                    custos_storage::PersonaRoomPatch {
                        title: params.title.as_deref(),
                        member_persona_ids: params.member_persona_ids.as_deref(),
                        default_workbench: params.default_workbench.as_ref(),
                        workspace_id: params.workspace_id.as_ref().map(|s| Some(s.as_str())),
                        allow_bot_handoff: params.allow_bot_handoff,
                        max_handoff_depth: params.max_handoff_depth,
                    },
                    &now,
                ) {
                    Ok(Some(room)) => {
                        ApiResponse::success(req.id, serde_json::json!({ "room": room }))
                    }
                    Ok(None) => ApiResponse::error(
                        req.id,
                        format!("Persona room '{}' not found", params.room_id),
                    ),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_PERSONAS_ROOMS_LIST => match store.personas().list_rooms().await {
                Ok(rooms) => {
                    let group_rooms: Vec<_> = rooms
                        .into_iter()
                        .filter(|r| !r.id.starts_with("dm:") && !r.id.starts_with("thread:"))
                        .collect();
                    ApiResponse::success(req.id, serde_json::json!({ "rooms": group_rooms }))
                }
                Err(e) => ApiResponse::error(req.id, e.to_string()),
            },
            METHOD_PERSONAS_ROOMS_POST_MESSAGE => {
                let caller_scope = req
                    .params
                    .get("caller_scope")
                    .and_then(|v| v.as_str())
                    .unwrap_or("owner_desktop")
                    .to_string();
                let is_paired_owner = req
                    .params
                    .get("is_paired_owner")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(true);
                let params: PostPersonaRoomMessageParams = match serde_json::from_value(req.params)
                {
                    Ok(p) => p,
                    Err(e) => {
                        return ApiResponse::error(req.id, format!("Invalid message params: {e}"))
                    }
                };
                let room = match store.personas().get_room(&params.room_id).await {
                    Ok(Some(r)) => r,
                    Ok(None) => {
                        return ApiResponse::error(
                            req.id,
                            format!("Persona room '{}' not found", params.room_id),
                        )
                    }
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                };

                let all_personas = store.personas().list_personas().await.unwrap_or_default();
                let sender_persona = match params.sender_kind {
                    Some(PersonaRoomSenderKind::Persona) => params.sender.as_deref(),
                    _ => None,
                };
                let normalized_content = normalize_room_mentions_for_names(
                    &params.content,
                    &room.member_persona_ids,
                    &all_personas,
                );
                let recent_room_msgs = store
                    .personas()
                    .list_room_messages(&room.id, 16)
                    .await
                    .unwrap_or_default();
                let current_depth = params
                    .root_request_id
                    .as_deref()
                    .map(|root_id| {
                        recent_room_msgs
                            .iter()
                            .filter(|m| m.root_request_id.as_deref() == Some(root_id))
                            .count()
                    })
                    .unwrap_or(0);
                let targets = match GroupMentionParser::evaluate_handoff(
                    &normalized_content,
                    sender_persona,
                    &room.member_persona_ids,
                    u8::try_from(current_depth).unwrap_or(u8::MAX),
                ) {
                    RoomGuardVerdict::Allow { targets } => targets,
                    RoomGuardVerdict::SuppressQuiet => Vec::new(),
                    RoomGuardVerdict::RejectLoop(reason) => {
                        return ApiResponse::error(req.id, format!("Room guard rejected: {reason}"))
                    }
                };

                let clean_room_msgs: Vec<_> = recent_room_msgs
                    .iter()
                    .filter(|m| !super::model_routing::is_error_room_message(m))
                    .collect();
                let room_prompt_with_history = if clean_room_msgs.is_empty() {
                    params.content.clone()
                } else {
                    let hist = super::model_routing::format_pruned_room_transcript(
                        &clean_room_msgs,
                        6,
                        12_000,
                    );
                    format!(
                        "[Recent Room Conversation]\n{}\n\n[Latest Message]\n{}",
                        hist.join("\n"),
                        params.content
                    )
                };
                let room_spill_refs =
                    super::blackboard::load_blackboard_spill_refs(store, None, Some(&room.id), 10);

                let room_seq = store
                    .personas()
                    .next_room_sequence_sync(&room.id)
                    .unwrap_or(1);
                let msg_id = new_id("pmsg");
                let root_request_id = params.root_request_id.unwrap_or_else(|| new_id("preq"));
                let msg = PersonaRoomMessage {
                    id: msg_id.clone(),
                    room_id: room.id.clone(),
                    sender: params.sender.unwrap_or_else(|| "owner".into()),
                    sender_kind: params.sender_kind.unwrap_or(PersonaRoomSenderKind::Owner),
                    target_persona_id: targets.first().cloned(),
                    root_request_id: Some(root_request_id.clone()),
                    content: params.content.clone(),
                    task_id: None,
                    run_id: None,
                    metadata: None,
                    created_at: Utc::now().to_rfc3339(),
                };
                if let Err(e) = store.personas().append_room_message(&msg).await {
                    return ApiResponse::error(req.id, e.to_string());
                }

                // Ensure group room has a live streaming session so multi-bot runs can stream via SSE.
                let effective_room_session_id =
                    self.ensure_room_streaming_session(store, &room).await;
                dual_write_room_turn(store, effective_room_session_id.as_deref(), &msg, "user");

                let effective_ws_input = params
                    .workspace_id
                    .as_deref()
                    .filter(|s| !s.trim().is_empty())
                    .or(room.workspace_id.as_deref());
                let (resolved_ws_id, resolved_ws_root) = self
                    .resolve_optional_persona_workspace(&req.id, effective_ws_input)
                    .await;

                // Dispatch governed runs for each mentioned persona
                let mut dispatched_tasks = Vec::new();
                let mut dispatched_runs = Vec::new();
                let caller = CallerIdentity {
                    sender_id: msg.sender.clone(),
                    scope: caller_scope,
                    is_paired_owner,
                };
                for target_id in &targets {
                    // Re-check room stop sequence before launching each bot (closes TOCTOU window).
                    let stopped_seq = store
                        .personas()
                        .get_stopped_sequence_sync(&room.id)
                        .unwrap_or(0);
                    if room_seq <= stopped_seq {
                        break;
                    }
                    let Some(target_profile) = all_personas.iter().find(|p| &p.id == target_id)
                    else {
                        continue;
                    };
                    if !target_profile.enabled
                        || WhoCanAskGuard::check(target_profile, &caller).is_err()
                    {
                        continue;
                    }
                    let effective_wb = room
                        .default_workbench
                        .clone()
                        .unwrap_or_else(|| target_profile.default_workbench.clone());
                    if ActsForTrustGuard::evaluate(
                        target_profile,
                        &caller,
                        &effective_wb,
                        &[],
                        RiskLevel::Low,
                    )
                    .is_err()
                    {
                        continue;
                    }

                    let recalled = store
                        .memory()
                        .recall_context(
                            &RecallQuery {
                                text: params.content.clone(),
                                limit: 5,
                                token_budget: Some(1024),
                            },
                            &MemoryScope {
                                persona_scope: Some(target_profile.memory_scope.0.clone()),
                                ..Default::default()
                            },
                        )
                        .await
                        .unwrap_or_default();
                    let memory_lines: Vec<String> =
                        recalled.into_iter().map(|m| m.content).collect();
                    let actor_id = format!("persona:{target_id}");
                    let allocated_budget = super::model_routing::default_persona_budget_tokens(
                        Some(target_profile),
                        &actor_id,
                    );
                    let (static_sys, dynamic_prompt, _) =
                        super::model_routing::assemble_split_persona_prompt(
                            target_profile,
                            &memory_lines,
                            &room_spill_refs,
                            &room_prompt_with_history,
                            !is_paired_owner,
                        );
                    let mut verified_facts = memory_lines;
                    verified_facts.extend(room_spill_refs.clone());
                    let oi_explain = serde_json::json!({
                        "chosen_topology": target_profile.default_topology,
                        "rationale": format!("Room dispatch for @{} with AgentPrune + Blackboard handoff", target_id),
                        "allocated_budget_tokens": allocated_budget,
                    });
                    let dual_ledger = serde_json::json!({
                        "objective": params.content,
                        "topology": target_profile.default_topology,
                        "allocated_budget_tokens": allocated_budget,
                        "nodes": [{
                            "node_id": format!("room_{target_id}"),
                            "step_name": format!("@{} room turn", target_profile.name),
                            "role": target_profile.role,
                            "allocated_budget_tokens": allocated_budget,
                            "status": "active",
                        }],
                        "verified_facts": verified_facts,
                    });

                    if let Ok((task, _)) = self
                        .kernel
                        .task_service
                        .execute_create(custos_engine::CreateTask {
                            title: format!("[Room: {}] @{}", room.title, target_id),
                            metadata: Some(serde_json::json!({
                                "kind": "conversation_chat_turn",
                                "persona_id": target_id,
                                "room_id": room.id,
                                "oi_explain": oi_explain,
                                "dual_ledger": dual_ledger,
                            })),
                            contract: None,
                        })
                        .await
                    {
                        let mut ws_binding = self
                            .provision_room_bot_workspace(
                                store,
                                &room,
                                target_profile,
                                effective_wb.as_str(),
                                targets.len(),
                                &task.id,
                                resolved_ws_id.as_deref(),
                                resolved_ws_root.as_deref(),
                            )
                            .await;
                        let mut dispatched_ok = true;
                        let mut launched_run_id: Option<String> = None;
                        if let Some(ref workflow) = self.kernel.workflow {
                            let mut cmd =
                                custos_contracts::StartRunCommand::new(task.id.clone(), actor_id)
                                    .with_prompt(dynamic_prompt)
                                    .with_room_id(room.id.clone())
                                    .with_root_request_id(root_request_id.clone())
                                    .with_preferred_mode("model");
                            cmd.system_prompt = Some(static_sys);
                            cmd.allocated_budget_tokens = Some(allocated_budget);
                            cmd.persona_id = Some(target_id.clone());
                            cmd.room_seq = Some(room_seq);
                            let has_pinned_model = target_profile
                                .preferred_model
                                .as_deref()
                                .is_some_and(|s| !s.trim().is_empty());
                            let (resolved_model, resolved_account, resolved_effort) = self
                                .resolve_persona_model_and_account(
                                    Some(target_profile),
                                    if has_pinned_model {
                                        None
                                    } else {
                                        params.model.as_deref()
                                    },
                                    if has_pinned_model {
                                        None
                                    } else {
                                        params.provider_account_id.as_deref()
                                    },
                                    if has_pinned_model {
                                        None
                                    } else {
                                        params.reasoning_effort.as_deref()
                                    },
                                );
                            cmd.model = resolved_model;
                            cmd.provider_account_id = resolved_account;
                            cmd.reasoning_effort = resolved_effort;
                            if let Some(ref ws_id) = ws_binding.workspace_id {
                                cmd = cmd.with_workspace_id(ws_id.clone());
                            }
                            if let Some(ref ws_root) = ws_binding.workspace_root {
                                cmd = cmd.with_workspace_root(ws_root.clone());
                            }
                            if let Some(ref sid) = effective_room_session_id {
                                cmd = cmd.with_session_id(sid.clone());
                            }
                            match workflow.start_run_background(cmd).await {
                                Ok(handle) => {
                                    super::model_routing::persist_run_oi_and_dual_ledger(
                                        store,
                                        &handle.run_id,
                                        Some(&oi_explain),
                                        &dual_ledger,
                                    );
                                    if let Some(ref mut item) = ws_binding.work_item {
                                        item.run_id = Some(handle.run_id.clone());
                                        let _ = super::blackboard::upsert_persona_item_compat(
                                            store, item,
                                        )
                                        .await;
                                    }
                                    launched_run_id = Some(handle.run_id);
                                }
                                Err(err) => {
                                    dispatched_ok = false;
                                    tracing::warn!(persona_id = %target_id, room_id = %room.id, error = %err, "Failed to dispatch room run");
                                }
                            }
                        }
                        if dispatched_ok {
                            dispatched_tasks.push(serde_json::json!({
                                "persona_id": target_id,
                                "task_id": task.id,
                                "workspace_id": ws_binding.workspace_id,
                            }));
                            if let Some(rid) = launched_run_id {
                                dispatched_runs.push(serde_json::json!({
                                    "persona_id": target_id,
                                    "task_id": task.id,
                                    "run_id": rid,
                                    "session_id": effective_room_session_id,
                                    "workspace_id": ws_binding.workspace_id,
                                }));
                            }
                        }
                    }
                }

                let _ = self
                    .kernel
                    .event_bus
                    .send(DaemonBroadcastEvent::PersonaRoomMessageAdded {
                        persona_id: targets.first().cloned().unwrap_or_default(),
                        room_id: room.id,
                        message_id: msg_id,
                    });

                ApiResponse::success(
                    req.id,
                    serde_json::json!({
                        "message": msg,
                        "root_request_id": root_request_id,
                        "targeted_personas": targets,
                        "dispatched_tasks": dispatched_tasks,
                        "dispatched_runs": dispatched_runs,
                        "session_id": effective_room_session_id,
                    }),
                )
            }
            METHOD_PERSONAS_ROOMS_HISTORY => {
                let params: ListPersonaRoomHistoryParams = match serde_json::from_value(req.params)
                {
                    Ok(p) => p,
                    Err(e) => {
                        return ApiResponse::error(req.id, format!("Invalid history params: {e}"))
                    }
                };
                match store
                    .personas()
                    .list_room_messages(&params.room_id, params.limit.unwrap_or(50))
                    .await
                {
                    Ok(messages) => {
                        ApiResponse::success(req.id, serde_json::json!({ "messages": messages }))
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_PERSONAS_ROOMS_DELETE => {
                let Some(room_id) = req.params.get("room_id").and_then(|v| v.as_str()) else {
                    return ApiResponse::error(req.id, "Missing 'room_id'");
                };
                let old_sid = store
                    .personas()
                    .get_room(room_id)
                    .await
                    .ok()
                    .flatten()
                    .and_then(|r| r.active_session_id);
                match store.personas().delete_room_sync(room_id) {
                    Ok(deleted) => {
                        if deleted {
                            let _ = store
                                .sovereign_spine()
                                .delete_artifacts_by_scope(None, None, Some(room_id));
                            let _ = store
                                .sovereign_spine()
                                .delete_blackboard_for_room(room_id);
                        }
                        self.drop_room_session_if_present(old_sid, None).await;
                        ApiResponse::success(req.id, serde_json::json!({ "deleted": deleted }))
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_PERSONAS_ROOMS_STOP => {
                let Some(room_id) = req.params.get("room_id").and_then(|v| v.as_str()) else {
                    return ApiResponse::error(req.id, "Missing 'room_id'");
                };
                // Bump stop sequence first so in-flight completions racing cancellation see the fence.
                let stopped_through_seq = match store.personas().atomic_stop_sequence_sync(room_id)
                {
                    Ok(seq) => seq,
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                };
                self.cancel_active_room_runs(store, room_id).await;
                ApiResponse::success(
                    req.id,
                    serde_json::json!({ "room_id": room_id, "stopped_through_seq": stopped_through_seq }),
                )
            }
            METHOD_PERSONAS_ROOMS_CLEAR => {
                let params: ClearPersonaRoomParams = match serde_json::from_value(req.params) {
                    Ok(p) => p,
                    Err(e) => {
                        return ApiResponse::error(req.id, format!("Invalid clear params: {e}"))
                    }
                };
                let old_sid = store
                    .personas()
                    .get_room(&params.room_id)
                    .await
                    .ok()
                    .flatten()
                    .and_then(|r| r.active_session_id);
                let new_sess = self
                    .kernel
                    .session_manager
                    .create_session(custos_contracts::SessionMode::Assisted)
                    .await;
                match store
                    .personas()
                    .clear_room_messages_sync(&params.room_id, Some(&new_sess.id.0))
                {
                    Ok(cleared_count) => {
                        self.drop_room_session_if_present(old_sid, Some(&new_sess.id.0))
                            .await;
                        let persona_id =
                            params.room_id.strip_prefix("dm:").unwrap_or("").to_string();
                        let _ = self.kernel.event_bus.send(
                            DaemonBroadcastEvent::PersonaRoomMessageAdded {
                                room_id: params.room_id.clone(),
                                message_id: String::new(),
                                persona_id,
                            },
                        );
                        ApiResponse::success(
                            req.id,
                            serde_json::json!({
                                "room_id": params.room_id,
                                "cleared_count": cleared_count,
                                "session_id": new_sess.id.0,
                            }),
                        )
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            unknown => ApiResponse::error(req.id, format!("Unknown room method: {unknown}")),
        }
    }
}

pub(super) fn dual_write_room_turn(
    store: &custos_storage::SqliteTaskStore,
    session_id: Option<&str>,
    msg: &custos_contracts::oi::PersonaRoomMessage,
    role: &str,
) {
    let Some(sid) = session_id.map(str::trim).filter(|s| !s.is_empty()) else {
        return;
    };
    let trimmed = msg.content.trim();
    if trimmed.is_empty() {
        return;
    }
    let next_seq = store.conv_archive().count_for_session(sid).unwrap_or(0) as i64 + 1;
    let _ = store
        .conv_archive()
        .archive_turns(&[custos_storage::ArchivedConversationTurn {
            id: new_id("aturn"),
            session_id: sid.to_string(),
            turn_seq: next_seq,
            turn_id: msg.id.clone(),
            role: role.to_string(),
            content: trimmed.to_string(),
            epoch_index: 0,
            created_at: msg.created_at.clone(),
        }]);
}
