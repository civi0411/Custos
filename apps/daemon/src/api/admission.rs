use super::commands;
use super::{ApiRequest, ApiResponse, LocalApiDispatcher};

fn workspace_scope(
    params: &serde_json::Value,
    store: &custos_storage::SqliteTaskStore,
) -> Result<String, String> {
    if let Some(scope) = ["workspace_id", "workspaceId", "project_id", "projectId"]
        .iter()
        .find_map(|key| params.get(*key).and_then(serde_json::Value::as_str))
        .map(str::trim)
        .filter(|scope| !scope.is_empty())
    {
        return Ok(scope.to_string());
    }

    if let Some(task_id) = params
        .get("task_id")
        .and_then(serde_json::Value::as_str)
        .filter(|id| !id.trim().is_empty())
    {
        let task = store
            .tasks()
            .get_task(task_id)
            .map_err(|error| format!("Could not resolve task workspace scope: {error}"))?;
        if let Some(workspace_id) = task
            .and_then(|task| {
                task.metadata
                    .get("workspace_id")
                    .and_then(|value| value.as_str())
                    .map(str::to_string)
            })
            .filter(|id| !id.trim().is_empty())
        {
            return Ok(workspace_id);
        }
    }

    if let Some(run_id) = params
        .get("run_id")
        .and_then(serde_json::Value::as_str)
        .filter(|id| !id.trim().is_empty())
    {
        if let Some(workspace_id) = store
            .runs()
            .get_workspace_id_for_run(run_id)
            .map_err(|error| format!("Could not resolve run workspace scope: {error}"))?
        {
            return Ok(workspace_id);
        }
    }

    if let Some(artifact_id) = params
        .get("artifact_id")
        .and_then(serde_json::Value::as_str)
        .filter(|id| !id.trim().is_empty())
    {
        if let Some(workspace_id) = store
            .sovereign_spine()
            .get_artifact_version(artifact_id, None)
            .map_err(|error| format!("Could not resolve artifact workspace scope: {error}"))?
            .and_then(|head| head.workspace_id)
            .filter(|id| !id.trim().is_empty())
        {
            return Ok(workspace_id);
        }
    }

    if let Some(session_id) = params
        .get("session_id")
        .and_then(serde_json::Value::as_str)
        .filter(|id| !id.trim().is_empty())
    {
        if let Some(workspace_id) =
            store
                .runs()
                .list_recent_runs_bounded(50)
                .ok()
                .and_then(|runs| {
                    runs.into_iter().find_map(|r| {
                        (r.metadata.get("session_id").and_then(|v| v.as_str()) == Some(session_id))
                            .then(|| {
                                r.metadata
                                    .get("workspace_id")
                                    .and_then(|v| v.as_str())
                                    .map(str::to_string)
                            })
                            .flatten()
                            .filter(|id| !id.trim().is_empty())
                    })
                })
        {
            return Ok(workspace_id);
        }
    }

    Ok("global".into())
}

impl LocalApiDispatcher {
    pub async fn handle_request(&self, req: ApiRequest) -> ApiResponse {
        self.handle_request_with_caller_scope(req, "owner").await
    }

    pub(crate) async fn handle_request_with_caller_scope(
        &self,
        req: ApiRequest,
        caller_scope: &str,
    ) -> ApiResponse {
        let method_kind = commands::classify_method(&req.method);
        if method_kind == commands::MethodKind::Mutation && self.kernel.sqlite_store.is_none() {
            return ApiResponse::error(
                req.id,
                "Durable mutation admission is unavailable because the command ledger is not configured",
            );
        }
        let command_id = req
            .params
            .get("command_id")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string());

        let (admitted_cmd_id, payload_digest) = if method_kind == commands::MethodKind::Mutation {
            let cmd_id = command_id
                .clone()
                .unwrap_or_else(|| custos_contracts::new_id("cmd"));
            let digest = commands::compute_command_fingerprint(&req.params);
            (Some(cmd_id), Some(digest))
        } else {
            (command_id.clone(), None)
        };

        if let (Some(cmd_id), Some(digest), Some(store)) = (
            admitted_cmd_id.as_deref(),
            payload_digest.as_deref(),
            self.kernel.sqlite_store.as_ref(),
        ) {
            let now_ms = chrono::Utc::now().timestamp_millis();
            let ttl_ms = 7 * 24 * 60 * 60 * 1000; // 7 days
            let workspace_scope = match workspace_scope(&req.params, store) {
                Ok(scope) => scope,
                Err(error) => return ApiResponse::error(req.id, error),
            };
            let method_family = req
                .method
                .strip_prefix("v1.")
                .or_else(|| req.method.strip_prefix("custos."))
                .unwrap_or(&req.method)
                .split('.')
                .next()
                .unwrap_or("unknown");
            let scope = format!("{caller_scope}:{method_family}:{workspace_scope}");

            match store.command_ledger().admit(
                cmd_id,
                &req.method,
                digest,
                Some(&scope),
                now_ms,
                ttl_ms,
            ) {
                Ok(custos_engine::contracts::storage::CommandAdmission::New) => {}
                Ok(custos_engine::contracts::storage::CommandAdmission::Replay(result_json)) => {
                    let val: serde_json::Value = match serde_json::from_str(&result_json) {
                        Ok(value) => value,
                        Err(error) => {
                            return ApiResponse::error(
                                req.id,
                                format!("Stored command result is corrupt: {error}"),
                            );
                        }
                    };
                    if val.get("custos_command_response") == Some(&serde_json::json!(1)) {
                        return match serde_json::from_value::<ApiResponse>(val["response"].clone())
                        {
                            Ok(mut response) => {
                                response.id = req.id;
                                response
                            }
                            Err(error) => ApiResponse::error(
                                req.id,
                                format!("Stored command response is corrupt: {error}"),
                            ),
                        };
                    }
                    return ApiResponse::success(req.id, val);
                }
                Ok(custos_engine::contracts::storage::CommandAdmission::InFlight) => {
                    return ApiResponse::error(
                        req.id,
                        format!("Command ID '{cmd_id}' is currently in-flight"),
                    );
                }
                Ok(custos_engine::contracts::storage::CommandAdmission::Conflict(msg)) => {
                    return ApiResponse::error(req.id, msg);
                }
                Err(e) => {
                    tracing::error!(command_id = %cmd_id, error = %e, "Command admission failed; mutation denied");
                    return ApiResponse::error(req.id, format!("Command admission failed: {e}"));
                }
            }
        }

        let resp = self.dispatch_application(req).await;

        if let (Some(cmd_id), Some(_digest), Some(store)) = (
            admitted_cmd_id.as_deref(),
            payload_digest.as_deref(),
            self.kernel.sqlite_store.as_ref(),
        ) {
            // A handler error may follow an external effect; never make it retryable by deleting admission.
            let result_json =
                serde_json::json!({"custos_command_response": 1, "response": &resp}).to_string();
            let mut settlement_res = store.command_ledger().complete(cmd_id, &result_json);
            if settlement_res.is_err() {
                for delay_ms in [5, 25, 125] {
                    tokio::time::sleep(std::time::Duration::from_millis(delay_ms)).await;
                    settlement_res = store.command_ledger().complete(cmd_id, &result_json);
                    if settlement_res.is_ok() {
                        break;
                    }
                }
            }
            if let Err(e) = settlement_res {
                tracing::error!(command_id = %cmd_id, error = %e, "Command settlement failed after retries; admission remains fenced");
                return ApiResponse::error(
                    resp.id,
                    format!(
                        "Command '{cmd_id}' may have taken effect, but its result could not be persisted: {e}. Do not retry with a new command ID; reconcile its state first."
                    ),
                );
            }
        }

        resp
    }
}

#[cfg(test)]
mod tests {
    use super::workspace_scope;
    use custos_contracts::{Run, RunStatus, Task};

    #[test]
    fn admission_scope_resolves_workspace_from_task_or_run_resource() {
        let store = custos_storage::SqliteTaskStore::new_in_memory().unwrap();
        let mut task = Task::new("scope-task".into(), "Scoped task".into());
        task.metadata = serde_json::json!({ "workspace_id": "workspace-from-task" });
        store.tasks().save_task(&task).unwrap();

        assert_eq!(
            workspace_scope(&serde_json::json!({"task_id":"scope-task"}), &store).unwrap(),
            "workspace-from-task"
        );
        assert_eq!(
            workspace_scope(
                &serde_json::json!({
                    "task_id":"scope-task",
                    "workspace_id":"explicit-workspace"
                }),
                &store
            )
            .unwrap(),
            "explicit-workspace"
        );
        assert_eq!(
            workspace_scope(&serde_json::json!({"task_id":"unknown-task"}), &store).unwrap(),
            "global"
        );

        let mut run = Run::new("scope-task".into(), 1);
        run.id = "scope-run".into();
        run.transition(RunStatus::Active).unwrap();
        store.runs().save_run(&mut run).unwrap();
        assert_eq!(
            workspace_scope(&serde_json::json!({"run_id":"scope-run"}), &store).unwrap(),
            "workspace-from-task"
        );
    }
}
