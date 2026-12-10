//! Local API RPC handler for `v1.system.decide` (backing `/v1/systemone` & `system_decide` MCP).

use crate::api::{ApiRequest, ApiResponse, LocalApiDispatcher};
use custos_contracts::{TypedDecisionRequest, TypedJudgmentPort};
use custos_integrations::models::systemone_adapter::SystemOneCompositeJudge;

impl LocalApiDispatcher {
    pub(crate) async fn handle_system_decide(&self, req: ApiRequest) -> ApiResponse {
        let decision_req: TypedDecisionRequest = match serde_json::from_value(req.params) {
            Ok(v) => v,
            Err(err) => {
                return ApiResponse::error(
                    req.id,
                    format!("Invalid TypedDecisionRequest payload: {err}"),
                );
            }
        };
        let judge = SystemOneCompositeJudge::default();
        match judge.decide_typed(&decision_req).await {
            Ok(receipt) => ApiResponse::success(req.id, serde_json::json!(receipt)),
            Err(err) => ApiResponse::error(req.id, err.to_string()),
        }
    }
}
