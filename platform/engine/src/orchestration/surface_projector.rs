//! Deterministic Tool-Output -> UiSurface Projector (Ring 2).
//!
//! Projects structured tool outputs into canonical `UiSurfaceEnvelope` values
//! BEFORE prompt truncation so even 3B-7B local models get rich interactive
//! chat UI without authoring HTML or JSX.

use custos_contracts::inference::ui_surface::{
    MetricItem, MetricTone, SurfaceSource, SurfaceTaint, UiSurfaceEnvelope, UiSurfacePayload,
};
use serde_json::Value;

pub struct SurfaceProjector;

impl SurfaceProjector {
    /// Deterministically project a tool call + structured result into a `UiSurfaceEnvelope`.
    pub fn project(
        tool_name: &str,
        tool_args: &Value,
        tool_output: &Value,
        workspace_id: Option<&str>,
    ) -> Option<UiSurfaceEnvelope> {
        let lower = tool_name.to_ascii_lowercase();

        // 1. Explicit `present_ui` model widget call (validated against flat UiSurfacePayload)
        if lower == "present_ui" {
            if let Ok(env) = serde_json::from_value::<UiSurfaceEnvelope>(tool_output.clone()) {
                return Some(env);
            }
            if let Ok(payload) = serde_json::from_value::<UiSurfacePayload>(tool_args.clone()) {
                let title = tool_args
                    .get("title")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Interactive Widget")
                    .to_string();
                return Some(UiSurfaceEnvelope {
                    id: custos_contracts::new_id("surf"),
                    source: SurfaceSource::ModelWidget,
                    title,
                    workspace_id: workspace_id.map(str::to_string),
                    taint: SurfaceTaint::UntrustedData,
                    payload,
                });
            }
            return None;
        }

        // 1b. Claude-style `publish_artifact` side-by-side deliverable (projected before prompt truncation)
        if lower == "publish_artifact" {
            let src = if tool_output
                .get("content")
                .and_then(|v| v.as_str())
                .is_some()
            {
                tool_output
            } else {
                tool_args
            };
            let content = src.get("content").and_then(|v| v.as_str()).unwrap_or("");
            if !content.trim().is_empty() {
                let title = src
                    .get("title")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or("Artifact")
                    .to_string();
                let artifact_id = src
                    .get("artifact_id")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or("artifact")
                    .to_string();
                let kind = src
                    .get("kind")
                    .and_then(|v| v.as_str())
                    .unwrap_or("markdown")
                    .to_ascii_lowercase();
                let language = src
                    .get("language")
                    .and_then(|v| v.as_str())
                    .map(str::to_string);
                let updated_at = src
                    .get("updated_at")
                    .and_then(|v| v.as_str())
                    .map(str::to_string);
                return Some(UiSurfaceEnvelope {
                    id: custos_contracts::new_id("surf"),
                    source: SurfaceSource::ModelWidget,
                    title: title.clone(),
                    workspace_id: workspace_id.map(str::to_string),
                    taint: SurfaceTaint::UntrustedData,
                    payload: UiSurfacePayload::Artifact {
                        artifact_id,
                        title,
                        kind,
                        content: content.to_string(),
                        language,
                        updated_at,
                    },
                });
            }
            return None;
        }

        // 2. MCP App micro-frontend (`_meta.ui.resourceUri` or `_meta["ui/resourceUri"]`)
        if let Some(uri) = extract_mcp_ui_uri(tool_output) {
            let server_id = tool_name
                .split_once("__")
                .map(|(prefix, _)| prefix.to_string())
                .unwrap_or_else(|| "mcp".to_string());
            let title = tool_output
                .pointer("/_meta/ui/title")
                .and_then(|v| v.as_str())
                .unwrap_or(tool_name)
                .to_string();
            return Some(UiSurfaceEnvelope {
                id: custos_contracts::new_id("surf"),
                source: SurfaceSource::McpApp,
                title: title.clone(),
                workspace_id: workspace_id.map(str::to_string),
                taint: SurfaceTaint::UntrustedData,
                payload: UiSurfacePayload::McpApp {
                    server_id,
                    resource_uri: uri,
                    title,
                    tool_input: Some(tool_args.clone()),
                    tool_result: Some(tool_output.clone()),
                },
            });
        }

        // 3. Code Diff projection (`edit_file`, `write_file`, `patch_preview`, `git_diff`)
        if matches!(
            lower.as_str(),
            "edit_file" | "write_file" | "patch_preview" | "git_diff"
        ) {
            let diff = tool_output
                .get("unified_diff")
                .or_else(|| tool_output.get("diff"))
                .or_else(|| tool_output.get("patch"))
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty());
            if let Some(unified_diff) = diff {
                let path = tool_output
                    .get("path")
                    .or_else(|| tool_args.get("path"))
                    .or_else(|| tool_args.get("file_path"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("workspace.diff")
                    .to_string();
                let (additions, deletions) = count_diff_lines(unified_diff);
                return Some(UiSurfaceEnvelope {
                    id: custos_contracts::new_id("surf"),
                    source: SurfaceSource::ToolDeterministic,
                    title: path.clone(),
                    workspace_id: workspace_id.map(str::to_string),
                    taint: SurfaceTaint::UntrustedData,
                    payload: UiSurfacePayload::CodeDiff {
                        path,
                        unified_diff: unified_diff.to_string(),
                        additions,
                        deletions,
                    },
                });
            }
        }

        // 4. Quant Backtest KPI Grid (`run_backtest`, `quant_backtest`)
        if lower.contains("backtest") {
            let mut items = Vec::new();
            for (key, label) in [
                ("sharpe", "Sharpe"),
                ("sharpe_ratio", "Sharpe"),
                ("cagr", "CAGR"),
                ("max_drawdown", "Max DD"),
                ("win_rate", "Win Rate"),
                ("total_return", "Total Return"),
            ] {
                if let Some(num) = tool_output.get(key).and_then(|v| v.as_f64()) {
                    let tone = if key == "max_drawdown" {
                        Some(MetricTone::Warning)
                    } else if num > 0.0 {
                        Some(MetricTone::Positive)
                    } else if num < 0.0 {
                        Some(MetricTone::Negative)
                    } else {
                        Some(MetricTone::Neutral)
                    };
                    items.push(MetricItem {
                        label: label.to_string(),
                        value: format!("{num:.2}"),
                        delta: None,
                        tone,
                    });
                }
            }
            if !items.is_empty() {
                let title = tool_output
                    .get("symbol")
                    .and_then(|v| v.as_str())
                    .map(|s| format!("Backtest · {s}"))
                    .unwrap_or_else(|| "Backtest Metrics".to_string());
                return Some(UiSurfaceEnvelope {
                    id: custos_contracts::new_id("surf"),
                    source: SurfaceSource::ToolDeterministic,
                    title: title.clone(),
                    workspace_id: workspace_id.map(str::to_string),
                    taint: SurfaceTaint::UntrustedData,
                    payload: UiSurfacePayload::MetricGrid {
                        title: Some(title),
                        items,
                    },
                });
            }
        }

        // 5. Tabular list projection (`list_notes`, `list_team_bots`)
        if lower == "list_notes" {
            if let Some(arr) = tool_output.get("notes").and_then(|v| v.as_array()) {
                if !arr.is_empty() {
                    let rows = arr
                        .iter()
                        .map(|n| {
                            vec![
                                n.get("title").cloned().unwrap_or(Value::Null),
                                n.get("tags").cloned().unwrap_or(Value::Null),
                                n.get("id").cloned().unwrap_or(Value::Null),
                            ]
                        })
                        .collect();
                    return Some(UiSurfaceEnvelope {
                        id: custos_contracts::new_id("surf"),
                        source: SurfaceSource::ToolDeterministic,
                        title: "Notes".into(),
                        workspace_id: workspace_id.map(str::to_string),
                        taint: SurfaceTaint::TrustedSystem,
                        payload: UiSurfacePayload::DataTable {
                            title: "Notes".into(),
                            columns: vec!["Title".into(), "Tags".into(), "ID".into()],
                            rows,
                        },
                    });
                }
            }
        }

        None
    }
}

fn extract_mcp_ui_uri(val: &Value) -> Option<String> {
    val.pointer("/_meta/ui/resourceUri")
        .or_else(|| val.pointer("/_meta/ui~1resourceUri"))
        .or_else(|| val.pointer("/meta/ui/resourceUri"))
        .and_then(|v| v.as_str())
        .filter(|s| s.starts_with("ui://"))
        .map(str::to_string)
}

fn count_diff_lines(diff: &str) -> (usize, usize) {
    let mut add = 0;
    let mut del = 0;
    for line in diff.lines() {
        if line.starts_with('+') && !line.starts_with("+++") {
            add += 1;
        } else if line.starts_with('-') && !line.starts_with("---") {
            del += 1;
        }
    }
    (add, del)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn projects_mcp_app_uri_and_code_diff_deterministically() {
        let mcp_out = serde_json::json!({
            "content": [{"type": "text", "text": "ok"}],
            "_meta": {"ui": {"resourceUri": "ui://quant/chart", "title": "Equity Curve"}}
        });
        let surf = SurfaceProjector::project("quant__plot", &serde_json::json!({}), &mcp_out, None)
            .expect("mcp app projected");
        assert!(matches!(
            surf.payload,
            UiSurfacePayload::McpApp { ref server_id, ref resource_uri, .. }
            if server_id == "quant" && resource_uri == "ui://quant/chart"
        ));

        let diff_out = serde_json::json!({
            "path": "src/main.rs",
            "unified_diff": "@@ -1 +1 @@\n-old\n+new\n+more"
        });
        let diff_surf =
            SurfaceProjector::project("edit_file", &serde_json::json!({}), &diff_out, Some("ws_1"))
                .expect("diff projected");
        assert!(matches!(
            diff_surf.payload,
            UiSurfacePayload::CodeDiff {
                additions: 2,
                deletions: 1,
                ..
            }
        ));

        let art_args = serde_json::json!({
            "artifact_id": "arch-flow",
            "title": "Architecture Flow",
            "kind": "mermaid",
            "content": "flowchart LR\n  A --> B"
        });
        let art_surf = SurfaceProjector::project(
            "publish_artifact",
            &art_args,
            &serde_json::json!({}),
            Some("ws_1"),
        )
        .expect("artifact projected from untruncated args");
        assert!(matches!(
            art_surf.payload,
            UiSurfacePayload::Artifact { ref artifact_id, ref kind, .. }
            if artifact_id == "arch-flow" && kind == "mermaid"
        ));
    }
}
