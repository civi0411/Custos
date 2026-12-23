use super::endpoints::{
    handle_hook_permission, handle_hook_permission_pending, handle_hook_permission_resolve,
    handle_otlp_ingest,
};
use super::security::{is_allowed_origin, is_authorized_ipc_client};
use super::server::{MAX_BODY_SIZE, READ_TIMEOUT};
use super::sse::{handle_global_events, handle_sse_events};
use super::webhooks::handle_webhook_post;
use crate::api::LocalApiDispatcher;
use crate::custos_local_api::ApiRequest;
use std::sync::Arc;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

/// Cap unauthenticated `v1.pairing.exchange` payload reads to 4 KiB to prevent pre-auth memory DoS.
const MAX_UNAUTH_PAIRING_BODY: usize = 4 * 1024;

pub fn find_header_end(buf: &[u8]) -> Option<usize> {
    for i in 0..buf.len().saturating_sub(3) {
        if &buf[i..i + 4] == b"\r\n\r\n" {
            return Some(i + 4);
        }
    }
    for i in 0..buf.len().saturating_sub(1) {
        if &buf[i..i + 2] == b"\n\n" {
            return Some(i + 2);
        }
    }
    None
}

pub(super) async fn write_json_response(
    stream: &mut TcpStream,
    status_line: &str,
    cors_origin_header: &str,
    body: &str,
) -> Result<(), Box<dyn std::error::Error>> {
    let resp = format!(
        "HTTP/1.1 {status_line}\r\n\
Content-Type: application/json; charset=utf-8\r\n\
Content-Length: {}\r\n\
{cors_origin_header}Connection: close\r\n\r\n{body}",
        body.len()
    );
    stream.write_all(resp.as_bytes()).await?;
    stream.flush().await?;
    Ok(())
}

pub async fn handle_http_client(
    mut stream: TcpStream,
    peer_ip: std::net::IpAddr,
    api: Arc<LocalApiDispatcher>,
) -> Result<(), Box<dyn std::error::Error>> {
    let mut buf = vec![0u8; 65536];
    let mut total_read = 0;

    let header_end_pos = match tokio::time::timeout(READ_TIMEOUT, async {
        loop {
            let n = stream.read(&mut buf[total_read..]).await?;
            if n == 0 {
                return Ok::<Option<usize>, std::io::Error>(None);
            }
            total_read += n;
            if let Some(pos) = find_header_end(&buf[..total_read]) {
                return Ok(Some(pos));
            }
            if total_read >= buf.len() {
                return Ok(None);
            }
        }
    })
    .await
    {
        Ok(Ok(Some(pos))) => pos,
        _ => return Ok(()),
    };

    let header_str = String::from_utf8_lossy(&buf[..header_end_pos]);
    let mut lines = header_str.lines();
    let Some(request_line) = lines.next() else {
        return Ok(());
    };
    let parts: Vec<&str> = request_line.split_whitespace().collect();
    if parts.len() < 2 {
        return Ok(());
    }
    let method = parts[0];
    let path = parts[1];

    let mut req_origin: Option<String> = None;
    let mut auth_header: Option<String> = None;
    let mut token_header: Option<String> = None;
    let mut caller_scope_header: Option<String> = None;
    let mut content_length = 0;
    let mut last_event_id = None;
    let mut sec_websocket_key = None;
    for line in lines {
        if let Some((name, val)) = line.split_once(':') {
            let header_name = name.trim().to_ascii_lowercase();
            let header_val = val.trim().to_string();
            match header_name.as_str() {
                "origin" => req_origin = Some(header_val),
                "authorization" => auth_header = Some(header_val),
                "x-custos-token" | "x-api-key" => token_header = Some(header_val),
                "x-custos-caller-scope" => caller_scope_header = Some(header_val),
                "sec-websocket-key" => sec_websocket_key = Some(header_val),
                "last-event-id" => last_event_id = header_val.parse::<u64>().ok(),
                "content-length" => content_length = header_val.parse::<usize>().unwrap_or(0),
                _ => {}
            }
        }
    }

    let cors_origin_header = if let Some(ref origin) = req_origin {
        if !is_allowed_origin(origin) {
            return write_json_response(
                &mut stream,
                "403 Forbidden",
                "",
                r#"{"error":"Forbidden: untrusted cross-origin request rejected"}"#,
            )
            .await;
        }
        format!("Access-Control-Allow-Origin: {origin}\r\n")
    } else {
        String::new()
    };

    if method == "OPTIONS" {
        let resp = format!(
            "HTTP/1.1 204 No Content\r\n\
{cors_origin_header}Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n\
Access-Control-Allow-Headers: Content-Type, Authorization, X-Custos-Token, X-Custos-Caller-Scope, Last-Event-ID\r\n\
Access-Control-Max-Age: 86400\r\n\
Content-Length: 0\r\n\
Connection: close\r\n\r\n"
        );
        stream.write_all(resp.as_bytes()).await?;
        stream.flush().await?;
        return Ok(());
    }

    let initial_body = &buf[header_end_pos..total_read];

    if method == "POST" && path.starts_with("/v1/webhooks/") {
        return handle_webhook_post(
            &mut stream,
            &api,
            path,
            &header_str,
            initial_body,
            content_length,
            &cors_origin_header,
        )
        .await;
    }

    let route_path = path.split_once('?').map_or(path, |(p, _)| p);
    if method == "GET" && (route_path == "/api/health" || route_path == "/health") {
        return write_json_response(
            &mut stream,
            "200 OK",
            &cors_origin_header,
            r#"{"status":"ok","daemon":"custos-daemon","version":"0.1.0"}"#,
        )
        .await;
    }

    if method == "GET" && route_path == "/api/auth/identity" {
        let nonce = path
            .split_once('?')
            .and_then(|(_, q)| {
                q.split('&')
                    .filter_map(|p| p.split_once('='))
                    .find(|(k, _)| *k == "nonce")
                    .map(|(_, v)| v)
            })
            .unwrap_or("");
        if nonce.len() < 8 || nonce.len() > 128 {
            return write_json_response(
                &mut stream,
                "400 Bad Request",
                &cors_origin_header,
                r#"{"error":"nonce query param (8..=128 chars) is required"}"#,
            )
            .await;
        }
        let local_addr = stream.local_addr().ok();
        let bind_ip = local_addr
            .map(|a| a.ip().to_string())
            .unwrap_or_else(|| "127.0.0.1".into());
        let bind_port = local_addr.map(|a| a.port()).unwrap_or(3000);
        let proof = super::identity::compute_identity_proof(
            super::identity::daemon_identity_secret(),
            nonce,
            &bind_ip,
            bind_port,
        );
        let body = serde_json::json!({
            "daemon": "custos-daemon",
            "bind_ip": bind_ip,
            "bind_port": bind_port,
            "proof": proof,
        })
        .to_string();
        return write_json_response(&mut stream, "200 OK", &cors_origin_header, &body).await;
    }

    let query_token = path.split_once('?').and_then(|(_, q)| {
        q.split('&')
            .filter_map(|p| p.split_once('='))
            .find(|(k, _)| *k == "token")
            .map(|(_, v)| v)
    });
    let provided_token = auth_header
        .as_deref()
        .and_then(|h| {
            h.strip_prefix("Bearer ")
                .or_else(|| h.strip_prefix("bearer "))
        })
        .map(str::trim)
        .or_else(|| token_header.as_deref().map(str::trim))
        .or_else(|| query_token.map(str::trim));

    let is_gateway_or_mcp_route = route_path == "/mcp"
        || (method == "GET" && route_path == "/v1/models")
        || (method == "GET" && route_path == "/.well-known/agent-card.json")
        || (method == "GET" && route_path == "/ws/agent")
        || (method == "POST" && route_path == "/v1/agents/register")
        || (method == "POST" && route_path == "/v1/hooks/permission")
        || (method == "POST"
            && matches!(
                route_path,
                "/v1/chat/completions"
                    | "/v1/messages"
                    | "/v1/responses"
                    | "/v1/embeddings"
                    | "/v1/systemone"
            ));
    let paired_mobile_valid =
        provided_token.is_some_and(|tok| api.validate_mobile_device_token(tok));
    let gateway_principal = if is_gateway_or_mcp_route {
        super::openai_gateway::resolve_gateway_principal(&api, provided_token)
    } else {
        None
    };
    let gateway_key_valid = gateway_principal.is_some();
    let is_desktop_authorized = is_authorized_ipc_client(
        peer_ip,
        req_origin.as_deref(),
        auth_header.as_deref(),
        token_header.as_deref(),
        query_token,
    );
    let is_rpc_route =
        method == "POST" && (path == "/api/request" || path == "/api/rpc" || path == "/rpc");
    // Paired mobile tokens are strictly confined to /api/request|/api/rpc (where CallerScope::Mobile applies).
    if paired_mobile_valid && !is_desktop_authorized && !is_rpc_route {
        return write_json_response(
            &mut stream,
            "403 Forbidden",
            &cors_origin_header,
            r#"{"error":"Paired mobile tokens are restricted to scoped RPC endpoints"}"#,
        )
        .await;
    }

    if !paired_mobile_valid && !gateway_key_valid && !is_desktop_authorized {
        if method == "POST" && (path == "/api/request" || path == "/api/rpc" || path == "/rpc") {
            let body_opt = read_request_body_capped(
                &mut stream,
                initial_body,
                content_length,
                &cors_origin_header,
                MAX_UNAUTH_PAIRING_BODY,
            )
            .await
            .ok()
            .flatten();
            if let Some(body_bytes) = body_opt {
                let body_str = String::from_utf8_lossy(&body_bytes);
                if let Ok(req) = serde_json::from_str::<ApiRequest>(&body_str) {
                    if req.method == "v1.pairing.exchange" {
                        let api_response = api
                            .handle_request_with_caller_scope(req, "pairing:unauth")
                            .await;
                        let resp_json = serde_json::to_string(&api_response)
                            .unwrap_or_else(|e| format!("{{\"error\":\"{e}\"}}"));
                        return write_json_response(
                            &mut stream,
                            "200 OK",
                            &cors_origin_header,
                            &resp_json,
                        )
                        .await;
                    }
                }
            }
        }
        return write_json_response(
            &mut stream,
            "401 Unauthorized",
            &cors_origin_header,
            r#"{"error":"Unauthorized: valid IPC token required"}"#,
        )
        .await;
    }

    if method == "GET" && (path == "/api/events/global" || path.starts_with("/api/events/global?"))
    {
        return handle_global_events(&mut stream, &api, &cors_origin_header).await;
    }
    if method == "GET" && path.starts_with("/api/events?") {
        return handle_sse_events(&mut stream, &api, path, last_event_id, &cors_origin_header)
            .await;
    }
    if method == "GET" && path == "/" {
        return write_json_response(
            &mut stream,
            "200 OK",
            &cors_origin_header,
            r#"{"status":"ok","daemon":"custos-daemon","version":"0.1.0"}"#,
        )
        .await;
    }
    if method == "GET" && route_path == "/.well-known/agent-card.json" {
        return super::agent_port::handle_agent_card(&mut stream, &cors_origin_header).await;
    }
    if method == "POST" && route_path == "/v1/agents/register" {
        return super::agent_port::handle_agent_register(
            &mut stream,
            initial_body,
            content_length,
            &cors_origin_header,
            gateway_principal.as_ref(),
        )
        .await;
    }
    if method == "GET" && route_path == "/ws/agent" {
        return super::agent_port::handle_agent_websocket(
            stream,
            api,
            sec_websocket_key.as_deref(),
            &cors_origin_header,
            gateway_principal,
        )
        .await;
    }
    if method == "POST" && route_path == "/mcp" {
        return super::openai_gateway::handle_inbound_mcp(
            &mut stream,
            &api,
            req_origin.as_deref(),
            initial_body,
            content_length,
            gateway_principal.as_ref(),
        )
        .await;
    }
    if (method == "GET" && route_path == "/v1/models")
        || (method == "POST"
            && matches!(
                route_path,
                "/v1/chat/completions"
                    | "/v1/messages"
                    | "/v1/responses"
                    | "/v1/embeddings"
                    | "/v1/systemone"
            ))
    {
        return super::openai_gateway::handle_v1_gateway(
            &mut stream,
            &api,
            super::openai_gateway::GatewayHttpContext {
                method,
                route_path,
                cors_origin_header: &cors_origin_header,
                principal: gateway_principal.as_ref(),
            },
            initial_body,
            content_length,
        )
        .await;
    }
    if method == "POST" && path == "/v1/hooks/permission" {
        return handle_hook_permission(
            &mut stream,
            &api,
            initial_body,
            content_length,
            &cors_origin_header,
        )
        .await;
    }
    if method == "GET" && path == "/v1/hooks/permission/pending" {
        return handle_hook_permission_pending(&mut stream, &api, &cors_origin_header).await;
    }
    if method == "POST" && path == "/v1/hooks/permission/resolve" {
        return handle_hook_permission_resolve(
            &mut stream,
            &api,
            initial_body,
            content_length,
            &cors_origin_header,
        )
        .await;
    }
    if method == "POST" && (path == "/v1/otlp/traces" || path == "/v1/otlp/logs") {
        return handle_otlp_ingest(
            &mut stream,
            &api,
            path,
            initial_body,
            content_length,
            &cors_origin_header,
        )
        .await;
    }

    if method == "POST" && (path == "/api/request" || path == "/api/rpc" || path == "/rpc") {
        let Some(body_bytes) = read_request_body(
            &mut stream,
            initial_body,
            content_length,
            &cors_origin_header,
        )
        .await?
        else {
            return Ok(());
        };
        let scope = if paired_mobile_valid {
            super::caller_scope::CallerScope::Mobile
        } else {
            super::caller_scope::CallerScope::from_header(caller_scope_header.as_deref())
        };
        let body_str = String::from_utf8_lossy(&body_bytes);
        let api_response = match serde_json::from_str::<ApiRequest>(&body_str) {
            Ok(req)
                if !super::caller_scope::CallerScopePolicy::allows(scope.clone(), &req.method) =>
            {
                crate::custos_local_api::ApiResponse::error(
                    req.id,
                    format!("Forbidden: caller scope does not permit '{}'", req.method),
                )
            }
            Ok(req) => {
                let sanitized = super::caller_scope::CallerScopePolicy::sanitize_scoped_request(
                    req,
                    scope.clone(),
                    paired_mobile_valid,
                );
                let admission_scope = match &scope {
                    super::caller_scope::CallerScope::Owner => "owner".to_string(),
                    super::caller_scope::CallerScope::Mobile => "mobile".to_string(),
                    super::caller_scope::CallerScope::RuntimePaired { .. } => {
                        "runtime-paired".to_string()
                    }
                    super::caller_scope::CallerScope::Agent(principal) => {
                        format!("agent:{}", principal.key_id)
                    }
                };
                api.handle_request_with_caller_scope(sanitized, &admission_scope)
                    .await
            }
            Err(err) => crate::custos_local_api::ApiResponse::error(
                "",
                format!("Invalid request JSON: {err}"),
            ),
        };
        let resp_json = serde_json::to_string(&api_response)
            .unwrap_or_else(|e| format!("{{\"error\":\"{e}\"}}"));
        return write_json_response(&mut stream, "200 OK", &cors_origin_header, &resp_json).await;
    }

    write_json_response(
        &mut stream,
        "404 Not Found",
        &cors_origin_header,
        r#"{"error":"Not Found"}"#,
    )
    .await
}

pub(super) async fn read_request_body(
    stream: &mut TcpStream,
    initial_slice: &[u8],
    content_length: usize,
    cors_origin_header: &str,
) -> Result<Option<Vec<u8>>, Box<dyn std::error::Error>> {
    read_request_body_capped(
        stream,
        initial_slice,
        content_length,
        cors_origin_header,
        MAX_BODY_SIZE,
    )
    .await
}

async fn read_request_body_capped(
    stream: &mut TcpStream,
    initial_slice: &[u8],
    content_length: usize,
    cors_origin_header: &str,
    max_bytes: usize,
) -> Result<Option<Vec<u8>>, Box<dyn std::error::Error>> {
    if content_length > max_bytes || initial_slice.len() > max_bytes {
        let err_body = format!(
            r#"{{"error":"Payload Too Large: request body exceeds {max_bytes} byte limit"}}"#
        );
        write_json_response(
            stream,
            "413 Payload Too Large",
            cors_origin_header,
            &err_body,
        )
        .await?;
        return Ok(None);
    }

    let mut body_bytes = initial_slice.to_vec();
    let read_body_res = tokio::time::timeout(READ_TIMEOUT, async {
        while body_bytes.len() < content_length {
            let mut chunk = vec![0u8; (content_length - body_bytes.len()).min(65536)];
            let n = stream.read(&mut chunk).await?;
            if n == 0 {
                break;
            }
            body_bytes.extend_from_slice(&chunk[..n]);
        }
        Ok::<(), std::io::Error>(())
    })
    .await;

    if read_body_res.is_err() {
        write_json_response(
            stream,
            "408 Request Timeout",
            cors_origin_header,
            r#"{"error":"Request Timeout while reading payload body"}"#,
        )
        .await?;
        return Ok(None);
    }

    Ok(Some(body_bytes))
}
