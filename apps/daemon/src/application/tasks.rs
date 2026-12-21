//! Tasks application use cases over the shared daemon context.

use super::*;
use crate::custos_local_api::{
    AdvanceTaskRequest, ApiResponse, CancelTaskRequest, CompleteTaskRequest, CreateTaskRequest,
};
use custos_contracts::TaskStatus;
use custos_engine::{AdvanceTask, CancelTask, CompleteTask, CreateTask, TaskService};

struct TaskApiHandler;

impl TaskApiHandler {
    async fn create_task(
        task_service: &TaskService,
        req_id: &str,
        params_val: serde_json::Value,
    ) -> ApiResponse {
        let params: CreateTaskRequest = match serde_json::from_value(params_val.clone()) {
            Ok(p) => p,
            Err(e) => return ApiResponse::error(req_id, format!("Invalid params: {e}")),
        };

        let mut meta = params.metadata.unwrap_or_else(|| serde_json::json!({}));
        if let Some(sid) = params_val.get("session_id").and_then(|v| v.as_str()) {
            if meta.get("session_id").is_none() {
                meta["session_id"] = serde_json::json!(sid);
            }
        }

        let cmd = CreateTask {
            title: params.title,
            metadata: Some(meta),
            contract: params.contract,
        };

        match task_service.execute_create(cmd).await {
            Ok((task, _event)) => {
                let val = match serde_json::to_value(&task) {
                    Ok(v) => v,
                    Err(e) => return ApiResponse::error(req_id, e.to_string()),
                };

                ApiResponse::success(req_id, val)
            }
            Err(e) => ApiResponse::error(req_id, e.to_string()),
        }
    }

    async fn get_task(
        task_service: &TaskService,
        req_id: &str,
        params_val: &serde_json::Value,
    ) -> ApiResponse {
        let task_id = match params_val.get("task_id").and_then(|v| v.as_str()) {
            Some(id) => id,
            None => return ApiResponse::error(req_id, "Missing task_id param"),
        };

        match task_service.get_task(task_id).await {
            Ok(Some(task)) => match serde_json::to_value(&task) {
                Ok(val) => ApiResponse::success(req_id, val),
                Err(e) => ApiResponse::error(req_id, e.to_string()),
            },
            Ok(None) => ApiResponse::error(req_id, format!("Task {task_id} not found")),
            Err(e) => ApiResponse::error(req_id, e.to_string()),
        }
    }

    async fn cancel_task(
        task_service: &TaskService,
        req_id: &str,
        params_val: serde_json::Value,
    ) -> ApiResponse {
        let params: CancelTaskRequest = match serde_json::from_value(params_val) {
            Ok(p) => p,
            Err(e) => return ApiResponse::error(req_id, format!("Invalid params: {e}")),
        };

        let task = match task_service.get_task(&params.task_id).await {
            Ok(Some(t)) => t,
            Ok(None) => {
                return ApiResponse::error(req_id, format!("Task {} not found", params.task_id));
            }
            Err(e) => return ApiResponse::error(req_id, e.to_string()),
        };

        let cmd = CancelTask {
            task_id: params.task_id,
            expected_epoch: task.epoch,
            reason: params
                .reason
                .unwrap_or_else(|| "User cancelled via API".into()),
        };

        match task_service.execute_cancel(cmd).await {
            Ok((task, _event)) => match serde_json::to_value(&task) {
                Ok(val) => ApiResponse::success(req_id, val),
                Err(e) => ApiResponse::error(req_id, e.to_string()),
            },
            Err(e) => ApiResponse::error(req_id, e.to_string()),
        }
    }

    async fn advance_task(
        task_service: &TaskService,
        req_id: &str,
        params_val: serde_json::Value,
    ) -> ApiResponse {
        let params: AdvanceTaskRequest = match serde_json::from_value(params_val) {
            Ok(p) => p,
            Err(e) => return ApiResponse::error(req_id, format!("Invalid params: {e}")),
        };

        if params.target_status == TaskStatus::Succeeded {
            return ApiResponse::error(
                req_id,
                "Cannot advance directly to Succeeded. Use v1.tasks.complete with verification proof.",
            );
        }

        let task = match task_service.get_task(&params.task_id).await {
            Ok(Some(t)) => t,
            Ok(None) => {
                return ApiResponse::error(req_id, format!("Task {} not found", params.task_id));
            }
            Err(e) => return ApiResponse::error(req_id, e.to_string()),
        };

        let cmd = AdvanceTask {
            task_id: params.task_id,
            expected_epoch: task.epoch,
            next_status: params.target_status,
            rationale: Some("Advance requested via Local API".into()),
        };

        match task_service.execute_advance(cmd).await {
            Ok((task, _event)) => match serde_json::to_value(&task) {
                Ok(val) => ApiResponse::success(req_id, val),
                Err(e) => ApiResponse::error(req_id, e.to_string()),
            },
            Err(e) => ApiResponse::error(req_id, e.to_string()),
        }
    }

    async fn complete_task(
        task_service: &TaskService,
        req_id: &str,
        params_val: serde_json::Value,
    ) -> ApiResponse {
        let params: CompleteTaskRequest = match serde_json::from_value(params_val) {
            Ok(p) => p,
            Err(e) => return ApiResponse::error(req_id, format!("Invalid params: {e}")),
        };

        let task = match task_service.get_task(&params.task_id).await {
            Ok(Some(t)) => t,
            Ok(None) => {
                return ApiResponse::error(req_id, format!("Task {} not found", params.task_id));
            }
            Err(e) => return ApiResponse::error(req_id, e.to_string()),
        };

        // Strict boundary check (F01 fix): all submitted claims must match target task_id and have valid metadata
        for claim in &params.evidence_claims {
            if claim.task_id != params.task_id {
                return ApiResponse::error(
                    req_id,
                    format!(
                        "Evidence claim '{}' belongs to foreign task '{}', not target task '{}'",
                        claim.id, claim.task_id, params.task_id
                    ),
                );
            }
            if claim.id.trim().is_empty() {
                return ApiResponse::error(req_id, "Evidence claim id cannot be empty");
            }
            if claim.verifier_id.trim().is_empty() {
                return ApiResponse::error(
                    req_id,
                    format!("Evidence claim '{}' missing verifier_id", claim.id),
                );
            }
        }

        let cmd = CompleteTask {
            task_id: params.task_id,
            expected_epoch: task.epoch,
            summary: params
                .summary
                .unwrap_or_else(|| "Completed via Local API".to_string()),
            evidence_claims: params.evidence_claims,
        };

        match task_service.execute_complete(cmd).await {
            Ok((task, _event)) => match serde_json::to_value(&task) {
                Ok(val) => ApiResponse::success(req_id, val),
                Err(e) => ApiResponse::error(req_id, e.to_string()),
            },
            Err(e) => ApiResponse::error(req_id, e.to_string()),
        }
    }

    async fn list_tasks(
        task_service: &TaskService,
        req_id: &str,
        params_val: &serde_json::Value,
    ) -> ApiResponse {
        let session_id_opt = params_val.get("session_id").and_then(|v| v.as_str());
        match task_service.list_tasks().await {
            Ok(tasks) => {
                let filtered: Vec<_> = if let Some(sid) = session_id_opt {
                    tasks
                        .into_iter()
                        .filter(|t| {
                            t.metadata.get("session_id").and_then(|v| v.as_str()) == Some(sid)
                        })
                        .collect()
                } else {
                    tasks
                };
                match serde_json::to_value(&filtered) {
                    Ok(val) => ApiResponse::success(req_id, val),
                    Err(e) => ApiResponse::error(req_id, e.to_string()),
                }
            }
            Err(e) => ApiResponse::error(req_id, e.to_string()),
        }
    }
}

impl LocalApiDispatcher {
    pub(crate) async fn handle_tasks(&self, req: ApiRequest) -> ApiResponse {
        match req.method.as_str() {
            "v1.tasks.create" => {
                TaskApiHandler::create_task(&self.kernel.task_service, &req.id, req.params).await
            }
            "v1.tasks.get" => {
                TaskApiHandler::get_task(&self.kernel.task_service, &req.id, &req.params).await
            }
            "v1.tasks.cancel" => {
                TaskApiHandler::cancel_task(&self.kernel.task_service, &req.id, req.params).await
            }
            "v1.tasks.advance" => {
                TaskApiHandler::advance_task(&self.kernel.task_service, &req.id, req.params).await
            }
            "v1.tasks.complete" => {
                TaskApiHandler::complete_task(&self.kernel.task_service, &req.id, req.params).await
            }
            "v1.tasks.list" => {
                TaskApiHandler::list_tasks(&self.kernel.task_service, &req.id, &req.params).await
            }
            "v1.tasks.update" => {
                let task_id = match req.params.get("task_id").and_then(|v| v.as_str()) {
                    Some(id) if !id.trim().is_empty() => id.trim().to_string(),
                    _ => return ApiResponse::error(&req.id, "Missing task_id param"),
                };
                let Some(store) = self.kernel.sqlite_store.clone() else {
                    return ApiResponse::error(&req.id, "Task store unavailable");
                };
                let params = req.params.clone();
                let res = tokio::task::spawn_blocking(
                    move || -> Result<custos_contracts::Task, String> {
                        let mut task = store
                            .tasks()
                            .get_task(&task_id)
                            .map_err(|e| e.to_string())?
                            .ok_or_else(|| format!("Task {task_id} not found"))?;
                        if let Some(title) = params.get("title").and_then(|v| v.as_str()) {
                            if !title.trim().is_empty() {
                                task.title = title.trim().to_string();
                            }
                        }
                        if let Some(desc) = params.get("description").and_then(|v| v.as_str()) {
                            let d = desc.trim().to_string();
                            if let Some(c) = task.contract.as_mut() {
                                c.description = d.clone();
                            } else {
                                task.contract = Some(custos_contracts::TaskContract {
                                    pack_id: "assistant".to_string(),
                                    name: task.title.clone(),
                                    description: d.clone(),
                                    required_capabilities: Vec::new(),
                                    evidence_requirements: Vec::new(),
                                });
                            }
                            if let Some(rev) = task.active_contract_revision.as_mut() {
                                rev.description = d;
                            }
                        }
                        if let Some(criteria_val) =
                            params.get("criteria").and_then(|v| v.as_array())
                        {
                            let pack = task
                                .contract
                                .as_ref()
                                .map(|c| c.pack_id.clone())
                                .unwrap_or_else(|| "assistant".to_string());
                            let parsed: Vec<custos_contracts::CriterionSpec> = criteria_val
                                .iter()
                                .filter_map(|item| {
                                    let rubric = item
                                        .get("rubric")
                                        .or_else(|| item.get("name"))
                                        .and_then(|v| v.as_str())?
                                        .trim();
                                    if rubric.is_empty() {
                                        return None;
                                    }
                                    let cid = item
                                        .get("criterion_id")
                                        .and_then(|v| v.as_str())
                                        .filter(|s| !s.trim().is_empty())
                                        .map(str::to_string)
                                        .unwrap_or_else(|| {
                                            format!("crit_{}", uuid::Uuid::new_v4().simple())
                                        });
                                    Some(custos_contracts::CriterionSpec {
                                        criterion_id: cid,
                                        pack: item
                                            .get("pack")
                                            .and_then(|v| v.as_str())
                                            .unwrap_or(&pack)
                                            .to_string(),
                                        rubric: rubric.to_string(),
                                        required_evidence: Vec::new(),
                                    })
                                })
                                .collect();
                            if let Some(rev) = task.active_contract_revision.as_mut() {
                                rev.criteria = parsed;
                            } else if let Some(c) = task.contract.as_ref() {
                                let mut rev = c.to_revision(1);
                                rev.criteria = parsed;
                                task.active_contract_revision = Some(rev);
                            }
                        }
                        if let Some(ws_val) = params.get("workspace_id") {
                            if !task.metadata.is_object() {
                                task.metadata = serde_json::json!({});
                            }
                            if let Some(ws_id) = ws_val.as_str().filter(|s| !s.trim().is_empty()) {
                                task.metadata["workspace_id"] = serde_json::json!(ws_id.trim());
                            } else if let Some(obj) = task.metadata.as_object_mut() {
                                obj.remove("workspace_id");
                            }
                        }
                        task.updated_at = chrono::Utc::now();
                        store.tasks().save_task(&task).map_err(|e| e.to_string())?;
                        Ok(task)
                    },
                )
                .await;
                match res {
                    Ok(Ok(task)) => match serde_json::to_value(&task) {
                        Ok(val) => ApiResponse::success(req.id, val),
                        Err(e) => ApiResponse::error(req.id, e.to_string()),
                    },
                    Ok(Err(msg)) => ApiResponse::error(req.id, msg),
                    Err(e) => ApiResponse::error(req.id, format!("Update task failed: {e}")),
                }
            }
            "v1.tasks.delete" => {
                let task_id = match req.params.get("task_id").and_then(|v| v.as_str()) {
                    Some(id) if !id.trim().is_empty() => id.trim().to_string(),
                    _ => return ApiResponse::error(req.id, "Missing task_id param"),
                };
                let Some(store) = self.kernel.sqlite_store.clone() else {
                    return ApiResponse::error(req.id, "SqliteTaskStore not configured on daemon");
                };
                match tokio::task::spawn_blocking(move || {
                    store.maintenance().delete_task_cascade(&task_id)
                })
                .await
                {
                    Ok(Ok(deleted)) => {
                        ApiResponse::success(req.id, serde_json::json!({ "deleted": deleted }))
                    }
                    Ok(Err(e)) => ApiResponse::error(req.id, e.to_string()),
                    Err(e) => ApiResponse::error(req.id, format!("Delete task failed: {e}")),
                }
            }
            "v1.tasks.spans" => {
                let task_id = match req.params.get("task_id").and_then(|v| v.as_str()) {
                    Some(id) => id,
                    None => return ApiResponse::error(req.id, "Missing task_id param"),
                };

                match self.kernel.task_service.list_spans(task_id).await {
                    Ok(spans) => match serde_json::to_value(&spans) {
                        Ok(val) => ApiResponse::success(req.id, val),
                        Err(e) => ApiResponse::error(req.id, e.to_string()),
                    },
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            unknown => ApiResponse::error(req.id, format!("Unknown method: {unknown}")),
        }
    }
}
