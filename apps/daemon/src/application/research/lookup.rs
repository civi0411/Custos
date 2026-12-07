//! Academic Paper Metadata Auto-Lookup RPC handler (`v1.research.sources.lookup`).
//!
//! Delegates paper identifier parsing and HTTP resolution strictly to
//! [`custos_workbench_research::LiteratureLookupPort`].

use crate::api::*;

impl LocalApiDispatcher {
    #[cfg(feature = "custos-workbench-research")]
    pub(crate) async fn handle_research_lookup(&self, req: ApiRequest) -> ApiResponse {
        let Some(raw_id) = req.params.get("identifier").and_then(|v| v.as_str()) else {
            return ApiResponse::error(req.id, "Missing 'identifier' parameter");
        };
        tracing::debug!(
            request_id = %req.id,
            identifier = raw_id,
            "Dispatching research literature lookup"
        );
        let lookup = self.literature_lookup_port();
        match lookup.lookup(raw_id).await {
            Ok(metadata) => match serde_json::to_value(&metadata) {
                Ok(val) => ApiResponse::success(req.id, val),
                Err(e) => ApiResponse::error(req.id, e.to_string()),
            },
            Err(err) => ApiResponse::error(req.id, err.to_string()),
        }
    }

    #[cfg(not(feature = "custos-workbench-research"))]
    pub(crate) async fn handle_research_lookup(&self, req: ApiRequest) -> ApiResponse {
        ApiResponse::error(req.id, "Research workbench is not enabled on daemon")
    }
}
