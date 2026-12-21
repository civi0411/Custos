//! Outbound WebSocket tunnel client connecting `custos-daemon` to `custos-cloud`
//! (`/ws/host?session_id=...`), enforcing `CallerScope::Mobile` on all relayed RPCs.

use crate::api::LocalApiDispatcher;
use crate::custos_local_api::{ApiRequest, ApiResponse};
use crate::http_server::caller_scope::{CallerScope, CallerScopePolicy};
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use std::sync::Arc;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

#[derive(Debug, Clone)]
pub struct RelayTarget {
    pub host_port: String,
    pub path_and_query: String,
}

impl RelayTarget {
    pub fn parse_ws_url(ws_url: &str) -> Option<Self> {
        let rest = ws_url.trim().strip_prefix("ws://")?;
        let (host_port, path) = match rest.find('/') {
            Some(idx) => (&rest[..idx], &rest[idx..]),
            None => (rest, "/ws/host?session_id=default"),
        };
        if host_port.is_empty() {
            return None;
        }
        Some(Self {
            host_port: host_port.to_string(),
            path_and_query: path.to_string(),
        })
    }
}

pub async fn connect_and_serve_relay(
    ws_url: &str,
    api: Arc<LocalApiDispatcher>,
) -> Result<(), String> {
    let target = RelayTarget::parse_ws_url(ws_url).ok_or_else(|| {
        format!("Unsupported relay WS URL (expected ws://host:port/path): {ws_url}")
    })?;
    let mut stream = TcpStream::connect(&target.host_port)
        .await
        .map_err(|e| format!("Relay TCP connect failed: {e}"))?;

    let key = B64.encode(uuid::Uuid::new_v4().as_bytes());
    let req = format!(
        "GET {} HTTP/1.1\r\nHost: {}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {}\r\nSec-WebSocket-Version: 13\r\n\r\n",
        target.path_and_query, target.host_port, key
    );
    stream
        .write_all(req.as_bytes())
        .await
        .map_err(|e| format!("Relay handshake write failed: {e}"))?;

    let mut buf = vec![0u8; 4096];
    let n = stream
        .read(&mut buf)
        .await
        .map_err(|e| format!("Relay handshake read failed: {e}"))?;
    let head = String::from_utf8_lossy(&buf[..n]);
    if !head.contains("101 Switching Protocols") {
        return Err(format!("Relay server rejected WebSocket upgrade: {head}"));
    }

    let (mut reader, mut writer) = stream.into_split();
    while let Some((opcode, payload)) = read_ws_frame(&mut reader).await {
        if opcode == 8 {
            break;
        }
        if opcode != 1 && opcode != 2 {
            continue;
        }
        let resp = match serde_json::from_slice::<ApiRequest>(&payload) {
            Ok(req) if !CallerScopePolicy::allows(CallerScope::Mobile, &req.method) => {
                ApiResponse::error(
                    req.id,
                    format!("Forbidden: caller scope does not permit '{}'", req.method),
                )
            }
            Ok(req) => {
                let token = req
                    .params
                    .get("_device_token")
                    .or_else(|| req.params.get("token"))
                    .and_then(|v| v.as_str());
                let paired_mobile_valid = token
                    .map(|tok| api.validate_mobile_device_token(tok))
                    .unwrap_or(false);
                if !paired_mobile_valid && req.method != "v1.pairing.exchange" {
                    ApiResponse::error(req.id, "Unauthorized: valid paired mobile token required")
                } else {
                    let sanitized = CallerScopePolicy::sanitize_scoped_request(
                        req,
                        CallerScope::Mobile,
                        paired_mobile_valid,
                    );
                    api.handle_request_with_caller_scope(sanitized, "mobile")
                        .await
                }
            }
            Err(err) => ApiResponse::error("", format!("Invalid relay JSON-RPC: {err}")),
        };
        let encoded = serde_json::to_vec(&resp).map_err(|e| e.to_string())?;
        if write_masked_ws_text(&mut writer, &encoded).await.is_err() {
            break;
        }
    }
    Ok(())
}

async fn read_ws_frame(stream: &mut tokio::net::tcp::OwnedReadHalf) -> Option<(u8, Vec<u8>)> {
    let mut hdr = [0u8; 2];
    stream.read_exact(&mut hdr).await.ok()?;
    let opcode = hdr[0] & 0x0f;
    let mut len = (hdr[1] & 0x7f) as u64;
    if len == 126 {
        let mut ext = [0u8; 2];
        stream.read_exact(&mut ext).await.ok()?;
        len = u16::from_be_bytes(ext) as u64;
    } else if len == 127 {
        let mut ext = [0u8; 8];
        stream.read_exact(&mut ext).await.ok()?;
        len = u64::from_be_bytes(ext);
    }
    if len > 4 * 1024 * 1024 {
        return None;
    }
    let mut payload = vec![0u8; len as usize];
    stream.read_exact(&mut payload).await.ok()?;
    Some((opcode, payload))
}

async fn write_masked_ws_text(
    stream: &mut tokio::net::tcp::OwnedWriteHalf,
    payload: &[u8],
) -> std::io::Result<()> {
    let mut hdr = vec![0x81u8];
    if payload.len() < 126 {
        hdr.push(0x80 | (payload.len() as u8));
    } else if payload.len() <= u16::MAX as usize {
        hdr.push(0x80 | 126);
        hdr.extend_from_slice(&(payload.len() as u16).to_be_bytes());
    } else {
        hdr.push(0x80 | 127);
        hdr.extend_from_slice(&(payload.len() as u64).to_be_bytes());
    }
    let mask = [0x37u8, 0xfa, 0x21, 0x3d];
    hdr.extend_from_slice(&mask);
    let mut masked = payload.to_vec();
    for (i, b) in masked.iter_mut().enumerate() {
        *b ^= mask[i % 4];
    }
    stream.write_all(&hdr).await?;
    stream.write_all(&masked).await?;
    stream.flush().await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_ws_relay_url() {
        let t = RelayTarget::parse_ws_url("ws://127.0.0.1:7878/ws/host?session_id=s1").unwrap();
        assert_eq!(t.host_port, "127.0.0.1:7878");
        assert_eq!(t.path_and_query, "/ws/host?session_id=s1");
    }
}
