//! Ring 4 Inbound Agent Protocol Port (`/ws/agent`, `/v1/agents/register`, `/.well-known/agent-card.json`).
//!
//! Allows Tier 1 ACP/A2A agents (external or standalone `Custos Agent`) to connect
//! dynamically and register into [`HarnessRegistry`] & [`TaskRuntime`] without modifying Ring 0–2 code.

use super::handler::{read_request_body, write_json_response};
use crate::api::LocalApiDispatcher;
use custos_cloud::http_ws::{read_ws_frame, write_ws_frame, ws_accept_key};
use custos_contracts::{AgentRegistrationSpec, GatewayPrincipal};
use custos_integrations::harnesses::InboundProtocolAgentAdapter;
use custos_protocol::a2a::{AgentAuthRequirement, AgentCapabilities, AgentCard, AgentInterface};
use std::sync::Arc;
use tokio::io::AsyncWriteExt;
use tokio::net::TcpStream;
use tokio::sync::mpsc;

pub(super) async fn handle_agent_card(
    stream: &mut TcpStream,
    cors_origin_header: &str,
) -> Result<(), Box<dyn std::error::Error>> {
    let card = AgentCard {
        name: "Custos SADE".into(),
        description: "Sovereign Agentic Development Environment with Dual-Plane ACP/CLI execution"
            .into(),
        version: env!("CARGO_PKG_VERSION").into(),
        url: "/".into(),
        supported_interfaces: vec![
            AgentInterface {
                protocol: "acp-websocket".into(),
                url: "/ws/agent".into(),
            },
            AgentInterface {
                protocol: "mcp".into(),
                url: "/mcp".into(),
            },
            AgentInterface {
                protocol: "openai-gateway".into(),
                url: "/v1/chat/completions".into(),
            },
        ],
        capabilities: AgentCapabilities {
            streaming: true,
            stateful_context: true,
            tool_delegation: true,
            human_in_the_loop: true,
        },
        authentication: AgentAuthRequirement {
            auth_type: "bearer".into(),
            scopes: vec!["agent:register".into(), "gateway:complete".into()],
        },
    };
    let body = serde_json::to_string(&card).unwrap_or_else(|_| "{}".into());
    write_json_response(stream, "200 OK", cors_origin_header, &body).await
}

pub(super) async fn handle_agent_register(
    stream: &mut TcpStream,
    initial_body: &[u8],
    content_length: usize,
    cors_origin_header: &str,
    principal: Option<&GatewayPrincipal>,
) -> Result<(), Box<dyn std::error::Error>> {
    let Some(body_bytes) =
        read_request_body(stream, initial_body, content_length, cors_origin_header).await?
    else {
        return Ok(());
    };
    let spec: AgentRegistrationSpec = match serde_json::from_slice(&body_bytes) {
        Ok(s) => s,
        Err(err) => {
            return write_json_response(
                stream,
                "400 Bad Request",
                cors_origin_header,
                &serde_json::json!({ "ok": false, "error": format!("Invalid AgentRegistrationSpec: {err}") }).to_string(),
            )
            .await;
        }
    };
    if spec.harness_id.trim().is_empty() {
        return write_json_response(
            stream,
            "400 Bad Request",
            cors_origin_header,
            r#"{"ok":false,"error":"harness_id must not be empty"}"#,
        )
        .await;
    }
    let body = serde_json::json!({
        "ok": true,
        "harness_id": spec.harness_id,
        "ws_url": "/ws/agent",
        "principal_key_id": principal.map(|p| p.key_id.as_str()),
    })
    .to_string();
    write_json_response(stream, "200 OK", cors_origin_header, &body).await
}

pub(super) async fn handle_agent_websocket(
    mut stream: TcpStream,
    api: Arc<LocalApiDispatcher>,
    sec_ws_key: Option<&str>,
    cors_origin_header: &str,
    principal: Option<GatewayPrincipal>,
) -> Result<(), Box<dyn std::error::Error>> {
    let Some(ws_key) = sec_ws_key.filter(|k| !k.trim().is_empty()) else {
        return write_json_response(
            &mut stream,
            "400 Bad Request",
            cors_origin_header,
            r#"{"error":"Missing Sec-WebSocket-Key header"}"#,
        )
        .await;
    };

    let accept = ws_accept_key(ws_key);
    let handshake = format!(
        "HTTP/1.1 101 Switching Protocols\r\n\
Upgrade: websocket\r\n\
Connection: Upgrade\r\n\
Sec-WebSocket-Accept: {accept}\r\n\r\n"
    );
    stream.write_all(handshake.as_bytes()).await?;
    stream.flush().await?;

    let (mut reader, mut writer) = stream.into_split();
    let (out_tx, mut out_rx) = mpsc::unbounded_channel::<String>();

    // Read first registration / ACP `initialize` frame.
    let spec = match read_ws_frame(&mut reader).await? {
        Some((1, payload)) => {
            let text = String::from_utf8_lossy(&payload);
            parse_registration_from_ws(&text, principal.as_ref())
        }
        _ => return Ok(()),
    };

    let harness_id = spec.harness_id.clone();
    let adapter = Arc::new(InboundProtocolAgentAdapter::new(spec.clone(), out_tx));
    api.env
        .harnesses
        .register_dynamic_shared(&spec, adapter.clone());
    if let Some(ref wf) = api.kernel.workflow {
        wf.register_dynamic_harness(harness_id.clone(), adapter.clone());
    }
    let _ = api.event_bus().send(
        crate::api::contexts::DaemonBroadcastEvent::HarnessRegistryUpdated {
            harness_id: harness_id.clone(),
            connected: true,
        },
    );

    // Acknowledge registration / initialize
    let ack = serde_json::json!({
        "jsonrpc": "2.0",
        "method": "custos/registered",
        "params": { "harnessId": harness_id }
    })
    .to_string();
    let _ = write_ws_frame(&mut writer, 1, ack.as_bytes()).await;

    loop {
        tokio::select! {
            maybe_out = out_rx.recv() => {
                let Some(line) = maybe_out else { break; };
                if write_ws_frame(&mut writer, 1, line.as_bytes()).await.is_err() {
                    break;
                }
            }
            frame_res = read_ws_frame(&mut reader) => {
                match frame_res {
                    Ok(Some((8, _))) | Ok(None) | Err(_) => break,
                    Ok(Some((9, ping))) => {
                        let _ = write_ws_frame(&mut writer, 10, &ping).await;
                    }
                    Ok(Some((1, payload))) => {
                        let text = String::from_utf8_lossy(&payload);
                        let _ = adapter.handle_inbound_line(&text).await;
                    }
                    Ok(Some(_)) => {}
                }
            }
        }
    }

    api.env.harnesses.unregister_dynamic_shared(&harness_id);
    if let Some(ref wf) = api.kernel.workflow {
        wf.unregister_dynamic_harness(&harness_id);
    }
    let _ = api.event_bus().send(
        crate::api::contexts::DaemonBroadcastEvent::HarnessRegistryUpdated {
            harness_id,
            connected: false,
        },
    );
    Ok(())
}

fn parse_registration_from_ws(
    text: &str,
    principal: Option<&GatewayPrincipal>,
) -> AgentRegistrationSpec {
    if let Ok(val) = serde_json::from_str::<serde_json::Value>(text) {
        let params = val.get("params").unwrap_or(&val);
        if let Ok(spec) = serde_json::from_value::<AgentRegistrationSpec>(params.clone()) {
            if !spec.harness_id.trim().is_empty() {
                return spec;
            }
        }
        if let Some(name) = params
            .pointer("/clientInfo/name")
            .or_else(|| params.get("name"))
            .and_then(|v| v.as_str())
        {
            return AgentRegistrationSpec {
                harness_id: name.to_ascii_lowercase().replace(' ', "-"),
                display_name: name.to_string(),
                description: "Connected ACP WebSocket agent".into(),
                version: params
                    .pointer("/clientInfo/version")
                    .and_then(|v| v.as_str())
                    .unwrap_or("0.1.0")
                    .into(),
                capabilities: vec!["acp".into()],
                supports_steer: true,
                supports_cancel: true,
                supports_artifacts: true,
                supports_claims: true,
            };
        }
    }
    let fallback_id = principal
        .map(|p| p.name.to_ascii_lowercase().replace(' ', "-"))
        .unwrap_or_else(|| "external-acp-agent".into());
    AgentRegistrationSpec {
        harness_id: fallback_id.clone(),
        display_name: fallback_id,
        description: "Connected ACP WebSocket agent".into(),
        version: "0.1.0".into(),
        capabilities: vec!["acp".into()],
        supports_steer: true,
        supports_cancel: true,
        supports_artifacts: true,
        supports_claims: true,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use custos_integrations::harnesses::HarnessRegistry;

    #[test]
    fn dynamic_agent_registration_appears_in_registry_list() {
        let registry = HarnessRegistry::new();
        let (tx, _rx) = mpsc::unbounded_channel();
        let spec = AgentRegistrationSpec {
            harness_id: "custos-agent-cli".into(),
            display_name: "Custos Agent CLI".into(),
            description: "Standalone Custos Agent".into(),
            version: "0.1.0".into(),
            capabilities: vec!["acp".into()],
            supports_steer: true,
            supports_cancel: true,
            supports_artifacts: true,
            supports_claims: true,
        };
        let adapter = Arc::new(InboundProtocolAgentAdapter::new(spec.clone(), tx));
        registry.register_dynamic_shared(&spec, adapter);
        let listed = registry.list();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].id, "custos-agent-cli");
        assert!(listed[0].is_available);
        assert!(registry.unregister_dynamic_shared("custos-agent-cli"));
        assert!(registry.list().is_empty());
    }
}
