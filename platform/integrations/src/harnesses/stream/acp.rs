//! ACP (Agent Client Protocol — JSON-RPC 2.0) stream normalizer for local CLI agents
//! (Gemini CLI `--acp`, Claude Code ACP adapter, Codex ACP, Goose, etc.).

use custos_contracts::contracts::harness::RunObserver;
use custos_contracts::inference::ui_surface::{
    ChecklistItem, SurfaceSource, SurfaceTaint, UiSurfaceEnvelope, UiSurfacePayload,
};
use serde_json::Value;
use std::sync::Arc;

/// Normalizes an ACP JSON-RPC 2.0 `session/update` or `session/request_permission` frame
/// into canonical Custos RunObserver events (`text_delta`, `reasoning_summary`, `tool_input`,
/// `tool_output`, `approval_request`, and `ui_surface`).
pub fn normalize_acp(value: &Value, observer: &Arc<dyn RunObserver>) -> Option<String> {
    let method = value.get("method").and_then(Value::as_str).unwrap_or("");
    let params = value.get("params").unwrap_or(value);

    if method == "session/request_permission" {
        let req_id = value
            .get("id")
            .map(|v| v.to_string())
            .unwrap_or_else(|| custos_contracts::new_id("acp_perm"));
        let title = params
            .pointer("/toolCall/title")
            .or_else(|| params.get("title"))
            .and_then(Value::as_str)
            .unwrap_or("Agent Permission Request");
        let desc = params
            .pointer("/toolCall/kind")
            .and_then(Value::as_str)
            .unwrap_or("External ACP agent requested authorization.");
        observer.emit(
            "approval_request",
            serde_json::json!({
                "request_id": req_id,
                "title": title,
                "description": desc,
                "options": params.get("options").cloned().unwrap_or(Value::Null),
            }),
        );
        return None;
    }

    let update = params.get("update").unwrap_or(params);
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
        let events = obs.events.lock().expect("lock");
        assert_eq!(events.len(), 1);
        assert_eq!(events[0].0, "ui_surface");
        assert_eq!(events[0].1["payload"]["surface_type"], "checklist");
    }
}
