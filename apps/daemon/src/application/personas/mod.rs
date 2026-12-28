//! Sovereign Personas RPC handlers (`v1.personas.*`).

pub(crate) mod blackboard;
mod look_around;
pub(crate) mod model_routing;
mod observer;
mod observer_outcome;
mod room_isolation;
mod rooms;
mod threads;
mod tidy_up;
mod triage;
mod triage_resume;

#[cfg(test)]
mod collab_tests;
#[cfg(test)]
mod tests;

pub(crate) use look_around::PersonaLookAroundService;
pub(crate) use model_routing::HarnessExecutorRegistry;
pub(crate) use observer::DaemonRunCompletionHook;
pub(crate) use tidy_up::NightlyTidyUpService;

use crate::api::contexts::DaemonBroadcastEvent;
use crate::api::*;
use crate::custos_local_api::*;
use crate::push::notify_persona_needs_you;
use chrono::Utc;
use custos_contracts::authority::action::RiskLevel;
use custos_contracts::oi::{
    AgentPersonaProfile, CallerIdentity, PersonaItem, PersonaItemBucket, PersonaItemKind,
};
use custos_contracts::{
    new_id, DecisionRecord, MemoryPort, MemoryScope, PersonaRegistryPort, PersonaRoomPort,
    PersonaTriagePort, RecallQuery, SessionMode, StartRunCommand,
};
use custos_engine::orchestration::oi::{
    DecisionSnapshotExtractor, OiEngine, PersonaDispatcher, PlanCompiler,
};
use custos_protocol::relay::PushCategory;

impl LocalApiDispatcher {
    pub(crate) async fn handle_personas(&self, req: ApiRequest) -> ApiResponse {
        let Some(store) = self.kernel.sqlite_store.as_ref() else {
            return ApiResponse::error(req.id, "SqliteTaskStore not configured");
        };
        let personas = store.personas();

        match req.method.as_str() {
            METHOD_PERSONAS_LIST => match personas.list_personas().await {
                Ok(list) => ApiResponse::success(req.id, serde_json::json!({ "personas": list })),
                Err(e) => ApiResponse::error(req.id, e.to_string()),
            },
            METHOD_PERSONAS_GET => {
                let Some(id) = req.params.get("persona_id").and_then(|v| v.as_str()) else {
                    return ApiResponse::error(req.id, "Missing 'persona_id'");
                };
                match personas.get_persona(id).await {
                    Ok(Some(p)) => {
                        ApiResponse::success(req.id, serde_json::json!({ "persona": p }))
                    }
                    Ok(None) => ApiResponse::error(req.id, format!("Persona '{id}' not found")),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_PERSONAS_UPSERT => {
                let profile: AgentPersonaProfile = match serde_json::from_value(req.params) {
                    Ok(p) => p,
                    Err(e) => {
                        return ApiResponse::error(req.id, format!("Invalid persona profile: {e}"))
                    }
                };
                match personas.upsert_persona(&profile).await {
                    Ok(()) => {
                        ApiResponse::success(req.id, serde_json::json!({ "persona": profile }))
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_PERSONAS_ASK => self.handle_persona_ask(req, store).await,
            METHOD_PERSONAS_DELETE => {
                let Some(id) = req.params.get("persona_id").and_then(|v| v.as_str()) else {
                    return ApiResponse::error(req.id, "Missing 'persona_id'");
                };
                if id == "boss"
                    || personas
                        .get_persona_sync(id)
                        .ok()
                        .flatten()
                        .is_some_and(|p| p.role_tier == custos_contracts::oi::PersonaRoleTier::Boss)
                {
                    return ApiResponse::error(
                        req.id,
                        "Singleton Boss coordinator cannot be deleted",
                    );
                }
                match personas.delete_persona_sync(id) {
                    Ok(deleted) => {
                        if deleted {
                            let mut orphan_sids = Vec::new();
                            if let Ok(all_rooms) = personas.list_rooms_sync() {
                                let dm_id = format!("dm:{id}");
                                let thread_prefix = format!("thread:{id}:");
                                for r in all_rooms {
                                    if r.id == dm_id || r.id.starts_with(&thread_prefix) {
                                        if let Some(sid) = r.active_session_id {
                                            orphan_sids.push(sid);
                                        }
                                        let _ = personas.delete_room_sync(&r.id);
                                    }
                                }
                            } else {
                                let _ = personas.delete_room_sync(&format!("dm:{id}"));
                            }
                            let _ = personas.remove_persona_from_all_rooms_sync(id);
                            for sid in orphan_sids {
                                let _ = self
                                    .kernel
                                    .session_manager
                                    .delete_session(&SessionId(sid))
                                    .await;
                            }
                        }
                        ApiResponse::success(req.id, serde_json::json!({ "deleted": deleted }))
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_PERSONAS_SET_ENABLED => {
                let Some(id) = req.params.get("persona_id").and_then(|v| v.as_str()) else {
                    return ApiResponse::error(req.id, "Missing 'persona_id'");
                };
                let Some(enabled) = req.params.get("enabled").and_then(|v| v.as_bool()) else {
                    return ApiResponse::error(req.id, "Missing 'enabled' boolean");
                };
                match personas.set_persona_enabled(id, enabled).await {
                    Ok(()) => ApiResponse::success(
                        req.id,
                        serde_json::json!({ "persona_id": id, "enabled": enabled }),
                    ),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_PERSONAS_TEMPLATES_LIST => {
                let templates =
                    crate::application::packs::workbench_catalog::filter_enabled_superbot_templates(
                        store,
                    );
                ApiResponse::success(req.id, serde_json::json!({ "templates": templates }))
            }
            METHOD_PERSONAS_TEMPLATES_GET => {
                let Some(id) = req.params.get("template_id").and_then(|v| v.as_str()) else {
                    return ApiResponse::error(req.id, "Missing 'template_id'");
                };
                let enabled =
                    crate::application::packs::workbench_catalog::enabled_template_workbenches(
                        store,
                    );
                match custos_contracts::oi::builtin_superbot_templates()
                    .into_iter()
                    .find(|t| t.id == id)
                {
                    Some(t)
                        if crate::application::packs::workbench_catalog::template_is_enabled(
                            &t, &enabled,
                        ) =>
                    {
                        ApiResponse::success(req.id, serde_json::json!({ "template": t }))
                    }
                    Some(t) => ApiResponse::error(
                        req.id,
                        format!(
                            "pack_disabled: Template '{id}' belongs to disabled workbench '{}'",
                            t.workbench.as_str()
                        ),
                    ),
                    None => ApiResponse::error(req.id, format!("Template '{id}' not found")),
                }
            }
            METHOD_PERSONAS_ITEMS_LIST
            | METHOD_PERSONAS_ITEMS_RESOLVE
            | METHOD_PERSONAS_ITEMS_BATCH_RESOLVE
            | METHOD_PERSONAS_ITEMS_PENDING_PAYLOAD => self.handle_persona_triage(req, store).await,
            METHOD_PERSONAS_THREADS_LIST => self.handle_persona_threads_list(req, store).await,
            METHOD_PERSONAS_ROOMS_CREATE
            | METHOD_PERSONAS_ROOMS_LIST
            | METHOD_PERSONAS_ROOMS_UPDATE
            | METHOD_PERSONAS_ROOMS_POST_MESSAGE
            | METHOD_PERSONAS_ROOMS_HISTORY
            | METHOD_PERSONAS_ROOMS_DELETE
            | METHOD_PERSONAS_ROOMS_STOP
            | METHOD_PERSONAS_ROOMS_CLEAR => self.handle_persona_rooms(req, store).await,
            unknown => ApiResponse::error(req.id, format!("Unknown persona method: {unknown}")),
        }
    }

    async fn handle_persona_ask(
        &self,
        req: ApiRequest,
        store: &custos_storage::SqliteTaskStore,
    ) -> ApiResponse {
        let params: AskPersonaParams = match serde_json::from_value(req.params) {
            Ok(p) => p,
            Err(e) => return ApiResponse::error(req.id, format!("Invalid ask params: {e}")),
        };
        let clean_persona_id = params.persona_id.trim().trim_start_matches('@');
        let profile = match store.personas().get_persona(clean_persona_id).await {
            Ok(Some(p)) => p,
            Ok(None) => {
                return ApiResponse::error(
                    req.id,
                    format!("Persona '{clean_persona_id}' not found"),
                )
            }
            Err(e) => return ApiResponse::error(req.id, e.to_string()),
        };

        let caller = CallerIdentity {
            sender_id: params.sender_id.unwrap_or_else(|| "owner".into()),
            scope: params
                .caller_scope
                .unwrap_or_else(|| "owner_desktop".into()),
            is_paired_owner: params.is_paired_owner.unwrap_or(true),
        };
        let workbench = params
            .workbench
            .unwrap_or_else(|| profile.default_workbench.clone());
        let requested_risk = params.requested_risk.unwrap_or(RiskLevel::Low);
        let query = RecallQuery {
            text: params.prompt.clone(),
            limit: 5,
            token_budget: Some(1024),
        };
        let scope = MemoryScope {
            persona_scope: Some(profile.memory_scope.0.clone()),
            ..Default::default()
        };
        let recalled = store
            .memory()
            .recall_context(&query, &scope)
            .await
            .unwrap_or_default();

        let (dm_room_id, default_thread_title) = match threads::resolve_ask_thread_target(
            &profile,
            params.thread_id.as_deref(),
            params.thread_title.as_deref(),
            &params.prompt,
        ) {
            Ok(pair) => pair,
            Err(msg) => return ApiResponse::error(req.id, msg),
        };
        let dm_room = match store.personas().get_room(&dm_room_id).await {
            Ok(Some(r)) => Some(r),
            _ => {
                let home_sess = self
                    .kernel
                    .session_manager
                    .create_session(SessionMode::Assisted)
                    .await;
                let now_str = Utc::now().to_rfc3339();
                let new_dm = custos_contracts::oi::PersonaRoom {
                    id: dm_room_id.clone(),
                    title: default_thread_title,
                    member_persona_ids: vec![profile.id.clone()],
                    default_workbench: Some(profile.default_workbench.clone()),
                    workspace_id: params.workspace_id.clone(),
                    active_session_id: Some(home_sess.id.0.clone()),
                    allow_bot_handoff: false,
                    max_handoff_depth: 3,
                    created_at: now_str.clone(),
                    updated_at: now_str,
                };
                store
                    .personas()
                    .ensure_room_sync(&new_dm)
                    .ok()
                    .or(Some(new_dm))
            }
        };
        let home_session_id = dm_room.as_ref().and_then(|r| r.active_session_id.clone());

        let recent_dm: Vec<_> = store
            .personas()
            .list_room_messages(&dm_room_id, 12)
            .await
            .unwrap_or_default()
            .into_iter()
            .filter(|m| !model_routing::is_error_room_message(m))
            .collect();
        let prompt_with_history = if recent_dm.is_empty() {
            params.prompt.clone()
        } else {
            let start = recent_dm.len().saturating_sub(8);
            let hist_lines: Vec<String> = recent_dm[start..]
                .iter()
                .map(|m| format!("{}: {}", m.sender, m.content))
                .collect();
            format!(
                "[Recent 1-1 Conversation History]\n{}\n\n[Current Request]\n{}",
                hist_lines.join("\n"),
                params.prompt
            )
        };

        let memory_lines: Vec<String> = recalled.iter().map(|m| m.content.clone()).collect();
        let spill_refs = blackboard::load_blackboard_spill_refs(store, None, Some(&dm_room_id), 10);
        let (static_sys, dynamic_prompt, _) = model_routing::assemble_split_persona_prompt(
            &profile,
            &memory_lines,
            &spill_refs,
            &prompt_with_history,
            false,
        );
        let actor_id = format!("persona:{}", profile.id);
        let default_budget =
            model_routing::default_persona_budget_tokens(Some(&profile), &actor_id);

        let mut task = match self
            .kernel
            .task_service
            .execute_create(custos_engine::CreateTask {
                title: format!("[{}] {}", profile.name, params.prompt),
                metadata: Some(serde_json::json!({
                    "kind": "conversation_chat_turn",
                    "persona_id": profile.id,
                    "room_id": dm_room_id,
                })),
                contract: None,
            })
            .await
        {
            Ok((t, _)) => t,
            Err(e) => return ApiResponse::error(req.id, e.to_string()),
        };

        let exec_reg = HarnessExecutorRegistry {
            harnesses: &self.env.harnesses,
        };
        let snapshot = match DecisionSnapshotExtractor::extract_snapshot_with_executors(
            &task,
            None,
            Some(&exec_reg),
            None,
            default_budget,
            5.0,
        )
        .await
        {
            Ok(s) => s,
            Err(e) => return ApiResponse::error(req.id, e.to_string()),
        };

        let oi = OiEngine::new();
        let (proposal, authority) = match PersonaDispatcher::plan_for_persona(
            &profile,
            &caller,
            &workbench,
            requested_risk,
            &snapshot,
            &oi,
        )
        .await
        {
            Ok(res) => res,
            Err(e) => return ApiResponse::error(req.id, e.to_string()),
        };

        let (revision, placements) = PlanCompiler::compile_with_placements(&proposal, 1);
        let _ = store.decisions().save_decision(&DecisionRecord::new(
            snapshot.clone(),
            proposal.clone(),
            0,
        ));
        let _ = store
            .workflow_revisions()
            .save_revision(&revision, &placements);

        if authority.requires_biometric_approval {
            let now = Utc::now().to_rfc3339();
            let item = PersonaItem {
                id: new_id("pitem"),
                persona_id: profile.id.clone(),
                bucket: PersonaItemBucket::NeedsYou,
                kind: PersonaItemKind::PermitApproval,
                title: format!("Approval needed for {}", profile.name),
                summary: params.prompt.clone(),
                ask_questions: Vec::new(),
                source_ref: None,
                task_id: Some(task.id.clone()),
                run_id: None,
                priority: 100,
                payload_json: serde_json::json!({
                    "workbench": workbench.as_str(),
                    "workspace_id": params.workspace_id,
                }),
                created_at: now.clone(),
                updated_at: now,
                resolved_at: None,
            };
            let _ = store.personas().upsert_item(&item).await;
            let _ = store.personas().store_pending_payload_sync(
                &custos_contracts::oi::PendingDispatchPayload {
                    item_id: item.id.clone(),
                    revision_id: revision.revision_id.clone(),
                    prompt_snapshot: dynamic_prompt.clone(),
                    persona_id: profile.id.clone(),
                    workspace_id: params.workspace_id.clone(),
                    created_at: item.created_at.clone(),
                },
            );
            let _ = self
                .kernel
                .event_bus
                .send(DaemonBroadcastEvent::PersonaItemUpdated {
                    persona_id: profile.id.clone(),
                    item_id: item.id.clone(),
                    bucket: "needs_you".into(),
                });
            if let Some(ref dev_id) = params.device_id {
                notify_persona_needs_you(
                    self.kernel.push_gateway.as_ref(),
                    dev_id,
                    PushCategory::PermitApproval,
                    1,
                )
                .await;
            }
            return ApiResponse::success(
                req.id,
                serde_json::json!({
                    "status": "awaiting_biometric_approval",
                    "item": item,
                    "task_id": task.id,
                    "topology": proposal.chosen_topology,
                    "recalled_memory_count": recalled.len(),
                }),
            );
        }

        let (resolved_ws_id, resolved_ws_root) = self
            .resolve_optional_persona_workspace(&req.id, params.workspace_id.as_deref())
            .await;
        let (resolved_model, resolved_account, resolved_effort) = self
            .resolve_persona_model_and_account(
                Some(&profile),
                params.model.as_deref(),
                params.provider_account_id.as_deref(),
                params.reasoning_effort.as_deref(),
            );

        let allocated_budget = revision
            .nodes
            .first()
            .map(|n| n.allocated_budget_tokens)
            .filter(|b| *b > 0)
            .unwrap_or(default_budget);
        let oi_explain = custos_engine::orchestration::oi::ExplainService::explain(&snapshot)
            .ok()
            .and_then(|e| serde_json::to_value(e).ok());
        let nodes_json: Vec<serde_json::Value> = revision
            .nodes
            .iter()
            .map(|n| {
                serde_json::json!({
                    "node_id": n.node_id, "step_name": n.step_name, "role": n.role,
                    "allocated_budget_tokens": n.allocated_budget_tokens, "status": "active",
                })
            })
            .collect();
        let mut verified_facts = memory_lines;
        verified_facts.extend(spill_refs);
        let dual_ledger = serde_json::json!({
            "objective": params.prompt, "topology": proposal.chosen_topology,
            "allocated_budget_tokens": allocated_budget, "nodes": nodes_json,
            "verified_facts": verified_facts,
        });
        if let Some(ref ex) = oi_explain {
            task.metadata["oi_explain"] = ex.clone();
        }
        task.metadata["dual_ledger"] = dual_ledger.clone();
        if let Err(err) = store.tasks().save_task(&task) {
            return ApiResponse::error(req.id, format!("Failed saving task '{}': {err}", task.id));
        }

        let dm_seq = store.personas().next_room_sequence_sync(&dm_room_id).ok();
        let mut run_id: Option<String> = None;
        let mut execution_mode = "single_run";
        if let Some(ref workflow) = self.kernel.workflow {
            let mut cmd = StartRunCommand::new(task.id.clone(), actor_id)
                .with_prompt(dynamic_prompt)
                .with_workflow_revision(revision.revision_id.clone())
                .with_room_id(dm_room_id.clone())
                .with_preferred_mode("model");
            cmd.system_prompt = Some(static_sys);
            cmd.allocated_budget_tokens = Some(allocated_budget);
            cmd.persona_id = Some(profile.id.clone());
            cmd.room_seq = dm_seq;
            cmd.session_id = home_session_id.clone();
            cmd.model = resolved_model;
            cmd.provider_account_id = resolved_account;
            cmd.reasoning_effort = resolved_effort;
            cmd.workspace_id = resolved_ws_id;
            cmd.workspace_root = resolved_ws_root;
            crate::application::skills::prepend_skill_and_agents_overlay(
                Some(store),
                Some(params.prompt.as_str()),
                cmd.workspace_root.as_deref(),
                &mut cmd.domain_context_overlay,
            );
            if revision.nodes.len() > 1 {
                if let Err(conflict) =
                    custos_engine::orchestration::oi::WriteSetConflictChecker::check_conflicts(
                        &revision.nodes,
                        &revision.dependencies,
                        Some(&placements),
                    )
                {
                    return ApiResponse::error(
                        req.id,
                        format!("Write-set conflict blocked multi-node plan: {conflict}"),
                    );
                }
                execution_mode = "multi_node_dag";
                model_routing::spawn_multi_node_persona_dag(
                    workflow.clone(),
                    cmd,
                    revision.clone(),
                    placements,
                    store.clone(),
                    self.kernel.event_bus.clone(),
                    profile.id.clone(),
                    task.id.clone(),
                );
            } else {
                match workflow.start_run_background(cmd).await {
                    Ok(handle) => {
                        model_routing::persist_run_oi_and_dual_ledger(
                            store,
                            &handle.run_id,
                            oi_explain.as_ref(),
                            &dual_ledger,
                        );
                        run_id = Some(handle.run_id);
                    }
                    Err(e) => {
                        return ApiResponse::error(
                            req.id,
                            format!("Failed to start persona run: {e}"),
                        );
                    }
                }
            }
        }

        // Persist owner's 1-1 prompt after run validation/launch succeeds so failed pre-checks never orphan duplicates.
        let owner_msg = custos_contracts::oi::PersonaRoomMessage {
            id: new_id("pmsg"),
            room_id: dm_room_id.clone(),
            sender: caller.sender_id.clone(),
            sender_kind: custos_contracts::oi::PersonaRoomSenderKind::Owner,
            target_persona_id: Some(profile.id.clone()),
            root_request_id: None,
            content: params.prompt.clone(),
            task_id: Some(task.id.clone()),
            run_id: run_id.clone(),
            metadata: None,
            created_at: Utc::now().to_rfc3339(),
        };
        let _ = store.personas().append_room_message(&owner_msg).await;
        rooms::dual_write_room_turn(store, home_session_id.as_deref(), &owner_msg, "user");
        let _ = self
            .kernel
            .event_bus
            .send(DaemonBroadcastEvent::PersonaRoomMessageAdded {
                room_id: dm_room_id.clone(),
                message_id: owner_msg.id.clone(),
                persona_id: profile.id.clone(),
            });

        ApiResponse::success(
            req.id,
            serde_json::json!({
                "status": "dispatched",
                "execution_mode": execution_mode,
                "task_id": task.id,
                "run_id": run_id,
                "session_id": home_session_id,
                "dm_room_id": dm_room_id,
                "thread_id": dm_room_id,
                "topology": proposal.chosen_topology,
                "revision_id": revision.revision_id,
                "recalled_memory_count": recalled.len(),
                "oi_explain": oi_explain,
                "dual_ledger": dual_ledger,
            }),
        )
    }
}
