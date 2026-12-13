//! Typed ACP (Agent Client Protocol) + `custos/*` Extension Wire DTOs.
//!
//! Bridges standard `agent-client-protocol` JSON-RPC 2.0 frames (`session/new`,
//! `session/prompt`, `session/update`, `session/request_permission`, `session/cancel`)
//! with Custos SADE extensions (`custos/context_pack`, `custos/publish_artifact`,
//! `custos/submit_claim`, `custos/steer`).

pub use agent_client_protocol::{
    JsonRpcMessage, JsonRpcNotification, JsonRpcRequest, JsonRpcResponse,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CustosContextPackParams {
    pub task_id: String,
    pub run_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub workspace_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub budget_tokens: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CustosPublishArtifactParams {
    pub run_id: String,
    pub kind: String,
    pub title: String,
    pub payload: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CustosSubmitClaimParams {
    pub run_id: String,
    pub claim_kind: String,
    pub summary: String,
    #[serde(default)]
    pub passed: bool,
    #[serde(default)]
    pub evidence: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CustosSteerParams {
    pub run_id: String,
    pub guidance: String,
}

/// Typed representation of an inbound JSON-RPC 2.0 frame from an ACP/Custos agent.
#[derive(Debug, Clone)]
pub enum AcpInboundFrame {
    RequestPermission {
        id: Value,
        title: String,
        kind: String,
        options: Value,
    },
    SessionUpdate {
        session_id: String,
        update: Value,
    },
    PublishArtifact(CustosPublishArtifactParams),
    SubmitClaim(CustosSubmitClaimParams),
    RpcResult {
        id: Value,
        result: Value,
    },
    RpcError {
        id: Value,
        message: String,
    },
    Other(Value),
}

/// Parses a raw JSON-RPC 2.0 value into a typed [`AcpInboundFrame`].
pub fn parse_acp_value(value: &Value) -> AcpInboundFrame {
    if let Some(method) = value.get("method").and_then(Value::as_str) {
        let params = value.get("params").unwrap_or(value);
        match method {
            "session/request_permission" => {
                let id = value.get("id").cloned().unwrap_or(Value::Null);
                let title = params
                    .pointer("/toolCall/title")
                    .or_else(|| params.get("title"))
                    .and_then(Value::as_str)
                    .unwrap_or("Agent Permission Request")
                    .to_string();
                let kind = params
                    .pointer("/toolCall/kind")
                    .and_then(Value::as_str)
                    .unwrap_or("External ACP agent requested authorization.")
                    .to_string();
                let options = params.get("options").cloned().unwrap_or(Value::Null);
                return AcpInboundFrame::RequestPermission {
                    id,
                    title,
                    kind,
                    options,
                };
            }
            "session/update" => {
                let session_id = params
                    .get("sessionId")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string();
                let update = params.get("update").unwrap_or(params).clone();
                return AcpInboundFrame::SessionUpdate { session_id, update };
            }
            "custos/publish_artifact" => {
                if let Ok(parsed) =
                    serde_json::from_value::<CustosPublishArtifactParams>(params.clone())
                {
                    return AcpInboundFrame::PublishArtifact(parsed);
                }
            }
            "custos/submit_claim" => {
                if let Ok(parsed) =
                    serde_json::from_value::<CustosSubmitClaimParams>(params.clone())
                {
                    return AcpInboundFrame::SubmitClaim(parsed);
                }
            }
            _ => {}
        }
    }

    if let (Some(id), Some(result)) = (value.get("id"), value.get("result")) {
        return AcpInboundFrame::RpcResult {
            id: id.clone(),
            result: result.clone(),
        };
    }
    if let (Some(id), Some(err)) = (value.get("id"), value.get("error")) {
        let message = err
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("ACP JSON-RPC error")
            .to_string();
        return AcpInboundFrame::RpcError {
            id: id.clone(),
            message,
        };
    }

    AcpInboundFrame::Other(value.clone())
}

pub fn format_acp_session_prompt_frame(
    rpc_id: &str,
    session_id: &str,
    prompt: &str,
    cwd: &str,
) -> String {
    serde_json::json!({
        "jsonrpc": "2.0",
        "id": rpc_id,
        "method": "session/prompt",
        "params": {
            "sessionId": session_id,
            "cwd": cwd,
            "prompt": [{ "type": "text", "text": prompt }],
        }
    })
    .to_string()
}

pub fn format_acp_cancel_frame(session_id: &str) -> String {
    serde_json::json!({
        "jsonrpc": "2.0",
        "method": "session/cancel",
        "params": { "sessionId": session_id }
    })
    .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_request_permission_and_custos_claim() {
        let perm = serde_json::json!({
            "jsonrpc": "2.0",
            "id": 9,
            "method": "session/request_permission",
            "params": {
                "toolCall": { "title": "Write file", "kind": "edit" },
                "options": [{ "optionId": "allow_once", "kind": "allow_once" }]
            }
        });
        assert!(matches!(
            parse_acp_value(&perm),
            AcpInboundFrame::RequestPermission { title, .. } if title == "Write file"
        ));

        let claim = serde_json::json!({
            "jsonrpc": "2.0",
            "method": "custos/submit_claim",
            "params": {
                "runId": "run_1",
                "claimKind": "cargo_test",
                "summary": "all passed",
                "passed": true
            }
        });
        assert!(matches!(
            parse_acp_value(&claim),
            AcpInboundFrame::SubmitClaim(c) if c.run_id == "run_1" && c.passed
        ));
    }
}
