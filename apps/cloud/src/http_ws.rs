//! HTTP + RFC 6455 WebSocket server for `custos-cloud`:
//! - `GET /health`
//! - `POST /v1/push` (Zero-PII Push ingestion from `custos-daemon`)
//! - `POST /v1/relay/admit` (Relay session admission)
//! - `GET /ws/host?session_id=...` & `GET /ws/mobile?session_id=...` (Blind E2EE frame splice)

use crate::CloudRuntime;
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use custos_protocol::relay::ZeroPiiPushCommand;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::sync::mpsc;

const WS_MAGIC_GUID: &str = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

type FrameSender = mpsc::Sender<(u8, Vec<u8>)>;
type SessionSenderMap = HashMap<String, FrameSender>;

#[derive(Default)]
pub struct RelaySpliceHub {
    host_txs: Mutex<SessionSenderMap>,
    mobile_txs: Mutex<SessionSenderMap>,
}

impl RelaySpliceHub {
    pub fn register(&self, session_id: &str, role: &str, tx: mpsc::Sender<(u8, Vec<u8>)>) {
        let map = if role == "host" {
            &self.host_txs
        } else {
            &self.mobile_txs
        };
        if let Ok(mut g) = map.lock() {
            g.insert(session_id.to_string(), tx);
        }
    }

    pub fn forward(&self, session_id: &str, from_role: &str, opcode: u8, frame: Vec<u8>) {
        let target_map = if from_role == "host" {
            &self.mobile_txs
        } else {
            &self.host_txs
        };
        if let Ok(g) = target_map.lock() {
            if let Some(tx) = g.get(session_id) {
                // Bounded backpressure: drop/signal slow consumers rather than OOMing the relay.
                let _ = tx.try_send((opcode, frame));
            }
        }
    }

    pub fn unregister(&self, session_id: &str, role: &str, tx: &mpsc::Sender<(u8, Vec<u8>)>) {
        let map = if role == "host" {
            &self.host_txs
        } else {
            &self.mobile_txs
        };
        if let Ok(mut g) = map.lock() {
            if g.get(session_id).is_some_and(|cur| cur.same_channel(tx)) {
                g.remove(session_id);
            }
        }
    }
}

/// Minimal FIPS 180-4 SHA-1 solely for RFC 6455 `Sec-WebSocket-Accept`.
fn sha1_digest(data: &[u8]) -> [u8; 20] {
    let mut h: [u32; 5] = [0x67452301, 0xEFCDAB89, 0x98BADCFE, 0x10325476, 0xC3D2E1F0];
    let mut msg = data.to_vec();
    let bit_len = (msg.len() as u64) * 8;
    msg.push(0x80);
    while (msg.len() % 64) != 56 {
        msg.push(0);
    }
    msg.extend_from_slice(&bit_len.to_be_bytes());
    for chunk in msg.as_chunks::<64>().0 {
        let mut w = [0u32; 80];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([
                chunk[i * 4],
                chunk[i * 4 + 1],
                chunk[i * 4 + 2],
                chunk[i * 4 + 3],
            ]);
        }
        for i in 16..80 {
            w[i] = (w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]).rotate_left(1);
        }
        let [mut a, mut b, mut c, mut d, mut e] = h;
        for (i, &wi) in w.iter().enumerate() {
            let (f, k) = match i {
                0..=19 => ((b & c) | ((!b) & d), 0x5A827999u32),
                20..=39 => (b ^ c ^ d, 0x6ED9EBA1u32),
                40..=59 => ((b & c) | (b & d) | (c & d), 0x8F1BBCDCu32),
                _ => (b ^ c ^ d, 0xCA62C1D6u32),
            };
            let temp = a
                .rotate_left(5)
                .wrapping_add(f)
                .wrapping_add(e)
                .wrapping_add(k)
                .wrapping_add(wi);
            e = d;
            d = c;
            c = b.rotate_left(30);
            b = a;
            a = temp;
        }
        h = [
            h[0].wrapping_add(a),
            h[1].wrapping_add(b),
            h[2].wrapping_add(c),
            h[3].wrapping_add(d),
            h[4].wrapping_add(e),
        ];
    }
    let mut out = [0u8; 20];
    for (i, word) in h.iter().enumerate() {
        out[i * 4..i * 4 + 4].copy_from_slice(&word.to_be_bytes());
    }
    out
}

pub fn ws_accept_key(sec_key: &str) -> String {
    let combined = format!("{}{WS_MAGIC_GUID}", sec_key.trim());
    B64.encode(sha1_digest(combined.as_bytes()))
}

async fn write_http(stream: &mut TcpStream, status: &str, body: &str) -> std::io::Result<()> {
    let resp = format!(
        "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    stream.write_all(resp.as_bytes()).await?;
    stream.flush().await
}

fn constant_time_str_eq(a: &str, b: &str) -> bool {
    let ab = a.as_bytes();
    let bb = b.as_bytes();
    if ab.len() != bb.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in ab.iter().zip(bb.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

fn is_cloud_token_authorized(auth_header: Option<&str>) -> bool {
    let expected = std::env::var("CUSTOS_CLOUD_TOKEN")
        .ok()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty());
    let Some(expected) = expected else {
        return std::env::var("CUSTOS_CLOUD_ALLOW_UNAUTH").ok().as_deref() == Some("1");
    };
    let Some(provided) = auth_header.and_then(|h| {
        h.strip_prefix("Bearer ")
            .or_else(|| h.strip_prefix("bearer "))
            .map(str::trim)
    }) else {
        return false;
    };
    constant_time_str_eq(provided, &expected)
}

pub async fn read_ws_frame(
    stream: &mut tokio::net::tcp::OwnedReadHalf,
) -> std::io::Result<Option<(u8, Vec<u8>)>> {
    let mut hdr = [0u8; 2];
    if stream.read_exact(&mut hdr).await.is_err() {
        return Ok(None);
    }
    let opcode = hdr[0] & 0x0f;
    let masked = (hdr[1] & 0x80) != 0;
    let mut len = (hdr[1] & 0x7f) as u64;
    if len == 126 {
        let mut ext = [0u8; 2];
        stream.read_exact(&mut ext).await?;
        len = u16::from_be_bytes(ext) as u64;
    } else if len == 127 {
        let mut ext = [0u8; 8];
        stream.read_exact(&mut ext).await?;
        len = u64::from_be_bytes(ext);
    }
    if len > 4 * 1024 * 1024 {
        return Ok(None);
    }
    let mask = if masked {
        let mut m = [0u8; 4];
        stream.read_exact(&mut m).await?;
        Some(m)
    } else {
        None
    };
    let mut payload = vec![0u8; len as usize];
    stream.read_exact(&mut payload).await?;
    if let Some(m) = mask {
        for (i, b) in payload.iter_mut().enumerate() {
            *b ^= m[i % 4];
        }
    }
    Ok(Some((opcode, payload)))
}

pub async fn write_ws_frame(
    stream: &mut tokio::net::tcp::OwnedWriteHalf,
    opcode: u8,
    payload: &[u8],
) -> std::io::Result<()> {
    let mut hdr = vec![0x80u8 | (opcode & 0x0f)];
    if payload.len() < 126 {
        hdr.push(payload.len() as u8);
    } else if payload.len() <= u16::MAX as usize {
        hdr.push(126);
        hdr.extend_from_slice(&(payload.len() as u16).to_be_bytes());
    } else {
        hdr.push(127);
        hdr.extend_from_slice(&(payload.len() as u64).to_be_bytes());
    }
    stream.write_all(&hdr).await?;
    stream.write_all(payload).await?;
    stream.flush().await
}

async fn read_full_http_request(
    stream: &mut TcpStream,
) -> std::io::Result<Option<(String, Vec<u8>)>> {
    let mut buf = Vec::with_capacity(4096);
    let mut chunk = [0u8; 4096];
    let header_end = loop {
        let n = stream.read(&mut chunk).await?;
        if n == 0 {
            return Ok(None);
        }
        buf.extend_from_slice(&chunk[..n]);
        if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
            break pos;
        }
        if buf.len() > 64 * 1024 {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                "HTTP headers too large",
            ));
        }
    };
    let head = String::from_utf8_lossy(&buf[..header_end]).into_owned();
    let is_bundle_put = head
        .lines()
        .next()
        .is_some_and(|l| l.starts_with("PUT /v1/bundles/"));
    let max_body = if is_bundle_put {
        16 * 1024 * 1024
    } else {
        1024 * 1024
    };
    let content_length = head
        .lines()
        .find_map(|line| {
            let (k, v) = line.split_once(':')?;
            k.trim()
                .eq_ignore_ascii_case("content-length")
                .then(|| v.trim().parse::<usize>().ok())?
        })
        .unwrap_or(0)
        .min(max_body);
    let body_start = header_end + 4;
    while buf.len() < body_start + content_length {
        let n = stream.read(&mut chunk).await?;
        if n == 0 {
            break;
        }
        buf.extend_from_slice(&chunk[..n]);
    }
    let body = buf[body_start..buf.len().min(body_start + content_length)].to_vec();
    Ok(Some((head, body)))
}

pub async fn handle_http_or_ws(
    mut stream: TcpStream,
    rt: Arc<CloudRuntime>,
    hub: Arc<RelaySpliceHub>,
) -> std::io::Result<()> {
    let Some((head, body_bytes)) = read_full_http_request(&mut stream).await? else {
        return Ok(());
    };
    let body_str = String::from_utf8_lossy(&body_bytes);
    let body_part = body_str.trim();
    let mut lines = head.lines();
    let req_line = lines.next().unwrap_or("");
    let parts: Vec<&str> = req_line.split_whitespace().collect();
    if parts.len() < 2 {
        return Ok(());
    }
    let (method, path) = (parts[0], parts[1]);
    let mut ws_key = None;
    let mut auth_header = None;
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            if k.trim().eq_ignore_ascii_case("sec-websocket-key") {
                ws_key = Some(v.trim().to_string());
            } else if k.trim().eq_ignore_ascii_case("authorization") {
                auth_header = Some(v.trim().to_string());
            }
        }
    }

    if method == "GET" && path == "/health" {
        return write_http(
            &mut stream,
            "200 OK",
            r#"{"status":"ok","service":"custos-cloud"}"#,
        )
        .await;
    }

    if method == "POST" && path == "/v1/push/register" {
        if !is_cloud_token_authorized(auth_header.as_deref()) {
            return write_http(
                &mut stream,
                "401 Unauthorized",
                r#"{"ok":false,"error":"Unauthorized: valid CUSTOS_CLOUD_TOKEN required"}"#,
            )
            .await;
        }
        if !rt.config.role.enables_push() {
            return write_http(
                &mut stream,
                "403 Forbidden",
                r#"{"ok":false,"error":"Role does not enable push"}"#,
            )
            .await;
        }
        return match serde_json::from_str::<crate::push::RegisteredPushDevice>(body_part) {
            Ok(dev) => match rt.push.devices.register(dev) {
                Ok(()) => write_http(&mut stream, "200 OK", r#"{"ok":true}"#).await,
                Err(e) => {
                    write_http(
                        &mut stream,
                        "500 Internal Server Error",
                        &serde_json::json!({"ok":false,"error":e}).to_string(),
                    )
                    .await
                }
            },
            Err(e) => {
                write_http(
                    &mut stream,
                    "400 Bad Request",
                    &serde_json::json!({"ok":false,"error":e.to_string()}).to_string(),
                )
                .await
            }
        };
    }

    if method == "POST" && path == "/v1/push" {
        if !is_cloud_token_authorized(auth_header.as_deref()) {
            return write_http(
                &mut stream,
                "401 Unauthorized",
                r#"{"ok":false,"error":"Unauthorized: valid CUSTOS_CLOUD_TOKEN required"}"#,
            )
            .await;
        }
        if !rt.config.role.enables_push() {
            return write_http(
                &mut stream,
                "403 Forbidden",
                r#"{"ok":false,"error":"Role does not enable push"}"#,
            )
            .await;
        }
        return match serde_json::from_str::<ZeroPiiPushCommand>(body_part) {
            Ok(cmd) => match rt.notify_zero_pii(cmd).await {
                Ok(()) => write_http(&mut stream, "200 OK", r#"{"ok":true}"#).await,
                Err(e) if e.contains("not registered") || e.contains("not found") => {
                    write_http(
                        &mut stream,
                        "404 Not Found",
                        &serde_json::json!({"ok":false,"error":e}).to_string(),
                    )
                    .await
                }
                Err(e) => {
                    write_http(
                        &mut stream,
                        "502 Bad Gateway",
                        &serde_json::json!({"ok":false,"error":e}).to_string(),
                    )
                    .await
                }
            },
            Err(e) => {
                write_http(
                    &mut stream,
                    "400 Bad Request",
                    &serde_json::json!({"ok":false,"error":e.to_string()}).to_string(),
                )
                .await
            }
        };
    }

    if method == "POST" && path == "/v1/relay/admit" {
        if !is_cloud_token_authorized(auth_header.as_deref()) {
            return write_http(
                &mut stream,
                "401 Unauthorized",
                r#"{"ok":false,"error":"Unauthorized: valid CUSTOS_CLOUD_TOKEN required"}"#,
            )
            .await;
        }
        if !rt.config.role.enables_relay() {
            return write_http(
                &mut stream,
                "403 Forbidden",
                r#"{"ok":false,"error":"Role does not enable relay"}"#,
            )
            .await;
        }
        let parsed = serde_json::from_str::<serde_json::Value>(body_part).ok();
        let Some(session_id) = parsed
            .as_ref()
            .and_then(|v| v.get("session_id"))
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return write_http(
                &mut stream,
                "400 Bad Request",
                r#"{"ok":false,"error":"Missing session_id"}"#,
            )
            .await;
        };
        return match rt.admit_session(session_id.to_string()) {
            Ok(state) => {
                write_http(
                    &mut stream,
                    "200 OK",
                    &serde_json::json!({
                        "ok": true,
                        "session_id": session_id,
                        "state": state,
                    })
                    .to_string(),
                )
                .await
            }
            Err(e) => {
                write_http(
                    &mut stream,
                    "403 Forbidden",
                    &serde_json::json!({ "ok": false, "error": e }).to_string(),
                )
                .await
            }
        };
    }

    if method == "GET" && (path.starts_with("/ws/host") || path.starts_with("/ws/mobile")) {
        if !is_cloud_token_authorized(auth_header.as_deref()) {
            return write_http(
                &mut stream,
                "401 Unauthorized",
                r#"{"ok":false,"error":"Unauthorized: valid CUSTOS_CLOUD_TOKEN required"}"#,
            )
            .await;
        }
        let Some(key) = ws_key else {
            return write_http(
                &mut stream,
                "400 Bad Request",
                r#"{"error":"Missing Sec-WebSocket-Key"}"#,
            )
            .await;
        };
        let role = if path.starts_with("/ws/host") {
            "host"
        } else {
            "mobile"
        };
        let session_id = path
            .split_once('?')
            .and_then(|(_, q)| {
                q.split('&')
                    .filter_map(|p| p.split_once('='))
                    .find(|(k, _)| *k == "session_id")
                    .map(|(_, v)| v.to_string())
            })
            .unwrap_or_else(|| "default".into());
        if let Err(e) = rt.admit_session(session_id.clone()) {
            return write_http(
                &mut stream,
                "403 Forbidden",
                &serde_json::json!({"error": e}).to_string(),
            )
            .await;
        }
        let accept = ws_accept_key(&key);
        let upgrade = format!(
            "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: {accept}\r\n\r\n"
        );
        stream.write_all(upgrade.as_bytes()).await?;
        stream.flush().await?;

        let (mut reader, mut writer) = stream.into_split();
        let (tx, mut rx) = mpsc::channel::<(u8, Vec<u8>)>(64);
        hub.register(&session_id, role, tx.clone());

        let writer_task = tokio::spawn(async move {
            while let Some((opcode, frame)) = rx.recv().await {
                if write_ws_frame(&mut writer, opcode, &frame).await.is_err() {
                    break;
                }
            }
        });
        while let Ok(Ok(Some((opcode, payload)))) = tokio::time::timeout(
            std::time::Duration::from_secs(60),
            read_ws_frame(&mut reader),
        )
        .await
        {
            if opcode == 8 {
                break;
            }
            if opcode == 9 {
                let _ = tx.try_send((0x0a, payload));
                continue;
            }
            if opcode == 1 || opcode == 2 {
                hub.forward(&session_id, role, opcode, payload);
            }
        }
        hub.unregister(&session_id, role, &tx);
        writer_task.abort();
        return Ok(());
    }

    if crate::relay::routes::try_handle_relay_http(
        method,
        path,
        &head,
        &body_bytes,
        &mut stream,
        &rt,
    )
    .await?
    {
        return Ok(());
    }

    write_http(&mut stream, "404 Not Found", r#"{"error":"Not Found"}"#).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rfc6455_accept_key_matches_standard_vector() {
        assert_eq!(
            ws_accept_key("dGhlIHNhbXBsZSBub25jZQ=="),
            "s3pPLMBiTxaQ9kYGzzhZRbK+xOo="
        );
    }

    #[test]
    fn splice_hub_forwards_blind_frames_between_host_and_mobile() {
        let hub = RelaySpliceHub::default();
        let (tx_m, mut rx_m) = mpsc::channel(16);
        hub.register("sess-1", "mobile", tx_m.clone());
        hub.forward("sess-1", "host", 2, b"ciphertext-frame".to_vec());
        assert_eq!(rx_m.try_recv().unwrap(), (2, b"ciphertext-frame".to_vec()));
        // Reconnect unregister guard: old socket unregister must not remove a newer channel.
        let (tx_m2, mut rx_m2) = mpsc::channel(16);
        hub.register("sess-1", "mobile", tx_m2.clone());
        hub.unregister("sess-1", "mobile", &tx_m);
        hub.forward("sess-1", "host", 2, b"after-reconnect".to_vec());
        assert_eq!(rx_m2.try_recv().unwrap(), (2, b"after-reconnect".to_vec()));
    }

    #[test]
    fn cloud_token_authorizer_enforces_bearer_when_configured() {
        std::env::set_var("CUSTOS_CLOUD_TOKEN", "cloud-secret-xyz");
        assert!(!is_cloud_token_authorized(None));
        assert!(!is_cloud_token_authorized(Some("Bearer wrong")));
        assert!(is_cloud_token_authorized(Some("Bearer cloud-secret-xyz")));
        std::env::remove_var("CUSTOS_CLOUD_TOKEN");
        assert!(!is_cloud_token_authorized(None));
    }
}
