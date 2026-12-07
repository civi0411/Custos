//! Runtime-togglable LAN Wi-Fi Mobile Companion Gateway (`v1.pairing.lan.*`).
//!
//! Serves the Mobile 2.0 SPA static bundle on local Wi-Fi (`GET /`, `/assets/*`, `/?pair=*`)
//! and delegates `/api/*`, `/rpc`, `/v1/*`, SSE, and CORS `OPTIONS` requests to
//! [`crate::http_server::handler::handle_http_client`] without requiring daemon restart.

use crate::api::*;
use crate::http_server::{find_header_end, is_allowed_remote_ip, READ_TIMEOUT};
use std::net::IpAddr;
use std::path::Path;
use std::sync::Arc;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

pub(crate) fn percent_encode_uri(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len() + 32);
    for b in raw.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            use std::fmt::Write;
            let _ = write!(&mut out, "%{b:02X}");
        }
    }
    out
}

fn percent_decode_path(raw: &str) -> String {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (
                (bytes[i + 1] as char).to_digit(16),
                (bytes[i + 2] as char).to_digit(16),
            ) {
                out.push(((hi << 4) | lo) as u8);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn content_type_for_path(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("html" | "htm") => "text/html; charset=utf-8",
        Some("js" | "mjs") => "application/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("json" | "webmanifest" | "map") => "application/json; charset=utf-8",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("webp") => "image/webp",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("ico") => "image/x-icon",
        Some("woff2") => "font/woff2",
        Some("woff") => "font/woff",
        Some("ttf") => "font/ttf",
        Some("txt") => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
}

fn is_api_or_rpc_route(method: &str, raw_target: &str) -> bool {
    if !matches!(method, "GET" | "HEAD") {
        return true;
    }
    let path = raw_target.split('?').next().unwrap_or("/");
    path == "/api"
        || path.starts_with("/api/")
        || path.starts_with("/v1/")
        || path == "/rpc"
        || path == "/health"
}

async fn write_static_response(
    stream: &mut TcpStream,
    status: &str,
    content_type: &str,
    cache_control: &str,
    body: &[u8],
    head_only: bool,
) {
    let header = format!(
        "HTTP/1.1 {status}\r\n\
Content-Type: {content_type}\r\n\
Content-Length: {}\r\n\
Cache-Control: {cache_control}\r\n\
X-Content-Type-Options: nosniff\r\n\
Connection: close\r\n\r\n",
        body.len()
    );
    if stream.write_all(header.as_bytes()).await.is_ok() && !head_only {
        let _ = stream.write_all(body).await;
    }
    let _ = stream.flush().await;
}

async fn serve_mobile_spa_request(mut stream: TcpStream, head_only: bool, raw_target: &str) {
    // Drain remaining HTTP request headers cleanly before writing response
    let mut hdr_buf = vec![0u8; 16384];
    let mut read_len = 0;
    let drained = tokio::time::timeout(READ_TIMEOUT, async {
        loop {
            let n = stream.read(&mut hdr_buf[read_len..]).await?;
            if n == 0 {
                return Ok::<bool, std::io::Error>(false);
            }
            read_len += n;
            if find_header_end(&hdr_buf[..read_len]).is_some() {
                return Ok(true);
            }
            if read_len >= hdr_buf.len() {
                return Ok(false);
            }
        }
    })
    .await;
    if !matches!(drained, Ok(Ok(true))) {
        return;
    }

    let root = super::mobile_bundle::resolve_bundle_root();
    let Ok(canon_root) = tokio::fs::canonicalize(&root).await else {
        let msg = b"Mobile web bundle not built (run npm run build in apps/mobile/ui)";
        write_static_response(
            &mut stream,
            "404 Not Found",
            "text/plain; charset=utf-8",
            "no-store",
            msg,
            head_only,
        )
        .await;
        return;
    };

    let path_only = raw_target.split('?').next().unwrap_or("/");
    let decoded = percent_decode_path(path_only);
    let clean = decoded.trim_start_matches('/');

    let candidate = if clean.is_empty() {
        canon_root.join("index.html")
    } else if let Some(rel) = super::mobile_bundle::safe_relative_path(clean) {
        let full = canon_root.join(&rel);
        if full.is_file() {
            full
        } else if !clean.contains('.') {
            canon_root.join("index.html")
        } else {
            write_static_response(
                &mut stream,
                "404 Not Found",
                "text/plain; charset=utf-8",
                "no-store",
                b"Not Found",
                head_only,
            )
            .await;
            return;
        }
    } else {
        write_static_response(
            &mut stream,
            "400 Bad Request",
            "text/plain; charset=utf-8",
            "no-store",
            b"Invalid path",
            head_only,
        )
        .await;
        return;
    };

    let Ok(canon_file) = tokio::fs::canonicalize(&candidate).await else {
        write_static_response(
            &mut stream,
            "404 Not Found",
            "text/plain; charset=utf-8",
            "no-store",
            b"Not Found",
            head_only,
        )
        .await;
        return;
    };
    if !canon_file.starts_with(&canon_root) {
        write_static_response(
            &mut stream,
            "403 Forbidden",
            "text/plain; charset=utf-8",
            "no-store",
            b"Forbidden",
            head_only,
        )
        .await;
        return;
    }

    match tokio::fs::read(&canon_file).await {
        Ok(bytes) => {
            let ct = content_type_for_path(&canon_file);
            let cache = if ct.starts_with("text/html") {
                "no-cache"
            } else {
                "public, max-age=3600"
            };
            write_static_response(&mut stream, "200 OK", ct, cache, &bytes, head_only).await;
        }
        Err(_) => {
            write_static_response(
                &mut stream,
                "404 Not Found",
                "text/plain; charset=utf-8",
                "no-store",
                b"Not Found",
                head_only,
            )
            .await;
        }
    }
}

async fn handle_lan_gateway_client(
    socket: TcpStream,
    peer_ip: IpAddr,
    api: Arc<LocalApiDispatcher>,
) {
    let mut peek_buf = [0u8; 512];
    let n = match tokio::time::timeout(READ_TIMEOUT, socket.peek(&mut peek_buf)).await {
        Ok(Ok(n)) if n > 0 => n,
        _ => return,
    };
    let head_preview = String::from_utf8_lossy(&peek_buf[..n]);
    let Some(first_line) = head_preview.lines().next() else {
        return;
    };
    let mut parts = first_line.split_whitespace();
    let (Some(method), Some(target)) = (parts.next(), parts.next()) else {
        return;
    };
    if is_api_or_rpc_route(method, target) {
        let _ = crate::http_server::handle_http_client(socket, peer_ip, api).await;
    } else {
        let head_only = method == "HEAD";
        let target_owned = target.to_string();
        serve_mobile_spa_request(socket, head_only, &target_owned).await;
    }
}

fn build_lan_status_json(port: Option<u16>) -> serde_json::Value {
    let lan_ip = super::pairing::detect_lan_ip();
    let lan_endpoint = port.map(|p| format!("http://{lan_ip}:{p}"));
    let mobile_web_url = port.map(|p| format!("http://{lan_ip}:{p}/"));
    serde_json::json!({
        "enabled": port.is_some(),
        "port": port,
        "lan_ip": lan_ip,
        "lan_endpoint": lan_endpoint,
        "mobile_web_url": mobile_web_url,
    })
}

impl LocalApiDispatcher {
    pub(crate) fn handle_pairing_lan_status(&self, req: ApiRequest) -> ApiResponse {
        let port = self.kernel.pairing.lan_gateway_port();
        ApiResponse::success(req.id, build_lan_status_json(port))
    }

    pub(crate) fn handle_pairing_lan_toggle(
        &self,
        req: ApiRequest,
    ) -> std::pin::Pin<Box<dyn std::future::Future<Output = ApiResponse> + Send + '_>> {
        Box::pin(async move {
            let Some(enabled) = req.params.get("enabled").and_then(|v| v.as_bool()) else {
                return ApiResponse::error(req.id, "Missing boolean 'enabled' parameter");
            };
            if !enabled {
                self.kernel.pairing.stop_lan_gateway();
                return ApiResponse::success(req.id, build_lan_status_json(None));
            }
            if let Some(existing_port) = self.kernel.pairing.lan_gateway_port() {
                return ApiResponse::success(req.id, build_lan_status_json(Some(existing_port)));
            }

            let requested_port = req
                .params
                .get("port")
                .and_then(|v| v.as_u64())
                .and_then(|p| u16::try_from(p).ok());
            let listener = if let Some(p) = requested_port {
                TcpListener::bind(format!("0.0.0.0:{p}")).await
            } else {
                match TcpListener::bind("0.0.0.0:3001").await {
                    Ok(l) => Ok(l),
                    Err(_) => TcpListener::bind("0.0.0.0:0").await,
                }
            };
            let listener = match listener {
                Ok(l) => l,
                Err(e) => {
                    return ApiResponse::error(req.id, format!("Failed to bind LAN gateway: {e}"))
                }
            };
            let port = match listener.local_addr() {
                Ok(addr) => addr.port(),
                Err(e) => {
                    return ApiResponse::error(
                        req.id,
                        format!("Failed reading LAN gateway address: {e}"),
                    )
                }
            };

            crate::http_server::security::set_lan_gateway_port(Some(port));
            let api_arc = Arc::new(self.clone());
            let conn_limit = Arc::new(tokio::sync::Semaphore::new(128));
            let handle = tokio::spawn(async move {
                while let Ok((socket, peer)) = listener.accept().await {
                    if !is_allowed_remote_ip(peer.ip(), false) {
                        tracing::warn!(peer = %peer.ip(), "LAN gateway rejected public remote IP");
                        continue;
                    }
                    let Ok(permit) = conn_limit.clone().try_acquire_owned() else {
                        continue;
                    };
                    let api = api_arc.clone();
                    let peer_ip = peer.ip();
                    tokio::spawn(async move {
                        let _permit = permit;
                        handle_lan_gateway_client(socket, peer_ip, api).await;
                    });
                }
            });
            self.kernel.pairing.set_lan_gateway(port, handle);
            tracing::info!(port, "Mobile Companion LAN Wi-Fi Gateway enabled");
            ApiResponse::success(req.id, build_lan_status_json(Some(port)))
        })
    }
}
