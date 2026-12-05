use crate::api::contexts::DaemonBroadcastEvent;
use custos_contracts::{MemoryPort, PersonaRegistryPort};
use crate::api::*;
use crate::custos_local_api::*;
use chrono::Utc;
use custos_contracts::oi::PersonaItemKind;
use custos_contracts::{PersonaTriagePort, StartRunCommand};

impl LocalApiDispatcher {
    pub(super) async fn handle_persona_triage(
        &self,
        req: ApiRequest,
        store: &custos_storage::SqliteTaskStore,
    ) -> ApiResponse {
        match req.method.as_str() {
            METHOD_PERSONAS_ITEMS_LIST => {
                let params: ListPersonaItemsParams = match serde_json::from_value(req.params) {
                    Ok(p) => p,
                    Err(e) => return ApiResponse::error(req.id, format!("Invalid list params: {e}")),
                };
                let items = if let Some(limit) = params.limit {
                    store.personas().list_recent_items_sync(
                        params.persona_id.as_deref(),
                        params.bucket,
                        limit.clamp(1, 200),
                    )
                } else {
                    store.personas().list_items(params.persona_id.as_deref(), params.bucket).await
                };
                match items {
                    Ok(items) => ApiResponse::success(req.id, serde_json::json!({ "items": items })),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_PERSONAS_ITEMS_RESOLVE => {
                let params: ResolvePersonaItemParams = match serde_json::from_value(req.params) {
                    Ok(p) => p,
                    Err(e) => {
                        return ApiResponse::error(req.id, format!("Invalid resolve params: {e}"))
                    }
                };
                let item = match store.personas().get_item(&params.item_id).await {
                    Ok(Some(i)) => i,
                    Ok(None) => {
                        return ApiResponse::error(
                            req.id,
                            format!("Persona item '{}' not found", params.item_id),
                        )
                    }
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                };

                let decision = params.decision.as_str();
                if !matches!(
                    decision,
                    "accept" | "approve" | "dismiss" | "reject" | "start" | "answer"
                ) {
                    return ApiResponse::error(
                        req.id,
                        format!("Invalid triage decision '{}'; expected accept, dismiss, start, or answer", params.decision),
                    );
                }
                let is_accept = matches!(decision, "accept" | "approve");
                if decision == "answer" && params.selected_options.is_empty() {
                    return ApiResponse::error(
                        req.id,
                        "Decision 'answer' requires non-empty selected_options",
                    );
                }

                // Sync authoritative source-of-truth table if linked
                if let Some(ref src) = item.source_ref {
                    if src.source_kind == "memory_proposal" {
                        if let Err(e) = store.memory().resolve_proposal(&src.source_id, is_accept) {
                            return ApiResponse::error(req.id, e.to_string());
                        }
                        let _ = self.kernel.event_bus.send(
                            DaemonBroadcastEvent::MemoryProposalResolved {
                                proposal_id: src.source_id.clone(),
                                accept: is_accept,
                            },
                        );
                    } else if src.source_kind == "hook_permission" {
                        if let Err(e) = self.kernel.hook_channel.resolve(&src.source_id, is_accept, None) {
                            return ApiResponse::error(req.id, e.to_string());
                        }
                        let _ = self.kernel.event_bus.send(
                            DaemonBroadcastEvent::HookPermissionResolved {
                                request_id: src.source_id.clone(),
                                allow: is_accept,
                            },
                        );
                    }
                }

                // If starting an UpNext finding or PermitApproval (accept or answer), dispatch a governed task + background run
                let mut started_task_id: Option<String> = None;
                if (is_accept || decision == "answer") && item.kind == PersonaItemKind::PermitApproval {
                    if let Ok(Some(payload)) = store.personas().load_pending_payload_sync(&params.item_id) {
                        let task_id = if let Some(ref existing_tid) = item.task_id {
                            existing_tid.clone()
                        } else {
                            match self
                                .kernel
                                .task_service
                                .create_task(format!("[{}] Resumed {}", item.persona_id, item.title))
                                .await
                            {
                                Ok(t) => t.id,
                                Err(e) => return ApiResponse::error(req.id, e.to_string()),
                            }
                        };
                        started_task_id = Some(task_id.clone());
                        if let Some(ref workflow) = self.kernel.workflow {
                            let resumed_prompt = if !params.selected_options.is_empty() {
                                format!(
                                    "{}\n\n[Owner Answer]\n{}",
                                    payload.prompt_snapshot,
                                    params.selected_options.join(", ")
                                )
                            } else {
                                payload.prompt_snapshot
                            };
                            let dm_room_id = format!("dm:{}", payload.persona_id);
                            let dm_session_id = store
                                .personas()
                                .get_room_sync(&dm_room_id)
                                .ok()
                                .flatten()
                                .and_then(|r| r.active_session_id);
                            let mut cmd = StartRunCommand::new(
                                task_id,
                                format!("persona:{}", payload.persona_id),
                            )
                            .with_prompt(resumed_prompt)
                            .with_workflow_revision(payload.revision_id.clone())
                            .with_room_id(dm_room_id)
                            .with_preferred_mode("model");
                            cmd.persona_id = Some(payload.persona_id);
                            if let Some(sid) = dm_session_id {
                                cmd = cmd.with_session_id(sid);
                            }
                            let (default_model, default_account) = self.resolve_default_model_and_account();
                            cmd.model = default_model;
                            cmd.provider_account_id = default_account;
                            if let Some(ws_id) = payload.workspace_id.or_else(|| {
                                item.payload_json
                                    .get("workspace_id")
                                    .and_then(|v| v.as_str())
                                    .map(str::to_string)
                            }) {
                                cmd = cmd.with_workspace_id(ws_id);
                            }
                            let multi_node = store
                                .workflow_revisions()
                                .get_revision(&payload.revision_id)
                                .ok()
                                .flatten()
                                .filter(|rev| rev.nodes.len() > 1);
                            if let Some(rev) = multi_node {
                                let placements = store
                                    .workflow_revisions()
                                    .get_placements_for_revision(&rev.revision_id)
                                    .unwrap_or_default();
                                let wf = workflow.clone();
                                tokio::spawn(async move {
                                    if let Err(err) =
                                        custos_engine::orchestration::oi::PersonaPlanRunner::execute_plan(
                                            wf,
                                            cmd,
                                            &rev,
                                            placements,
                                        )
                                        .await
                                    {
                                        tracing::warn!(revision_id = %rev.revision_id, error = %err, "Resumed PersonaPlanRunner failed");
                                    }
                                });
                            } else if let Err(e) = workflow.start_run_background(cmd).await {
                                return ApiResponse::error(
                                    req.id,
                                    format!("Failed to resume persona run: {e}"),
                                );
                            }
                        }
                        let _ = store.personas().delete_pending_payload_sync(&params.item_id);
                    } else if decision == "answer"
                        && item
                            .source_ref
                            .as_ref()
                            .map(|s| s.source_kind == "ask_user")
                            .unwrap_or(false)
                    {
                        let room_id = item
                            .payload_json
                            .get("room_id")
                            .and_then(|v| v.as_str())
                            .map(str::to_string)
                            .unwrap_or_else(|| format!("dm:{}", item.persona_id));
                        let session_id = store
                            .personas()
                            .get_room_sync(&room_id)
                            .ok()
                            .flatten()
                            .and_then(|r| r.active_session_id);
                        if let Ok(task) = self
                            .kernel
                            .task_service
                            .create_task(format!("[{}] Answer: {}", item.persona_id, item.title))
                            .await
                        {
                            started_task_id = Some(task.id.clone());
                            if let Some(ref workflow) = self.kernel.workflow {
                                let answer_prompt = format!(
                                    "[Owner Answer to '{}']\nSelected: {}\n\nContinue your previous task using this decision.",
                                    item.title,
                                    params.selected_options.join(", ")
                                );
                                let mut cmd = StartRunCommand::new(
                                    task.id,
                                    format!("persona:{}", item.persona_id),
                                )
                                .with_prompt(answer_prompt)
                                .with_room_id(room_id)
                                .with_preferred_mode("model");
                                cmd.persona_id = Some(item.persona_id.clone());
                                if let Some(sid) = session_id {
                                    cmd = cmd.with_session_id(sid);
                                }
                                if let Some(ws_id) = item
                                    .payload_json
                                    .get("workspace_id")
                                    .and_then(|v| v.as_str())
                                    .map(str::to_string)
                                {
                                    cmd = cmd.with_workspace_id(ws_id);
                                }
                                let (default_model, default_account) =
                                    self.resolve_default_model_and_account();
                                cmd.model = default_model;
                                cmd.provider_account_id = default_account;
                                let _ = workflow.start_run_background(cmd).await;
                            }
                        }
                    }
                } else if (decision == "dismiss" || decision == "reject")
                    && item.kind == PersonaItemKind::PermitApproval
                {
                    if let (Some(ref run_id), Some(ref workflow)) =
                        (&item.run_id, &self.kernel.workflow)
                    {
                        let _ = workflow
                            .request_cancel(run_id, "Approval dismissed by owner")
                            .await;
                    }
                } else if (decision == "start" || is_accept)
                    && item.kind == PersonaItemKind::LookAroundFinding
                {
                    let ask_prompt = item
                        .payload_json
                        .get("ask")
                        .and_then(|v| v.as_str())
                        .unwrap_or(&item.summary)
                        .to_string();
                    let effective_prompt = match store.personas().get_persona(&item.persona_id).await {
                        Ok(Some(profile)) => {
                            let recalled = store
                                .memory()
                                .recall_context(
                                    &custos_contracts::RecallQuery {
                                        text: ask_prompt.clone(),
                                        limit: 5,
                                        token_budget: Some(1024),
                                    },
                                    &custos_contracts::MemoryScope {
                                        persona_scope: Some(profile.memory_scope.0.clone()),
                                        ..Default::default()
                                    },
                                )
                                .await
                                .unwrap_or_default();
                            let mem: Vec<String> = recalled.into_iter().map(|m| m.content).collect();
                            custos_engine::orchestration::oi::PersonaContextAssembler::assemble(
                                &profile,
                                &mem,
                                &[],
                                &ask_prompt,
                                true,
                            )
                            .prompt
                        }
                        _ => ask_prompt,
                    };
                    if let Ok(task) = self
                        .kernel
                        .task_service
                        .create_task(format!("[{}] {}", item.persona_id, item.title))
                        .await
                    {
                        started_task_id = Some(task.id.clone());
                        if let Some(ref workflow) = self.kernel.workflow {
                            let mut cmd = StartRunCommand::new(
                                task.id.clone(),
                                format!("persona:{}", item.persona_id),
                            )
                            .with_prompt(effective_prompt)
                            .with_room_id(format!("dm:{}", item.persona_id));
                            cmd.persona_id = Some(item.persona_id.clone());
                            let (default_model, default_account) = self.resolve_default_model_and_account();
                            cmd.model = default_model;
                            cmd.provider_account_id = default_account;
                            let _ = workflow.start_run_background(cmd).await;
                        }
                    }
                } else if item.kind == PersonaItemKind::PermitApproval {
                    let _ = store.personas().delete_pending_payload_sync(&params.item_id);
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
                match resolve_res {
                    Ok(()) => {
                        let _ = self
                            .kernel
                            .event_bus
                            .send(DaemonBroadcastEvent::PersonaItemUpdated {
                                persona_id: item.persona_id,
                                item_id: params.item_id.clone(),
                                bucket: "handled".into(),
                            });
                        ApiResponse::success(
                            req.id,
                            serde_json::json!({
                                "item_id": params.item_id,
                                "decision": params.decision,
                                "selected_options": params.selected_options,
                                "started_task_id": started_task_id,
                                "status": "handled"
                            }),
                        )
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_PERSONAS_ITEMS_PENDING_PAYLOAD => {
                let Some(item_id) = req.params.get("item_id").and_then(|v| v.as_str()) else {
                    return ApiResponse::error(req.id, "Missing 'item_id'");
                };
                match store.personas().load_pending_payload_sync(item_id) {
                    Ok(payload) => ApiResponse::success(req.id, serde_json::json!({ "payload": payload })),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            unknown => ApiResponse::error(req.id, format!("Unknown triage method: {unknown}")),
        }
    }
}
