use crate::api::contexts::DaemonBroadcastEvent;
use crate::api::*;
use custos_contracts::authority::action::Assurance;
use custos_contracts::{ActionIntent, DomainError, Permit, RiskClass, RiskLevel};
use custos_engine::contracts::storage::{OutboxEntry, OutboxPort};

pub(crate) enum OutboxDispatchOutcome {
    Receipted(serde_json::Value, Option<String>),
    Uncertain(String),
    Failed(String),
}

const MAX_HTTP_OUTBOX_RECEIPT_BYTES: usize = 1024 * 1024;

fn append_bounded_http_receipt_chunk(body: &mut Vec<u8>, chunk: &[u8]) -> Result<(), ()> {
    if body.len().saturating_add(chunk.len()) > MAX_HTTP_OUTBOX_RECEIPT_BYTES {
        return Err(());
    }
    body.extend_from_slice(chunk);
    Ok(())
}

enum BoundedHttpReceiptError {
    Read(reqwest::Error),
    TooLarge,
}

async fn read_bounded_http_receipt_body(
    mut response: reqwest::Response,
) -> Result<Vec<u8>, BoundedHttpReceiptError> {
    let mut body = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(BoundedHttpReceiptError::Read)?
    {
        append_bounded_http_receipt_chunk(&mut body, &chunk)
            .map_err(|_| BoundedHttpReceiptError::TooLarge)?;
    }
    Ok(body)
}

fn http_success_receipt(
    status: u16,
    content_type: Option<&str>,
    response_body: &[u8],
) -> serde_json::Value {
    if let Ok(value) = serde_json::from_slice(response_body) {
        return value;
    }

    serde_json::json!({
        "http_status": status,
        "content_type": content_type,
        "response_body_sha256": custos_contracts::digest(response_body),
        "response_body_bytes": response_body.len(),
    })
}

fn resolve_or_mint_mcp_permit(
    dispatcher: &LocalApiDispatcher,
    entry: &OutboxEntry,
    namespaced_tool: &str,
) -> Result<Option<String>, DomainError> {
    if let Some(store) = dispatcher.kernel.sqlite_store.as_ref() {
        return store
            .authority()
            .mint_outbox_mcp_permit(
                &entry.id,
                &entry.task_id,
                &entry.permit_id,
                namespaced_tool,
                &entry.argument_digest,
            )
            .map(Some);
    }
    if !entry.permit_id.trim().is_empty() {
        return Ok(Some(entry.permit_id.clone()));
    }
    let Some(kernel) = dispatcher.kernel.trusted_kernel.as_ref() else {
        return Ok(None);
    };
    let permit = kernel.authority().permits.issue_permit_with_digest(
        entry.task_id.clone(),
        entry.action_id.clone(),
        namespaced_tool.to_string(),
        None,
        RiskClass::High,
        entry.argument_digest.clone(),
        60,
    )?;
    kernel
        .authority()
        .permits
        .consume_permit(&permit.id, &entry.argument_digest)?;
    Ok(Some(permit.id))
}

pub(crate) async fn dispatch_outbox_recipient(
    dispatcher: &LocalApiDispatcher,
    entry: &OutboxEntry,
    payload_str: &str,
) -> OutboxDispatchOutcome {
    let recipient = entry.recipient.as_deref().unwrap_or("unknown");

    let sandbox_tool = recipient
        .strip_prefix("sandbox://")
        .map(|name| name.trim_matches('/'));
    let mcp_tool = recipient
        .strip_prefix("mcp://")
        .map(|path| path.replace('/', "__"))
        .or_else(|| {
            sandbox_tool
                .filter(|name| name.contains("__"))
                .map(str::to_owned)
        });

    if let Some(namespaced_tool) = mcp_tool {
        let args: Option<serde_json::Value> = serde_json::from_str(payload_str).ok();
        let permit_id = match resolve_or_mint_mcp_permit(dispatcher, entry, &namespaced_tool) {
            Ok(id) => id,
            Err(error) => {
                return OutboxDispatchOutcome::Failed(format!(
                    "MCP permit persistence failed: {error}"
                ))
            }
        };
        let ctx = custos_integrations::mcp::ToolCallContext::new(&entry.id, &entry.id)
            .with_sade_scope(&entry.task_id, &entry.id, permit_id.clone());

        match dispatcher
            .workbenches
            .mcp_hub
            .dispatch_call(&namespaced_tool, args, &ctx)
            .await
        {
            Ok(res) if res.is_error == Some(true) => OutboxDispatchOutcome::Failed(format!(
                "MCP tool '{}' returned error: {:?}",
                namespaced_tool, res.content
            )),
            Ok(res) => OutboxDispatchOutcome::Receipted(
                serde_json::to_value(&res).unwrap_or_else(|_| {
                    serde_json::json!({
                        "success": true,
                        "tool": namespaced_tool
                    })
                }),
                permit_id,
            ),
            Err(DomainError::Validation(msg)) if msg.contains("timed out") => {
                OutboxDispatchOutcome::Uncertain(format!(
                    "MCP tool call timed out; marked uncertain: {msg}"
                ))
            }
            Err(e) => OutboxDispatchOutcome::Failed(format!("MCP dispatch failed: {e}")),
        }
    } else if recipient.starts_with("http://") || recipient.starts_with("https://") {
        if let Err(e) = custos_contracts::execution::validate_browser_url(recipient) {
            return OutboxDispatchOutcome::Uncertain(format!(
                "Outbox HTTP recipient rejected by SSRF guard: {e}"
            ));
        }
        let client = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(std::time::Duration::from_secs(15))
            .build()
            .unwrap_or_default();
        let body: serde_json::Value = serde_json::from_str(payload_str)
            .unwrap_or_else(|_| serde_json::json!({"payload": payload_str}));
        match client.post(recipient).json(&body).send().await {
            Ok(resp) if resp.status().is_success() => {
                let status = resp.status().as_u16();
                let content_type = resp
                    .headers()
                    .get(reqwest::header::CONTENT_TYPE)
                    .and_then(|value| value.to_str().ok())
                    .map(str::to_owned);
                if resp
                    .content_length()
                    .is_some_and(|length| length > MAX_HTTP_OUTBOX_RECEIPT_BYTES as u64)
                {
                    return OutboxDispatchOutcome::Uncertain(format!(
                        "HTTP endpoint returned success status {status}, but its response receipt exceeded the 1 MiB limit"
                    ));
                }
                match read_bounded_http_receipt_body(resp).await {
                    Ok(response_body) => OutboxDispatchOutcome::Receipted(
                        http_success_receipt(status, content_type.as_deref(), &response_body),
                        None,
                    ),
                    Err(BoundedHttpReceiptError::TooLarge) => OutboxDispatchOutcome::Uncertain(format!(
                        "HTTP endpoint returned success status {status}, but its response receipt exceeded the 1 MiB limit"
                    )),
                    Err(BoundedHttpReceiptError::Read(error)) => OutboxDispatchOutcome::Uncertain(format!(
                        "HTTP endpoint returned success status {status}, but response receipt could not be read: {error}"
                    )),
                }
            }
            Ok(resp) => OutboxDispatchOutcome::Failed(format!(
                "HTTP dispatch failed with status: {}",
                resp.status()
            )),
            Err(e) => OutboxDispatchOutcome::Uncertain(format!(
                "Dispatch connection dropped or timed out; marked uncertain: {e}"
            )),
        }
    } else if recipient.starts_with("a2a://") {
        let target_url = recipient.trim_start_matches("a2a://");
        let endpoint = if target_url.starts_with("http://") || target_url.starts_with("https://") {
            target_url.to_string()
        } else {
            format!("http://{target_url}")
        };
        if let Err(e) = custos_contracts::execution::validate_browser_url(&endpoint) {
            return OutboxDispatchOutcome::Uncertain(format!(
                "Outbox A2A endpoint rejected by SSRF guard: {e}"
            ));
        }

        let a2a_client = custos_integrations::a2a::A2aClient::new();
        let task_payload: custos_integrations::a2a::A2aTaskPayload =
            serde_json::from_str(payload_str).unwrap_or_else(|_| {
                custos_integrations::a2a::A2aTaskPayload {
                    task_id: entry.action_id.clone(),
                    context_id: None,
                    state: custos_integrations::a2a::A2aTaskState::Submitted,
                    artifacts: vec![serde_json::json!({ "raw": payload_str })],
                    parent_task_id: None,
                    parent_run_id: None,
                    generation: None,
                    budget: None,
                    error_message: None,
                }
            });

        match a2a_client
            .delegate_task(&endpoint, &task_payload, None)
            .await
        {
            Ok(res) if res.state == custos_integrations::a2a::A2aTaskState::Failed => {
                OutboxDispatchOutcome::Failed(
                    res.error_message
                        .unwrap_or_else(|| "A2A sub-task reported failure".to_string()),
                )
            }
            Ok(res) => OutboxDispatchOutcome::Receipted(
                serde_json::to_value(&res).unwrap_or_else(|_| {
                    serde_json::json!({
                        "success": true,
                        "task_id": res.task_id,
                        "state": res.state.as_str()
                    })
                }),
                None,
            ),
            Err(DomainError::Validation(msg)) if msg.contains("timed out") => {
                OutboxDispatchOutcome::Uncertain(format!(
                    "A2A delegation timed out; marked uncertain: {msg}"
                ))
            }
            Err(e) => OutboxDispatchOutcome::Failed(format!("A2A dispatch failed: {e}")),
        }
    } else if let Some(tool_name) = sandbox_tool {
        match dispatch_sandbox_recipient(dispatcher, entry, tool_name, payload_str).await {
            Ok((val, permit_id)) => OutboxDispatchOutcome::Receipted(val, permit_id),
            Err(err) => OutboxDispatchOutcome::Failed(err),
        }
    } else {
        OutboxDispatchOutcome::Failed(format!(
            "Unsupported outbox recipient protocol '{recipient}'. Fail-closed: mediated dispatch only supports mcp://, a2a://, sandbox://, and http(s):// destinations"
        ))
    }
}

pub(crate) async fn dispatch_sandbox_recipient(
    dispatcher: &LocalApiDispatcher,
    entry: &OutboxEntry,
    tool_name: &str,
    payload_str: &str,
) -> Result<(serde_json::Value, Option<String>), String> {
    let args: serde_json::Value = serde_json::from_str(payload_str)
        .unwrap_or_else(|_| serde_json::json!({ "payload": payload_str }));

    if tool_name == "draft_review" {
        return Err("sandbox://draft_review is not an executable tool; review drafts directly in Copilot Docs.".into());
    }

    let prefer_developer_sandbox = matches!(
        tool_name,
        "bash" | "edit_file" | "read_file" | "write_file" | "list_dir" | "patch_preview"
    );

    if !prefer_developer_sandbox {
        for manifest in dispatcher.workbenches.pack_registry.list_packs() {
            let Some(pack) = dispatcher.workbenches.pack_registry.get_pack(&manifest.id) else {
                continue;
            };
            if pack.tool_declarations().iter().any(|decl| {
                decl.get("function")
                    .and_then(|f| f.get("name"))
                    .and_then(|n| n.as_str())
                    == Some(tool_name)
            }) {
                let mut enriched = args.clone();
                if let Some(obj) = enriched.as_object_mut() {
                    obj.entry("task_id")
                        .or_insert_with(|| serde_json::Value::String(entry.task_id.clone()));
                }
                return pack
                    .execute_tool(tool_name, &enriched)
                    .await
                    .map(|val| (val, Some(entry.permit_id.clone())))
                    .map_err(|e| e.to_string());
            }
        }
    }

    let mut bound_ws_root: Option<std::path::PathBuf> = None;
    let mut bound_ws_id: Option<String> = None;
    if let Some(ref store) = dispatcher.kernel.sqlite_store {
        if let Ok(runs) = store.runs().list_runs_for_task(&entry.task_id) {
            bound_ws_root = runs.iter().rev().find_map(|r| {
                r.metadata
                    .get("lease_path")
                    .or_else(|| r.metadata.get("workspace_root"))
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                    .map(std::path::PathBuf::from)
            });
            if bound_ws_root.is_none() {
                bound_ws_id = runs.iter().rev().find_map(|r| {
                    r.metadata
                        .get("workspace_id")
                        .and_then(|v| v.as_str())
                        .filter(|s| !s.trim().is_empty())
                        .map(str::to_string)
                });
            }
        }
    }
    if bound_ws_root.is_none() {
        if let (Some(ws_id), Some(ref coord)) = (bound_ws_id, &dispatcher.env.workspace) {
            if let Ok(Some(ws)) = coord
                .get_workspace(&custos_contracts::WorkspaceId::new(ws_id))
                .await
            {
                bound_ws_root = Some(std::path::PathBuf::from(ws.path));
            }
        }
    }

    let Some(ws_root) = bound_ws_root else {
        return Err("Outbox sandbox execution requires a task bound to a workspace_root".into());
    };

    let sandbox: std::sync::Arc<dyn custos_engine::contracts::sandbox::SandboxPort> =
        std::sync::Arc::new(custos_integrations::sandbox::SovereignDeveloperAdapter::new(ws_root));
    let target = args
        .get("path")
        .or_else(|| args.get("file"))
        .or_else(|| args.get("command"))
        .and_then(|v| v.as_str())
        .unwrap_or(tool_name)
        .to_string();
    let mut intent = ActionIntent::new(
        entry.action_id.clone(),
        tool_name.to_string(),
        target,
        args,
        RiskLevel::High,
    )
    .with_task_id(entry.task_id.clone());
    intent.assurance = Assurance::CustosMediated;
    intent.idempotency_key = entry.idempotency_key.clone();
    let persisted_permit_id = resolve_or_mint_mcp_permit(dispatcher, entry, tool_name)
        .map_err(|e| format!("Sandbox permit persistence failed: {e}"))?;
    let Some(persisted_permit_id) = persisted_permit_id else {
        return Err("Sandbox outbox execution requires a persisted permit".into());
    };
    if let Some(store) = dispatcher.kernel.sqlite_store.as_ref() {
        if !store
            .authority()
            .consume_mcp_permit(&persisted_permit_id, &entry.argument_digest)
        {
            return Err(format!(
                "Sandbox outbox permit '{persisted_permit_id}' could not be consumed (expired, used, or digest mismatch)"
            ));
        }
    }
    let mut permit = Permit::new(
        entry.task_id.clone(),
        entry.action_id.clone(),
        tool_name.to_string(),
        None,
        RiskClass::High,
        60,
    );
    permit.id = persisted_permit_id.clone();
    permit.argument_digest = intent.argument_digest();
    permit.idempotency_key = entry.idempotency_key.clone();
    sandbox
        .execute(&intent, &permit)
        .await
        .map(|r| {
            (
                r.output_data
                    .unwrap_or_else(|| serde_json::json!({ "status": "ok" })),
                Some(persisted_permit_id),
            )
        })
        .map_err(|e| e.to_string())
}

pub(crate) async fn settle_triage_outbox_entry(
    dispatcher: &LocalApiDispatcher,
    store: &custos_storage::SqliteTaskStore,
    req_id: &str,
    source_id: &str,
    is_accept: bool,
) -> Result<Option<(String, String)>, ApiResponse> {
    let outbox = store.outbox();
    let Some(entry) = outbox
        .get(source_id)
        .await
        .map_err(|e| ApiResponse::error(req_id, e.to_string()))?
    else {
        return Ok(None);
    };

    if !is_accept {
        outbox
            .mark_failed(source_id, "Rejected by owner")
            .await
            .map_err(|error| {
                ApiResponse::error(
                    req_id,
                    format!("Outbox rejection could not be persisted: {error}"),
                )
            })?;
        let _ = dispatcher
            .kernel
            .event_bus
            .send(DaemonBroadcastEvent::OutboxUpdated {
                id: source_id.to_string(),
                status: "failed".into(),
            });
        return Ok(None);
    }

    let payload_str = entry.payload_json.as_deref().unwrap_or("{}");
    if !entry.argument_digest.trim().is_empty() {
        let actual_digest = format!(
            "sha256:{}",
            custos_contracts::digest(payload_str.as_bytes())
        );
        if entry.argument_digest != actual_digest {
            return Err(ApiResponse::error(
                req_id,
                format!(
                    "Outbox approval rejected: recorded digest '{}' differs from payload digest '{}'",
                    entry.argument_digest, actual_digest
                ),
            ));
        }
    }
    if let Err(e) = outbox.mark_approved(source_id).await {
        return Err(ApiResponse::error(
            req_id,
            format!("Outbox approval CAS failed: {e}"),
        ));
    }
    if let Err(e) = outbox.mark_dispatching(source_id).await {
        return Err(ApiResponse::error(
            req_id,
            format!("Outbox dispatch CAS failed: {e}"),
        ));
    }

    let raw_recipient = entry.recipient.as_deref().unwrap_or("sandbox://unknown");
    let resume_label = raw_recipient
        .strip_prefix("sandbox://")
        .map(|s| s.trim_matches('/').to_string())
        .unwrap_or_else(|| raw_recipient.to_string());

    let (status_str, resume) = match dispatch_outbox_recipient(dispatcher, &entry, payload_str)
        .await
    {
        OutboxDispatchOutcome::Receipted(val, permit_id) => {
            let out_str = val.to_string();
            let receipt = custos_contracts::ExecutionReceipt {
                receipt_id: custos_contracts::new_id("rcpt"),
                permit_id: permit_id.unwrap_or_else(|| entry.permit_id.clone()),
                action_id: entry.action_id.clone(),
                status: custos_contracts::ReceiptStatus::Success,
                output_digest: format!("sha256:{}", custos_contracts::digest(out_str.as_bytes())),
                output_data: Some(val),
                error_message: None,
                duration_ms: None,
                executed_at: chrono::Utc::now(),
                assurance: Assurance::CustosMediated,
            };
            outbox.mark_receipted(source_id, receipt).await.map_err(|error| {
                ApiResponse::error(
                    req_id,
                    format!("External effect completed, but its receipt could not be persisted. The entry remains fenced for reconciliation: {error}"),
                )
            })?;
            ("receipted", (resume_label, out_str))
        }
        OutboxDispatchOutcome::Uncertain(err_msg) => {
            outbox
                .mark_uncertain_with_reason(source_id, &err_msg)
                .await
                .map_err(|error| {
                ApiResponse::error(req_id, format!("Outbox uncertainty could not be persisted and the entry remains fenced: {error}"))
                })?;
            (
                "uncertain",
                (resume_label, format!("{{\"error\": {:?}}}", err_msg)),
            )
        }
        OutboxDispatchOutcome::Failed(err_msg) => {
            outbox.mark_failed(source_id, &err_msg).await.map_err(|error| {
                ApiResponse::error(req_id, format!("Outbox failure could not be persisted and the entry remains fenced: {error}"))
            })?;
            (
                "failed",
                (resume_label, format!("{{\"error\": {:?}}}", err_msg)),
            )
        }
    };

    let _ = dispatcher
        .kernel
        .event_bus
        .send(DaemonBroadcastEvent::OutboxUpdated {
            id: source_id.to_string(),
            status: status_str.into(),
        });

    Ok(Some(resume))
}

#[cfg(test)]
mod tests {
    use super::{
        append_bounded_http_receipt_chunk, http_success_receipt, MAX_HTTP_OUTBOX_RECEIPT_BYTES,
    };

    #[test]
    fn http_receipt_preserves_json_and_hashes_non_json_without_claiming_generic_ok() {
        let json = http_success_receipt(202, Some("application/json"), br#"{"job":"accepted"}"#);
        assert_eq!(json, serde_json::json!({ "job": "accepted" }));

        let text = b"queued by remote worker";
        let receipt = http_success_receipt(202, Some("text/plain"), text);
        assert_eq!(receipt["http_status"], 202);
        assert_eq!(receipt["content_type"], "text/plain");
        assert_eq!(
            receipt["response_body_sha256"],
            custos_contracts::digest(text)
        );
        assert_eq!(receipt["response_body_bytes"], text.len());
        assert!(receipt.get("status").is_none());
    }

    #[test]
    fn http_receipt_body_is_bounded_even_when_content_length_is_unknown() {
        let mut body = vec![b'x'; MAX_HTTP_OUTBOX_RECEIPT_BYTES - 2];
        assert!(append_bounded_http_receipt_chunk(&mut body, b"ok").is_ok());
        assert_eq!(body.len(), MAX_HTTP_OUTBOX_RECEIPT_BYTES);
        assert!(append_bounded_http_receipt_chunk(&mut body, b"!").is_err());
        assert_eq!(body.len(), MAX_HTTP_OUTBOX_RECEIPT_BYTES);
    }
}
