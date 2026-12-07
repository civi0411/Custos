use crate::api::*;
use crate::custos_local_api::*;
use custos_contracts::oi::{PersonaItem, PersonaRoleTier};
use custos_contracts::{
    MemoryPort, MemoryScope, PersonaRegistryPort, PersonaTriagePort, RecallQuery, StartRunCommand,
};
use serde::Deserialize;

use super::triage_resume::{ContinuationPiece, SpawnedContinuation};

#[derive(Deserialize)]
struct BatchResolvePersonaItemsParams {
    resolutions: Vec<ResolvePersonaItemParams>,
}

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
                    Err(e) => {
                        return ApiResponse::error(req.id, format!("Invalid list params: {e}"))
                    }
                };
                let items = if let Some(limit) = params.limit {
                    store.personas().list_recent_items_sync(
                        params.persona_id.as_deref(),
                        params.bucket,
                        limit.clamp(1, 200),
                    )
                } else {
                    store
                        .personas()
                        .list_items(params.persona_id.as_deref(), params.bucket)
                        .await
                };
                match items {
                    Ok(items) => {
                        ApiResponse::success(req.id, serde_json::json!({ "items": items }))
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_PERSONAS_ITEMS_RESOLVE => {
                match serde_json::from_value::<ResolvePersonaItemParams>(req.params) {
                    Ok(p) => {
                        self.resolve_triage_batch(&req.id, store, vec![p], false)
                            .await
                    }
                    Err(e) => ApiResponse::error(req.id, format!("Invalid resolve params: {e}")),
                }
            }
            METHOD_PERSONAS_ITEMS_BATCH_RESOLVE => {
                match serde_json::from_value::<BatchResolvePersonaItemsParams>(req.params) {
                    Ok(b) => {
                        self.resolve_triage_batch(&req.id, store, b.resolutions, true)
                            .await
                    }
                    Err(e) => {
                        ApiResponse::error(req.id, format!("Invalid batch_resolve params: {e}"))
                    }
                }
            }
            METHOD_PERSONAS_ITEMS_PENDING_PAYLOAD => {
                let Some(item_id) = req.params.get("item_id").and_then(|v| v.as_str()) else {
                    return ApiResponse::error(req.id, "Missing 'item_id'");
                };
                match store.personas().load_pending_payload_sync(item_id) {
                    Ok(payload) => {
                        ApiResponse::success(req.id, serde_json::json!({ "payload": payload }))
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            unknown => ApiResponse::error(req.id, format!("Unknown triage method: {unknown}")),
        }
    }

    pub(super) async fn spawn_grouped_continuation(
        &self,
        req_id: &str,
        store: &custos_storage::SqliteTaskStore,
        persona_id: &str,
        room_id: &str,
        pieces: Vec<ContinuationPiece>,
    ) -> Result<SpawnedContinuation, ApiResponse> {
        let item_ids: Vec<String> = pieces.iter().map(|p| p.item_id.clone()).collect();
        if let Some(ref wf) = self.kernel.workflow {
            for prev in pieces.iter().filter_map(|p| p.prev_run.as_ref()) {
                let _ = wf
                    .request_cancel(&prev.id, "Superseded by approved continuation")
                    .await;
            }
        }

        let persona_profile = store
            .personas()
            .get_persona(persona_id)
            .await
            .ok()
            .flatten();
        let latest_prev_run = pieces
            .iter()
            .filter_map(|p| p.prev_run.as_ref())
            .max_by_key(|r| r.started_at);
        let checkpoint_messages: Option<Vec<serde_json::Value>> = pieces
            .iter()
            .filter_map(|p| p.prev_run.as_ref())
            .rev()
            .find_map(|r| {
                r.metadata
                    .get("checkpoint_messages")
                    .and_then(|v| v.as_array())
                    .filter(|arr| !arr.is_empty())
                    .cloned()
            });

        let origin_task_id = pieces.iter().find_map(|p| p.task_id.clone());
        let origin_goal = origin_task_id
            .as_deref()
            .and_then(|tid| store.tasks().get_task(tid).ok().flatten())
            .map(|t| t.title);
        let single_pending_rev = (pieces.len() == 1)
            .then(|| {
                pieces[0]
                    .pending_payload
                    .as_ref()
                    .map(|p| p.revision_id.clone())
            })
            .flatten();

        let task_id = match (&single_pending_rev, &origin_task_id) {
            (Some(_), Some(tid)) => tid.clone(),
            _ => {
                self.create_continuation_task(req_id, persona_id, &pieces)
                    .await?
            }
        };
        let session_id = store
            .personas()
            .get_room_sync(room_id)
            .ok()
            .flatten()
            .and_then(|r| r.active_session_id);

        let Some(ref workflow) = self.kernel.workflow else {
            return Ok(SpawnedContinuation {
                task_id: Some(task_id),
                run_id: None,
                session_id,
                item_ids,
            });
        };

        let spill_refs = super::blackboard::load_blackboard_spill_refs(
            store,
            origin_task_id.as_deref(),
            Some(room_id),
            10,
        );
        let fragments_joined: String = pieces
            .iter()
            .map(|p| p.fragment.as_str())
            .collect::<Vec<_>>()
            .join("\n\n");

        let has_pending_snapshot = pieces.iter().any(|p| p.pending_payload.is_some());
        let turn_body = if checkpoint_messages.is_some() || has_pending_snapshot {
            format!("{fragments_joined}\n\nContinue and complete the user's request using these approved actions and decisions.")
        } else {
            let goal_header = origin_goal
                .as_deref()
                .map(|g| format!("[Original Task Goal]\n{g}\n\n"))
                .unwrap_or_default();
            format!("{goal_header}{fragments_joined}\n\nResume your task with full awareness of the original goal and blackboard state above.")
        };

        let actor = format!("persona:{persona_id}");
        let (system_prompt, final_prompt) = if let Some(ref profile) = persona_profile {
            let recalled = store
                .memory()
                .recall_context(
                    &RecallQuery {
                        text: origin_goal.unwrap_or_else(|| turn_body.clone()),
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
            let mem_lines: Vec<String> = recalled.into_iter().map(|m| m.content).collect();
            let (sys, dyn_p, _) = super::model_routing::assemble_split_persona_prompt(
                profile,
                &mem_lines,
                &spill_refs,
                &turn_body,
                false,
            );
            (Some(sys), dyn_p)
        } else if spill_refs.is_empty() {
            (None, turn_body)
        } else {
            (
                None,
                format!(
                    "[CHAIN_OF_RECALL_SPILL_REFS]\n- {}\n\n{turn_body}",
                    spill_refs.join("\n- ")
                ),
            )
        };

        let mut cmd = StartRunCommand::new(task_id.clone(), actor.clone())
            .with_prompt(final_prompt)
            .with_room_id(room_id.to_string())
            .with_preferred_mode("model");
        cmd.system_prompt = system_prompt;
        cmd.checkpoint_messages = checkpoint_messages;
        cmd.persona_id = Some(persona_id.to_string());
        cmd.allocated_budget_tokens = Some(super::model_routing::default_persona_budget_tokens(
            persona_profile.as_ref(),
            &actor,
        ));
        if let Some(ref rev_id) = single_pending_rev {
            cmd = cmd.with_workflow_revision(rev_id.clone());
        }
        if let Some(ref sid) = session_id {
            cmd = cmd.with_session_id(sid.clone());
        }
        if let Some(ws_id) = pieces.iter().find_map(|p| p.workspace_id.clone()) {
            let (_, resolved_root) = self
                .resolve_optional_persona_workspace(req_id, Some(&ws_id))
                .await;
            let ws_root = pieces
                .iter()
                .find_map(|p| p.workspace_root.clone())
                .or(resolved_root);
            cmd = cmd.with_workspace_id(ws_id);
            if let Some(wr) = ws_root {
                cmd = cmd.with_workspace_root(wr);
            }
        }
        let prev_model = latest_prev_run.and_then(|r| {
            r.metadata
                .get("requested_model")
                .and_then(|v| v.as_str())
                .map(String::from)
        });
        let prev_account = latest_prev_run.and_then(|r| {
            r.metadata
                .get("provider_account_id")
                .and_then(|v| v.as_str())
                .map(String::from)
        });
        let (m, a, eff) = self.resolve_persona_model_and_account(
            persona_profile.as_ref(),
            prev_model.as_deref(),
            prev_account.as_deref(),
            None,
        );
        cmd.model = m;
        cmd.provider_account_id = a;
        cmd.reasoning_effort = eff;

        if let Some(rev) = single_pending_rev
            .as_deref()
            .and_then(|rid| store.workflow_revisions().get_revision(rid).ok().flatten())
            .filter(|rev| rev.nodes.len() > 1)
        {
            let placements = store
                .workflow_revisions()
                .get_placements_for_revision(&rev.revision_id)
                .unwrap_or_default();
            let wf = workflow.clone();
            tokio::spawn(async move {
                if let Err(err) = custos_engine::orchestration::oi::PersonaPlanRunner::execute_plan(
                    wf, cmd, &rev, placements,
                )
                .await
                {
                    tracing::warn!(revision_id = %rev.revision_id, error = %err, "Resumed PersonaPlanRunner failed");
                }
            });
            return Ok(SpawnedContinuation {
                task_id: Some(task_id),
                run_id: None,
                session_id,
                item_ids,
            });
        }

        match workflow.start_run_background(cmd).await {
            Ok(h) => Ok(SpawnedContinuation {
                task_id: Some(task_id),
                run_id: Some(h.run_id),
                session_id,
                item_ids,
            }),
            Err(e) => Err(ApiResponse::error(
                req_id,
                format!("Failed to resume persona run: {e}"),
            )),
        }
    }

    async fn create_continuation_task(
        &self,
        req_id: &str,
        persona_id: &str,
        pieces: &[ContinuationPiece],
    ) -> Result<String, ApiResponse> {
        let label = if pieces.len() == 1 {
            format!("[{persona_id}] Continued: {}", pieces[0].item_title)
        } else {
            format!(
                "[{persona_id}] Batched continuation ({} resolved items)",
                pieces.len()
            )
        };
        self.kernel
            .task_service
            .create_task(label)
            .await
            .map(|t| t.id)
            .map_err(|e| ApiResponse::error(req_id, e.to_string()))
    }

    pub(super) async fn start_look_around_finding_run(
        &self,
        store: &custos_storage::SqliteTaskStore,
        item: &PersonaItem,
    ) -> SpawnedContinuation {
        let ask_prompt = item
            .payload_json
            .get("ask")
            .and_then(|v| v.as_str())
            .unwrap_or(&item.summary)
            .to_string();
        let profile_opt = store
            .personas()
            .get_persona(&item.persona_id)
            .await
            .ok()
            .flatten();
        let dm_room = format!("dm:{}", item.persona_id);
        let spill_refs =
            super::blackboard::load_blackboard_spill_refs(store, None, Some(&dm_room), 8);
        let (sys_opt, dyn_prompt) = if let Some(ref profile) = profile_opt {
            let recalled = store
                .memory()
                .recall_context(
                    &RecallQuery {
                        text: ask_prompt.clone(),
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
            let mem: Vec<String> = recalled.into_iter().map(|m| m.content).collect();
            let (sys, dyn_p, _) = super::model_routing::assemble_split_persona_prompt(
                profile,
                &mem,
                &spill_refs,
                &ask_prompt,
                true,
            );
            (Some(sys), dyn_p)
        } else {
            (None, ask_prompt)
        };
        let Ok(task) = self
            .kernel
            .task_service
            .create_task(format!("[{}] {}", item.persona_id, item.title))
            .await
        else {
            return SpawnedContinuation::default();
        };
        let mut run_id = None;
        if let Some(ref workflow) = self.kernel.workflow {
            let actor = format!("persona:{}", item.persona_id);
            let mut cmd = StartRunCommand::new(task.id.clone(), actor)
                .with_prompt(dyn_prompt)
                .with_room_id(dm_room)
                .with_preferred_mode("model");
            cmd.system_prompt = sys_opt;
            cmd.persona_id = Some(item.persona_id.clone());
            cmd.allocated_budget_tokens = Some(
                if profile_opt
                    .as_ref()
                    .is_some_and(|p| p.role_tier == PersonaRoleTier::Boss)
                {
                    120_000
                } else {
                    64_000
                },
            );
            let (m, a, eff) =
                self.resolve_persona_model_and_account(profile_opt.as_ref(), None, None, None);
            cmd.model = m;
            cmd.provider_account_id = a;
            cmd.reasoning_effort = eff;
            if let Ok(h) = workflow.start_run_background(cmd).await {
                run_id = Some(h.run_id);
            }
        }
        SpawnedContinuation {
            task_id: Some(task.id),
            run_id,
            session_id: None,
            item_ids: vec![item.id.clone()],
        }
    }
}
