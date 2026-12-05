use crate::api::contexts::DaemonBroadcastEvent;
use crate::api::*;
use crate::custos_local_api::*;
use chrono::Utc;
use custos_contracts::authority::action::RiskLevel;
use custos_contracts::oi::{
    CallerIdentity, PersonaRoom, PersonaRoomMessage, PersonaRoomSenderKind,
};
use custos_contracts::{new_id, MemoryPort, MemoryScope, PersonaRegistryPort, PersonaRoomPort, RecallQuery, RunPort};
use custos_engine::orchestration::oi::{
    ActsForTrustGuard, GroupMentionParser, PersonaContextAssembler, RoomGuardVerdict,
    WhoCanAskGuard,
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
                    params.title.as_deref(),
                    params.member_persona_ids.as_deref(),
                    params.default_workbench.as_ref(),
                    params.allow_bot_handoff,
                    params.max_handoff_depth,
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
                        .filter(|r| !r.id.starts_with("dm:"))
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

                let room_prompt_with_history = if recent_room_msgs.is_empty() {
                    params.content.clone()
                } else {
                    let hist: Vec<String> = recent_room_msgs
                        .iter()
                        .map(|m| format!("{}: {}", m.sender, m.content))
                        .collect();
                    format!(
                        "[Recent Room Conversation]\n{}\n\n[Latest Message]\n{}",
                        hist.join("\n"),
                        params.content
                    )
                };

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
                let effective_room_session_id = match room.active_session_id.clone() {
                    Some(sid) if !sid.trim().is_empty() => Some(sid),
                    _ => {
                        let new_sess = self
                            .kernel
                            .session_manager
                            .create_session(custos_contracts::SessionMode::Assisted)
                            .await;
                        store
                            .personas()
                            .set_room_session_if_empty_sync(&room.id, &new_sess.id.0)
                            .ok()
                            .flatten()
                            .or(Some(new_sess.id.0))
                    }
                };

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
                    let Some(target_profile) = all_personas.iter().find(|p| &p.id == target_id) else {
                        continue;
                    };
                    if !target_profile.enabled || WhoCanAskGuard::check(target_profile, &caller).is_err() {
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
                    let memory_lines: Vec<String> = recalled.into_iter().map(|m| m.content).collect();
                    let assembled = PersonaContextAssembler::assemble(
                        target_profile,
                        &memory_lines,
                        &[],
                        &room_prompt_with_history,
                        true,
                    );

                    if let Ok(task) = self
                        .kernel
                        .task_service
                        .create_task(format!("[Room: {}] @{}", room.title, target_id))
                        .await
                    {
                        let mut dispatched_ok = true;
                        let mut launched_run_id: Option<String> = None;
                        if let Some(ref workflow) = self.kernel.workflow {
                            let mut cmd = custos_contracts::StartRunCommand::new(
                                task.id.clone(),
                                format!("persona:{target_id}"),
                            )
                            .with_prompt(assembled.prompt)
                            .with_room_id(room.id.clone())
                            .with_root_request_id(root_request_id.clone())
                            .with_preferred_mode("model");
                            cmd.persona_id = Some(target_id.clone());
                            cmd.room_seq = Some(room_seq);
                            let (default_model, default_account) = self.resolve_default_model_and_account();
                            cmd.model = default_model;
                            cmd.provider_account_id = default_account;
                            if let Some(ref sid) = effective_room_session_id {
                                cmd = cmd.with_session_id(sid.clone());
                            }
                            match workflow.start_run_background(cmd).await {
                                Ok(handle) => launched_run_id = Some(handle.run_id),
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
                            }));
                            if let Some(rid) = launched_run_id {
                                dispatched_runs.push(serde_json::json!({
                                    "persona_id": target_id,
                                    "task_id": task.id,
                                    "run_id": rid,
                                    "session_id": effective_room_session_id,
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
                match store.personas().delete_room_sync(room_id) {
                    Ok(deleted) => ApiResponse::success(req.id, serde_json::json!({ "deleted": deleted })),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_PERSONAS_ROOMS_STOP => {
                let Some(room_id) = req.params.get("room_id").and_then(|v| v.as_str()) else {
                    return ApiResponse::error(req.id, "Missing 'room_id'");
                };
                // Bump stop sequence first so in-flight completions racing cancellation see the fence.
                let stopped_through_seq = match store.personas().atomic_stop_sequence_sync(room_id) {
                    Ok(seq) => seq,
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                };
                if let Some(ref workflow) = self.kernel.workflow {
                    if let Ok(workers) =
                        <custos_storage::SqliteTaskStore as RunPort>::list_all_active_worker_runs(
                            store,
                        )
                        .await
                    {
                        for wr in workers {
                            if let Some(run_id) = wr.run_id {
                                if let Ok(Some(run)) = store.runs().get_run(&run_id) {
                                    if run.metadata.get("room_id").and_then(|v| v.as_str()) == Some(room_id) {
                                        let _ = workflow.request_cancel(&run_id, "Room stopped by owner").await;
                                    }
                                }
                            }
                        }
                    }
                }
                ApiResponse::success(
                    req.id,
                    serde_json::json!({ "room_id": room_id, "stopped_through_seq": stopped_through_seq }),
                )
            }
            unknown => ApiResponse::error(req.id, format!("Unknown room method: {unknown}")),
        }
    }
}

/// Normalizes `@DisplayName` tokens to `@id` so `GroupMentionParser` catches both handles and names.
fn normalize_room_mentions_for_names(
    content: &str,
    member_ids: &[String],
    all_personas: &[custos_contracts::AgentPersonaProfile],
) -> String {
    let mut normalized = content.to_string();
    for member_id in member_ids {
        if let Some(p) = all_personas.iter().find(|p| &p.id == member_id) {
            let name_tag = format!("@{}", p.name);
            let id_tag = format!("@{member_id}");
            if !p.name.is_empty() && !p.name.eq_ignore_ascii_case(member_id) {
                normalized = normalized.replace(&name_tag, &id_tag);
            }
        }
    }
    normalized
}

