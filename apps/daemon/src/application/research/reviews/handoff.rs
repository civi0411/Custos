use crate::api::*;
use custos_workbench_research::{HandoffToCodingParams, HandoffToCodingResult, SynthesisService};

impl LocalApiDispatcher {
    pub(crate) async fn handle_research_handoff(&self, req: ApiRequest) -> ApiResponse {
        match req.method.as_str() {
            METHOD_RESEARCH_HANDOFF_CODING => {
                let research = match self.research_repo() {
                    Some(r) => r,
                    None => {
                        return ApiResponse::error(
                            req.id,
                            "ResearchRepository not configured on daemon",
                        )
                    }
                };
                let claim_id = match req.params.get("claim_id").and_then(|v| v.as_str()) {
                    Some(id) => id,
                    None => return ApiResponse::error(req.id, "Missing claim_id parameter"),
                };
                let cmd = match SynthesisService::prepare_claim_investigation(&research, claim_id) {
                    Ok(c) => c,
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                };

                match self.kernel.task_service.execute_create(cmd).await {
                    Ok((task, _event)) => match serde_json::to_value(&task) {
                        Ok(val) => ApiResponse::success(
                            req.id,
                            serde_json::json!({
                                "handoff_status": "task_created",
                                "task": val,
                            }),
                        ),
                        Err(e) => ApiResponse::error(req.id, e.to_string()),
                    },
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_SYNTHESIS_HANDOFF_EXECUTE => {
                let research = match self.research_repo() {
                    Some(r) => r,
                    None => {
                        return ApiResponse::error(
                            req.id,
                            "ResearchRepository not configured on daemon",
                        )
                    }
                };
                let params: HandoffToCodingParams = match serde_json::from_value(req.params) {
                    Ok(p) => p,
                    Err(e) => {
                        return ApiResponse::error(req.id, format!("Invalid handoff params: {e}"))
                    }
                };

                let proposal_snapshot = if let Some(proposal_id) = params.proposal_id.as_deref() {
                    match research.get_synthesis_proposal(proposal_id) {
                        Ok(Some(proposal)) => Some(proposal),
                        Ok(None) => {
                            return ApiResponse::error(
                                req.id,
                                format!(
                                    "Research handoff proposal '{proposal_id}' no longer exists"
                                ),
                            )
                        }
                        Err(error) => return ApiResponse::error(req.id, error.to_string()),
                    }
                } else {
                    None
                };

                let all_reviews = self
                    .workbenches
                    .shared_capabilities
                    .as_ref()
                    .and_then(|s| s.list_reviews(None, None).ok())
                    .unwrap_or_default();
                let plan = match SynthesisService::prepare_coding_handoff(
                    &research,
                    &all_reviews,
                    &params,
                ) {
                    Ok(p) => p,
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                };

                if let (Some(proposal_id), Some(snapshot)) =
                    (params.proposal_id.as_deref(), proposal_snapshot.as_ref())
                {
                    match research.get_synthesis_proposal(proposal_id) {
                        Ok(Some(current)) if current == *snapshot => {}
                        Ok(_) => {
                            return ApiResponse::error(
                                req.id,
                                format!("Research handoff proposal '{proposal_id}' changed while the plan was being prepared; review and retry"),
                            )
                        }
                        Err(error) => return ApiResponse::error(req.id, error.to_string()),
                    }
                }

                let plan_bytes = match serde_json::to_vec(&plan.task_commands) {
                    Ok(bytes) => bytes,
                    Err(error) => return ApiResponse::error(req.id, error.to_string()),
                };
                let handoff_id = format!("handoff_{}", custos_contracts::digest(&plan_bytes));
                let mut task_commands = plan.task_commands;
                for command in &mut task_commands {
                    let Some(metadata) = command.metadata.as_mut().and_then(|v| v.as_object_mut())
                    else {
                        continue;
                    };
                    let item_id = metadata
                        .get("claim_id")
                        .or_else(|| metadata.get("recipe_id"))
                        .and_then(|v| v.as_str())
                        .unwrap_or(command.title.as_str())
                        .to_string();
                    metadata.insert("handoff_id".into(), serde_json::json!(handoff_id));
                    metadata.insert("handoff_item_id".into(), serde_json::json!(item_id));
                }

                // Task metadata is the durable idempotency ledger; retries reuse committed tasks
                // and continue creating missing items after a partial batch failure.
                let created_task_ids = match create_task_batch(
                    &self.kernel.task_service,
                    &handoff_id,
                    params.proposal_id.as_deref(),
                    task_commands,
                )
                .await
                {
                    Ok(ids) => ids,
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                };

                if let Some(snapshot) = proposal_snapshot.as_ref() {
                    if let Err(error) =
                        SynthesisService::mark_proposal_completed_if_unchanged(&research, snapshot)
                    {
                        return ApiResponse::error(
                            req.id,
                            format!("Handoff {handoff_id} created task IDs {created_task_ids:?}, but proposal settlement failed: {error}. Retry this handoff to reconcile."),
                        );
                    }
                }

                let handoff_res = HandoffToCodingResult {
                    handoff_id,
                    proposal_id: params.proposal_id,
                    task_ids: created_task_ids,
                    workspace_id: params.workspace_id,
                    target_branch: params.target_branch,
                    verified_claims_count: plan.verified_claims_count,
                    converted_recipes_count: plan.converted_recipes_count,
                    caveats: plan.caveats,
                    timestamp: chrono::Utc::now().timestamp(),
                };

                match serde_json::to_value(&handoff_res) {
                    Ok(val) => ApiResponse::success(req.id, val),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            unknown => ApiResponse::error(req.id, format!("Unknown handoff method: {unknown}")),
        }
    }
}

/// Creates any missing handoff tasks in order and reuses tasks already committed by a prior attempt.
async fn create_task_batch(
    task_service: &TaskService,
    handoff_id: &str,
    proposal_id: Option<&str>,
    cmds: Vec<CreateTask>,
) -> Result<Vec<String>, String> {
    let existing_tasks = task_service
        .list_tasks()
        .await
        .map_err(|error| format!("Failed reconciling handoff tasks: {error}"))?;
    let mut existing = std::collections::HashMap::new();
    for task in existing_tasks {
        let Some(task_handoff_id) = task
            .metadata
            .get("handoff_id")
            .and_then(|value| value.as_str())
        else {
            continue;
        };
        if task_handoff_id != handoff_id {
            if let Some(proposal_id) = proposal_id {
                if task
                    .metadata
                    .get("proposal_id")
                    .and_then(|value| value.as_str())
                    == Some(proposal_id)
                {
                    return Err(format!(
                        "Proposal '{proposal_id}' already has tasks for handoff '{task_handoff_id}'. Resume that plan before changing the selection."
                    ));
                }
            }
            continue;
        }
        let Some(item_id) = task
            .metadata
            .get("handoff_item_id")
            .and_then(|value| value.as_str())
        else {
            continue;
        };
        existing.insert(item_id.to_string(), task.id);
    }
    let mut created_ids = Vec::with_capacity(cmds.len());
    for cmd in cmds {
        let item_id = cmd
            .metadata
            .as_ref()
            .and_then(|metadata| metadata.get("handoff_item_id"))
            .and_then(|value| value.as_str())
            .unwrap_or("");
        let item_key = item_id.to_string();
        if let Some(task_id) = existing.get(&item_key) {
            created_ids.push(task_id.clone());
            continue;
        }
        // The deterministic per-item ID is the final fence for two first-time callers that
        // both observed an empty task ledger. TaskService accepts an exact concurrent replay
        // and rejects an ID that was claimed by different handoff content.
        let stable_task_id = format!(
            "task_handoff_{}",
            custos_contracts::digest(format!("{handoff_id}\0{item_key}").as_bytes())
        );
        match task_service
            .execute_create_with_id(cmd, stable_task_id)
            .await
        {
            Ok((task, _)) => {
                existing.insert(item_key, task.id.clone());
                created_ids.push(task.id);
            }
            Err(error) => {
                return Err(format!(
                    "Handoff {handoff_id} paused after task IDs {created_ids:?}: {error}"
                ))
            }
        }
    }
    Ok(created_ids)
}
