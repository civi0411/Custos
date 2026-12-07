//! Workspace directory creation, rename, delete, and bounded repository text search
//! mediated strictly through [`WorkspaceFilesPort`].

use crate::api::*;

impl LocalApiDispatcher {
    pub(crate) async fn handle_workspace_file_ops(&self, req: ApiRequest) -> ApiResponse {
        let workspace_id = match req.params.get("workspace_id").and_then(|v| v.as_str()) {
            Some(id) if !id.trim().is_empty() => id,
            _ => return ApiResponse::error(req.id, "Missing workspace_id parameter"),
        };
        let ws = match self
            .resolve_workspace_for_dispatch(&req.id, workspace_id)
            .await
        {
            Ok(ws) => ws,
            Err(resp) => return resp,
        };

        tracing::debug!(
            request_id = %req.id,
            workspace_id,
            method = %req.method,
            "Dispatching workspace file operation"
        );

        match req.method.as_str() {
            METHOD_WORKSPACE_FILES_CREATE_DIR => {
                let Some(path) = req.params.get("path").and_then(|v| v.as_str()) else {
                    return ApiResponse::error(req.id, "Missing path parameter");
                };
                match self.env.files.create_dir(&ws, path).await {
                    Ok(created_path) => ApiResponse::success(
                        req.id,
                        serde_json::json!({ "created": true, "path": created_path }),
                    ),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_WORKSPACE_FILES_RENAME => {
                let Some(from_path) = req.params.get("from_path").and_then(|v| v.as_str()) else {
                    return ApiResponse::error(req.id, "Missing from_path parameter");
                };
                let Some(to_path) = req.params.get("to_path").and_then(|v| v.as_str()) else {
                    return ApiResponse::error(req.id, "Missing to_path parameter");
                };
                match self.env.files.rename_entry(&ws, from_path, to_path).await {
                    Ok((from_p, to_p)) => ApiResponse::success(
                        req.id,
                        serde_json::json!({
                            "renamed": true,
                            "from_path": from_p,
                            "to_path": to_p,
                        }),
                    ),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_WORKSPACE_FILES_DELETE => {
                let Some(path) = req.params.get("path").and_then(|v| v.as_str()) else {
                    return ApiResponse::error(req.id, "Missing path parameter");
                };
                match self.env.files.delete_entry(&ws, path).await {
                    Ok(deleted_path) => ApiResponse::success(
                        req.id,
                        serde_json::json!({ "deleted": true, "path": deleted_path }),
                    ),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_WORKSPACE_FILES_SEARCH => {
                let Some(raw_query) = req.params.get("query").and_then(|v| v.as_str()) else {
                    return ApiResponse::error(req.id, "Missing query parameter");
                };
                if raw_query.trim().is_empty() {
                    return ApiResponse::error(req.id, "Search query cannot be empty");
                }
                let case_sensitive = req
                    .params
                    .get("case_sensitive")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                let max_results = req
                    .params
                    .get("max_results")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(150)
                    .clamp(1, 300) as usize;

                match self
                    .env
                    .files
                    .search_files(&ws, raw_query, case_sensitive, max_results)
                    .await
                {
                    Ok(result) => match serde_json::to_value(&result) {
                        Ok(val) => ApiResponse::success(req.id, val),
                        Err(e) => ApiResponse::error(req.id, e.to_string()),
                    },
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            unknown => {
                ApiResponse::error(req.id, format!("Unknown workspace file op: {unknown}"))
            }
        }
    }
}
