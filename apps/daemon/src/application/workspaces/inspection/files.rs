use crate::api::*;
use custos_contracts::WriteWorkspaceFileParams;

impl LocalApiDispatcher {
    pub(crate) async fn handle_workspace_files(&self, req: ApiRequest) -> ApiResponse {
        match req.method.as_str() {
            METHOD_WORKSPACE_FILES_TREE => {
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
                let relative_dir = req.params.get("relative_dir").and_then(|v| v.as_str());
                let max_depth = req
                    .params
                    .get("max_depth")
                    .and_then(|v| v.as_u64())
                    .map(|d| d as usize);

                match self
                    .env
                    .files
                    .get_file_tree(&ws, relative_dir, max_depth)
                    .await
                {
                    Ok(tree) => match serde_json::to_value(&tree) {
                        Ok(val) => ApiResponse::success(req.id, val),
                        Err(e) => ApiResponse::error(req.id, e.to_string()),
                    },
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_WORKSPACE_FILES_READ => {
                let workspace_id = match req.params.get("workspace_id").and_then(|v| v.as_str()) {
                    Some(id) if !id.trim().is_empty() => id,
                    _ => return ApiResponse::error(req.id, "Missing workspace_id parameter"),
                };
                let path = match req.params.get("path").and_then(|v| v.as_str()) {
                    Some(p) if !p.trim().is_empty() => p,
                    _ => return ApiResponse::error(req.id, "Missing path parameter"),
                };
                let max_bytes = req
                    .params
                    .get("max_bytes")
                    .and_then(|v| v.as_u64())
                    .map(|b| b as usize);
                let ws = match self
                    .resolve_workspace_for_dispatch(&req.id, workspace_id)
                    .await
                {
                    Ok(ws) => ws,
                    Err(resp) => return resp,
                };

                match self.env.files.read_file(&ws, path, max_bytes).await {
                    Ok(content) => match serde_json::to_value(&content) {
                        Ok(val) => ApiResponse::success(req.id, val),
                        Err(e) => ApiResponse::error(req.id, e.to_string()),
                    },
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_WORKSPACE_FILES_WRITE => {
                let workspace_id = match req.params.get("workspace_id").and_then(|v| v.as_str()) {
                    Some(id) if !id.trim().is_empty() => id,
                    _ => return ApiResponse::error(req.id, "Missing workspace_id parameter"),
                };
                let path = match req.params.get("path").and_then(|v| v.as_str()) {
                    Some(p) if !p.trim().is_empty() => p,
                    _ => return ApiResponse::error(req.id, "Missing path parameter"),
                };
                let content = match req.params.get("content").and_then(|v| v.as_str()) {
                    Some(c) => c.to_string(),
                    None => return ApiResponse::error(req.id, "Missing content parameter"),
                };
                let create_parents = req
                    .params
                    .get("create_parents")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(true);
                let overwrite = req
                    .params
                    .get("overwrite")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(true);
                let ws = match self
                    .resolve_workspace_for_dispatch(&req.id, workspace_id)
                    .await
                {
                    Ok(ws) => ws,
                    Err(resp) => return resp,
                };

                let rel_path = path.to_string();
                let ws_root = std::path::PathBuf::from(&ws.path);
                let _write_guard = match crate::application::workspace_write_lock::WorkspaceWriteCoordinator::global()
                    .lock_exclusive(&ws_root, "human_file_save")
                    .await
                {
                    Ok(guard) => guard,
                    Err(error) => return ApiResponse::error(req.id, error.to_string()),
                };
                let before_text = self
                    .env
                    .files
                    .read_file(&ws, &rel_path, Some(512 * 1024))
                    .await
                    .ok()
                    .map(|r| r.content)
                    .unwrap_or_default();
                let after_text = content.to_string();

                let mut params = WriteWorkspaceFileParams::new(ws.id.clone(), path, content);
                params.create_parents = create_parents;
                params.overwrite = overwrite;

                match self.env.files.write_file(&ws, params).await {
                    Ok(res) => {
                        if let Some(store) = self.kernel.sqlite_store.as_ref() {
                            let turn_id =
                                format!("human:{}", chrono::Utc::now().timestamp_millis());
                            let _ = crate::application::blame_ingestor::ingest_file_blame(
                                store,
                                &crate::application::blame_ingestor::BlameIngestRequest {
                                    session_id: ws.id.as_str(),
                                    turn_id: &turn_id,
                                    tool_call_id: None,
                                    actor_kind: crate::application::blame_ingestor::BlameActorKind::HumanEdit,
                                    permit_id: None,
                                    author_model: None,
                                    author_persona_id: None,
                                    rel_path: &rel_path,
                                    before_text: &before_text,
                                    after_text: &after_text,
                                    prompt_snippet: "Human editor save",
                                },
                            );
                        }
                        match serde_json::to_value(&res) {
                            Ok(val) => ApiResponse::success(req.id, val),
                            Err(e) => ApiResponse::error(req.id, e.to_string()),
                        }
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            unknown => {
                ApiResponse::error(req.id, format!("Unknown workspace files method: {unknown}"))
            }
        }
    }
}
