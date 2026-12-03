use super::{ApiRequest, ApiResponse, LocalApiDispatcher};

impl LocalApiDispatcher {
    pub(crate) async fn handle_authority(&self, req: ApiRequest) -> ApiResponse {
        match req.method.as_str() {
            "v1.authority.grants.list" => {
                let task_id = req.params.get("task_id").and_then(|v| v.as_str());
                let grants = self.kernel.grants.list(task_id);
                ApiResponse::success(req.id, serde_json::json!({ "grants": grants }))
            }
            "v1.authority.grants.revoke" => {
                let id = match req
                    .params
                    .get("id")
                    .or_else(|| req.params.get("grant_id"))
                    .and_then(|v| v.as_str())
                {
                    Some(id) if !id.trim().is_empty() => id,
                    _ => return ApiResponse::error(req.id, "Missing id parameter"),
                };
                let revoked = self.kernel.grants.revoke(id);
                ApiResponse::success(req.id, serde_json::json!({ "id": id, "revoked": revoked }))
            }
            unknown => ApiResponse::error(req.id, format!("Unknown authority method: {unknown}")),
        }
    }
}
