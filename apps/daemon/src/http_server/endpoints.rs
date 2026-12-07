//! Stateful HTTP endpoints for Permission Hooks (`/v1/hooks/permission*`) and OTLP Ingest (`/v1/otlp/*`).

use super::handler::{read_request_body, write_json_response};
use crate::api::LocalApiDispatcher;
use custos_engine::authority::PermissionHookRequest;
use std::sync::Arc;
use tokio::net::TcpStream;

pub(super) async fn handle_hook_permission(
    stream: &mut TcpStream,
    api: &Arc<LocalApiDispatcher>,
    initial_body: &[u8],
    content_length: usize,
    cors_origin_header: &str,
) -> Result<(), Box<dyn std::error::Error>> {
    let Some(body_bytes) =
        read_request_body(stream, initial_body, content_length, cors_origin_header).await?
    else {
        return Ok(());
    };
    let (status_line, resp_json) =
        match serde_json::from_slice::<PermissionHookRequest>(&body_bytes) {
            Ok(hook_req) => {
                if let Some(grant) = api
                    .kernel
                    .grants
                    .find_matching_tool_grant(&hook_req.tool_name, hook_req.cwd.as_deref())
                {
                    let decision = custos_engine::authority::HookDecision {
                        behavior: custos_engine::authority::HookBehavior::Allow,
                        message: Some(format!("Auto-allowed by active grant {}", grant.id)),
                    };
                    (
                        "200 OK",
                        serde_json::json!({
                            "request_id": format!("grant_{}", grant.id),
                            "decision": decision,
                            "grant_id": grant.id,
                        })
                        .to_string(),
                    )
                } else {
                    let tool_name = hook_req.tool_name.clone();
                    let session_id = hook_req.session_id.clone();
                    match api.hook_channel().register(hook_req) {
                        Ok((req_id, rx)) => {
                            let _ = api.event_bus().send(
                            crate::api::contexts::DaemonBroadcastEvent::HookPermissionRequested {
                                request_id: req_id.clone(),
                                tool_name,
                                session_id,
                            },
                        );
                            let decision = api.hook_channel().await_decision(&req_id, rx).await;
                            (
                                "200 OK",
                                serde_json::json!({ "request_id": req_id, "decision": decision })
                                    .to_string(),
                            )
                        }
                        Err(err) => (
                            "500 Internal Server Error",
                            serde_json::json!({ "error": err.to_string() }).to_string(),
                        ),
                    }
                }
            }
            Err(err) => (
                "400 Bad Request",
                serde_json::json!({ "error": format!("Invalid hook payload: {err}") }).to_string(),
            ),
        };
    write_json_response(stream, status_line, cors_origin_header, &resp_json).await
}

pub(super) async fn handle_hook_permission_pending(
    stream: &mut TcpStream,
    api: &Arc<LocalApiDispatcher>,
    cors_origin_header: &str,
) -> Result<(), Box<dyn std::error::Error>> {
    let resp_json =
        serde_json::to_string(&api.hook_channel().list_pending()).unwrap_or_else(|_| "[]".into());
    write_json_response(stream, "200 OK", cors_origin_header, &resp_json).await
}

pub(super) async fn handle_hook_permission_resolve(
    stream: &mut TcpStream,
    api: &Arc<LocalApiDispatcher>,
    initial_body: &[u8],
    content_length: usize,
    cors_origin_header: &str,
) -> Result<(), Box<dyn std::error::Error>> {
    let Some(body_bytes) =
        read_request_body(stream, initial_body, content_length, cors_origin_header).await?
    else {
        return Ok(());
    };
    #[derive(serde::Deserialize)]
    struct ResolveReq {
        request_id: String,
        allow: bool,
        reason: Option<String>,
    }
    let (status_line, resp_json) = match serde_json::from_slice::<ResolveReq>(&body_bytes) {
        Ok(req) => match api
            .hook_channel()
            .resolve(&req.request_id, req.allow, req.reason)
        {
            Ok(()) => {
                let _ = api.event_bus().send(
                    crate::api::contexts::DaemonBroadcastEvent::HookPermissionResolved {
                        request_id: req.request_id,
                        allow: req.allow,
                    },
                );
                ("200 OK", serde_json::json!({ "ok": true }).to_string())
            }
            Err(err) => (
                "404 Not Found",
                serde_json::json!({ "ok": false, "error": err.to_string() }).to_string(),
            ),
        },
        Err(err) => (
            "400 Bad Request",
            serde_json::json!({ "ok": false, "error": format!("Invalid resolve JSON: {err}") })
                .to_string(),
        ),
    };
    write_json_response(stream, status_line, cors_origin_header, &resp_json).await
}

pub(super) async fn handle_otlp_ingest(
    stream: &mut TcpStream,
    api: &Arc<LocalApiDispatcher>,
    path: &str,
    initial_body: &[u8],
    content_length: usize,
    cors_origin_header: &str,
) -> Result<(), Box<dyn std::error::Error>> {
    let Some(body_bytes) =
        read_request_body(stream, initial_body, content_length, cors_origin_header).await?
    else {
        return Ok(());
    };
    let ingest_res = if path == "/v1/otlp/traces" {
        api.ingest_otlp_traces_bytes(&body_bytes).await
    } else {
        api.ingest_otlp_logs_bytes(&body_bytes).await
    };
    let (status_line, resp_json) = match ingest_res {
        Ok(accepted) => (
            "200 OK",
            serde_json::json!({ "ok": true, "accepted": accepted }).to_string(),
        ),
        Err(err) => (
            "400 Bad Request",
            serde_json::json!({ "ok": false, "error": err.to_string() }).to_string(),
        ),
    };
    write_json_response(stream, status_line, cors_origin_header, &resp_json).await
}
