//! Token-budget-aware `<10%` progressive MCP disclosure trigger & dual-field RRF (`k=60`) ranker.

use custos_integrations::tool::ToolDefinition;
use std::collections::HashMap;

pub const MCP_SCHEMA_CONTEXT_SHARE_PCT: usize = 10;
const RRF_K: f64 = 60.0;

/// Returns true when MCP tools should collapse behind `mcp_search_tools` (`> 12` tools OR
/// serialized schema tokens exceed `10%` of `context_window_tokens`).
pub fn should_defer_mcp_schemas(
    tools: &[ToolDefinition],
    context_window_tokens: Option<usize>,
) -> bool {
    if tools.len() > super::mcp_tool_search::MCP_PROGRESSIVE_DISCLOSURE_THRESHOLD {
        return true;
    }
    let Some(ctx) = context_window_tokens.filter(|c| *c > 0) else {
        return false;
    };
    let schema_bytes: usize = tools
        .iter()
        .map(|t| {
            t.name.len()
                + t.description.len()
                + serde_json::to_string(&t.parameters)
                    .map(|s| s.len())
                    .unwrap_or(0)
        })
        .sum();
    let est_tokens = schema_bytes.div_ceil(4);
    est_tokens.saturating_mul(100) > ctx.saturating_mul(MCP_SCHEMA_CONTEXT_SHARE_PCT)
}

/// Ranks tools via dual-field scoring (`name` with write-verb equivalence + `description/params`)
/// fused with Reciprocal Rank Fusion (`1 / (60 + rank + 1)`).
pub fn rank_mcp_tools_rrf<'a>(
    tools: &'a [ToolDefinition],
    query: &str,
    limit: usize,
) -> Vec<&'a ToolDefinition> {
    let q_lower = query.trim().to_ascii_lowercase();
    let tokens: Vec<String> = q_lower
        .split(|c: char| !c.is_alphanumeric())
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .collect();
    if tokens.is_empty() {
        return tools.iter().take(limit).collect();
    }

    let mut name_ranked: Vec<(usize, i32)> = Vec::new();
    let mut text_ranked: Vec<(usize, i32)> = Vec::new();

    for (idx, tool) in tools.iter().enumerate() {
        let name_lower = tool.name.to_ascii_lowercase();
        let (prefix, short) = name_lower.split_once("__").unwrap_or(("", &name_lower));
        let mut name_score = 0i32;
        if name_lower == q_lower || short == q_lower {
            name_score += 200;
        }
        for tok in &tokens {
            let expanded = expand_verb_synonyms(tok);
            for syn in expanded {
                if prefix == syn || short == syn {
                    name_score += 50;
                } else if name_lower.contains(syn) {
                    name_score += 25;
                }
            }
        }
        if name_score > 0 {
            name_ranked.push((idx, name_score));
        }

        let desc_lower = tool.description.to_ascii_lowercase();
        let params_lower = tool.parameters.to_string().to_ascii_lowercase();
        let mut text_score = 0i32;
        for tok in &tokens {
            if desc_lower.contains(tok.as_str()) {
                text_score += 10;
            }
            if params_lower.contains(tok.as_str()) {
                text_score += 3;
            }
        }
        if text_score > 0 {
            text_ranked.push((idx, text_score));
        }
    }

    name_ranked.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    text_ranked.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));

    let mut rrf_scores: HashMap<usize, f64> = HashMap::new();
    for (rank, (idx, _)) in name_ranked.iter().enumerate() {
        *rrf_scores.entry(*idx).or_insert(0.0) += 1.0 / (RRF_K + (rank as f64) + 1.0);
    }
    for (rank, (idx, _)) in text_ranked.iter().enumerate() {
        *rrf_scores.entry(*idx).or_insert(0.0) += 1.0 / (RRF_K + (rank as f64) + 1.0);
    }

    let mut fused: Vec<(usize, f64)> = rrf_scores.into_iter().collect();
    fused.sort_by(|a, b| {
        b.1.partial_cmp(&a.1)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| tools[a.0].name.cmp(&tools[b.0].name))
    });
    fused
        .into_iter()
        .take(limit)
        .map(|(idx, _)| &tools[idx])
        .collect()
}

fn expand_verb_synonyms(tok: &str) -> Vec<&str> {
    match tok {
        "create" | "add" | "new" | "insert" | "post" => {
            vec!["create", "add", "new", "insert", "post"]
        }
        "delete" | "remove" | "trash" | "drop" => vec!["delete", "remove", "trash", "drop"],
        "update" | "edit" | "modify" | "patch" => vec!["update", "edit", "modify", "patch"],
        other => vec![other],
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defers_when_small_tool_count_exceeds_10_pct_context() {
        let big_schema = serde_json::json!({ "type": "object", "description": "x".repeat(20_000) });
        let tools = vec![ToolDefinition {
            name: "notion__query".into(),
            description: "Query database".into(),
            parameters: big_schema,
            output_schema: None,
            ui_resource_uri: None,
        }];
        assert!(should_defer_mcp_schemas(&tools, Some(16_384)));
        assert!(!should_defer_mcp_schemas(&tools, Some(200_000)));
    }
}
