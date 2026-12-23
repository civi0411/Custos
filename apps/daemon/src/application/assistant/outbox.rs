//! Personal Assistant Outbox Application Handlers
//!
//! Handles enqueuing, listing, approving, and dispatching outbox action items.

use crate::api::*;
use custos_contracts::authority::action::Assurance;
use custos_contracts::{new_id, ExecutionReceipt, ReceiptStatus};
use custos_engine::contracts::storage::{OutboxEntry, OutboxPort};

pub async fn handle_list(dispatcher: &LocalApiDispatcher, req: ApiRequest) -> ApiResponse {
    let outbox = match dispatcher.outbox_repo() {
        Some(o) => o,
        None => return ApiResponse::error(req.id, "Outbox storage is not configured"),
    };
    let pending = match outbox
        .list_by_status(custos_engine::contracts::storage::OutboxStatus::Pending)
        .await
    {
        Ok(items) => items,
        Err(e) => return ApiResponse::error(req.id, e.to_string()),
    };
    let dispatching = match outbox
        .list_by_status(custos_engine::contracts::storage::OutboxStatus::Dispatching)
        .await
    {
        Ok(items) => items,
        Err(e) => return ApiResponse::error(req.id, e.to_string()),
    };
    let receipted = match outbox
        .list_by_status(custos_engine::contracts::storage::OutboxStatus::Receipted)
        .await
    {
        Ok(items) => items,
        Err(e) => return ApiResponse::error(req.id, e.to_string()),
    };
    let mut all = Vec::new();
    all.extend(pending);
    all.extend(dispatching);
    all.extend(receipted);
    for status in [
        custos_engine::contracts::storage::OutboxStatus::Approved,
        custos_engine::contracts::storage::OutboxStatus::Failed,
        custos_engine::contracts::storage::OutboxStatus::Uncertain,
    ] {
        match outbox.list_by_status(status).await {
            Ok(items) => all.extend(items),
            Err(error) => return ApiResponse::error(req.id, error.to_string()),
        }
    }
    all.sort_by_key(|left| std::cmp::Reverse(left.created_at));
    let task_filter = req.params.get("task_id").and_then(|value| value.as_str());
    let include_internal = req
        .params
        .get("include_internal")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let items: Vec<OutboxActionItem> = all
        .into_iter()
        .filter(|item| task_filter.is_none_or(|id| item.task_id == id))
        .filter(|item| {
            include_internal
                || item.recipient.is_some()
                || !matches!(
                    item.status,
                    custos_engine::contracts::storage::OutboxStatus::Receipted
                )
        })
        .map(|e| {
            let recipient_str = e
                .recipient
                .clone()
                .unwrap_or_else(|| "Unknown (not stored in outbox record)".into());
            let payload_summary_str = e
                .payload_json
                .as_ref()
                .map(|p| {
                    if p.len() > 100 {
                        format!("{}...", p.chars().take(100).collect::<String>())
                    } else {
                        p.clone()
                    }
                })
                .unwrap_or_else(|| format!("Payload digest: {}", e.argument_digest));

            OutboxActionItem {
                id: e.id,
                task_id: e.task_id,
                title: format!("Outbox: {}", e.action_id),
                action_type: e.action_id,
                recipient: recipient_str,
                payload_summary: payload_summary_str,
                payload_digest: e.argument_digest,
                status: match e.status {
                    custos_engine::contracts::storage::OutboxStatus::Approved => "approved".into(),
                    custos_engine::contracts::storage::OutboxStatus::Pending => {
                        "pending_approval".into()
                    }
                    custos_engine::contracts::storage::OutboxStatus::Dispatching => {
                        "dispatching".into()
                    }
                    custos_engine::contracts::storage::OutboxStatus::Receipted => {
                        "receipted".into()
                    }
                    custos_engine::contracts::storage::OutboxStatus::Failed => "failed".into(),
                    custos_engine::contracts::storage::OutboxStatus::Uncertain => {
                        "uncertain".into()
                    }
                },
                permit_id: Some(e.permit_id),
                receipt_id: e.receipt.as_ref().map(|r| r.receipt_id.clone()),
                payload_json: e.payload_json.clone(),
                error_message: e.error_message.clone(),
                created_at: e.created_at.to_rfc3339(),
            }
        })
        .collect();
    ApiResponse::success(req.id, serde_json::to_value(&items).unwrap_or_default())
}

pub async fn handle_create(dispatcher: &LocalApiDispatcher, req: ApiRequest) -> ApiResponse {
    let outbox = match dispatcher.outbox_repo() {
        Some(repo) => repo,
        None => return ApiResponse::error(req.id, "Outbox storage is not configured"),
    };

    let action_type = match req
        .params
        .get("action_type")
        .or_else(|| req.params.get("action_id"))
        .and_then(|v| v.as_str())
    {
        Some(at) if !at.trim().is_empty() => at.to_string(),
        _ => "dispatch_message".to_string(),
    };
    let task_id = match req.params.get("task_id").and_then(|v| v.as_str()) {
        Some(id) if !id.trim().is_empty() => id.to_string(),
        _ => match dispatcher
            .kernel
            .task_service
            .create_task(format!("Outbox: {action_type}"))
            .await
        {
            Ok(task) => task.id,
            Err(e) => {
                return ApiResponse::error(
                    req.id,
                    format!("Failed to allocate task for outbox entry: {e}"),
                )
            }
        },
    };
    let recipient = req
        .params
        .get("recipient")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let payload_val = req.params.get("payload");
    let payload_json = payload_val.map(|v| v.to_string());
    let payload_str = payload_json.as_deref().unwrap_or("{}");
    let argument_digest = format!(
        "sha256:{}",
        custos_contracts::digest(payload_str.as_bytes())
    );
    let permit_id = req
        .params
        .get("permit_id")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .unwrap_or("")
        .to_string();
    let idempotency_key = req
        .params
        .get("idempotency_key")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let entry_id = new_id("ob");
    let mut entry = OutboxEntry::new(
        &entry_id,
        &task_id,
        &action_type,
        &permit_id,
        &argument_digest,
        idempotency_key,
        custos_engine::contracts::storage::OutboxStatus::Pending,
        chrono::Utc::now(),
    );
    entry.recipient = recipient.clone();
    entry.payload_json = payload_json.clone();

    if let Err(e) = outbox.enqueue(entry).await {
        return ApiResponse::error(req.id, format!("Failed to enqueue outbox entry: {e}"));
    }

    let action_item = OutboxActionItem {
        id: entry_id,
        task_id,
        title: format!("Outbox: {action_type}"),
        action_type,
        recipient: recipient.unwrap_or_else(|| "Unknown".into()),
        payload_summary: payload_json
            .clone()
            .unwrap_or_else(|| format!("Payload digest: {argument_digest}")),
        payload_digest: argument_digest,
        status: "pending_approval".into(),
        permit_id: Some(permit_id),
        receipt_id: None,
        payload_json,
        error_message: None,
        created_at: chrono::Utc::now().to_rfc3339(),
    };

    let _ = dispatcher.kernel.event_bus.send(
        crate::api::contexts::DaemonBroadcastEvent::OutboxUpdated {
            id: action_item.id.clone(),
            status: action_item.status.clone(),
        },
    );

    ApiResponse::success(
        req.id,
        serde_json::to_value(&action_item).unwrap_or_default(),
    )
}

pub async fn handle_approve(dispatcher: &LocalApiDispatcher, req: ApiRequest) -> ApiResponse {
    let outbox = match dispatcher.outbox_repo() {
        Some(repo) => repo,
        None => return ApiResponse::error(req.id, "Outbox storage is not configured"),
    };

    let entry_id = match req
        .params
        .get("id")
        .or_else(|| req.params.get("outbox_id"))
        .and_then(|v| v.as_str())
    {
        Some(id) if !id.trim().is_empty() => id,
        _ => return ApiResponse::error(req.id, "Missing outbox id parameter"),
    };

    match outbox.get(entry_id).await {
        Ok(Some(entry)) => {
            let payload_str = entry.payload_json.as_deref().unwrap_or("{}");
            let actual_digest = format!(
                "sha256:{}",
                custos_contracts::digest(payload_str.as_bytes())
            );
            if entry.argument_digest != actual_digest {
                return ApiResponse::error(
                    req.id,
                    format!("Outbox approval rejected: recorded digest '{}' differs from payload digest '{}' (tampered payload)", entry.argument_digest, actual_digest),
                );
            }
            if let Some(expected) = req
                .params
                .get("expected_digest")
                .or_else(|| req.params.get("payload_digest"))
                .and_then(|v| v.as_str())
            {
                if expected != entry.argument_digest {
                    return ApiResponse::error(
                        req.id,
                        format!("Outbox approval rejected: expected digest '{expected}' does not match entry digest '{}'", entry.argument_digest),
                    );
                }
            }
            if let Err(error) = outbox.mark_approved(entry_id).await {
                return ApiResponse::error(req.id, format!("Outbox approval failed: {error}"));
            }
            let _ = dispatcher.kernel.event_bus.send(
                crate::api::contexts::DaemonBroadcastEvent::OutboxUpdated {
                    id: entry.id.clone(),
                    status: "approved".into(),
                },
            );
            if req.params.get("auto_dispatch").and_then(|v| v.as_bool()) == Some(true) {
                return handle_dispatch(dispatcher, req).await;
            }
            ApiResponse::success(
                req.id,
                serde_json::json!({
                    "id": entry.id,
                    "task_id": entry.task_id,
                    "status": "approved",
                    "action_id": entry.action_id,
                    "payload_digest": entry.argument_digest,
                }),
            )
        }
        Ok(None) => ApiResponse::error(req.id, format!("Outbox entry '{entry_id}' not found")),
        Err(e) => ApiResponse::error(req.id, format!("Failed to read outbox entry: {e}")),
    }
}

pub async fn handle_reject(dispatcher: &LocalApiDispatcher, req: ApiRequest) -> ApiResponse {
    let outbox = match dispatcher.outbox_repo() {
        Some(repo) => repo,
        None => return ApiResponse::error(req.id, "Outbox storage is not configured"),
    };

    let entry_id = match req
        .params
        .get("id")
        .or_else(|| req.params.get("outbox_id"))
        .and_then(|v| v.as_str())
    {
        Some(id) if !id.trim().is_empty() => id,
        _ => return ApiResponse::error(req.id, "Missing outbox id parameter"),
    };

    let reason = req
        .params
        .get("reason")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("Rejected by user");

    match outbox.get(entry_id).await {
        Ok(Some(entry)) => {
            if let Err(error) = outbox.mark_failed(entry_id, reason).await {
                return ApiResponse::error(req.id, format!("Outbox rejection failed: {error}"));
            }
            let _ = dispatcher.kernel.event_bus.send(
                crate::api::contexts::DaemonBroadcastEvent::OutboxUpdated {
                    id: entry.id.clone(),
                    status: "failed".into(),
                },
            );
            ApiResponse::success(
                req.id,
                serde_json::json!({
                    "id": entry.id,
                    "task_id": entry.task_id,
                    "status": "rejected",
                    "action_id": entry.action_id,
                }),
            )
        }
        Ok(None) => ApiResponse::error(req.id, format!("Outbox entry '{entry_id}' not found")),
        Err(e) => ApiResponse::error(req.id, format!("Failed to read outbox entry: {e}")),
    }
}

pub async fn handle_dispatch(dispatcher: &LocalApiDispatcher, req: ApiRequest) -> ApiResponse {
    let outbox = match dispatcher.outbox_repo() {
        Some(repo) => repo,
        None => return ApiResponse::error(req.id, "Outbox storage is not configured"),
    };

    let entry_id = match req
        .params
        .get("id")
        .or_else(|| req.params.get("outbox_id"))
        .and_then(|v| v.as_str())
    {
        Some(id) if !id.trim().is_empty() => id,
        _ => return ApiResponse::error(req.id, "Missing outbox id parameter"),
    };

    let entry = match outbox.get(entry_id).await {
        Ok(Some(e)) => e,
        Ok(None) => {
            return ApiResponse::error(req.id, format!("Outbox entry '{entry_id}' not found"))
        }
        Err(e) => return ApiResponse::error(req.id, format!("Failed to read outbox entry: {e}")),
    };

    if entry.status != custos_engine::contracts::storage::OutboxStatus::Approved {
        return ApiResponse::error(
            req.id,
            format!("Outbox entry '{entry_id}' requires durable approval before dispatch; current status is '{:?}'", entry.status),
        );
    }

    let payload_str = entry.payload_json.as_deref().unwrap_or("{}");
    let actual_digest = format!(
        "sha256:{}",
        custos_contracts::digest(payload_str.as_bytes())
    );
    if entry.argument_digest != actual_digest {
        return ApiResponse::error(
            req.id,
            format!("Outbox entry '{entry_id}' argument digest mismatch: recorded '{}', calculated '{}'. Dispatch blocked.", entry.argument_digest, actual_digest),
        );
    }

    // CAS transition to Dispatching (fences duplicate dispatch)
    if let Err(e) = outbox.mark_dispatching(entry_id).await {
        return ApiResponse::error(
            req.id,
            format!("CAS transition failed for outbox entry '{entry_id}': {e}"),
        );
    }

    // Execute outbound action with durable receipt verification
    let started = std::time::Instant::now();
    match super::outbox_dispatch::dispatch_outbox_recipient(dispatcher, &entry, payload_str).await {
        super::outbox_dispatch::OutboxDispatchOutcome::Receipted(res_val, permit_id) => {
            let duration_ms = started.elapsed().as_millis() as u64;
            let out_str = res_val.to_string();
            let receipt = ExecutionReceipt {
                receipt_id: new_id("rcpt"),
                permit_id: permit_id.unwrap_or_else(|| entry.permit_id.clone()),
                action_id: entry.action_id.clone(),
                status: ReceiptStatus::Success,
                output_digest: format!("sha256:{}", custos_contracts::digest(out_str.as_bytes())),
                output_data: Some(res_val),
                error_message: None,
                duration_ms: Some(duration_ms),
                executed_at: chrono::Utc::now(),
                assurance: Assurance::CustosMediated,
            };

            if let Err(e) = outbox.mark_receipted(entry_id, receipt.clone()).await {
                tracing::error!(outbox_id = %entry_id, error = %e, "External effect completed but receipt settlement failed");
                return ApiResponse::error(
                    req.id,
                    format!("External effect completed, but its receipt could not be persisted. The entry remains dispatching and is fenced against retry: {e}"),
                );
            }
            let _ = dispatcher.kernel.event_bus.send(
                crate::api::contexts::DaemonBroadcastEvent::OutboxUpdated {
                    id: entry_id.to_string(),
                    status: "receipted".into(),
                },
            );

            let (resumed_run_id, resumed_session_id) =
                auto_resume_studio_session(dispatcher, &entry, &out_str).await;

            ApiResponse::success(
                req.id,
                serde_json::json!({
                    "id": entry_id,
                    "status": "receipted",
                    "receipt": receipt,
                    "resumed_run_id": resumed_run_id,
                    "resumed_session_id": resumed_session_id,
                }),
            )
        }
        super::outbox_dispatch::OutboxDispatchOutcome::Uncertain(msg) => {
            if let Err(error) = outbox.mark_uncertain_with_reason(entry_id, &msg).await {
                tracing::error!(outbox_id = %entry_id, error = %error, "Could not persist uncertain outbox outcome");
                return ApiResponse::error(
                    req.id,
                    format!("Dispatch outcome is uncertain and the outbox could not persist that state. The entry remains dispatching and is fenced against retry: {error}"),
                );
            }
            let _ = dispatcher.kernel.event_bus.send(
                crate::api::contexts::DaemonBroadcastEvent::OutboxUpdated {
                    id: entry_id.to_string(),
                    status: "uncertain".into(),
                },
            );
            ApiResponse::error(req.id, msg)
        }
        super::outbox_dispatch::OutboxDispatchOutcome::Failed(err_msg) => {
            if let Err(error) = outbox.mark_failed(entry_id, &err_msg).await {
                tracing::error!(outbox_id = %entry_id, error = %error, "Could not persist failed outbox outcome");
                return ApiResponse::error(
                    req.id,
                    format!("Outbox dispatch failed and its status could not be persisted. The entry remains dispatching and is fenced against retry: {error}"),
                );
            }
            let _ = dispatcher.kernel.event_bus.send(
                crate::api::contexts::DaemonBroadcastEvent::OutboxUpdated {
                    id: entry_id.to_string(),
                    status: "failed".into(),
                },
            );
            ApiResponse::error(
                req.id,
                format!("Outbox dispatch execution failed: {err_msg}"),
            )
        }
    }
}

async fn auto_resume_studio_session(
    dispatcher: &LocalApiDispatcher,
    entry: &OutboxEntry,
    out_str: &str,
) -> (Option<String>, Option<String>) {
    let Some(ref store) = dispatcher.kernel.sqlite_store else {
        return (None, None);
    };
    let Ok(runs) = store.runs().list_runs_for_task(&entry.task_id) else {
        return (None, None);
    };
    let Some(mut run) = runs.into_iter().last() else {
        return (None, None);
    };
    let has_persona = run
        .metadata
        .get("persona_id")
        .and_then(|v| v.as_str())
        .is_some_and(|s| !s.trim().is_empty());
    if has_persona {
        return (None, None);
    }
    let session_id = run
        .metadata
        .get("session_id")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let was_suspended = run.status == custos_contracts::RunStatus::Suspended;
    if !was_suspended && session_id.is_none() {
        return (None, None);
    }

    if was_suspended {
        let _ = run.transition(custos_contracts::RunStatus::Active);
        let _ = store.runs().save_run(&mut run);
        let _ = run.transition(custos_contracts::RunStatus::Completed);
        let _ = store.runs().save_run(&mut run);
    }

    let str_meta = |key: &str| {
        run.metadata
            .get(key)
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
    };
    let workspace_id = str_meta("workspace_id");
    let workspace_root = str_meta("workspace_root");
    let model_id = str_meta("model_id")
        .or_else(|| str_meta("requested_model"))
        .or_else(|| str_meta("model"));
    let provider_account_id = str_meta("provider_account_id");
    let reasoning_effort = str_meta("reasoning_effort");

    let (Some(workflow), Some(sid)) = (dispatcher.kernel.workflow.as_ref(), session_id) else {
        return (None, None);
    };
    if sid.is_empty() {
        return (None, None);
    }

    let prompt = format!(
        "[Approved Outbox Action Executed: {}]\nOutput:\n{}\n\nContinue assisting the user with this execution result.",
        entry.recipient.as_deref().unwrap_or("outbox"),
        out_str.chars().take(6000).collect::<String>()
    );
    let mut cmd = custos_contracts::StartRunCommand::new(entry.task_id.clone(), "outbox_resume")
        .with_prompt(prompt)
        .with_session_id(sid.clone())
        .with_preferred_mode("model");
    if let Some(ws_id) = workspace_id {
        cmd = cmd.with_workspace_id(ws_id);
    }
    if let Some(ws_root) = workspace_root {
        cmd = cmd.with_workspace_root(ws_root);
    }
    cmd.model = model_id;
    cmd.provider_account_id = provider_account_id;
    cmd.reasoning_effort = reasoning_effort;

    let handle = match workflow.start_run_background(cmd.clone()).await {
        Ok(h) => Some(h),
        Err(_) => {
            if let Ok(cont_task) = dispatcher
                .kernel
                .task_service
                .create_task(format!("Outbox resume: {}", entry.action_id))
                .await
            {
                cmd.task_id = cont_task.id;
                workflow.start_run_background(cmd).await.ok()
            } else {
                None
            }
        }
    };
    (handle.map(|h| h.run_id), Some(sid))
}
