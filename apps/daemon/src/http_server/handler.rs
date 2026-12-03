use super::security::{is_allowed_origin, is_authorized_ipc_client};
use super::server::{MAX_BODY_SIZE, READ_TIMEOUT};
use super::sse::{handle_global_events, handle_sse_events};
use crate::api::LocalApiDispatcher;
use crate::custos_local_api::ApiRequest;
use custos_engine::authority::PermissionHookRequest;
use std::sync::Arc;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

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

pub async fn handle_http_client(
    mut stream: TcpStream,
    api: Arc<LocalApiDispatcher>,
) -> Result<(), Box<dyn std::error::Error>> {
    let mut buf = vec![0u8; 65536];
    let mut total_read = 0;

    // Read headers with strict timeout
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
    let request_line = match lines.next() {
        Some(l) => l,
        None => return Ok(()),
    };

    let parts: Vec<&str> = request_line.split_whitespace().collect();
    if parts.len() < 2 {
        return Ok(());
    }

    let method = parts[0];
    let path = parts[1];

    // Extract headers
    let mut req_origin: Option<String> = None;
    let mut auth_header: Option<String> = None;
    let mut token_header: Option<String> = None;
    let mut caller_scope_header: Option<String> = None;
    let mut content_length = 0;
    let mut last_event_id = None;
    for line in lines {
        if let Some((name, val)) = line.split_once(':') {
            let header_name = name.trim().to_ascii_lowercase();
            let header_val = val.trim().to_string();
            match header_name.as_str() {
                "origin" => req_origin = Some(header_val),
                "authorization" => auth_header = Some(header_val),
                "x-custos-token" => token_header = Some(header_val),
                "x-custos-caller-scope" => caller_scope_header = Some(header_val),
                "last-event-id" => last_event_id = header_val.parse::<u64>().ok(),
                "content-length" => content_length = header_val.parse::<usize>().unwrap_or(0),
                _ => {}
            }
        }
    }

    // Origin gate: if Origin header is present, enforce trusted origin validation
    let cors_origin_header = if let Some(ref origin) = req_origin {
        if !is_allowed_origin(origin) {
            let forbidden = r#"{"error":"Forbidden: untrusted cross-origin request rejected"}"#;
            let resp = format!(
                "HTTP/1.1 403 Forbidden\r\n\
Content-Type: application/json; charset=utf-8\r\n\
Content-Length: {}\r\n\
Connection: close\r\n\r\n{}",
                forbidden.len(),
                forbidden
            );
            stream.write_all(resp.as_bytes()).await?;
            stream.flush().await?;
            return Ok(());
        }
        format!("Access-Control-Allow-Origin: {origin}\r\n")
    } else {
        String::new()
    };

    // Handle OPTIONS CORS preflight
    if method == "OPTIONS" {
        let resp = format!(
            "HTTP/1.1 204 No Content\r\n\
{}Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n\
Access-Control-Allow-Headers: Content-Type, Authorization, X-Custos-Token, X-Custos-Caller-Scope, Last-Event-ID\r\n\
Access-Control-Max-Age: 86400\r\n\
Content-Length: 0\r\n\
Connection: close\r\n\r\n",
            cors_origin_header
        );
        stream.write_all(resp.as_bytes()).await?;
        stream.flush().await?;
        return Ok(());
    }

    let query_token = path.split_once('?').and_then(|(_, q)| {
        q.split('&')
            .filter_map(|p| p.split_once('='))
            .find(|(k, _)| *k == "token")
            .map(|(_, v)| v)
    });

    // IPC Token gate: verify token if mandated by CUSTOS_IPC_TOKEN, or paired mobile token
    let provided_token = auth_header
        .as_deref()
        .and_then(|h| h.strip_prefix("Bearer ").or_else(|| h.strip_prefix("bearer ")))
        .map(str::trim)
        .or_else(|| token_header.as_deref().map(str::trim))
        .or_else(|| query_token.map(str::trim));

    if method == "POST" && path.starts_with("/v1/webhooks/") {
        let body_bytes = match read_request_body(
            &mut stream,
            &buf[header_end_pos..total_read],
            content_length,
            &cors_origin_header,
        )
        .await
        {
            Ok(Some(bytes)) => bytes,
            Ok(None) => return Ok(()),
            Err(e) => return Err(e),
        };
        let sig_header = header_str
            .lines()
            .find_map(|line| {
                let (k, v) = line.split_once(':')?;
                k.trim()
                    .eq_ignore_ascii_case("x-hub-signature-256")
                    .then(|| v.trim().to_string())
            })
            .unwrap_or_default();
        let secret = std::env::var("CUSTOS_WEBHOOK_SECRET").unwrap_or_default();
        let (status, payload) = match crate::http_server::webhooks::WebhookIngressVerifier::verify_github_and_parse(
            secret.as_bytes(),
            &body_bytes,
            &sig_header,
        ) {
            Ok(_) => {
                let job_id = path
                    .trim_start_matches("/v1/webhooks/")
                    .split('?')
                    .next()
                    .unwrap_or_default()
                    .to_string();
                let dispatch_res = api
                    .handle_request(ApiRequest::new(
                        custos_contracts::new_id("whook"),
                        crate::custos_local_api::METHOD_AUTOMATION_JOBS_RUN,
                        serde_json::json!({ "job_id": job_id }),
                    ))
                    .await;
                if let Some(err) = dispatch_res.error {
                    let http_status = if err.to_ascii_lowercase().contains("not found") {
                        "404 Not Found"
                    } else {
                        "400 Bad Request"
                    };
                    (
                        http_status,
                        serde_json::json!({ "accepted": false, "job_id": job_id, "error": err })
                            .to_string(),
                    )
                } else {
                    (
                        "202 Accepted",
                        serde_json::json!({ "accepted": true, "job_id": job_id, "dispatched": dispatch_res.result }).to_string(),
                    )
                }
            }
            Err(_) => (
                "401 Unauthorized",
                serde_json::json!({ "error": "Invalid webhook signature or payload" }).to_string(),
            ),
        };
        let resp = format!(
            "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{payload}",
            payload.len()
        );
        stream.write_all(resp.as_bytes()).await?;
        stream.flush().await?;
        return Ok(());
    }

    let paired_mobile_valid = provided_token.is_some_and(|tok| {
        api.validate_mobile_device_token(tok)
    });

    if !paired_mobile_valid
        && !is_authorized_ipc_client(
            req_origin.as_deref(),
            auth_header.as_deref(),
            token_header.as_deref(),
            query_token,
        )
    {
        // Permit unauthenticated single-use QR ticket exchange (`v1.pairing.exchange`)
        // so unpaired mobile clients can bootstrap even when `CUSTOS_IPC_TOKEN` is enforced.
        if method == "POST" && (path == "/api/request" || path == "/api/rpc" || path == "/rpc") {
            let body_opt = read_request_body(
                &mut stream,
                &buf[header_end_pos..total_read],
                content_length,
                &cors_origin_header,
            )
            .await
            .ok()
            .flatten();
            if let Some(body_bytes) = body_opt {
                let body_str = String::from_utf8_lossy(&body_bytes);
                if let Ok(req) = serde_json::from_str::<ApiRequest>(&body_str) {
                    if req.method == "v1.pairing.exchange" {
                        let api_response = api.handle_request(req).await;
                        let resp_json = serde_json::to_string(&api_response)
                            .unwrap_or_else(|e| format!("{{\"error\":\"{e}\"}}"));
                        let resp = format!(
                            "HTTP/1.1 200 OK\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\n{}Connection: close\r\n\r\n{}",
                            resp_json.len(),
                            cors_origin_header,
                            resp_json
                        );
                        stream.write_all(resp.as_bytes()).await?;
                        stream.flush().await?;
                        return Ok(());
                    }
                }
            }
        }
        let unauth = r#"{"error":"Unauthorized: valid IPC token required"}"#;
        let resp = format!(
            "HTTP/1.1 401 Unauthorized\r\n\
Content-Type: application/json; charset=utf-8\r\n\
Content-Length: {}\r\n\
{}Connection: close\r\n\r\n{}",
            unauth.len(),
            cors_origin_header,
            unauth
        );
        stream.write_all(resp.as_bytes()).await?;
        stream.flush().await?;
        return Ok(());
    }

    if method == "GET" && (path == "/api/events/global" || path.starts_with("/api/events/global?")) {
        return handle_global_events(&mut stream, &api, &cors_origin_header).await;
    }

    if method == "GET" && path.starts_with("/api/events?") {
        return handle_sse_events(&mut stream, &api, path, last_event_id, &cors_origin_header)
            .await;
    }

    // Handle GET /api/health
    if method == "GET" && (path == "/api/health" || path == "/health" || path == "/") {
        let body = r#"{"status":"ok","daemon":"custos-daemon","version":"0.1.0"}"#;
        let resp = format!(
            "HTTP/1.1 200 OK\r\n\
Content-Type: application/json; charset=utf-8\r\n\
Content-Length: {}\r\n\
{}Connection: close\r\n\r\n{}",
            body.len(),
            cors_origin_header,
            body
        );
        stream.write_all(resp.as_bytes()).await?;
        stream.flush().await?;
        return Ok(());
    }

    // Handle POST /v1/hooks/permission (HeldPermissionHookChannel: holds HTTP up to 122s)
    if method == "POST" && path == "/v1/hooks/permission" {
        let body_bytes = match read_request_body(
            &mut stream,
            &buf[header_end_pos..total_read],
            content_length,
            &cors_origin_header,
        )
        .await
        {
            Ok(Some(bytes)) => bytes,
            Ok(None) => return Ok(()),
            Err(e) => return Err(e),
        };
        let (status_line, resp_json) = match serde_json::from_slice::<PermissionHookRequest>(&body_bytes) {
            Ok(hook_req) => {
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
                        ("200 OK", serde_json::json!({ "request_id": req_id, "decision": decision }).to_string())
                    }
                    Err(err) => ("500 Internal Server Error", serde_json::json!({ "error": err.to_string() }).to_string()),
                }
            }
            Err(err) => ("400 Bad Request", serde_json::json!({ "error": format!("Invalid hook payload: {err}") }).to_string()),
        };
        let resp = format!(
            "HTTP/1.1 {status_line}\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\n{}Connection: close\r\n\r\n{}",
            resp_json.len(),
            cors_origin_header,
            resp_json
        );
        stream.write_all(resp.as_bytes()).await?;
        stream.flush().await?;
        return Ok(());
    }

    if method == "GET" && path == "/v1/hooks/permission/pending" {
        let resp_json = serde_json::to_string(&api.hook_channel().list_pending()).unwrap_or_else(|_| "[]".into());
        let resp = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\n{}Connection: close\r\n\r\n{}",
            resp_json.len(),
            cors_origin_header,
            resp_json
        );
        stream.write_all(resp.as_bytes()).await?;
        stream.flush().await?;
        return Ok(());
    }

    if method == "POST" && path == "/v1/hooks/permission/resolve" {
        let body_bytes = match read_request_body(
            &mut stream,
            &buf[header_end_pos..total_read],
            content_length,
            &cors_origin_header,
        )
        .await
        {
            Ok(Some(bytes)) => bytes,
            Ok(None) => return Ok(()),
            Err(e) => return Err(e),
        };
        #[derive(serde::Deserialize)]
        struct ResolveReq {
            request_id: String,
            allow: bool,
            reason: Option<String>,
        }
        let (status_line, resp_json) = match serde_json::from_slice::<ResolveReq>(&body_bytes) {
            Ok(req) => match api.hook_channel().resolve(&req.request_id, req.allow, req.reason) {
                Ok(()) => {
                    let _ = api.event_bus().send(
                        crate::api::contexts::DaemonBroadcastEvent::HookPermissionResolved {
                            request_id: req.request_id,
                            allow: req.allow,
                        },
                    );
                    ("200 OK", serde_json::json!({ "ok": true }).to_string())
                }
                Err(err) => ("404 Not Found", serde_json::json!({ "ok": false, "error": err.to_string() }).to_string()),
            },
            Err(err) => ("400 Bad Request", serde_json::json!({ "ok": false, "error": format!("Invalid resolve JSON: {err}") }).to_string()),
        };
        let resp = format!(
            "HTTP/1.1 {status_line}\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\n{}Connection: close\r\n\r\n{}",
            resp_json.len(),
            cors_origin_header,
            resp_json
        );
        stream.write_all(resp.as_bytes()).await?;
        stream.flush().await?;
        return Ok(());
    }

    // Handle POST /v1/otlp/traces and POST /v1/otlp/logs (Loopback + IPC token protected)
    if method == "POST" && (path == "/v1/otlp/traces" || path == "/v1/otlp/logs") {
        let body_bytes = match read_request_body(
            &mut stream,
            &buf[header_end_pos..total_read],
            content_length,
            &cors_origin_header,
        )
        .await
        {
            Ok(Some(bytes)) => bytes,
            Ok(None) => return Ok(()),
            Err(e) => return Err(e),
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
        let resp = format!(
            "HTTP/1.1 {status_line}\r\n\
Content-Type: application/json; charset=utf-8\r\n\
Content-Length: {}\r\n\
{}Connection: close\r\n\r\n{}",
            resp_json.len(),
            cors_origin_header,
            resp_json
        );
        stream.write_all(resp.as_bytes()).await?;
        stream.flush().await?;
        return Ok(());
    }

    // Handle POST /api/request or /api/rpc
    if method == "POST" && (path == "/api/request" || path == "/api/rpc" || path == "/rpc") {
        let body_bytes = match read_request_body(
            &mut stream,
            &buf[header_end_pos..total_read],
            content_length,
            &cors_origin_header,
        )
        .await
        {
            Ok(Some(bytes)) => bytes,
            Ok(None) => return Ok(()),
            Err(e) => return Err(e),
        };

        let scope = if paired_mobile_valid {
            super::caller_scope::CallerScope::Mobile
        } else {
            super::caller_scope::CallerScope::from_header(caller_scope_header.as_deref())
        };
        let body_str = String::from_utf8_lossy(&body_bytes);
        let api_response = match serde_json::from_str::<ApiRequest>(&body_str) {
            Ok(req) if !super::caller_scope::CallerScopePolicy::allows(scope, &req.method) => {
                crate::custos_local_api::ApiResponse::error(
                    req.id,
                    format!("Forbidden: caller scope does not permit '{}'", req.method),
                )
            }
            Ok(req) => {
                let sanitized = super::caller_scope::CallerScopePolicy::sanitize_scoped_request(
                    req,
                    scope,
                    paired_mobile_valid,
                );
                api.handle_request(sanitized).await
            }
            Err(err) => crate::custos_local_api::ApiResponse::error(
                "",
                format!("Invalid request JSON: {err}"),
            ),
        };

        let resp_json = serde_json::to_string(&api_response)
            .unwrap_or_else(|e| format!("{{\"error\":\"{e}\"}}"));
        let resp = format!(
            "HTTP/1.1 200 OK\r\n\
Content-Type: application/json; charset=utf-8\r\n\
Content-Length: {}\r\n\
{}Connection: close\r\n\r\n{}",
            resp_json.len(),
            cors_origin_header,
            resp_json
        );
        stream.write_all(resp.as_bytes()).await?;
        stream.flush().await?;
        return Ok(());
    }

    // Default 404
    let not_found = r#"{"error":"Not Found"}"#;
    let resp = format!(
        "HTTP/1.1 404 Not Found\r\n\
Content-Type: application/json; charset=utf-8\r\n\
Content-Length: {}\r\n\
{}Connection: close\r\n\r\n{}",
        not_found.len(),
        cors_origin_header,
        not_found
    );
    stream.write_all(resp.as_bytes()).await?;
    stream.flush().await?;
    Ok(())
}

async fn read_request_body(
    stream: &mut TcpStream,
    initial_slice: &[u8],
    content_length: usize,
    cors_origin_header: &str,
) -> Result<Option<Vec<u8>>, Box<dyn std::error::Error>> {
    if content_length > MAX_BODY_SIZE {
        let err_body = format!(
            r#"{{"error":"Payload Too Large: request body exceeds {} byte limit"}}"#,
            MAX_BODY_SIZE
        );
        let resp = format!(
            "HTTP/1.1 413 Payload Too Large\r\n\
Content-Type: application/json; charset=utf-8\r\n\
Content-Length: {}\r\n\
{}Connection: close\r\n\r\n{}",
            err_body.len(),
            cors_origin_header,
            err_body
        );
        stream.write_all(resp.as_bytes()).await?;
        stream.flush().await?;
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
        let timeout_body = r#"{"error":"Request Timeout while reading payload body"}"#;
        let resp = format!(
            "HTTP/1.1 408 Request Timeout\r\n\
Content-Type: application/json; charset=utf-8\r\n\
Content-Length: {}\r\n\
{}Connection: close\r\n\r\n{}",
            timeout_body.len(),
            cors_origin_header,
            timeout_body
        );
        stream.write_all(resp.as_bytes()).await?;
        stream.flush().await?;
        return Ok(None);
    }

    Ok(Some(body_bytes))
}
