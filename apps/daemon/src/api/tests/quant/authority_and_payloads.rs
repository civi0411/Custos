use super::fixtures::setup_quant_env;
use crate::api::*;

#[tokio::test]
async fn malformed_quant_operational_payloads_are_rejected() {
    let (dispatcher, _) = setup_quant_env().await;

    let kill_switch = dispatcher
        .handle_request(ApiRequest {
            id: "kill_switch_malformed".into(),
            method: METHOD_QUANT_KILL_SWITCH.into(),
            params: serde_json::json!({ "reason": 42 }),
        })
        .await;
    assert!(!kill_switch.is_success());
    assert!(kill_switch
        .error
        .unwrap()
        .contains("Invalid kill-switch payload"));

    let orderbook = dispatcher
        .handle_request(ApiRequest {
            id: "orderbook_malformed".into(),
            method: METHOD_QUANT_ORDERBOOK_GET.into(),
            params: serde_json::json!({ "depth": "deep" }),
        })
        .await;
    assert!(!orderbook.is_success());
    assert!(orderbook
        .error
        .unwrap()
        .contains("Invalid orderbook payload"));
}

#[tokio::test]
async fn quant_kill_switch_reports_local_cancellation_without_fake_broker_dispatch() {
    let (dispatcher, task_id) = setup_quant_env().await;
    let draft = dispatcher
        .handle_request(ApiRequest {
            id: "kill_switch_draft_order".into(),
            method: METHOD_QUANT_ORDERS_CREATE.into(),
            params: serde_json::json!({
                "strategy_id": "strategy_kill_switch",
                "task_id": task_id,
                "orders": [{
                    "symbol": "SPY",
                    "direction": "buy",
                    "quantity": 1.0,
                    "target_weight": 0.1,
                    "limit_price": 500.0
                }]
            }),
        })
        .await;
    assert!(draft.is_success(), "{:?}", draft.error);

    let result = dispatcher
        .handle_request(ApiRequest {
            id: "kill_switch_local_only".into(),
            method: METHOD_QUANT_KILL_SWITCH.into(),
            params: serde_json::json!({ "reason": "operator requested local stop" }),
        })
        .await;
    assert!(result.is_success(), "{:?}", result.error);
    let result = result.result.unwrap();
    assert_eq!(result["status"], "local_pending_orders_cancelled");
    assert_eq!(result["cancelled_orders_count"], 1);
    assert_eq!(result["dispatchable_orders_unchanged"], 0);
    assert_eq!(result["broker_cancellation"], "not_dispatched");

    let orders = dispatcher
        .handle_request(ApiRequest {
            id: "kill_switch_order_state".into(),
            method: METHOD_QUANT_ORDERS_LIST.into(),
            params: serde_json::json!({
                "strategy_id": "strategy_kill_switch",
                "task_id": task_id,
            }),
        })
        .await;
    assert!(orders.is_success(), "{:?}", orders.error);
    assert_eq!(orders.result.unwrap()["orders"][0]["status"], "cancelled");

    let outbox = dispatcher
        .handle_request(ApiRequest {
            id: "kill_switch_no_fabricated_outbox".into(),
            method: METHOD_ASSISTANT_OUTBOX_LIST.into(),
            params: serde_json::json!({ "task_id": task_id }),
        })
        .await;
    assert!(outbox.is_success(), "{:?}", outbox.error);
    assert!(outbox.result.unwrap().as_array().unwrap().is_empty());
}

#[tokio::test]
async fn forged_quant_order_permit_is_rejected() {
    let (dispatcher, task_id) = setup_quant_env().await;
    let create = dispatcher
        .handle_request(ApiRequest {
            id: "forged_permit_order_create".into(),
            method: METHOD_QUANT_ORDERS_CREATE.into(),
            params: serde_json::json!({
                "strategy_id": "strategy_forged_permit",
                "task_id": task_id,
                "orders": [{
                    "symbol": "SPY",
                    "direction": "buy",
                    "quantity": 1.0,
                    "target_weight": 0.1,
                    "limit_price": 500.0
                }]
            }),
        })
        .await;
    assert!(create.is_success(), "{:?}", create.error);
    let order_id = create.result.unwrap()["created_orders"][0]["id"]
        .as_str()
        .unwrap()
        .to_string();

    let forged_approval = dispatcher
        .handle_request(ApiRequest {
            id: "forged_permit_order_approve".into(),
            method: METHOD_QUANT_ORDERS_APPROVE.into(),
            params: serde_json::json!({
                "order_id": order_id,
                "permit_id": "permit_risk_audit_passed_2026",
                "task_id": task_id,
                "execute_paper": true,
                "execution_price": 500.0,
            }),
        })
        .await;
    assert!(!forged_approval.is_success());
    assert!(forged_approval
        .error
        .unwrap()
        .contains("Operator permit validation failed"));
}
