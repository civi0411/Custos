//! Progressive MCP Tool Disclosure (`mcp_search_tools` + `mcp_call_tool`).
//!
//! When an MCP federation hub exposes `<= 12` tools, full schemas are injected directly so small
//! setups incur zero extra round-trips. When `> 12` MCP tools exist, full schemas are replaced by
//! 2 compact governed meta-tools (`mcp_search_tools` with a compact `server__tool` index summary,
//! and `mcp_call_tool` routed through the exact same `ExecutionPermit` + Outbox security gate).

use custos_contracts::DomainError;
use custos_integrations::tool::ToolDefinition;
use std::sync::OnceLock;

use super::DaemonGovernedToolExecutor;

pub(crate) const MCP_PROGRESSIVE_DISCLOSURE_THRESHOLD: usize = 12;
const MAX_SEARCH_RESULTS: usize = 8;
const MAX_INDEX_SUMMARY_NAMES: usize = 48;

static EMPTY_OBJECT: OnceLock<serde_json::Value> = OnceLock::new();

fn empty_json_object() -> &'static serde_json::Value {
    EMPTY_OBJECT.get_or_init(|| serde_json::json!({}))
}

/// Unwraps `mcp_call_tool` into `(namespaced_tool_name, arguments)` BEFORE authorization, permit
/// minting, and Outbox ledger recording so dangerous MCP tools can never bypass security gates.
pub(crate) fn unwrap_mcp_call_tool<'a>(
    name: &'a str,
    params: &'a serde_json::Value,
) -> Result<(&'a str, &'a serde_json::Value), DomainError> {
    if name != "mcp_call_tool" {
        return Ok((name, params));
    }
    let tool_name = params
        .get("tool_name")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.contains("__"))
        .ok_or_else(|| {
            DomainError::Validation(
                "mcp_call_tool requires a namespaced 'tool_name' in 'server__tool' format".into(),
            )
        })?;
    let args = params
        .get("arguments")
        .filter(|v| v.is_object())
        .unwrap_or_else(|| empty_json_object());
    Ok((tool_name, args))
}

/// Classifies whether a federated MCP tool (`server__tool`) performs state mutation.
pub(crate) fn is_mcp_mutation_tool(namespaced_name: &str) -> bool {
    if custos_integrations::mcp::security::is_dangerous_tool_pattern(namespaced_name) {
        return true;
    }
    let short = namespaced_name
        .split_once("__")
        .map(|(_, s)| s)
        .unwrap_or(namespaced_name)
        .to_ascii_lowercase();
    short.split(['_', '-']).any(|tok| {
        matches!(
            tok,
            "create"
                | "update"
                | "delete"
                | "remove"
                | "write"
                | "edit"
                | "patch"
                | "post"
                | "put"
                | "send"
                | "execute"
                | "run"
                | "exec"
                | "drop"
                | "insert"
                | "set"
                | "push"
                | "commit"
                | "merge"
                | "deploy"
                | "kill"
                | "terminate"
                | "modify"
                | "save"
                | "publish"
                | "approve"
                | "revoke"
                | "reset"
                | "restart"
                | "stop"
                | "start"
                | "add"
        )
    })
}

/// Compiles MCP tool declarations using progressive disclosure when `tools.len() > 12`.
pub(crate) fn compile_mcp_tool_declarations(tools: Vec<ToolDefinition>) -> Vec<serde_json::Value> {
    if tools.is_empty() {
        return Vec::new();
    }
    if tools.len() <= MCP_PROGRESSIVE_DISCLOSURE_THRESHOLD {
        return tools
            .into_iter()
            .map(|t| {
                serde_json::json!({
                    "type": "function",
                    "function": {
                        "name": t.name,
                        "description": t.description,
                        "parameters": t.parameters,
                    }
                })
            })
            .collect();
    }

    let total = tools.len();
    let preview_names: Vec<&str> = tools
        .iter()
        .take(MAX_INDEX_SUMMARY_NAMES)
        .map(|t| t.name.as_str())
        .collect();
    let overflow_suffix = if total > MAX_INDEX_SUMMARY_NAMES {
        format!(", ... (+{} more)", total - MAX_INDEX_SUMMARY_NAMES)
    } else {
        String::new()
    };
    let search_desc = format!(
        "Search {total} federated MCP tools by server prefix, tool name, or capability keyword and return full JSON schemas for the top {MAX_SEARCH_RESULTS} matches. Available index: {}{overflow_suffix}.",
        preview_names.join(", ")
    );

    vec![
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "mcp_search_tools",
                "description": search_desc,
                "parameters": {
                    "type": "object",
                    "properties": {
                        "query": {
                            "type": "string",
                            "description": "Keyword, server prefix, or tool name to search (pass empty string to inspect top tools)"
                        }
                    },
                    "required": ["query"]
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "mcp_call_tool",
                "description": "Invoke a federated MCP tool ('server__tool') discovered via mcp_search_tools through the governed ExecutionPermit and Outbox security gate.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "tool_name": {
                            "type": "string",
                            "description": "Exact namespaced MCP tool name ('server__tool') returned by mcp_search_tools"
                        },
                        "arguments": {
                            "type": "object",
                            "description": "JSON arguments matching the tool's parameter schema"
                        }
                    },
                    "required": ["tool_name", "arguments"]
                }
            }
        }),
    ]
}

pub(crate) fn search_federated_mcp_tools(
    tools: &[ToolDefinition],
    query: &str,
) -> serde_json::Value {
    let q_lower = query.trim().to_ascii_lowercase();
    let tokens: Vec<&str> = q_lower
        .split(|c: char| !c.is_alphanumeric())
        .filter(|s| !s.is_empty())
        .collect();

    let mut scored: Vec<(i32, &ToolDefinition)> = tools
        .iter()
        .filter_map(|tool| {
            if tokens.is_empty() {
                return Some((1, tool));
            }
            let name_lower = tool.name.to_ascii_lowercase();
            let (prefix, short) = name_lower.split_once("__").unwrap_or(("", &name_lower));
            let desc_lower = tool.description.to_ascii_lowercase();

            let mut score = 0i32;
            if name_lower == q_lower || short == q_lower {
                score += 120;
            } else if name_lower.contains(&q_lower) {
                score += 60;
            }
            for tok in &tokens {
                if prefix == *tok {
                    score += 35;
                } else if prefix.contains(tok) {
                    score += 20;
                }
                if short == *tok {
                    score += 40;
                } else if short.contains(tok) {
                    score += 25;
                }
                if desc_lower.contains(tok) {
                    score += 10;
                }
            }
            (score > 0).then_some((score, tool))
        })
        .collect();

    scored.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.name.cmp(&b.1.name)));

    let matches: Vec<serde_json::Value> = scored
        .into_iter()
        .take(MAX_SEARCH_RESULTS)
        .map(|(_, t)| {
            serde_json::json!({
                "name": t.name,
                "description": t.description,
                "parameters": t.parameters,
            })
        })
        .collect();

    serde_json::json!({
        "query": query,
        "total_federated_tools": tools.len(),
        "matches": matches,
    })
}

impl DaemonGovernedToolExecutor {
    pub(crate) async fn list_mcp_declarations_for_actor(
        &self,
        actor: &str,
    ) -> Vec<serde_json::Value> {
        let Some(ref hub) = self.mcp_hub else {
            return Vec::new();
        };
        let mut tools = match hub.list_federated_tools().await {
            Ok(list) => list,
            Err(err) => {
                tracing::warn!("Failed to list federated MCP tools: {err}");
                return Vec::new();
            }
        };
        if actor.starts_with("look_around:") {
            tools.retain(|t| !is_mcp_mutation_tool(&t.name));
        }
        compile_mcp_tool_declarations(tools)
    }

    pub(crate) async fn execute_mcp_search_tools(
        &self,
        actor: &str,
        params: &serde_json::Value,
    ) -> Result<serde_json::Value, DomainError> {
        let query = params.get("query").and_then(|v| v.as_str()).unwrap_or("");
        let Some(ref hub) = self.mcp_hub else {
            return Ok(serde_json::json!({
                "query": query,
                "total_federated_tools": 0,
                "matches": [],
            }));
        };
        let mut tools = hub
            .list_federated_tools()
            .await
            .map_err(|e| DomainError::Validation(format!("MCP tool discovery failed: {e}")))?;
        if actor.starts_with("look_around:") {
            tools.retain(|t| !is_mcp_mutation_tool(&t.name));
        }
        Ok(search_federated_mcp_tools(&tools, query))
    }
}
