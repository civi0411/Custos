//! ACP (Agent Client Protocol — JSON-RPC 2.0) stream normalizer for local CLI agents
//! (Gemini CLI `--acp`, Claude Code ACP adapter, Codex ACP, Goose, etc.).

use custos_contracts::contracts::harness::RunObserver;
use custos_contracts::inference::ui_surface::{
    ChecklistItem, SurfaceSource, SurfaceTaint, UiSurfaceEnvelope, UiSurfacePayload,
};
use serde_json::Value;
use std::sync::Arc;

use custos_protocol::acp_custos::{parse_acp_value, AcpInboundFrame};

/// Normalizes an ACP JSON-RPC 2.0 `session/update`, `session/request_permission`,
/// or `custos/*` extension frame into canonical Custos RunObserver events.
pub fn normalize_acp(value: &Value, observer: &Arc<dyn RunObserver>) -> Option<String> {
    match parse_acp_value(value) {
        AcpInboundFrame::RequestPermission {
            id,
            title,
            kind,
            options,
        } => {
            let req_id = match &id {
                Value::String(s) => s.clone(),
                Value::Null => custos_contracts::new_id("acp_perm"),
                v => v.to_string(),
            };
            observer.emit(
                "approval_request",
                serde_json::json!({
                    "request_id": req_id,
                    "rpc_id": id,
                    "title": title,
                    "description": kind,
                    "options": options,
                }),
            );
            None
        }
        AcpInboundFrame::PublishArtifact(artifact) => {
            if let Ok(val) = serde_json::to_value(&artifact) {
                observer.emit("artifact_emitted", val);
            }
            let content = artifact
                .payload
                .get("content")
                .and_then(Value::as_str)
                .map(str::to_string)
                .unwrap_or_else(|| {
                    serde_json::to_string_pretty(&artifact.payload).unwrap_or_default()
                });
            if !content.trim().is_empty() {
                let env = UiSurfaceEnvelope {
                    id: custos_contracts::new_id("surf"),
                    source: SurfaceSource::AcpAgent,
                    title: artifact.title.clone(),
                    workspace_id: None,
                    taint: SurfaceTaint::UntrustedData,
                    payload: UiSurfacePayload::Artifact {
                        artifact_id: artifact
                            .payload
                            .get("artifact_id")
                            .and_then(Value::as_str)
                            .map(str::to_string)
                            .unwrap_or_else(|| custos_contracts::new_id("art")),
                        title: artifact.title,
                        kind: artifact.kind.to_ascii_lowercase(),
                        content,
                        language: artifact
                            .payload
                            .get("language")
                            .and_then(Value::as_str)
                            .map(str::to_string),
                        updated_at: None,
                    },
                };
                if let Ok(val) = serde_json::to_value(&env) {
                    observer.emit("ui_surface", val);
                }
            }
            None
        }
        AcpInboundFrame::SubmitClaim(claim) => {
            if let Ok(val) = serde_json::to_value(&claim) {
                observer.emit("claim_submitted", val);
            }
            None
        }
        AcpInboundFrame::SessionUpdate { update, .. } => {
            normalize_session_update(&update, observer)
        }
        AcpInboundFrame::Other(val) => {
            let params = val.get("params").unwrap_or(&val);
            let update = params.get("update").unwrap_or(params);
            normalize_session_update(update, observer)
        }
        AcpInboundFrame::RpcResult { .. } | AcpInboundFrame::RpcError { .. } => None,
    }
}

fn normalize_session_update(update: &Value, observer: &Arc<dyn RunObserver>) -> Option<String> {
    let update_type = update
        .get("sessionUpdate")
        .or_else(|| update.get("type"))
        .and_then(Value::as_str)
        .unwrap_or("");

    match update_type {
        "agent_message_chunk" => update
            .pointer("/content/text")
            .or_else(|| update.get("text"))
            .and_then(Value::as_str)
            .map(str::to_string),
        "agent_thought_chunk" => {
            if let Some(thought) = update
                .pointer("/content/text")
                .or_else(|| update.get("text"))
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
            {
                observer.emit("reasoning_summary", serde_json::json!({ "text": thought }));
            }
            None
        }
        "tool_call" => {
            let name = update
                .get("title")
                .or_else(|| update.get("kind"))
                .and_then(Value::as_str)
                .unwrap_or("tool");
            let call_id = update
                .get("toolCallId")
                .and_then(Value::as_str)
                .unwrap_or("");
            observer.emit(
                "tool_input",
                serde_json::json!({
                    "name": name,
                    "call_id": call_id,
                    "kind": update.get("kind").cloned().unwrap_or(Value::Null),
                    "input": update.get("rawInput").cloned().unwrap_or_else(|| serde_json::json!({})),
                }),
            );
            None
        }
        "tool_call_update" => {
            let status = update.get("status").and_then(Value::as_str).unwrap_or("");
            if matches!(status, "completed" | "failed") {
                let call_id = update
                    .get("toolCallId")
                    .and_then(Value::as_str)
                    .unwrap_or("");
                observer.emit(
                    "tool_output",
                    serde_json::json!({
                        "name": update.get("title").or_else(|| update.get("kind")).and_then(Value::as_str).unwrap_or("tool"),
                        "call_id": call_id,
                        "status": status,
                        "output": update.get("rawOutput").or_else(|| update.get("content")).cloned().unwrap_or(Value::Null),
                    }),
                );
            }
            None
        }
        "plan" => {
            if let Some(entries) = update.get("entries").and_then(Value::as_array) {
                let items: Vec<ChecklistItem> = entries
                    .iter()
                    .enumerate()
                    .map(|(idx, e)| ChecklistItem {
                        id: format!("plan_{idx}"),
                        label: e
                            .get("content")
                            .and_then(Value::as_str)
                            .unwrap_or("Step")
                            .to_string(),
                        checked: e.get("status").and_then(Value::as_str) == Some("completed"),
                        detail: e
                            .get("priority")
                            .and_then(Value::as_str)
                            .map(|p| format!("priority: {p}")),
                    })
                    .collect();
                if !items.is_empty() {
                    let env = UiSurfaceEnvelope {
                        id: "acp_plan".to_string(),
                        source: SurfaceSource::AcpAgent,
                        title: "Agent Plan".to_string(),
                        workspace_id: None,
                        taint: SurfaceTaint::UntrustedData,
                        payload: UiSurfacePayload::Checklist {
                            title: "Agent Plan".to_string(),
                            items,
                            action_label: None,
                        },
                    };
                    if let Ok(val) = serde_json::to_value(&env) {
                        observer.emit("ui_surface", val);
                    }
                }
            }
            None
        }
        _ => None,
    }
}

/// Builds a canonical ACP JSON-RPC 2.0 reply selecting `option_id` for a
/// `session/request_permission` request identified by `request_id`.
pub fn format_acp_permission_reply(request_id: &Value, option_id: &str) -> String {
    serde_json::json!({
        "jsonrpc": "2.0",
        "id": request_id,
        "result": {
            "outcome": {
                "outcome": "selected",
                "optionId": option_id,
            }
        }
    })
    .to_string()
}

/// Builds a newline-delimited ACP JSON-RPC 2.0 `session/steer` frame for live mid-run guidance.
pub fn format_acp_steer_frame(run_id: &str, guidance: &str) -> String {
    let mut frame = serde_json::json!({
        "jsonrpc": "2.0",
        "method": "session/steer",
        "params": {
            "runId": run_id,
            "guidance": guidance,
        }
    })
    .to_string();
    frame.push('\n');
    frame
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(Default)]
    struct TestObs {
        events: std::sync::Mutex<Vec<(String, Value)>>,
    }
    impl RunObserver for TestObs {
        fn emit(&self, kind: &str, payload: Value) {
            self.events
                .lock()
                .expect("lock")
                .push((kind.to_string(), payload));
        }
        fn is_cancelled(&self) -> bool {
            false
        }
    }

    #[test]
    fn normalizes_acp_plan_and_permission_frames() {
        let obs = Arc::new(TestObs::default());
        let dyn_obs: Arc<dyn RunObserver> = obs.clone();
        let plan = serde_json::json!({
            "jsonrpc": "2.0",
            "method": "session/update",
            "params": {
                "update": {
                    "sessionUpdate": "plan",
                    "entries": [{"content": "Inspect code", "status": "completed"}]
                }
            }
        });
        assert_eq!(normalize_acp(&plan, &dyn_obs), None);

        let perm = serde_json::json!({
            "jsonrpc": "2.0",
            "id": 42,
            "method": "session/request_permission",
            "params": {
                "toolCall": {"title": "Run shell", "kind": "execute"},
                "options": [{"optionId": "allow_once", "name": "Allow once"}]
            }
        });
        assert_eq!(normalize_acp(&perm, &dyn_obs), None);

        let events = obs.events.lock().expect("lock");
        assert_eq!(events.len(), 2);
        assert_eq!(events[0].0, "ui_surface");
        assert_eq!(events[0].1["payload"]["surface_type"], "checklist");
        assert_eq!(events[1].0, "approval_request");
        assert_eq!(events[1].1["request_id"], "42");
        assert_eq!(events[1].1["rpc_id"], 42);

        let reply = format_acp_permission_reply(&events[1].1["rpc_id"], "allow_once");
        let parsed: Value = serde_json::from_str(&reply).expect("valid json-rpc reply");
        assert_eq!(parsed["jsonrpc"], "2.0");
        assert_eq!(parsed["id"], 42);
        assert_eq!(parsed["result"]["outcome"]["outcome"], "selected");
        assert_eq!(parsed["result"]["outcome"]["optionId"], "allow_once");
    }
}
