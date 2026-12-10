use crate::api::*;
use custos_integrations::local::hf_downloader;

impl LocalApiDispatcher {
    pub(crate) async fn handle_local_models_hub(&self, req: ApiRequest) -> ApiResponse {
        match req.method.as_str() {
            "v1.local_models.hub.search" => {
                let query = req
                    .params
                    .get("query")
                    .and_then(|v| v.as_str())
                    .unwrap_or("qwen gguf");
                let limit = req
                    .params
                    .get("limit")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(12) as usize;
                match hf_downloader::search_hf_gguf_models(query, limit).await {
                    Ok(models) => {
                        ApiResponse::success(req.id, serde_json::json!({ "models": models }))
                    }
                    Err(err) => ApiResponse::error(req.id, err),
                }
            }
            "v1.local_models.hub.files" => {
                let repo_id = match req.params.get("repo_id").and_then(|v| v.as_str()) {
                    Some(r) if !r.trim().is_empty() => r.trim(),
                    _ => return ApiResponse::error(req.id, "Missing repo_id parameter"),
                };
                match hf_downloader::list_hf_repo_gguf_files(repo_id).await {
                    Ok(files) => ApiResponse::success(
                        req.id,
                        serde_json::json!({ "repo_id": repo_id, "files": files }),
                    ),
                    Err(err) => ApiResponse::error(req.id, err),
                }
            }
            "v1.local_models.hub.download" => {
                let repo_id = match req.params.get("repo_id").and_then(|v| v.as_str()) {
                    Some(r) if !r.trim().is_empty() => r.trim(),
                    _ => return ApiResponse::error(req.id, "Missing repo_id parameter"),
                };
                let file_name = match req.params.get("file_name").and_then(|v| v.as_str()) {
                    Some(f) if !f.trim().is_empty() => f.trim(),
                    _ => return ApiResponse::error(req.id, "Missing file_name parameter"),
                };
                let mmproj = req.params.get("mmproj_file_name").and_then(|v| v.as_str());
                match hf_downloader::start_hf_download(repo_id, file_name, mmproj).await {
                    Ok(job) => match serde_json::to_value(&job) {
                        Ok(val) => ApiResponse::success(req.id, val),
                        Err(e) => ApiResponse::error(req.id, e.to_string()),
                    },
                    Err(err) => ApiResponse::error(req.id, err),
                }
            }
            "v1.local_models.hub.downloads.list" => {
                let downloads = hf_downloader::list_downloads().await;
                ApiResponse::success(req.id, serde_json::json!({ "downloads": downloads }))
            }
            "v1.local_models.hub.download.cancel" => {
                let id = req
                    .params
                    .get("download_id")
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let cancelled = hf_downloader::cancel_download(id).await;
                ApiResponse::success(req.id, serde_json::json!({ "cancelled": cancelled }))
            }
            other => ApiResponse::error(req.id, format!("Unknown hub method: {other}")),
        }
    }
}
