//! Sovereign Personas RPC handlers (`v1.personas.*`).

mod look_around;
mod observer;
mod rooms;
mod tidy_up;
mod triage;

#[cfg(test)]
mod tests;

pub(crate) use look_around::PersonaLookAroundService;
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
    new_id, DecisionRecord, ExecutorDescriptor, ExecutorRegistryPort, MemoryPort, MemoryScope,
    PersonaRegistryPort, PersonaTriagePort, RecallQuery, StartRunCommand,
};
use custos_engine::orchestration::oi::{
    DecisionSnapshotExtractor, OiEngine, PersonaDispatcher, PersonaPlanRunner, PlanCompiler,
};
use custos_contracts::{PersonaRoomPort, SessionMode};
use custos_protocol::relay::PushCategory;

pub(crate) struct HarnessExecutorRegistry<'a> {
    pub(crate) harnesses: &'a custos_integrations::harness::HarnessRegistry,
}

impl ExecutorRegistryPort for HarnessExecutorRegistry<'_> {
    fn list_available_executors(&self) -> Vec<ExecutorDescriptor> {
        let mut ids: Vec<String> = self
            .harnesses
            .runtimes()
            .keys()
            .filter(|k| k.as_str() != "governed-agent-runtime")
            .cloned()
            .collect();
        ids.sort();
        if ids.is_empty() {
            ids.push("custos-agent".to_string());
        }
        ids.into_iter()
            .map(|harness_id| ExecutorDescriptor {
                harness_id,
                supports_worktree: true,
                supports_read_only: true,
            })
            .collect()
    }
}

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
                    Ok(Some(p)) => ApiResponse::success(req.id, serde_json::json!({ "persona": p })),
                    Ok(None) => ApiResponse::error(req.id, format!("Persona '{id}' not found")),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_PERSONAS_UPSERT => {
                let profile: AgentPersonaProfile = match serde_json::from_value(req.params) {
                    Ok(p) => p,
                    Err(e) => return ApiResponse::error(req.id, format!("Invalid persona profile: {e}")),
                };
                match personas.upsert_persona(&profile).await {
                    Ok(()) => ApiResponse::success(req.id, serde_json::json!({ "persona": profile })),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_PERSONAS_ASK => self.handle_persona_ask(req, store).await,
            METHOD_PERSONAS_DELETE => {
                let Some(id) = req.params.get("persona_id").and_then(|v| v.as_str()) else {
                    return ApiResponse::error(req.id, "Missing 'persona_id'");
                };
                match personas.delete_persona_sync(id) {
                    Ok(deleted) => {
                        if deleted {
                            let _ = personas.delete_room_sync(&format!("dm:{id}"));
                            let _ = personas.remove_persona_from_all_rooms_sync(id);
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
                    Ok(()) => ApiResponse::success(req.id, serde_json::json!({ "persona_id": id, "enabled": enabled })),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_PERSONAS_TEMPLATES_LIST => {
                let templates = custos_contracts::oi::builtin_superbot_templates();
                ApiResponse::success(req.id, serde_json::json!({ "templates": templates }))
            }
            METHOD_PERSONAS_TEMPLATES_GET => {
                let Some(id) = req.params.get("template_id").and_then(|v| v.as_str()) else {
                    return ApiResponse::error(req.id, "Missing 'template_id'");
                };
                match custos_contracts::oi::builtin_superbot_templates().into_iter().find(|t| t.id == id) {
                    Some(t) => ApiResponse::success(req.id, serde_json::json!({ "template": t })),
                    None => ApiResponse::error(req.id, format!("Template '{id}' not found")),
                }
            }
            METHOD_PERSONAS_ITEMS_LIST
            | METHOD_PERSONAS_ITEMS_RESOLVE
            | METHOD_PERSONAS_ITEMS_PENDING_PAYLOAD => {
                self.handle_persona_triage(req, store).await
            }
            METHOD_PERSONAS_ROOMS_CREATE
            | METHOD_PERSONAS_ROOMS_LIST
            | METHOD_PERSONAS_ROOMS_UPDATE
            | METHOD_PERSONAS_ROOMS_POST_MESSAGE
            | METHOD_PERSONAS_ROOMS_HISTORY
            | METHOD_PERSONAS_ROOMS_DELETE
            | METHOD_PERSONAS_ROOMS_STOP => self.handle_persona_rooms(req, store).await,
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
        let profile = match store.personas().get_persona(&params.persona_id).await {
            Ok(Some(p)) => p,
            Ok(None) => {
                return ApiResponse::error(req.id, format!("Persona '{}' not found", params.persona_id))
            }
            Err(e) => return ApiResponse::error(req.id, e.to_string()),
        };

        let caller = CallerIdentity {
            sender_id: params.sender_id.unwrap_or_else(|| "owner".into()),
            scope: params.caller_scope.unwrap_or_else(|| "owner_desktop".into()),
            is_paired_owner: params.is_paired_owner.unwrap_or(true),
        };
        let workbench = params
            .workbench
            .unwrap_or_else(|| profile.default_workbench.clone());
        let requested_risk = params.requested_risk.unwrap_or(RiskLevel::Low);

        let recalled = store
            .memory()
            .recall_context(
                &RecallQuery {
                    text: params.prompt.clone(),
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

        let dm_room_id = format!("dm:{}", profile.id);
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
                    title: format!("{} Home", profile.name),
                    member_persona_ids: vec![profile.id.clone()],
                    default_workbench: Some(profile.default_workbench.clone()),
                    active_session_id: Some(home_sess.id.0.clone()),
                    allow_bot_handoff: false,
                    max_handoff_depth: 3,
                    created_at: now_str.clone(),
                    updated_at: now_str,
                };
                store.personas().ensure_room_sync(&new_dm).ok().or(Some(new_dm))
            }
        };
        let home_session_id = dm_room
            .as_ref()
            .and_then(|r| r.active_session_id.clone());

        let recent_dm = store
            .personas()
            .list_room_messages(&dm_room_id, 8)
            .await
            .unwrap_or_default();
        let prompt_with_history = if recent_dm.is_empty() {
            params.prompt.clone()
        } else {
            let hist_lines: Vec<String> = recent_dm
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
        let assembled = custos_engine::orchestration::oi::PersonaContextAssembler::assemble(
            &profile,
            &memory_lines,
            &[],
            &prompt_with_history,
            false,
        );

        let task = match self
            .kernel
            .task_service
            .create_task(format!("[{}] {}", profile.name, params.prompt))
            .await
        {
            Ok(t) => t,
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
            50_000,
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
                    prompt_snapshot: assembled.prompt.clone(),
                    persona_id: profile.id.clone(),
                    workspace_id: params.workspace_id.clone(),
                    created_at: item.created_at.clone(),
                },
            );
            let _ = self.kernel.event_bus.send(DaemonBroadcastEvent::PersonaItemUpdated {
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

        // Persist owner's 1-1 prompt in the bot's SQLite DM room timeline
        let dm_seq = store
            .personas()
            .next_room_sequence_sync(&dm_room_id)
            .ok();
        let owner_msg = custos_contracts::oi::PersonaRoomMessage {
            id: new_id("pmsg"),
            room_id: dm_room_id.clone(),
            sender: caller.sender_id.clone(),
            sender_kind: custos_contracts::oi::PersonaRoomSenderKind::Owner,
            target_persona_id: Some(profile.id.clone()),
            root_request_id: None,
            content: params.prompt.clone(),
            task_id: Some(task.id.clone()),
            run_id: None,
            metadata: None,
            created_at: Utc::now().to_rfc3339(),
        };
        let _ = store.personas().append_room_message(&owner_msg).await;
        let _ = self
            .kernel
            .event_bus
            .send(DaemonBroadcastEvent::PersonaRoomMessageAdded {
                room_id: dm_room_id.clone(),
                message_id: owner_msg.id.clone(),
                persona_id: profile.id.clone(),
            });

        let mut run_id: Option<String> = None;
        let mut execution_mode = "single_run";
        if let Some(ref workflow) = self.kernel.workflow {
            let mut cmd = StartRunCommand::new(task.id.clone(), format!("persona:{}", profile.id))
                .with_prompt(assembled.prompt.clone())
                .with_workflow_revision(revision.revision_id.clone())
                .with_room_id(dm_room_id.clone())
                .with_preferred_mode("model");
            cmd.persona_id = Some(profile.id.clone());
            cmd.room_seq = dm_seq;
            if let Some(ref sid) = home_session_id {
                cmd = cmd.with_session_id(sid.clone());
            }
            let (default_model, default_account) = self.resolve_default_model_and_account();
            if cmd.model.is_none() {
                cmd.model = default_model;
            }
            if cmd.provider_account_id.is_none() {
                cmd.provider_account_id = default_account;
            }
            if let Some(ws_id) = params.workspace_id {
                cmd = cmd.with_workspace_id(ws_id);
            }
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
                let wf = workflow.clone();
                let rev = revision.clone();
                let store_c = store.clone();
                let bus_c = self.kernel.event_bus.clone();
                let pid_c = profile.id.clone();
                let tid_c = task.id.clone();
                tokio::spawn(async move {
                    if let Err(err) = PersonaPlanRunner::execute_plan(wf, cmd, &rev, placements).await
                    {
                        tracing::warn!(revision_id = %rev.revision_id, error = %err, "PersonaPlanRunner DAG execution failed");
                        let outbox_entries = custos_contracts::OutboxPort::list_by_status(
                            store_c.outbox(),
                            custos_contracts::OutboxStatus::Uncertain,
                        )
                        .await
                        .unwrap_or_default()
                        .into_iter()
                        .filter(|e| e.task_id == tid_c)
                        .collect::<Vec<_>>();
                        let brief = custos_engine::orchestration::oi::Replanner::create_brief(
                            &tid_c,
                            &rev,
                            custos_contracts::oi::ReplanTrigger::TestFailure,
                            None,
                            &err.to_string(),
                            &outbox_entries,
                        );
                        let now = Utc::now().to_rfc3339();
                        let item = PersonaItem {
                            id: new_id("pitem"),
                            persona_id: pid_c.clone(),
                            bucket: PersonaItemBucket::NeedsYou,
                            kind: PersonaItemKind::TaskResult,
                            title: format!("DAG stalled / replan needed ({})", rev.revision_id),
                            summary: match &brief {
                                Ok(b) => b.reason.clone(),
                                Err(_) => err.to_string(),
                            },
                            ask_questions: Vec::new(),
                            source_ref: None,
                            task_id: Some(tid_c.clone()),
                            run_id: None,
                            priority: 95,
                            payload_json: serde_json::json!({
                                "revision_id": rev.revision_id,
                                "replan_brief": brief.ok(),
                            }),
                            created_at: now.clone(),
                            updated_at: now,
                            resolved_at: None,
                        };
                        let _ = store_c.personas().upsert_item(&item).await;
                        let _ = bus_c.send(DaemonBroadcastEvent::PersonaItemUpdated {
                            persona_id: pid_c,
                            item_id: item.id,
                            bucket: "needs_you".into(),
                        });
                    }
                });
            } else {
                match workflow.start_run_background(cmd).await {
                    Ok(handle) => run_id = Some(handle.run_id),
                    Err(e) => {
                        return ApiResponse::error(
                            req.id,
                            format!("Failed to start persona run: {e}"),
                        );
                    }
                }
            }
        }

        let oi_explain = custos_engine::orchestration::oi::ExplainService::explain(&snapshot).ok();

        ApiResponse::success(
            req.id,
            serde_json::json!({
                "status": "dispatched",
                "execution_mode": execution_mode,
                "task_id": task.id,
                "run_id": run_id,
                "session_id": home_session_id,
                "dm_room_id": dm_room_id,
                "topology": proposal.chosen_topology,
                "revision_id": revision.revision_id,
                "recalled_memory_count": recalled.len(),
                "oi_explain": oi_explain,
            }),
        )
    }
}


