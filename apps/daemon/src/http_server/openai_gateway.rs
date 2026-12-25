//! Standards-compliant `/v1/*` Local/Hybrid AI Gateway & Browser-Origin-Rejected `POST /mcp`
//! JSON-RPC Server on `custos-daemon`.

use super::handler::{read_request_body, write_json_response};
use crate::api::{ApiRequest, LocalApiDispatcher};
use custos_contracts::GatewayPrincipal;
use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock};
use tokio::io::AsyncWriteExt;
use tokio::net::TcpStream;

static RUN_BUDGET_USAGE: OnceLock<Mutex<HashMap<String, u64>>> = OnceLock::new();

fn budget_map() -> &'static Mutex<HashMap<String, u64>> {
    RUN_BUDGET_USAGE.get_or_init(|| Mutex::new(HashMap::new()))
}

pub(super) fn check_and_enforce_budget(scope_key: &str, limit: Option<u64>) -> Result<(), u64> {
    let Some(max_tok) = limit else {
        return Ok(());
    };
    let used = budget_map()
        .lock()
        .ok()
        .and_then(|g| g.get(scope_key).copied())
        .unwrap_or(0);
    if used >= max_tok {
        Err(used)
    } else {
        Ok(())
    }
}

pub(super) fn record_budget_usage(scope_key: &str, tokens: u64) -> u64 {
    let Ok(mut guard) = budget_map().lock() else {
        return tokens;
    };
    let entry = guard.entry(scope_key.to_string()).or_insert(0);
    *entry = entry.saturating_add(tokens);
    *entry
}

/// Resolves a `sk-custos-...` bearer key into a scoped [`GatewayPrincipal`].
pub(super) fn resolve_gateway_principal(
    api: &Arc<LocalApiDispatcher>,
    provided_token: Option<&str>,
) -> Option<GatewayPrincipal> {
    let tok = provided_token
        .map(str::trim)
        .filter(|s| s.starts_with("sk-custos-"))?;
    let rec = api
        .kernel
        .sqlite_store
        .as_ref()
        .and_then(|s| s.gateway_keys().verify_key(tok).ok())
        .flatten()?;
    Some(GatewayPrincipal {
        key_id: rec.id,
        name: rec.name,
        allowed_workbenches: rec.allowed_workbenches,
        allowed_models: rec.allowed_models,
        owner_pid: rec.owner_pid,
        run_budget_tokens: rec.run_budget_tokens,
    })
}

pub(super) struct GatewayHttpContext<'a> {
    pub(super) method: &'a str,
    pub(super) route_path: &'a str,
    pub(super) cors_origin_header: &'a str,
    pub(super) principal: Option<&'a GatewayPrincipal>,
}

/// Dispatches `GET /v1/models` and `POST /v1/{chat/completions,messages,responses,embeddings,systemone}`.
pub(super) async fn handle_v1_gateway(
    stream: &mut TcpStream,
    api: &Arc<LocalApiDispatcher>,
    ctx: GatewayHttpContext<'_>,
    initial_body: &[u8],
    content_length: usize,
) -> Result<(), Box<dyn std::error::Error>> {
    let GatewayHttpContext {
        method,
        route_path,
        cors_origin_header,
        principal,
    } = ctx;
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

    let caller = principal.map_or_else(|| "owner".to_string(), |p| format!("agent:{}", p.key_id));
    if route_path == "/v1/systemone" {
        let resp = api
            .handle_request_with_caller_scope(
                ApiRequest::new("gw-systemone", "v1.system.decide", payload),
                &caller,
            )
            .await;
        return write_rpc_as_http(stream, cors_origin_header, resp).await;
    }

    // Unified model gateway envelope (`chat/completions`, `messages`, `responses`, `embeddings`)
    let model = payload
        .get("model")
        .and_then(|v| v.as_str())
        .unwrap_or("default");
    if let Some(p) = principal {
        if !p.allows_model(model) {
            return write_json_response(
                stream,
                "403 Forbidden",
                cors_origin_header,
                &serde_json::json!({ "error": { "message": format!("Model '{model}' is not permitted for key '{}'", p.key_id) } }).to_string(),
            )
            .await;
        }
        let budget_scope = payload
            .get("run_id")
            .and_then(|v| v.as_str())
            .unwrap_or(&p.key_id);
        let budget_limit = p
            .run_budget_tokens
            .or_else(|| payload.get("custos_budget_tokens").and_then(|v| v.as_u64()));
        if let Err(used) = check_and_enforce_budget(budget_scope, budget_limit) {
            if let (Some(run_id), Some(ref wf)) = (
                payload.get("run_id").and_then(|v| v.as_str()),
                &api.kernel.workflow,
            ) {
                let _ = wf
                    .request_cancel(run_id, "Gateway token budget exceeded")
                    .await;
            }
            return write_json_response(
                stream,
                "429 Too Many Requests",
                cors_origin_header,
                &serde_json::json!({
                    "error": {
                        "type": "budget_exceeded",
                        "message": format!("Token budget exhausted for '{budget_scope}' ({used} tokens used)")
                    }
                })
                .to_string(),
            )
            .await;
        }
    }
    let wants_stream = payload
        .get("stream")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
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
    let resp = api.handle_request_with_caller_scope(rpc, &caller).await;
    if let (Some(p), Some(ref res)) = (principal, &resp.result) {
        let budget_scope = payload
            .get("run_id")
            .and_then(|v| v.as_str())
            .unwrap_or(&p.key_id);
        let tok = extract_usage_tokens(res);
        if tok > 0 {
            record_budget_usage(budget_scope, tok);
        }
    }
    if wants_stream && resp.error.is_none() {
        return write_gateway_sse(stream, cors_origin_header, route_path, model, resp).await;
    }
    write_rpc_as_http(stream, cors_origin_header, resp).await
}

/// Handles `POST /mcp` (Streamable JSON-RPC MCP Server), rejecting any browser `Origin` header.
pub(super) async fn handle_inbound_mcp(
    stream: &mut TcpStream,
    api: &Arc<LocalApiDispatcher>,
    req_origin: Option<&str>,
    initial_body: &[u8],
    content_length: usize,
    principal: Option<&GatewayPrincipal>,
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
            if let Some(p) = principal {
                let scope = super::caller_scope::CallerScope::Agent(p.clone());
                let wb = args.get("workbench_id").and_then(|v| v.as_str());
                if !super::caller_scope::CallerScopePolicy::allows(scope.clone(), rpc_method)
                    || !super::caller_scope::CallerScopePolicy::allows_workbench(&scope, wb)
                {
                    let err_body = serde_json::json!({
                        "jsonrpc": "2.0",
                        "id": id,
                        "error": { "code": -32003, "message": format!("Forbidden: gateway principal '{}' cannot invoke '{rpc_method}'", p.key_id) }
                    })
                    .to_string();
                    return write_json_response(stream, "403 Forbidden", "", &err_body).await;
                }
            }
            let caller =
                principal.map_or_else(|| "owner".to_string(), |p| format!("agent:{}", p.key_id));
            let rpc_resp = api
                .handle_request_with_caller_scope(
                    ApiRequest::new("mcp-call", rpc_method, args),
                    &caller,
                )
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
    let session_id = custos_contracts::new_id("mcp");
    let resp = format!(
        "HTTP/1.1 200 OK\r\n\
Content-Type: application/json\r\n\
Mcp-Session-Id: {session_id}\r\n\
Content-Length: {}\r\n\
Connection: close\r\n\r\n{body}",
        body.len()
    );
    stream.write_all(resp.as_bytes()).await?;
    stream.flush().await?;
    Ok(())
}

fn inbound_mcp_tool_catalog() -> Vec<serde_json::Value> {
    vec![
        mcp_tool_with_schema(
            "custos_status",
            "Return live Custos governance & daemon health snapshot",
            serde_json::json!({ "type": "object", "properties": {} }),
        ),
        mcp_tool_with_schema(
            "workspaces_list",
            "List registered Projects, Git Worktrees, Research & Quant workspaces",
            serde_json::json!({ "type": "object", "properties": { "workbench_id": { "type": "string" } } }),
        ),
        mcp_tool_with_schema(
            "worktree_spawn_race",
            "Spawn 2-4 isolated CoW Git worktree candidates for parallel racing",
            serde_json::json!({
                "type": "object",
                "properties": {
                    "task_id": { "type": "string" },
                    "workspace_id": { "type": "string" },
                    "candidates": { "type": "integer", "minimum": 2, "maximum": 4 }
                },
                "required": ["task_id", "workspace_id"]
            }),
        ),
        mcp_tool_with_schema(
            "worktree_compare",
            "Compare candidate worktrees and test results",
            serde_json::json!({ "type": "object", "properties": { "task_id": { "type": "string" } }, "required": ["task_id"] }),
        ),
        mcp_tool_with_schema(
            "custos_plan_scout",
            "Read-only workspace scout & planning assistant (writer-free)",
            serde_json::json!({ "type": "object", "properties": { "workspace_id": { "type": "string" } } }),
        ),
        mcp_tool_with_schema(
            "research_search_hybrid",
            "Hybrid FTS5 + CVI1 semantic search over Research sources",
            serde_json::json!({ "type": "object", "properties": { "query": { "type": "string" }, "limit": { "type": "integer" } }, "required": ["query"] }),
        ),
        mcp_tool_with_schema(
            "outbox_list",
            "List pending governed Assistant Outbox actions",
            serde_json::json!({ "type": "object", "properties": {} }),
        ),
        mcp_tool_with_schema(
            "system_decide",
            "Calibrated SystemOne typed multi-question judgment (noul/choice/score)",
            serde_json::json!({ "type": "object", "properties": { "prompt": { "type": "string" } }, "required": ["prompt"] }),
        ),
        mcp_tool_with_schema(
            "skills_list",
            "List discovered SKILL.md AgentSkills",
            serde_json::json!({ "type": "object", "properties": {} }),
        ),
        mcp_tool_with_schema(
            "custos_blame_resolve",
            "Resolve causal origin (prompt/claim/actor) for a file line",
            serde_json::json!({ "type": "object", "properties": { "rel_path": { "type": "string" }, "line": { "type": "integer" } }, "required": ["rel_path"] }),
        ),
        mcp_tool_with_schema(
            "custos_list_failed_attempts",
            "List prior failed or abandoned experiment attempts (negative knowledge)",
            serde_json::json!({ "type": "object", "properties": { "experiment_id": { "type": "string" } } }),
        ),
    ]
}

fn mcp_tool_with_schema(
    name: &str,
    description: &str,
    input_schema: serde_json::Value,
) -> serde_json::Value {
    serde_json::json!({
        "name": name,
        "description": description,
        "inputSchema": input_schema,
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
        "custos_blame_resolve" => "v1.review.blame.resolve",
        "custos_list_failed_attempts" => "v1.experiment.failed.list",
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

fn extract_usage_tokens(res: &serde_json::Value) -> u64 {
    let usage = res.get("usage");
    if let Some(total) = usage
        .and_then(|u| u.get("total_tokens"))
        .and_then(|v| v.as_u64())
    {
        return total;
    }
    let input = usage
        .and_then(|u| u.get("input_tokens").or_else(|| u.get("prompt_tokens")))
        .and_then(|v| v.as_u64())
        .unwrap_or(0);
    let output = usage
        .and_then(|u| {
            u.get("output_tokens")
                .or_else(|| u.get("completion_tokens"))
        })
        .and_then(|v| v.as_u64())
        .unwrap_or(0);
    input.saturating_add(output)
}

async fn write_gateway_sse(
    stream: &mut TcpStream,
    cors_origin_header: &str,
    route_path: &str,
    model: &str,
    resp: crate::api::ApiResponse,
) -> Result<(), Box<dyn std::error::Error>> {
    let res = resp.result.unwrap_or_default();
    let text = res
        .pointer("/choices/0/message/content")
        .or_else(|| res.pointer("/content/0/text"))
        .or_else(|| res.get("output_text"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    let headers = format!(
        "HTTP/1.1 200 OK\r\n\
{cors_origin_header}Content-Type: text/event-stream\r\n\
Cache-Control: no-cache\r\n\
Connection: close\r\n\r\n"
    );
    stream.write_all(headers.as_bytes()).await?;

    if route_path == "/v1/messages" {
        let start = serde_json::json!({
            "type": "message_start",
            "message": { "id": format!("msg_{}", custos_contracts::new_id("sse")), "role": "assistant", "model": model }
        });
        let delta = serde_json::json!({
            "type": "content_block_delta",
            "index": 0,
            "delta": { "type": "text_delta", "text": text }
        });
        let stop = serde_json::json!({ "type": "message_stop" });
        let body = format!(
            "event: message_start\ndata: {start}\n\n\
event: content_block_delta\ndata: {delta}\n\n\
event: message_stop\ndata: {stop}\n\n"
        );
        stream.write_all(body.as_bytes()).await?;
    } else if route_path == "/v1/responses" {
        let delta = serde_json::json!({ "type": "response.output_text.delta", "delta": text });
        let done = serde_json::json!({ "type": "response.completed", "response": res });
        let body = format!("data: {delta}\n\ndata: {done}\n\n");
        stream.write_all(body.as_bytes()).await?;
    } else {
        let chunk = serde_json::json!({
            "id": format!("chatcmpl_{}", custos_contracts::new_id("sse")),
            "object": "chat.completion.chunk",
            "model": model,
            "choices": [{ "index": 0, "delta": { "role": "assistant", "content": text }, "finish_reason": "stop" }]
        });
        let body = format!("data: {chunk}\n\ndata: [DONE]\n\n");
        stream.write_all(body.as_bytes()).await?;
    }
    stream.flush().await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gateway_budget_tracker_trips_at_limit() {
        let scope = format!("test-budget-{}", custos_contracts::new_id("run"));
        assert!(check_and_enforce_budget(&scope, Some(100)).is_ok());
        assert_eq!(record_budget_usage(&scope, 60), 60);
        assert!(check_and_enforce_budget(&scope, Some(100)).is_ok());
        assert_eq!(record_budget_usage(&scope, 50), 110);
        assert_eq!(check_and_enforce_budget(&scope, Some(100)), Err(110));
    }

    #[test]
    fn mcp_tool_catalog_has_non_empty_parameter_schemas() {
        let tools = inbound_mcp_tool_catalog();
        assert_eq!(tools.len(), 11);
        assert!(tools.iter().all(|t| t["name"] != "datasets_curate"));
        let race = tools
            .iter()
            .find(|t| t["name"] == "worktree_spawn_race")
            .unwrap();
        assert!(race["inputSchema"]["properties"]["task_id"].is_object());
    }
}
