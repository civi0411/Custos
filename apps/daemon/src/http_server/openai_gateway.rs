//! Standards-compliant `/v1/*` Local/Hybrid AI Gateway & Browser-Origin-Rejected `POST /mcp`
//! JSON-RPC Server on `custos-daemon`.

use super::handler::{read_request_body, write_json_response};
use crate::api::{ApiRequest, LocalApiDispatcher};
use std::sync::Arc;
use tokio::net::TcpStream;

/// Validates a `sk-custos-...` bearer key against `gateway_api_keys` (or falls back to loopback).
pub(super) fn is_valid_gateway_key(
    api: &Arc<LocalApiDispatcher>,
    provided_token: Option<&str>,
) -> bool {
    let Some(tok) = provided_token
        .map(str::trim)
        .filter(|s| s.starts_with("sk-custos-"))
    else {
        return false;
    };
    api.kernel
        .sqlite_store
        .as_ref()
        .and_then(|s| s.gateway_keys().verify_key(tok).ok())
        .flatten()
        .is_some()
}

/// Dispatches `GET /v1/models` and `POST /v1/{chat/completions,messages,responses,embeddings,systemone}`.
pub(super) async fn handle_v1_gateway(
    stream: &mut TcpStream,
    api: &Arc<LocalApiDispatcher>,
    method: &str,
    route_path: &str,
    initial_body: &[u8],
    content_length: usize,
    cors_origin_header: &str,
) -> Result<(), Box<dyn std::error::Error>> {
    if method == "GET" && route_path == "/v1/models" {
        let resp = api
            .handle_request(ApiRequest::new(
                "gw-models",
                "v1.models.catalog",
                serde_json::json!({}),
            ))
            .await;
        let data: Vec<serde_json::Value> = resp
            .result
            .as_ref()
            .and_then(|r| r.get("models"))
            .and_then(|m| m.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|item| {
                        let id = item.get("id").and_then(|v| v.as_str())?;
                        Some(serde_json::json!({
                            "id": id,
                            "object": "model",
                            "owned_by": item.get("provider").and_then(|v| v.as_str()).unwrap_or("custos"),
                        }))
                    })
                    .collect()
            })
            .unwrap_or_default();
        let body = serde_json::json!({ "object": "list", "data": data }).to_string();
        return write_json_response(stream, "200 OK", cors_origin_header, &body).await;
    }

    let Some(body_bytes) =
        read_request_body(stream, initial_body, content_length, cors_origin_header).await?
    else {
        return Ok(());
    };
    let payload: serde_json::Value = match serde_json::from_slice(&body_bytes) {
        Ok(v) => v,
        Err(err) => {
            return write_json_response(
                stream,
                "400 Bad Request",
                cors_origin_header,
                &serde_json::json!({ "error": { "message": format!("Invalid JSON: {err}") } })
                    .to_string(),
            )
            .await;
        }
    };

    if route_path == "/v1/systemone" {
        let resp = api
            .handle_request(ApiRequest::new("gw-systemone", "v1.system.decide", payload))
            .await;
        return write_rpc_as_http(stream, cors_origin_header, resp).await;
    }

    // Unified model gateway envelope (`chat/completions`, `messages`, `responses`, `embeddings`)
    let model = payload
        .get("model")
        .and_then(|v| v.as_str())
        .unwrap_or("default");
    let prompt = extract_gateway_prompt(&payload);
    let rpc = ApiRequest::new(
        format!("gw-{}", custos_contracts::new_id("req")),
        "v1.gateway.complete",
        serde_json::json!({
            "wire": route_path,
            "model": model,
            "prompt": prompt,
            "raw": payload,
        }),
    );
    let resp = api.handle_request(rpc).await;
    write_rpc_as_http(stream, cors_origin_header, resp).await
}

/// Handles `POST /mcp` (Streamable JSON-RPC MCP Server), rejecting any browser `Origin` header.
pub(super) async fn handle_inbound_mcp(
    stream: &mut TcpStream,
    api: &Arc<LocalApiDispatcher>,
    req_origin: Option<&str>,
    initial_body: &[u8],
    content_length: usize,
) -> Result<(), Box<dyn std::error::Error>> {
    if req_origin.is_some() {
        return write_json_response(
            stream,
            "403 Forbidden",
            "",
            r#"{"jsonrpc":"2.0","error":{"code":-32001,"message":"Browser Origin headers are forbidden on /mcp"}}"#,
        )
        .await;
    }
    let Some(body_bytes) = read_request_body(stream, initial_body, content_length, "").await?
    else {
        return Ok(());
    };
    let req_val: serde_json::Value = match serde_json::from_slice(&body_bytes) {
        Ok(v) => v,
        Err(err) => {
            return write_json_response(
                stream,
                "400 Bad Request",
                "",
                &serde_json::json!({"jsonrpc":"2.0","error":{"code":-32700,"message":err.to_string()}}).to_string(),
            )
            .await;
        }
    };
    let id = req_val
        .get("id")
        .cloned()
        .unwrap_or(serde_json::Value::Null);
    let method = req_val.get("method").and_then(|v| v.as_str()).unwrap_or("");
    let result = match method {
        "initialize" => serde_json::json!({
            "protocolVersion": "2025-03-26",
            "serverInfo": { "name": "custos-daemon", "version": "0.1.0" },
            "capabilities": { "tools": {} }
        }),
        "tools/list" => serde_json::json!({ "tools": inbound_mcp_tool_catalog() }),
        "tools/call" => {
            let params = req_val.get("params").cloned().unwrap_or_default();
            let tool_name = params.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let args = params
                .get("arguments")
                .cloned()
                .unwrap_or_else(|| serde_json::json!({}));
            let rpc_method = map_mcp_tool_to_rpc(tool_name);
            let rpc_resp = api
                .handle_request(ApiRequest::new("mcp-call", rpc_method, args))
                .await;
            let text = serde_json::to_string_pretty(
                &rpc_resp
                    .result
                    .unwrap_or_else(|| serde_json::json!({ "error": rpc_resp.error })),
            )
            .unwrap_or_default();
            serde_json::json!({ "content": [{ "type": "text", "text": text }] })
        }
        _ => {
            let body = serde_json::json!({
                "jsonrpc": "2.0",
                "id": id,
                "error": { "code": -32601, "message": format!("Unsupported MCP method: {method}") }
            })
            .to_string();
            return write_json_response(stream, "200 OK", "", &body).await;
        }
    };
    let body = serde_json::json!({ "jsonrpc": "2.0", "id": id, "result": result }).to_string();
    write_json_response(stream, "200 OK", "", &body).await
}

fn inbound_mcp_tool_catalog() -> Vec<serde_json::Value> {
    vec![
        mcp_tool(
            "custos_status",
            "Return live Custos governance & daemon health snapshot",
        ),
        mcp_tool(
            "workspaces_list",
            "List registered Projects, Git Worktrees, Research & Quant workspaces",
        ),
        mcp_tool(
            "worktree_spawn_race",
            "Spawn 2-4 isolated CoW Git worktree candidates for parallel racing",
        ),
        mcp_tool(
            "worktree_compare",
            "Compare candidate worktrees and test results",
        ),
        mcp_tool(
            "custos_plan_scout",
            "Read-only workspace scout & planning assistant (writer-free)",
        ),
        mcp_tool(
            "research_search_hybrid",
            "Hybrid FTS5 + CVI1 semantic search over Research sources",
        ),
        mcp_tool(
            "outbox_list",
            "List pending governed Assistant Outbox actions",
        ),
        mcp_tool(
            "system_decide",
            "Calibrated SystemOne typed multi-question judgment (noul/choice/score)",
        ),
        mcp_tool("skills_list", "List discovered SKILL.md AgentSkills"),
        mcp_tool(
            "datasets_curate",
            "Export CompletionGate-verified runs or candidate races to ShareGPT/DPO JSONL",
        ),
    ]
}

fn mcp_tool(name: &str, description: &str) -> serde_json::Value {
    serde_json::json!({
        "name": name,
        "description": description,
        "inputSchema": { "type": "object", "properties": {} }
    })
}

fn map_mcp_tool_to_rpc(tool_name: &str) -> &'static str {
    match tool_name {
        "custos_status" => "v1.governance.snapshot",
        "workspaces_list" => "v1.workspaces.list",
        "worktree_spawn_race" => "v1.workspaces.candidates.spawn",
        "worktree_compare" => "v1.workspaces.candidates.compare",
        "custos_plan_scout" => "v1.workspaces.list",
        "research_search_hybrid" => "v1.research.index.search_hybrid",
        "outbox_list" => "v1.assistant.outbox.list",
        "system_decide" => "v1.system.decide",
        "skills_list" => "v1.skills.list",
        "datasets_curate" => "v1.datasets.curate_from_runs",
        _ => "v1.ping",
    }
}

fn extract_gateway_prompt(payload: &serde_json::Value) -> String {
    if let Some(msgs) = payload.get("messages").and_then(|v| v.as_array()) {
        return msgs
            .iter()
            .filter_map(|m| m.get("content").and_then(|c| c.as_str()))
            .collect::<Vec<_>>()
            .join("\n");
    }
    payload
        .get("input")
        .or_else(|| payload.get("prompt"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string()
}

async fn write_rpc_as_http(
    stream: &mut TcpStream,
    cors_origin_header: &str,
    resp: crate::api::ApiResponse,
) -> Result<(), Box<dyn std::error::Error>> {
    if let Some(err) = resp.error {
        let body = serde_json::json!({ "error": { "message": err } }).to_string();
        return write_json_response(stream, "400 Bad Request", cors_origin_header, &body).await;
    }
    let body = serde_json::to_string(&resp.result.unwrap_or_else(|| serde_json::json!({})))
        .unwrap_or_else(|_| "{}".into());
    write_json_response(stream, "200 OK", cors_origin_header, &body).await
}
