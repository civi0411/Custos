use crate::api::LocalApiDispatcher;
use std::sync::Arc;
use std::time::Duration;
use tokio::io::AsyncWriteExt;
use tokio::net::TcpStream;

pub async fn write_live<W: tokio::io::AsyncWrite + Unpin>(
    stream: &mut W,
    bytes: &[u8],
) -> std::io::Result<()> {
    tokio::time::timeout(Duration::from_secs(5), async {
        stream.write_all(bytes).await?;
        stream.flush().await
    })
    .await
    .map_err(|_| std::io::Error::new(std::io::ErrorKind::TimedOut, "Slow SSE subscriber"))?
}

pub async fn handle_sse_events(
    stream: &mut TcpStream,
    api: &Arc<LocalApiDispatcher>,
    path: &str,
    last_event_id: Option<u64>,
    cors_origin_header: &str,
) -> Result<(), Box<dyn std::error::Error>> {
    let query = path.split_once('?').map(|(_, q)| q).unwrap_or("");
    let param = |key: &str| {
        query
            .split('&')
            .filter_map(|p| p.split_once('='))
            .find(|(k, _)| *k == key)
            .map(|(_, v)| v.to_string())
            .unwrap_or_default()
    };
    let session = param("session_id");
    let run = param("run_id");
    let valid = |id: &str| {
        !id.is_empty()
            && id.len() <= 256
            && id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    };
    let mut cursor = last_event_id
        .or_else(|| param("cursor").parse().ok())
        .unwrap_or(0);
    let initial = if valid(&session) && valid(&run) {
        api.live_run(&session, &run, cursor).await
    } else {
        Err(custos_contracts::DomainError::Validation(
            "Invalid event scope".into(),
        ))
    };
    if initial.is_err() {
        let body = "{\"error\":\"Invalid or inaccessible run/session\"}";
        let response = format!(
            "HTTP/1.1 403 Forbidden\r\nContent-Type: application/json\r\nContent-Length: {}\r\n{}Connection: close\r\n\r\n{}",
            body.len(),
            cors_origin_header,
            body
        );
        write_live(stream, response.as_bytes()).await?;
        return Ok(());
    }
    let headers = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream; charset=utf-8\r\nCache-Control: no-cache\r\nX-Accel-Buffering: no\r\n{}Connection: close\r\n\r\nretry: 1000\n\n",
        cors_origin_header
    );
    write_live(stream, headers.as_bytes()).await?;
    tracing::debug!(run_id = %run, session_id = %session, "SSE subscriber connected");
    let mut initial = initial.ok();
    let mut heartbeat = tokio::time::Instant::now();
    loop {
        let replay = match initial.take() {
            Some(replay) => replay,
            None => match api.live_run(&session, &run, cursor).await {
                Ok(replay) => replay,
                Err(_) => break,
            },
        };
        if replay.gap
            || (replay.events.is_empty()
                && matches!(
                    replay.snapshot.status.as_str(),
                    "completed" | "failed" | "cancelled" | "interrupted" | "suspended"
                ))
        {
            cursor = replay.snapshot.cursor;
            let data = serde_json::to_string(&replay.snapshot).map_err(std::io::Error::other)?;
            write_live(
                stream,
                format!("id: {cursor}\nevent: snapshot\ndata: {data}\n\n").as_bytes(),
            )
            .await?;
        } else {
            for event in replay.events {
                cursor = event.id;
                let data = serde_json::to_string(&event).map_err(std::io::Error::other)?;
                write_live(
                    stream,
                    format!("id: {cursor}\nevent: run\ndata: {data}\n\n").as_bytes(),
                )
                .await?;
            }
        }
        if matches!(
            replay.snapshot.status.as_str(),
            "completed" | "failed" | "cancelled" | "interrupted" | "suspended"
        ) {
            break;
        }
        if heartbeat.elapsed() >= Duration::from_secs(15) {
            write_live(stream, b": heartbeat\n\n").await?;
            heartbeat = tokio::time::Instant::now();
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    Ok(())
}

pub(crate) fn serialize_daemon_broadcast_event(
    event: &crate::api::contexts::DaemonBroadcastEvent,
) -> std::io::Result<String> {
    let payload = match event {
        crate::api::contexts::DaemonBroadcastEvent::TerminalOutputReady {
            session_id,
            next_seq,
            is_eof,
        } => serde_json::json!({
            "type": "terminal_output_ready",
            "session_id": session_id,
            "next_seq": next_seq,
            "is_eof": is_eof,
        }),
        other => serde_json::to_value(other).map_err(std::io::Error::other)?,
    };
    serde_json::to_string(&payload).map_err(std::io::Error::other)
}

/// Zero-polling global daemon event stream backed by `tokio::sync::broadcast`.
pub async fn handle_global_events(
    stream: &mut TcpStream,
    api: &Arc<LocalApiDispatcher>,
    cors_origin_header: &str,
) -> Result<(), Box<dyn std::error::Error>> {
    let headers = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream; charset=utf-8\r\nCache-Control: no-cache\r\nX-Accel-Buffering: no\r\n{}Connection: close\r\n\r\nretry: 1000\n\n",
        cors_origin_header
    );
    write_live(stream, headers.as_bytes()).await?;

    let mut rx = api.event_bus().subscribe();
    let mut keepalive = tokio::time::interval(Duration::from_secs(15));
    keepalive.tick().await;

    loop {
        tokio::select! {
            ev = rx.recv() => match ev {
                Ok(event) => {
                    let data = serialize_daemon_broadcast_event(&event)?;
                    if write_live(stream, format!("event: daemon\ndata: {data}\n\n").as_bytes()).await.is_err() {
                        break;
                    }
                }
                Err(tokio::sync::broadcast::error::RecvError::Lagged(missed)) => {
                    let msg = format!("event: lagged\ndata: {{\"missed\":{missed}}}\n\n");
                    if write_live(stream, msg.as_bytes()).await.is_err() {
                        break;
                    }
                }
                Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
            },
            _ = keepalive.tick() => {
                if write_live(stream, b": heartbeat\n\n").await.is_err() {
                    break;
                }
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::api::contexts::DaemonBroadcastEvent;

    #[test]
    fn terminal_output_ready_serializes_expected_sse_json() {
        let ev = DaemonBroadcastEvent::TerminalOutputReady {
            session_id: "term_abc".into(),
            next_seq: 128,
            is_eof: false,
        };
        let raw = serialize_daemon_broadcast_event(&ev).unwrap();
        let parsed: serde_json::Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(
            parsed,
            serde_json::json!({
                "type": "terminal_output_ready",
                "session_id": "term_abc",
                "next_seq": 128,
                "is_eof": false
            })
        );
    }
}
