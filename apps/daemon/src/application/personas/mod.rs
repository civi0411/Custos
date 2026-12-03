//! Sovereign Personas RPC handlers (`v1.personas.*`).

mod look_around;
mod observer;
mod rooms;
mod tidy_up;
mod triage;

#[cfg(test)]
mod tests;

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
use custos_protocol::relay::PushCategory;

struct HarnessExecutorRegistry<'a> {
    harnesses: &'a custos_integrations::harness::HarnessRegistry,
}

impl ExecutorRegistryPort for HarnessExecutorRegistry<'_> {
    fn list_available_executors(&self) -> Vec<ExecutorDescriptor> {
        let mut ids: Vec<String> = self
            .harnesses
            .runtimes()
            .keys()
            .cloned()
            .collect();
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
                    Ok(deleted) => ApiResponse::success(req.id, serde_json::json!({ "deleted": deleted })),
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

        let memory_lines: Vec<String> = recalled.iter().map(|m| m.content.clone()).collect();
        let assembled = custos_engine::orchestration::oi::PersonaContextAssembler::assemble(
            &profile,
            &memory_lines,
            &[],
            &params.prompt,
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

        let mut run_id: Option<String> = None;
        let mut execution_mode = "single_run";
        if let Some(ref workflow) = self.kernel.workflow {
            let mut cmd = StartRunCommand::new(task.id.clone(), format!("persona:{}", profile.id))
                .with_prompt(assembled.prompt.clone())
                .with_workflow_revision(revision.revision_id.clone());
            cmd.persona_id = Some(profile.id.clone());
            if let Some(ws_id) = params.workspace_id {
                cmd = cmd.with_workspace_id(ws_id);
            }
            if revision.nodes.len() > 1 {
                execution_mode = "multi_node_dag";
                let wf = workflow.clone();
                let rev = revision.clone();
                tokio::spawn(async move {
                    if let Err(err) = PersonaPlanRunner::execute_plan(wf, cmd, &rev, placements).await
                    {
                        tracing::warn!(revision_id = %rev.revision_id, error = %err, "PersonaPlanRunner DAG execution failed");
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

        ApiResponse::success(
            req.id,
            serde_json::json!({
                "status": "dispatched",
                "execution_mode": execution_mode,
                "task_id": task.id,
                "run_id": run_id,
                "topology": proposal.chosen_topology,
                "revision_id": revision.revision_id,
                "recalled_memory_count": recalled.len(),
            }),
        )
    }
}


