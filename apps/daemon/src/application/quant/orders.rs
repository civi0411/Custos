//! Order execution, ticket creation, approval workflow, position closing (Exit Immunity),
//! kill switch and orderbook depth (Transport Adapter).

use crate::api::*;
use custos_contracts::{ActionIntent, RiskLevel};
use custos_engine::contracts::kernel::{KernelPort, TrustedKernel};
use custos_workbench_quant::services::{OrderExecutionService, *};

impl LocalApiDispatcher {
    async fn mint_operator_permit(
        &self,
        task_id: &str,
        action_name: &str,
        target: &str,
        payload: serde_json::Value,
        risk_level: RiskLevel,
    ) -> Result<String, String> {
        let fallback_kernel;
        let kernel: &TrustedKernel = if let Some(ref k) = self.kernel.trusted_kernel {
            k.as_ref()
        } else if let Some(ref store) = self.kernel.sqlite_store {
            fallback_kernel = TrustedKernel::new(store.clone());
            &fallback_kernel
        } else {
            return Err(
                "Kernel authority store is unavailable; refusing to fabricate an operator permit"
                    .into(),
            );
        };
        let intent = ActionIntent::new(
            custos_contracts::new_id("act"),
            action_name.to_string(),
            target.to_string(),
            payload,
            risk_level,
        )
        .with_task_id(task_id.to_string());
        let permit = kernel
            .request_permit(task_id, &intent, "human_operator")
            .await
            .map_err(|e| format!("Kernel permit issuance failed: {e}"))?;
        let consumed = kernel
            .consume_permit(&permit.id, &intent)
            .await
            .map_err(|e| format!("Kernel permit consumption failed: {e}"))?;
        Ok(consumed.id)
    }

    async fn consume_operator_permit(
        &self,
        task_id: &str,
        permit_id: &str,
        action_name: &str,
        target: &str,
        payload: serde_json::Value,
        risk_level: RiskLevel,
    ) -> Result<String, String> {
        let fallback_kernel;
        let kernel: &TrustedKernel = if let Some(ref k) = self.kernel.trusted_kernel {
            k.as_ref()
        } else if let Some(ref store) = self.kernel.sqlite_store {
            fallback_kernel = TrustedKernel::new(store.clone());
            &fallback_kernel
        } else {
            return Err(
                "Kernel authority store is unavailable; refusing to accept an unverified operator permit"
                    .into(),
            );
        };
        let intent = ActionIntent::new(
            custos_contracts::new_id("act"),
            action_name.to_string(),
            target.to_string(),
            payload,
            risk_level,
        )
        .with_task_id(task_id.to_string());
        kernel
            .consume_permit(permit_id, &intent)
            .await
            .map(|permit| permit.id)
            .map_err(|error| format!("Operator permit validation failed: {error}"))
    }

    pub(crate) async fn handle_quant_orders(&self, req: ApiRequest) -> ApiResponse {
        let Some(quant_arc) = self.quant_port() else {
            return ApiResponse::error(req.id, "Quant workbench is not enabled on daemon");
        };
        let quant: &dyn custos_workbench_quant::QuantPort = quant_arc.as_ref();

        match req.method.as_str() {
            METHOD_QUANT_ORDERS_CREATE => {
                let cmd: CreateOrdersRequest = match serde_json::from_value(req.params) {
                    Ok(c) => c,
                    Err(e) => {
                        return ApiResponse::error(
                            req.id,
                            format!("Invalid create orders payload: {e}"),
                        )
                    }
                };
                match OrderExecutionService::create_orders(cmd, quant).await {
                    Ok(created) => ApiResponse::success(
                        req.id,
                        serde_json::json!({ "created_orders": created }),
                    ),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }

            METHOD_QUANT_ORDERS_LIST => {
                let cmd: ListOrdersRequest = match serde_json::from_value(req.params) {
                    Ok(c) => c,
                    Err(e) => {
                        return ApiResponse::error(
                            req.id,
                            format!("Invalid list orders payload: {e}"),
                        )
                    }
                };
                match OrderExecutionService::list_orders(cmd, quant).await {
                    Ok(orders) => {
                        ApiResponse::success(req.id, serde_json::json!({ "orders": orders }))
                    }
                    Err(e) => ApiResponse::error(req.id, format!("Failed to list orders: {e}")),
                }
            }

            METHOD_QUANT_ORDERS_APPROVE => {
                let mut cmd: ApproveOrderRequest = match serde_json::from_value(req.params) {
                    Ok(c) => c,
                    Err(e) => {
                        return ApiResponse::error(
                            req.id,
                            format!("Invalid approve order payload: {e}"),
                        )
                    }
                };
                if cmd.task_id.trim().is_empty() {
                    return ApiResponse::error(req.id, "Missing or empty 'task_id' parameter");
                }
                if let Err(error) = OrderExecutionService::preflight_order_approval(
                    &cmd.order_id,
                    &cmd.task_id,
                    cmd.execution_price,
                    quant,
                )
                .await
                {
                    return ApiResponse::error(req.id, error.to_string());
                }
                let ticket = match quant.get_order_ticket(&cmd.order_id).await {
                    Ok(Some(t)) => t,
                    Ok(None) => {
                        return ApiResponse::error(
                            req.id,
                            format!("Order ticket '{}' not found", cmd.order_id),
                        )
                    }
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                };
                let permit_args = serde_json::json!({
                    "order_id": ticket.id,
                    "task_id": cmd.task_id,
                    "strategy_id": ticket.strategy_id,
                    "symbol": ticket.symbol,
                    "direction": format!("{:?}", ticket.direction),
                    "quantity": ticket.quantity,
                    "limit_price": ticket.limit_price,
                    "execution_price": cmd.execution_price,
                    "execute_paper": cmd.execute_paper,
                });
                let permit_result = if cmd.permit_id == "auto_issue" {
                    if !cmd.execute_paper {
                        Err("Non-paper orders require an explicit pre-approved human permit ID (auto_issue is forbidden)".into())
                    } else {
                        self.mint_operator_permit(
                            &cmd.task_id,
                            "quant_order_approve",
                            &cmd.order_id,
                            permit_args,
                            RiskLevel::Low,
                        )
                        .await
                    }
                } else {
                    self.consume_operator_permit(
                        &cmd.task_id,
                        &cmd.permit_id,
                        "quant_order_approve",
                        &cmd.order_id,
                        permit_args,
                        if cmd.execute_paper {
                            RiskLevel::Low
                        } else {
                            RiskLevel::High
                        },
                    )
                    .await
                };
                match permit_result {
                    Ok(permit) => cmd.permit_id = permit,
                    Err(error) => return ApiResponse::error(req.id, error),
                }
                let outbox = self.outbox_repo();
                match OrderExecutionService::approve_order(
                    cmd,
                    quant,
                    outbox.map(|o| o as &dyn custos_engine::contracts::storage::OutboxPort),
                )
                .await
                {
                    Ok(result) => ApiResponse::success(req.id, result),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }

            METHOD_QUANT_ORDERS_CLOSE_POSITION => {
                let mut cmd: ClosePositionRequest = match serde_json::from_value(req.params) {
                    Ok(c) => c,
                    Err(e) => {
                        return ApiResponse::error(
                            req.id,
                            format!("Invalid close position payload: {e}"),
                        )
                    }
                };
                if let Err(error) =
                    OrderExecutionService::preflight_close_position(&cmd, quant).await
                {
                    return ApiResponse::error(req.id, error.to_string());
                }
                let action_payload = serde_json::json!({
                    "symbol": cmd.symbol,
                    "quantity": cmd.quantity,
                    "direction": cmd.direction
                });
                let risk_level = if cmd.execute_paper {
                    RiskLevel::Low
                } else {
                    RiskLevel::High
                };
                let permit_result = match cmd.permit_id.as_deref() {
                    Some("auto_issue") => {
                        if !cmd.execute_paper {
                            Err("Non-paper position closes require an explicit pre-approved human permit ID (auto_issue is forbidden)".into())
                        } else {
                            self.mint_operator_permit(
                                &cmd.task_id,
                                "quant_position_close",
                                &cmd.symbol,
                                action_payload,
                                RiskLevel::Low,
                            )
                            .await
                        }
                    }
                    Some(permit_id) => {
                        self.consume_operator_permit(
                            &cmd.task_id,
                            permit_id,
                            "quant_position_close",
                            &cmd.symbol,
                            action_payload,
                            risk_level,
                        )
                        .await
                    }
                    None => {
                        Err("A verified operator permit is required to close a position".into())
                    }
                };
                match permit_result {
                    Ok(permit) => cmd.permit_id = Some(permit),
                    Err(error) => return ApiResponse::error(req.id, error),
                }
                let outbox = self.outbox_repo();
                match OrderExecutionService::close_position(
                    cmd,
                    quant,
                    outbox.map(|o| o as &dyn custos_engine::contracts::storage::OutboxPort),
                )
                .await
                {
                    Ok(result) => ApiResponse::success(req.id, result),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }

            METHOD_QUANT_KILL_SWITCH => {
                let cmd: KillSwitchRequest = match serde_json::from_value(req.params) {
                    Ok(cmd) => cmd,
                    Err(error) => {
                        return ApiResponse::error(
                            req.id,
                            format!("Invalid kill-switch payload: {error}"),
                        )
                    }
                };
                match OrderExecutionService::kill_switch(cmd, quant).await {
                    Ok(result) => ApiResponse::success(req.id, result),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }

            METHOD_QUANT_ORDERBOOK_GET => {
                let cmd: GetOrderbookRequest = match serde_json::from_value(req.params) {
                    Ok(cmd) => cmd,
                    Err(error) => {
                        return ApiResponse::error(
                            req.id,
                            format!("Invalid orderbook payload: {error}"),
                        )
                    }
                };
                match OrderExecutionService::get_orderbook(cmd, Some(quant)).await {
                    Ok(snapshot) => {
                        let val = serde_json::to_value(&snapshot).unwrap_or_default();
                        ApiResponse::success(req.id, val)
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }

            _ => ApiResponse::error(
                req.id,
                format!("Unknown quant orders method: {}", req.method),
            ),
        }
    }
}
