use crate::relay::auth::{verify_blake3_hash, verify_ed25519_sig};
use crate::relay::store::MailboxItem;
use crate::CloudRuntime;
use tokio::io::AsyncWriteExt;
use tokio::net::TcpStream;

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}

fn header_value(head: &str, name: &str) -> Option<String> {
    head.lines().find_map(|line| {
        let (k, v) = line.split_once(':')?;
        k.trim()
            .eq_ignore_ascii_case(name)
            .then(|| v.trim().to_string())
    })
}

async fn write_response(
    stream: &mut TcpStream,
    status: &str,
    content_type: &str,
    body: &[u8],
) -> std::io::Result<()> {
    let hdr = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    );
    stream.write_all(hdr.as_bytes()).await?;
    stream.write_all(body).await?;
    stream.flush().await
}

pub async fn try_handle_relay_http(
    method: &str,
    path: &str,
    head: &str,
    body: &[u8],
    stream: &mut TcpStream,
    rt: &CloudRuntime,
) -> std::io::Result<bool> {
    let (clean_path, query) = path.split_once('?').unwrap_or((path, ""));

    if let Some(hash) = clean_path.strip_prefix("/v1/bundles/") {
        if hash.is_empty() || hash.contains('/') {
            return Ok(false);
        }
        if method == "PUT" {
            let Some(pk_hex) = header_value(head, "x-custos-signer-pk") else {
                write_response(
                    stream,
                    "401 Unauthorized",
                    "application/json",
                    br#"{"error":"missing X-Custos-Signer-Pk"}"#,
                )
                .await?;
                return Ok(true);
            };
            let Some(sig_hex) = header_value(head, "x-custos-bundle-sig") else {
                write_response(
                    stream,
                    "401 Unauthorized",
                    "application/json",
                    br#"{"error":"missing X-Custos-Bundle-Sig"}"#,
                )
                .await?;
                return Ok(true);
            };
            if let Err(e) = verify_blake3_hash(body, hash)
                .and_then(|_| verify_ed25519_sig(&pk_hex, hash.as_bytes(), &sig_hex))
            {
                let err = serde_json::json!({ "error": e }).to_string();
                write_response(stream, "403 Forbidden", "application/json", err.as_bytes()).await?;
                return Ok(true);
            }
            return match rt.relay.vault.put_bundle(
                hash.to_string(),
                body.to_vec(),
                pk_hex,
                now_ms(),
            ) {
                Ok(bytes) => {
                    let ok =
                        serde_json::json!({ "ok": true, "hash": hash, "bytes": bytes }).to_string();
                    write_response(stream, "200 OK", "application/json", ok.as_bytes()).await?;
                    Ok(true)
                }
                Err(e) => {
                    let err = serde_json::json!({ "error": e }).to_string();
                    write_response(
                        stream,
                        "507 Insufficient Storage",
                        "application/json",
                        err.as_bytes(),
                    )
                    .await?;
                    Ok(true)
                }
            };
        }
        if method == "GET" {
            if let Some(bundle) = rt.relay.vault.get_bundle(hash) {
                write_response(
                    stream,
                    "200 OK",
                    "application/octet-stream",
                    &bundle.ciphertext,
                )
                .await?;
            } else {
                write_response(
                    stream,
                    "404 Not Found",
                    "application/json",
                    br#"{"error":"bundle not found"}"#,
                )
                .await?;
            }
            return Ok(true);
        }
    }

    if let Some(rest) = clean_path.strip_prefix("/v1/streams/") {
        if let Some(stream_id) = rest.strip_suffix("/events") {
            if method == "GET" {
                let after = query
                    .split('&')
                    .filter_map(|kv| kv.split_once('='))
                    .find(|(k, _)| *k == "after")
                    .and_then(|(_, v)| v.parse::<u64>().ok())
                    .unwrap_or(0);
                let events = rt.relay.streams.list_since(stream_id, after);
                let payload =
                    serde_json::json!({ "stream_id": stream_id, "events": events }).to_string();
                write_response(stream, "200 OK", "application/json", payload.as_bytes()).await?;
                return Ok(true);
            }
        }
    }

    if let Some(rest) = clean_path.strip_prefix("/v1/mailboxes/") {
        if let Some(recipient_key_id) = rest.strip_suffix("/items") {
            if method == "POST" {
                let item: MailboxItem = match serde_json::from_slice(body) {
                    Ok(v) => v,
                    Err(e) => {
                        let err = serde_json::json!({ "error": e.to_string() }).to_string();
                        write_response(
                            stream,
                            "400 Bad Request",
                            "application/json",
                            err.as_bytes(),
                        )
                        .await?;
                        return Ok(true);
                    }
                };
                if item.recipient_key_id != recipient_key_id {
                    write_response(
                        stream,
                        "400 Bad Request",
                        "application/json",
                        br#"{"error":"recipient mismatch"}"#,
                    )
                    .await?;
                    return Ok(true);
                }
                let msg = format!(
                    "{}:{}:{}",
                    item.recipient_key_id, item.bundle_hash, item.expires_at_ms
                );
                if let Err(e) =
                    verify_ed25519_sig(&item.sender_pk_hex, msg.as_bytes(), &item.grant_sig_ed25519)
                {
                    let err = serde_json::json!({ "error": e }).to_string();
                    write_response(stream, "403 Forbidden", "application/json", err.as_bytes())
                        .await?;
                    return Ok(true);
                }
                return match rt.relay.vault.post_mailbox_item(item, now_ms()) {
                    Ok(()) => {
                        write_response(stream, "200 OK", "application/json", br#"{"ok":true}"#)
                            .await?;
                        Ok(true)
                    }
                    Err(e) => {
                        let err = serde_json::json!({ "error": e }).to_string();
                        write_response(
                            stream,
                            "400 Bad Request",
                            "application/json",
                            err.as_bytes(),
                        )
                        .await?;
                        Ok(true)
                    }
                };
            }
            if method == "GET" {
                let Some(pk_hex) = header_value(head, "x-custos-signer-pk") else {
                    write_response(
                        stream,
                        "401 Unauthorized",
                        "application/json",
                        br#"{"error":"missing X-Custos-Signer-Pk"}"#,
                    )
                    .await?;
                    return Ok(true);
                };
                let Some(sig_hex) = header_value(head, "x-custos-mailbox-sig") else {
                    write_response(
                        stream,
                        "401 Unauthorized",
                        "application/json",
                        br#"{"error":"missing X-Custos-Mailbox-Sig"}"#,
                    )
                    .await?;
                    return Ok(true);
                };
                let auth_msg = format!("GET:{recipient_key_id}");
                if let Err(e) = verify_ed25519_sig(&pk_hex, auth_msg.as_bytes(), &sig_hex) {
                    let err = serde_json::json!({ "error": e }).to_string();
                    write_response(stream, "403 Forbidden", "application/json", err.as_bytes())
                        .await?;
                    return Ok(true);
                }
                let items = rt.relay.vault.get_mailbox_items(recipient_key_id, now_ms());
                let payload =
                    serde_json::json!({ "recipient_key_id": recipient_key_id, "items": items })
                        .to_string();
                write_response(stream, "200 OK", "application/json", payload.as_bytes()).await?;
                return Ok(true);
            }
        }
    }

    Ok(false)
}
