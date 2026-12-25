//! Application Service orchestrating Order tickets, permit-bound outbox governance,
//! deterministic paper fill settlement, position closing (Exit Immunity), and emergency stops.

use super::dto::*;
use super::MarketService;
use crate::{
    CloseReason, DecisionContext, OrderBookSnapshot, OrderDirection, OrderTicket,
    OrderTicketStatus, OrderType, PreTradeDecisionGate, QuantPort, QuantPositionRecord,
    TradeFillRecord,
};
use custos_contracts::{digest, new_id, Assurance, DomainError, ExecutionReceipt, ReceiptStatus};
use custos_engine::contracts::storage::{OutboxEntry, OutboxPort, OutboxStatus};

pub struct OrderExecutionService;

async fn settle_paper_fill(
    ticket: &mut OrderTicket,
    task_id: &str,
    explicit_price: Option<f64>,
    close_reason: Option<CloseReason>,
    quant_port: &dyn QuantPort,
) -> Result<TradeFillRecord, DomainError> {
    let fill_price = match explicit_price.or(ticket.limit_price) {
        Some(p) if p > 0.0 => p,
        _ => {
            let bars = quant_port.get_market_bars(&ticket.symbol, "1d", 1).await?;
            bars.last()
                .map(|b| b.close)
                .filter(|&p| p > 0.0)
                .ok_or_else(|| {
                    DomainError::Validation(format!(
                        "Cannot settle paper fill for '{}': no limit_price or market bars available",
                        ticket.symbol
                    ))
                })?
        }
    };

    let slippage_sign = match ticket.direction {
        OrderDirection::Buy | OrderDirection::BuyToCover => 1.0,
        OrderDirection::Sell | OrderDirection::SellShort => -1.0,
    };
    let exec_price = fill_price * (1.0 + slippage_sign * ticket.estimated_slippage_bps * 1e-4);
    let commission = (exec_price * ticket.quantity).abs() * 0.0005;
    let now = chrono::Utc::now().timestamp();

    let fill = TradeFillRecord {
        fill_id: new_id("fill"),
        order_id: ticket.id.clone(),
        symbol: ticket.symbol.clone(),
        direction: ticket.direction,
        price: exec_price,
        quantity: ticket.quantity,
        commission,
        timestamp: now,
        exit_reason: close_reason.map(|r| r.as_str().to_string()),
    };

    quant_port
        .save_fill(&fill, &ticket.strategy_id, task_id, "paper")
        .await?;

    // Reconcile persisted position state in SQLite
    let existing_positions = quant_port
        .list_positions(Some(&ticket.strategy_id), Some(task_id))
        .await?;
    let (pos_dir, is_closing) = match ticket.direction {
        OrderDirection::Buy => ("long", false),
        OrderDirection::Sell => ("long", true),
        OrderDirection::SellShort => ("short", false),
        OrderDirection::BuyToCover => ("short", true),
    };

    let strat_market = quant_port
        .get_strategy(&ticket.strategy_id)
        .await
        .ok()
        .flatten()
        .map(|s| s.market)
        .unwrap_or_else(|| "USStock".to_string());

    let make_pos = |dir: &str, qty: f64, pnl: f64| QuantPositionRecord {
        id: new_id("pos"),
        task_id: task_id.to_string(),
        strategy_id: ticket.strategy_id.clone(),
        symbol: ticket.symbol.clone(),
        market: strat_market.clone(),
        direction: dir.into(),
        quantity: qty,
        avg_entry_price: exec_price,
        realized_pnl: pnl,
        updated_at: now,
    };

    if let Some(mut pos) = existing_positions
        .into_iter()
        .find(|p| p.symbol == ticket.symbol && p.direction == pos_dir)
    {
        if is_closing {
            let closed_qty = pos.quantity.min(ticket.quantity);
            let remaining_flip = (ticket.quantity - closed_qty).max(0.0);
            let sign = if pos_dir == "long" { 1.0 } else { -1.0 };
            pos.realized_pnl += (exec_price - pos.avg_entry_price) * closed_qty * sign - commission;
            pos.quantity = (pos.quantity - closed_qty).max(0.0);
            pos.updated_at = now;
            if pos.quantity <= 1e-9 {
                quant_port
                    .delete_position(task_id, &ticket.strategy_id, &ticket.symbol, pos_dir)
                    .await?;
            } else {
                quant_port.upsert_position(&pos).await?;
            }
            if remaining_flip > 1e-9 {
                let flip_dir = if pos_dir == "long" { "short" } else { "long" };
                quant_port
                    .upsert_position(&make_pos(flip_dir, remaining_flip, 0.0))
                    .await?;
            }
        } else {
            let new_qty = pos.quantity + ticket.quantity;
            pos.avg_entry_price =
                (pos.quantity * pos.avg_entry_price + ticket.quantity * exec_price) / new_qty;
            pos.quantity = new_qty;
            pos.updated_at = now;
            quant_port.upsert_position(&pos).await?;
        }
    } else if !is_closing {
        quant_port
            .upsert_position(&make_pos(pos_dir, ticket.quantity, -commission))
            .await?;
    } else if ticket.quantity > 1e-9 {
        let open_dir = if pos_dir == "long" { "short" } else { "long" };
        quant_port
            .upsert_position(&make_pos(open_dir, ticket.quantity, -commission))
            .await?;
    }

    ticket.fill()?;
    quant_port.update_order_ticket(ticket).await?;
    Ok(fill)
}

impl OrderExecutionService {
    pub async fn create_orders(
        req: CreateOrdersRequest,
        quant_port: &dyn QuantPort,
    ) -> Result<Vec<OrderTicket>, DomainError> {
        if req.strategy_id.trim().is_empty() {
            return Err(DomainError::Validation(
                "Missing or empty 'strategy_id' parameter".into(),
            ));
        }
        if req.task_id.trim().is_empty() {
            return Err(DomainError::Validation(
                "Missing or empty 'task_id' parameter".into(),
            ));
        }

        let mut created = Vec::with_capacity(req.orders.len());
        for ord in req.orders {
            let direction = match ord.direction.trim().to_lowercase().as_str() {
                "buy" => OrderDirection::Buy,
                "sell" => OrderDirection::Sell,
                "sell_short" => OrderDirection::SellShort,
                "buy_to_cover" => OrderDirection::BuyToCover,
                other => {
                    return Err(DomainError::Validation(format!(
                        "Invalid order direction '{other}': expected buy, sell, sell_short, or buy_to_cover"
                    )));
                }
            };
            let mut ticket = OrderTicket::new(
                &req.strategy_id,
                &ord.symbol,
                direction,
                ord.quantity,
                ord.target_weight,
            )
            .map_err(|e| DomainError::Validation(format!("Invalid order: {e}")))?;

            let ref_price = ord.limit_price.unwrap_or(100.0).max(0.01);
            let ctx = DecisionContext::new(&ord.symbol, direction, ord.quantity, ref_price)?;
            let outcome = PreTradeDecisionGate::default().evaluate(&ctx);
            if !outcome.is_allowed() {
                return Err(DomainError::Validation(format!(
                    "Order for '{}' rejected by PreTradeDecisionGate: {:?}",
                    ord.symbol, outcome
                )));
            }

            if let Some(limit) = ord.limit_price {
                ticket = ticket.with_limit_price(limit);
            }
            if let Some(slippage) = ord.estimated_slippage_bps {
                ticket = ticket.with_algorithmic_execution(OrderType::Twap, slippage);
            }
            quant_port.save_order_ticket(&ticket, &req.task_id).await?;
            created.push(ticket);
        }
        Ok(created)
    }

    pub async fn list_orders(
        req: ListOrdersRequest,
        quant_port: &dyn QuantPort,
    ) -> Result<Vec<OrderTicket>, DomainError> {
        quant_port
            .list_order_tickets(req.strategy_id.as_deref(), req.task_id.as_deref())
            .await
    }

    pub async fn preflight_order_approval(
        order_id: &str,
        task_id: &str,
        execution_price: Option<f64>,
        quant_port: &dyn QuantPort,
    ) -> Result<(), DomainError> {
        if task_id.trim().is_empty() {
            return Err(DomainError::Validation(
                "Missing or empty 'task_id' parameter".into(),
            ));
        }
        let task_orders = quant_port.list_order_tickets(None, Some(task_id)).await?;
        if !task_orders.iter().any(|order| order.id == order_id) {
            return Err(DomainError::NotFound {
                kind: "Order for Task".into(),
                id: order_id.into(),
            });
        }
        let ticket = quant_port
            .get_order_ticket(order_id)
            .await?
            .ok_or_else(|| DomainError::NotFound {
                kind: "Order".into(),
                id: order_id.into(),
            })?;
        let estimated_price = execution_price
            .or(ticket.limit_price)
            .filter(|price| price.is_finite() && *price > 0.0)
            .ok_or_else(|| {
                DomainError::Validation(
                    "A real positive execution price is required for risk evaluation".into(),
                )
            })?;
        let gate = MarketService::evaluate_gate_with_store(
            EvaluateGateRequest {
                task_id: task_id.into(),
                strategy_id: ticket.strategy_id,
                symbol: ticket.symbol,
                direction: ticket.direction.to_string(),
                quantity: ticket.quantity,
                estimated_price,
                current_drawdown: None,
                consecutive_losses: None,
                daily_executed_notional: None,
                is_risk_reducing: false,
            },
            quant_port,
        )
        .await?;
        if !gate
            .get("is_allowed")
            .and_then(serde_json::Value::as_bool)
            .unwrap_or(false)
        {
            return Err(DomainError::Validation(format!(
                "Pre-trade risk gate rejected order approval: {}",
                gate["outcome"]
            )));
        }
        Ok(())
    }

    pub async fn approve_order(
        req: ApproveOrderRequest,
        quant_port: &dyn QuantPort,
        outbox_port: Option<&dyn OutboxPort>,
    ) -> Result<serde_json::Value, DomainError> {
        Self::preflight_order_approval(
            &req.order_id,
            &req.task_id,
            req.execution_price,
            quant_port,
        )
        .await?;
        if req.permit_id.trim().is_empty() {
            return Err(DomainError::Validation(
                "Missing or empty 'permit_id' parameter for order approval".into(),
            ));
        }

        let mut ticket = quant_port
            .get_order_ticket(&req.order_id)
            .await?
            .ok_or_else(|| DomainError::NotFound {
                kind: "Order".into(),
                id: req.order_id.clone(),
            })?;

        ticket
            .approve_with_permit(req.permit_id.clone())
            .map_err(|e| {
                DomainError::Validation(format!("Approval state transition failed: {e}"))
            })?;

        let outbox_item = ticket.to_outbox_action_item(&req.task_id);
        let idempotency_key = format!(
            "quant:order:{}:{}:{}",
            req.task_id,
            ticket.id,
            &digest(outbox_item.payload_digest.as_bytes())[..16]
        );

        let initial_outbox_status = if req.execute_paper {
            OutboxStatus::Dispatching
        } else {
            OutboxStatus::Approved
        };

        // Stage outbox entry BEFORE mutating ticket/fill/position state so outbox failures never leave partial commits.
        if let Some(outbox) = outbox_port {
            let outbox_entry = OutboxEntry {
                id: outbox_item.id.clone(),
                task_id: req.task_id.clone(),
                action_id: outbox_item.action_type.clone(),
                permit_id: req.permit_id.clone(),
                argument_digest: outbox_item.payload_digest.clone(),
                idempotency_key: Some(idempotency_key.clone()),
                status: initial_outbox_status,
                created_at: chrono::Utc::now(),
                receipt: None,
                recipient: Some(outbox_item.recipient.clone()),
                payload_json: outbox_item.payload_json.clone(),
                error_message: None,
            };
            outbox.enqueue(outbox_entry).await?;
        }

        if let Err(err) = quant_port.update_order_ticket(&ticket).await {
            if let Some(outbox) = outbox_port {
                let _ = outbox.mark_failed(&outbox_item.id, &err.to_string()).await;
            }
            return Err(err);
        }

        let settled_fill = if req.execute_paper {
            let fill = match settle_paper_fill(
                &mut ticket,
                &req.task_id,
                req.execution_price,
                None,
                quant_port,
            )
            .await
            {
                Ok(f) => f,
                Err(err) => {
                    if let Some(outbox) = outbox_port {
                        let _ = outbox.mark_failed(&outbox_item.id, &err.to_string()).await;
                    }
                    return Err(err);
                }
            };
            let fill_val = serde_json::to_value(&fill).unwrap_or_default();
            let receipt = ExecutionReceipt {
                receipt_id: new_id("rcpt"),
                permit_id: req.permit_id.clone(),
                action_id: outbox_item.action_type.clone(),
                status: ReceiptStatus::Success,
                output_digest: format!("sha256:{}", digest(fill_val.to_string().as_bytes())),
                output_data: Some(fill_val),
                error_message: None,
                duration_ms: Some(1),
                executed_at: chrono::Utc::now(),
                assurance: Assurance::CustosMediated,
            };
            if let Some(outbox) = outbox_port {
                outbox.mark_receipted(&outbox_item.id, receipt).await?;
            }
            Some(fill)
        } else {
            None
        };

        let status_label = if settled_fill.is_some() {
            "filled"
        } else {
            "approved"
        };
        Ok(serde_json::json!({
            "approved_ticket": ticket,
            "status": status_label,
            "permit_id": req.permit_id,
            "idempotency_key": idempotency_key,
            "outbox_action_id": outbox_item.id,
            "fill": settled_fill,
        }))
    }

    /// Creates a real risk-reducing close-position order with Exit Immunity verified.
    pub async fn preflight_close_position(
        req: &ClosePositionRequest,
        quant_port: &dyn QuantPort,
    ) -> Result<QuantPositionRecord, DomainError> {
        if req.task_id.trim().is_empty() || req.strategy_id.trim().is_empty() {
            return Err(DomainError::Validation(
                "A real Task ID and strategy ID are required to close a position".into(),
            ));
        }
        if !req.mark_price.is_finite()
            || req.mark_price <= 0.0
            || !req.quantity.is_finite()
            || req.quantity <= 0.0
        {
            return Err(DomainError::Validation(
                "Close quantity and mark price must be positive finite values".into(),
            ));
        }
        let expected_direction = match req.direction.trim().to_ascii_lowercase().as_str() {
            "long" => "long",
            "short" => "short",
            other => {
                return Err(DomainError::Validation(format!(
                    "Invalid position direction '{other}': expected long or short"
                )))
            }
        };
        let positions = quant_port
            .list_positions(Some(&req.strategy_id), Some(&req.task_id))
            .await?;
        let held_position = positions
            .into_iter()
            .find(|position| {
                position.symbol == req.symbol
                    && position.direction.eq_ignore_ascii_case(expected_direction)
            })
            .ok_or_else(|| {
                DomainError::Validation(
                    "No matching position exists in this Task and strategy".into(),
                )
            })?;
        if req.quantity > held_position.quantity {
            return Err(DomainError::Validation(format!(
                "Close quantity {} exceeds the Task position quantity {}",
                req.quantity, held_position.quantity
            )));
        }
        Ok(held_position)
    }

    pub async fn close_position(
        req: ClosePositionRequest,
        quant_port: &dyn QuantPort,
        outbox_port: Option<&dyn OutboxPort>,
    ) -> Result<serde_json::Value, DomainError> {
        Self::preflight_close_position(&req, quant_port).await?;

        let close_dir = if req.direction.eq_ignore_ascii_case("short") {
            OrderDirection::BuyToCover
        } else {
            OrderDirection::Sell
        };

        let ctx = DecisionContext::new(&req.symbol, close_dir, req.quantity, req.mark_price)?
            .with_risk_state(0.0, 0, 0.0, true);
        let gate = PreTradeDecisionGate::default();
        let outcome = gate.evaluate(&ctx);
        if !outcome.is_allowed() {
            return Err(DomainError::Validation(format!(
                "Close position rejected by pre-trade gate: {:?}",
                outcome
            )));
        }

        let mut ticket =
            OrderTicket::new(&req.strategy_id, &req.symbol, close_dir, req.quantity, 0.0)?
                .with_limit_price(req.mark_price);

        let mut fill = None;
        if let Some(permit_id) = req.permit_id.filter(|p| !p.trim().is_empty()) {
            ticket.approve_with_permit(permit_id.clone())?;
            let outbox_item = ticket.to_outbox_action_item(&req.task_id);
            let idem = format!("quant:close:{}:{}", req.task_id, ticket.id);
            let initial_status = if req.execute_paper {
                OutboxStatus::Dispatching
            } else {
                OutboxStatus::Approved
            };
            if let Some(outbox) = outbox_port {
                outbox
                    .enqueue(OutboxEntry {
                        id: outbox_item.id.clone(),
                        task_id: req.task_id.clone(),
                        action_id: "quant_position_close".into(),
                        permit_id: permit_id.clone(),
                        argument_digest: outbox_item.payload_digest.clone(),
                        idempotency_key: Some(idem),
                        status: initial_status,
                        created_at: chrono::Utc::now(),
                        receipt: None,
                        recipient: Some(outbox_item.recipient.clone()),
                        payload_json: outbox_item.payload_json.clone(),
                        error_message: None,
                    })
                    .await?;
            }
            quant_port.save_order_ticket(&ticket, &req.task_id).await?;
            if req.execute_paper {
                let settled = settle_paper_fill(
                    &mut ticket,
                    &req.task_id,
                    Some(req.mark_price),
                    Some(CloseReason::ManualClose),
                    quant_port,
                )
                .await?;
                let fill_val = serde_json::to_value(&settled).unwrap_or_default();
                if let Some(outbox) = outbox_port {
                    outbox
                        .mark_receipted(
                            &outbox_item.id,
                            ExecutionReceipt {
                                receipt_id: new_id("rcpt"),
                                permit_id,
                                action_id: "quant_position_close".into(),
                                status: ReceiptStatus::Success,
                                output_digest: format!(
                                    "sha256:{}",
                                    digest(fill_val.to_string().as_bytes())
                                ),
                                output_data: Some(fill_val),
                                error_message: None,
                                duration_ms: Some(1),
                                executed_at: chrono::Utc::now(),
                                assurance: Assurance::CustosMediated,
                            },
                        )
                        .await?;
                }
                fill = Some(settled);
            }
        } else {
            quant_port.save_order_ticket(&ticket, &req.task_id).await?;
        }

        Ok(serde_json::json!({
            "gate_outcome": outcome,
            "ticket": ticket,
            "fill": fill,
        }))
    }

    pub async fn kill_switch(
        req: KillSwitchRequest,
        quant_port: &dyn QuantPort,
    ) -> Result<serde_json::Value, DomainError> {
        quant_port
            .set_kill_switch_active(true, &req.reason, "operator_or_agent")
            .await?;
        let all_orders = quant_port.list_order_tickets(None, None).await?;

        let mut cancelled_count = 0usize;
        let mut dispatchable_orders_unchanged = 0usize;
        for mut ticket in all_orders {
            match ticket.status {
                OrderTicketStatus::Draft | OrderTicketStatus::AwaitingPermit => {
                    ticket.cancel()?;
                    quant_port.update_order_ticket(&ticket).await?;
                    cancelled_count += 1;
                }
                OrderTicketStatus::Approved | OrderTicketStatus::Routed => {
                    // These tickets may already have an actionable outbox record.
                    // The current OutboxPort has no cancellation transition.
                    dispatchable_orders_unchanged += 1;
                }
                _ => {}
            }
        }

        Ok(serde_json::json!({
            "status": if dispatchable_orders_unchanged == 0 { "local_pending_orders_cancelled" } else { "partial_local_cancellation" },
            "reason": req.reason,
            "cancelled_orders_count": cancelled_count,
            "dispatchable_orders_unchanged": dispatchable_orders_unchanged,
            "broker_cancellation": "not_dispatched",
            "timestamp": chrono::Utc::now().to_rfc3339(),
        }))
    }

    pub async fn get_orderbook(
        req: GetOrderbookRequest,
        _quant_port: Option<&dyn QuantPort>,
    ) -> Result<OrderBookSnapshot, DomainError> {
        let _ = req.depth;
        Err(DomainError::Validation(format!(
            "Live L2 orderbook feed is not connected for '{}'; synthetic orderbook depth is disabled (Zero-Mock INV-11)",
            req.symbol
        )))
    }
}
