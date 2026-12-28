//! Pure-Rust stdio MCP server proxy (`custos mcp-serve`, `T1.12`).
//!
//! Speaks line-delimited JSON-RPC 2.0 over stdin/stdout and forwards governed tool calls
//! through `custos_sdk::LocalApiClient` — zero `custos-integrations` dependency (Trap 5 safe).

use custos_sdk::local_api::{ApiRequest, LocalApiClient};
use serde_json::{json, Value};
use std::io::{BufRead, Write};

fn mcp_tool_catalog() -> Value {
    json!([
        {
            "name": "custos_status",
            "description": "Read-only governance snapshot",
            "inputSchema": { "type": "object", "properties": {} }
        },
        {
            "name": "workspaces_list",
            "description": "List active Custos workspaces/worktrees",
            "inputSchema": { "type": "object", "properties": {} }
        },
        {
            "name": "custos_blame_resolve",
            "description": "Resolve causal origin (prompt/claim/actor) for a file line",
            "inputSchema": {
                "type": "object",
                "properties": { "rel_path": { "type": "string" }, "line": { "type": "integer" } },
                "required": ["rel_path"]
            }
        },
        {
            "name": "custos_list_failed_attempts",
            "description": "List prior failed or abandoned experiment attempts",
            "inputSchema": {
                "type": "object",
                "properties": { "experiment_id": { "type": "string" } }
            }
        },
        {
            "name": "research_search_hybrid",
            "description": "Hybrid FTS5 + semantic search over Research sources",
            "inputSchema": {
                "type": "object",
                "properties": { "query": { "type": "string" }, "limit": { "type": "integer" } },
                "required": ["query"]
            }
        },
        {
            "name": "outbox_list",
            "description": "List pending governed Assistant Outbox actions",
            "inputSchema": { "type": "object", "properties": {} }
        },
        {
            "name": "skills_list",
            "description": "List discovered SKILL.md AgentSkills",
            "inputSchema": { "type": "object", "properties": {} }
        }
    ])
}

fn map_tool_to_rpc(tool_name: &str) -> Option<&'static str> {
    match tool_name {
        "custos_status" => Some("v1.governance.snapshot"),
        "workspaces_list" => Some("v1.workspaces.list"),
        "custos_blame_resolve" => Some("v1.review.blame.resolve"),
        "custos_list_failed_attempts" => Some("v1.experiment.failed.list"),
        "research_search_hybrid" => Some("v1.research.index.search_hybrid"),
        "outbox_list" => Some("v1.assistant.outbox.list"),
        "skills_list" => Some("v1.skills.list"),
        _ => None,
    }
}

pub async fn handle_jsonrpc_line(client: &LocalApiClient, line: &str) -> Option<Value> {
    let req: Value = serde_json::from_str(line.trim()).ok()?;
    let id = req.get("id").cloned();
    let method = req.get("method").and_then(Value::as_str).unwrap_or("");
    let params = req.get("params").cloned().unwrap_or_else(|| json!({}));

    let result = match method {
        "initialize" => Ok(json!({
            "protocolVersion": "2024-11-05",
            "capabilities": { "tools": {} },
            "serverInfo": { "name": "custos-mcp-serve", "version": env!("CARGO_PKG_VERSION") }
        })),
        "notifications/initialized" => return None,
        "tools/list" => Ok(json!({ "tools": mcp_tool_catalog() })),
        "tools/call" => {
            let tool = params.get("name").and_then(Value::as_str).unwrap_or("");
            let args = params
                .get("arguments")
                .cloned()
                .unwrap_or_else(|| json!({}));
            match map_tool_to_rpc(tool) {
                Some(rpc_method) => {
                    let api_req = ApiRequest::new("mcp-stdio", rpc_method, args);
                    match client.send_request(api_req).await {
                        Ok(resp) if resp.error.is_none() => Ok(json!({
                            "content": [{ "type": "text", "text": serde_json::to_string_pretty(&resp.result.unwrap_or(Value::Null)).unwrap_or_default() }],
                            "isError": false
                        })),
                        Ok(resp) => Ok(json!({
                            "content": [{ "type": "text", "text": resp.error.unwrap_or_else(|| "daemon error".into()) }],
                            "isError": true
                        })),
                        Err(err) => Ok(json!({
                            "content": [{ "type": "text", "text": err }],
                            "isError": true
                        })),
                    }
                }
                None => Err((-32602, format!("Unknown or disallowed MCP tool: '{tool}'"))),
            }
        }
        other => Err((-32601, format!("Unsupported MCP method: '{other}'"))),
    };

    let resp_id = id.unwrap_or(Value::Null);
    match result {
        Ok(val) => Some(json!({ "jsonrpc": "2.0", "id": resp_id, "result": val })),
        Err((code, msg)) => Some(
            json!({ "jsonrpc": "2.0", "id": resp_id, "error": { "code": code, "message": msg } }),
        ),
    }
}

pub async fn run_mcp_stdio(client: &LocalApiClient) -> Result<(), String> {
    let stdin = std::io::stdin();
    let stdout = std::io::stdout();
    let mut out = stdout.lock();
    for line in stdin.lock().lines() {
        let line = line.map_err(|e| format!("stdin read error: {e}"))?;
        if line.trim().is_empty() {
            continue;
        }
        if let Some(resp) = handle_jsonrpc_line(client, &line).await {
            let encoded = serde_json::to_string(&resp).map_err(|e| e.to_string())?;
            writeln!(out, "{encoded}").map_err(|e| format!("stdout write error: {e}"))?;
            out.flush()
                .map_err(|e| format!("stdout flush error: {e}"))?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_only_allowlisted_readonly_mcp_tools() {
        assert_eq!(
            map_tool_to_rpc("custos_blame_resolve"),
            Some("v1.review.blame.resolve")
        );
        assert_eq!(
            map_tool_to_rpc("custos_list_failed_attempts"),
            Some("v1.experiment.failed.list")
        );
        assert_eq!(map_tool_to_rpc("datasets_curate"), None);
        assert_eq!(map_tool_to_rpc("quant_order_approve"), None);
    }
}
