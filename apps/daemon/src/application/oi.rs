//! Omni-Intelligence (OI) API handler for local API transport.

use super::LocalApiDispatcher;
use crate::application::personas::HarnessExecutorRegistry;
use crate::custos_local_api::{ApiRequest, ApiResponse, ExplainPlanRequest};
use custos_contracts::ExecutorRegistryPort;
use custos_engine::oi::ExplainService;

pub struct OiApiHandler;

impl OiApiHandler {
    pub fn explain_with_snapshot(
        req_id: &str,
        params_val: serde_json::Value,
        exec_reg: Option<&HarnessExecutorRegistry<'_>>,
    ) -> ApiResponse {
        let params: ExplainPlanRequest = match serde_json::from_value(params_val) {
            Ok(p) => p,
            Err(e) => return ApiResponse::error(req_id, format!("Invalid params: {e}")),
        };

        let task_id = params
            .task_id
            .unwrap_or_else(|| custos_contracts::new_id("task"));
        let mut snapshot = custos_contracts::oi::DecisionSnapshot::new(&task_id);
        if let Some(budget) = params.budget_limit_tokens {
            snapshot.remaining_budget_tokens = budget;
        }
        if let Some(ref contract) = params.contract {
            snapshot.required_capabilities = contract.required_capabilities.clone();
        }
        if let Some(reg) = exec_reg {
            snapshot.available_executors = reg
                .list_available_executors()
                .into_iter()
                .map(|e| e.harness_id)
                .collect();
        }

        match ExplainService::explain(&snapshot) {
            Ok(mut report) => {
                let title = params.title.trim();
                if !title.is_empty() {
                    report.reasoning = format!("Goal: {title} — {}", report.reasoning);
                    if let Some(first) = report.compiled_nodes_preview.first_mut() {
                        *first = format!("{first}: {title}");
                    }
                }
                match serde_json::to_value(&report) {
                    Ok(val) => ApiResponse::success(req_id, val),
                    Err(e) => ApiResponse::error(req_id, e.to_string()),
                }
            }
            Err(e) => ApiResponse::error(req_id, e.to_string()),
        }
    }
}

impl LocalApiDispatcher {
    pub(crate) async fn handle_oi(&self, req: ApiRequest) -> ApiResponse {
        match req.method.as_str() {
            "v1.oi.explain" => {
                let exec_reg = HarnessExecutorRegistry {
                    harnesses: &self.env.harnesses,
                };
                OiApiHandler::explain_with_snapshot(&req.id, req.params, Some(&exec_reg))
            }
            unknown => ApiResponse::error(req.id, format!("Unknown method: {unknown}")),
        }
    }
}
