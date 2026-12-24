//! Operator reconciliation handler for uncertain Outbox entries.

use crate::api::contexts::DaemonBroadcastEvent;
use crate::api::*;
use custos_contracts::authority::action::Assurance;
use custos_contracts::{new_id, ExecutionReceipt, ReceiptStatus};
use custos_engine::contracts::storage::{OutboxPort, OutboxStatus};

pub async fn handle_reconcile(dispatcher: &LocalApiDispatcher, req: ApiRequest) -> ApiResponse {
    let outbox = match dispatcher.outbox_repo() {
        Some(repo) => repo,
        None => return ApiResponse::error(req.id, "Outbox storage is not configured"),
    };

    let entry_id = match req
        .params
        .get("id")
        .or_else(|| req.params.get("outbox_id"))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some(id) => id,
        None => return ApiResponse::error(req.id, "Missing outbox id parameter"),
    };

    let outcome = match req
        .params
        .get("outcome")
        .and_then(|v| v.as_str())
        .map(str::trim)
    {
        Some(v @ ("delivered" | "not_delivered" | "unresolved")) => v,
        _ => {
            return ApiResponse::error(
                req.id,
                "Invalid outcome: expected 'delivered', 'not_delivered', or 'unresolved'",
            )
        }
    };

    let evidence = match req
        .params
        .get("evidence")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some(ev) => ev,
        None => {
            return ApiResponse::error(
                req.id,
                "Operator reconciliation requires non-empty evidence",
            )
        }
    };

    let entry = match outbox.get(entry_id).await {
        Ok(Some(e)) => e,
        Ok(None) => {
            return ApiResponse::error(req.id, format!("Outbox entry '{entry_id}' not found"))
        }
        Err(e) => return ApiResponse::error(req.id, format!("Failed to read outbox entry: {e}")),
    };

    if entry.status != OutboxStatus::Uncertain {
        return ApiResponse::error(
            req.id,
            format!(
                "Only uncertain outbox entries can be reconciled; current status is '{:?}'",
                entry.status
            ),
        );
    }

    let (status_str, res) = match outcome {
        "delivered" => {
            let receipt = ExecutionReceipt {
                receipt_id: new_id("rcpt"),
                permit_id: entry.permit_id.clone(),
                action_id: entry.action_id.clone(),
                status: ReceiptStatus::Success,
                output_digest: format!("sha256:{}", custos_contracts::digest(evidence.as_bytes())),
                output_data: Some(serde_json::json!({
                    "reconciled_by": "operator",
                    "outcome": "delivered",
                    "evidence": evidence,
                })),
                error_message: None,
                duration_ms: None,
                executed_at: chrono::Utc::now(),
                assurance: Assurance::ObserveOnly,
            };
            ("receipted", outbox.mark_receipted(entry_id, receipt).await)
        }
        "not_delivered" => (
            "failed",
            outbox
                .mark_failed(
                    entry_id,
                    &format!("Operator reconciled as not_delivered: {evidence}"),
                )
                .await,
        ),
        _ => (
            "uncertain",
            outbox
                .mark_uncertain_with_reason(
                    entry_id,
                    &format!("Operator marked unresolved: {evidence}"),
                )
                .await,
        ),
    };

    if let Err(e) = res {
        return ApiResponse::error(
            req.id,
            format!("Failed persisting reconciliation outcome for '{entry_id}': {e}"),
        );
    }
    let _ = dispatcher
        .kernel
        .event_bus
        .send(DaemonBroadcastEvent::OutboxUpdated {
            id: entry_id.to_string(),
            status: status_str.into(),
        });

    ApiResponse::success(
        req.id,
        serde_json::json!({
            "id": entry_id,
            "outcome": outcome,
            "status": status_str,
            "evidence": evidence,
        }),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use custos_contracts::{new_id, OutboxEntry, OutboxStatus};
    use custos_engine::session::SessionManager;
    use custos_engine::TaskService;
    use std::sync::Arc;

    async fn setup_uncertain_dispatcher() -> (LocalApiDispatcher, String, String) {
        let store = Arc::new(custos_storage::SqliteTaskStore::new_in_memory().unwrap());
        let service = Arc::new(TaskService::new(store.clone()));
        let task = service
            .create_task("Reconcile test".to_string())
            .await
            .unwrap();
        let entry_id = new_id("ob");
        let entry = OutboxEntry {
            id: entry_id.clone(),
            task_id: task.id.clone(),
            action_id: new_id("act"),
            permit_id: new_id("perm"),
            argument_digest: "sha256:test".into(),
            idempotency_key: None,
            status: OutboxStatus::Uncertain,
            created_at: chrono::Utc::now(),
            receipt: None,
            recipient: Some("https://example.com/hook".into()),
            payload_json: Some("{}".into()),
            error_message: Some("timeout".into()),
        };
        store.outbox().enqueue(entry).await.unwrap();
        let sessions = Arc::new(SessionManager::new());
        let bridge = Arc::new(custos_engine::bridge::BridgeService::new(
            sessions.clone(),
            service.clone(),
        ));
        let dispatcher =
            LocalApiDispatcher::new(service, sessions, bridge).with_sqlite_store(store);
        (dispatcher, entry_id, task.id)
    }

    #[tokio::test]
    async fn reconcile_validates_evidence_and_persists_delivered_receipt() {
        let (dispatcher, entry_id, _) = setup_uncertain_dispatcher().await;
        let bad = dispatcher
            .handle_request(ApiRequest {
                id: "rec-empty".into(),
                method: custos_protocol::local_api::methods::METHOD_ASSISTANT_OUTBOX_RECONCILE
                    .into(),
                params: serde_json::json!({ "id": entry_id, "outcome": "delivered", "evidence": "   " }),
            })
            .await;
        assert!(!bad.is_success());

        let ok = dispatcher
            .handle_request(ApiRequest {
                id: "rec-ok".into(),
                method: custos_protocol::local_api::methods::METHOD_ASSISTANT_OUTBOX_RECONCILE
                    .into(),
                params: serde_json::json!({
                    "id": entry_id,
                    "outcome": "delivered",
                    "evidence": "Verified HTTP 200 log ref #42",
                }),
            })
            .await;
        assert!(ok.is_success(), "{:?}", ok.error);
        let stored = dispatcher
            .outbox_repo()
            .unwrap()
            .get(&entry_id)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(stored.status, OutboxStatus::Receipted);
        assert!(stored.receipt.is_some());
    }

    #[tokio::test]
    async fn reconcile_rejects_already_settled_entry() {
        let (dispatcher, entry_id, _) = setup_uncertain_dispatcher().await;
        let first = dispatcher
            .handle_request(ApiRequest {
                id: "rec-not-delivered".into(),
                method: custos_protocol::local_api::methods::METHOD_ASSISTANT_OUTBOX_RECONCILE
                    .into(),
                params: serde_json::json!({
                    "id": entry_id,
                    "outcome": "not_delivered",
                    "evidence": "Confirmed zero webhook deliveries",
                }),
            })
            .await;
        assert!(first.is_success(), "{:?}", first.error);
        let second = dispatcher
            .handle_request(ApiRequest {
                id: "rec-repeat".into(),
                method: custos_protocol::local_api::methods::METHOD_ASSISTANT_OUTBOX_RECONCILE
                    .into(),
                params: serde_json::json!({
                    "id": entry_id,
                    "outcome": "delivered",
                    "evidence": "late attempt",
                }),
            })
            .await;
        assert!(!second.is_success());
    }
}
