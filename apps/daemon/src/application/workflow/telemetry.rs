//! Workflow execution telemetry, waterfall inspection, logs, and watchdog handlers.

use super::super::*;
use custos_contracts::{LogSeverity, SupervisionSeverity};
use custos_engine::contracts::workflow::{
    SupervisionFindingFilter, SupervisionIngestPort, SupervisionLogFilter, SupervisionQueryPort,
    SupervisionRunFilter,
};

impl LocalApiDispatcher {
    pub(crate) async fn handle_workflow_telemetry(
        &self,
        req: ApiRequest,
        submethod: &str,
    ) -> ApiResponse {
        match submethod {
            "overview" | "metrics" | "runs.metrics" => {
                match self.kernel.supervision.overview().await {
                    Ok(data) => {
                        ApiResponse::success(req.id, serde_json::to_value(data).unwrap_or_default())
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "runs" | "runs.list" => {
                let filter = SupervisionRunFilter {
                    workbench_id: req
                        .params
                        .get("workbench_id")
                        .and_then(|v| v.as_str())
                        .filter(|s| !s.is_empty())
                        .map(str::to_string),
                    workspace_id: req
                        .params
                        .get("workspace_id")
                        .and_then(|v| v.as_str())
                        .filter(|s| !s.trim().is_empty())
                        .map(str::to_string),
                    status: req
                        .params
                        .get("status")
                        .and_then(|v| v.as_str())
                        .filter(|s| !s.is_empty())
                        .map(str::to_string),
                    limit: req
                        .params
                        .get("limit")
                        .and_then(|v| v.as_u64())
                        .map(|n| n as usize),
                };
                match self.kernel.supervision.list_runs(filter).await {
                    Ok(runs) => ApiResponse::success(req.id, serde_json::json!({ "runs": runs })),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "waterfall" | "inspect" | "runs.inspect" => {
                let Some(run_id) = req
                    .params
                    .get("run_id")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.is_empty())
                else {
                    return ApiResponse::error(req.id, "Missing required 'run_id' parameter");
                };
                if let Some(workspace_id) = req.params.get("workspace_id") {
                    let Some(workspace_id) =
                        workspace_id.as_str().filter(|id| !id.trim().is_empty())
                    else {
                        return ApiResponse::error(
                            req.id,
                            "Scoped run inspection requires a workspace ID",
                        );
                    };
                    let Some(store) = self.kernel.sqlite_store.as_ref() else {
                        return ApiResponse::error(req.id, "Run workspace lookup is unavailable");
                    };
                    match store.runs().get_workspace_id_for_run(run_id) {
                        Ok(Some(bound_workspace)) if bound_workspace == workspace_id => {}
                        Ok(_) => {
                            return ApiResponse::error(
                                req.id,
                                "Run not found in the requested workspace",
                            );
                        }
                        Err(error) => return ApiResponse::error(req.id, error.to_string()),
                    }
                }
                match self.kernel.supervision.get_run_waterfall(run_id).await {
                    Ok(Some(view)) => {
                        let mut result = serde_json::to_value(view).unwrap_or_default();
                        if let Some(store) = self.kernel.sqlite_store.as_ref() {
                            match store.runs().get_workspace_id_for_run(run_id) {
                                Ok(Some(workspace_id)) => {
                                    result["run"]["workspace_id"] = serde_json::json!(workspace_id);
                                }
                                Ok(None) => {}
                                Err(error) => return ApiResponse::error(req.id, error.to_string()),
                            }
                            if let Ok(Some(full_run)) = store.runs().get_run(run_id) {
                                if let Some(rcpt) = full_run.metadata.get("context_receipt") {
                                    result["run"]["context_receipt"] = rcpt.clone();
                                }
                            }
                        }
                        ApiResponse::success(req.id, result)
                    }
                    Ok(None) => {
                        ApiResponse::error(req.id, format!("Workflow run '{run_id}' not found"))
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "logs" | "runs.logs" => {
                let before = match req.params.get("before") {
                    Some(value) => match serde_json::from_value(value.clone()) {
                        Ok(cursor) => Some(cursor),
                        Err(error) => {
                            return ApiResponse::error(
                                req.id,
                                format!("Invalid log cursor: {error}"),
                            );
                        }
                    },
                    None => None,
                };
                let requested_limit = req
                    .params
                    .get("limit")
                    .and_then(|v| v.as_u64())
                    .and_then(|n| usize::try_from(n).ok())
                    .unwrap_or(200)
                    .clamp(1, 999);
                let filter = SupervisionLogFilter {
                    run_id: req
                        .params
                        .get("run_id")
                        .and_then(|v| v.as_str())
                        .filter(|s| !s.is_empty())
                        .map(str::to_string),
                    level: req
                        .params
                        .get("level")
                        .and_then(|v| v.as_str())
                        .filter(|s| !s.is_empty())
                        .map(LogSeverity::parse),
                    span_id: req
                        .params
                        .get("span_id")
                        .and_then(|v| v.as_str())
                        .filter(|s| !s.is_empty())
                        .map(str::to_string),
                    before,
                    // Fetch one extra row so the response can tell the client whether
                    // another page exists without a separate count query.
                    limit: Some(requested_limit + 1),
                };
                if let Some(workspace_id) = req.params.get("workspace_id") {
                    let (Some(workspace_id), Some(run_id)) = (
                        workspace_id.as_str().filter(|id| !id.trim().is_empty()),
                        filter.run_id.as_deref(),
                    ) else {
                        return ApiResponse::error(
                            req.id,
                            "Scoped log reads require a workspace ID and run ID",
                        );
                    };
                    let Some(store) = self.kernel.sqlite_store.as_ref() else {
                        return ApiResponse::error(req.id, "Run workspace lookup is unavailable");
                    };
                    match store.runs().get_workspace_id_for_run(run_id) {
                        Ok(Some(bound_workspace)) if bound_workspace == workspace_id => {}
                        Ok(_) => {
                            return ApiResponse::error(
                                req.id,
                                "Run not found in the requested workspace",
                            );
                        }
                        Err(error) => return ApiResponse::error(req.id, error.to_string()),
                    }
                }
                match self.kernel.supervision.list_logs(filter).await {
                    Ok(mut logs) => {
                        let has_more = logs.len() > requested_limit;
                        logs.truncate(requested_limit);
                        ApiResponse::success(
                            req.id,
                            serde_json::json!({
                                "logs": logs,
                                "has_more": has_more,
                            }),
                        )
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "findings" | "runs.findings" => {
                let filter = SupervisionFindingFilter {
                    run_id: req
                        .params
                        .get("run_id")
                        .and_then(|v| v.as_str())
                        .filter(|s| !s.is_empty())
                        .map(str::to_string),
                    workbench_id: req
                        .params
                        .get("workbench_id")
                        .and_then(|v| v.as_str())
                        .filter(|s| !s.is_empty())
                        .map(str::to_string),
                    severity: req
                        .params
                        .get("severity")
                        .and_then(|v| v.as_str())
                        .filter(|s| !s.is_empty())
                        .map(SupervisionSeverity::parse),
                    unresolved_only: req
                        .params
                        .get("unresolved_only")
                        .and_then(|v| v.as_bool())
                        .unwrap_or(false),
                    limit: req
                        .params
                        .get("limit")
                        .and_then(|v| v.as_u64())
                        .map(|n| n as usize),
                };
                match self.kernel.supervision.list_findings(filter).await {
                    Ok(findings) => {
                        ApiResponse::success(req.id, serde_json::json!({ "findings": findings }))
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "errors" | "runs.errors" => {
                let workbench_id = req
                    .params
                    .get("workbench_id")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.is_empty());
                let limit = req
                    .params
                    .get("limit")
                    .and_then(|v| v.as_u64())
                    .map(|n| n as usize)
                    .unwrap_or(500);
                match self
                    .kernel
                    .supervision
                    .list_error_groups(workbench_id, limit)
                    .await
                {
                    Ok(groups) => {
                        ApiResponse::success(req.id, serde_json::json!({ "error_groups": groups }))
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "profiles" | "watchdog.profiles" => match self.kernel.supervision.list_profiles().await
            {
                Ok(profiles) => {
                    ApiResponse::success(req.id, serde_json::json!({ "profiles": profiles }))
                }
                Err(e) => ApiResponse::error(req.id, e.to_string()),
            },
            "ingest" | "telemetry.ingest" | "ingest_telemetry" => {
                let Some(batch_val) = req.params.get("batch").cloned() else {
                    return ApiResponse::error(req.id, "Missing required 'batch' parameter");
                };
                let batch = match serde_json::from_value(batch_val) {
                    Ok(b) => b,
                    Err(e) => {
                        return ApiResponse::error(req.id, format!("Invalid telemetry batch: {e}"));
                    }
                };
                match self.kernel.supervision.ingest_batch(batch).await {
                    Ok(count) => {
                        ApiResponse::success(req.id, serde_json::json!({ "ingested_spans": count }))
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            unknown => ApiResponse::error(
                req.id.clone(),
                format!("Unknown workflow method: {unknown}"),
            ),
        }
    }

    pub(crate) async fn ingest_otlp_traces_bytes(
        &self,
        bytes: &[u8],
    ) -> Result<usize, DomainError> {
        let batch = custos_integrations::host::telemetry::normalize_otlp_traces_json(bytes)?;
        self.kernel.supervision.ingest_batch(batch).await
    }

    pub(crate) async fn ingest_otlp_logs_bytes(&self, bytes: &[u8]) -> Result<usize, DomainError> {
        let batch = custos_integrations::host::telemetry::normalize_otlp_logs_json(bytes)?;
        self.kernel.supervision.ingest_batch(batch).await
    }
}
