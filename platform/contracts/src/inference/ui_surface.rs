//! Zero-I/O Universal Chat Intelligence UI Surface & Structured Decoding Contracts.

use serde::{Deserialize, Serialize};

/// Provider-agnostic structured output constraint (maps to OpenAI `response_format`,
/// Responses `text.format`, Ollama `format`, Gemini `responseSchema`, and `llama.cpp` GBNF).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "mode", rename_all = "snake_case")]
pub enum StructuredOutputSpec {
    JsonObject,
    JsonSchema {
        name: String,
        schema: serde_json::Value,
        #[serde(default = "default_strict")]
        strict: bool,
    },
}

fn default_strict() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SurfaceSource {
    ToolDeterministic,
    ModelWidget,
    AcpAgent,
    McpApp,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SurfaceTaint {
    TrustedSystem,
    UntrustedData,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MetricTone {
    Positive,
    Negative,
    Neutral,
    Warning,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MetricItem {
    pub label: String,
    pub value: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub delta: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tone: Option<MetricTone>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ChecklistItem {
    pub id: String,
    pub label: String,
    #[serde(default)]
    pub checked: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ChartKind {
    Bar,
    Line,
    Area,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ChartSeries {
    pub name: String,
    pub values: Vec<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
}

/// Flat, local-model-safe declarative UI surface payload (max 2 nesting levels for 7B GBNF safety).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "surface_type", rename_all = "snake_case")]
pub enum UiSurfacePayload {
    DataTable {
        title: String,
        columns: Vec<String>,
        rows: Vec<Vec<serde_json::Value>>,
    },
    MetricGrid {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        title: Option<String>,
        items: Vec<MetricItem>,
    },
    Checklist {
        title: String,
        items: Vec<ChecklistItem>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        action_label: Option<String>,
    },
    Chart {
        title: String,
        chart_kind: ChartKind,
        labels: Vec<String>,
        series: Vec<ChartSeries>,
    },
    CodeDiff {
        path: String,
        unified_diff: String,
        #[serde(default)]
        additions: usize,
        #[serde(default)]
        deletions: usize,
    },
    JsonTree {
        title: String,
        data: serde_json::Value,
    },
    McpApp {
        server_id: String,
        resource_uri: String,
        title: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        tool_input: Option<serde_json::Value>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        tool_result: Option<serde_json::Value>,
    },
    ArtifactRef {
        artifact_id: String,
        mime: String,
        title: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        preview: Option<String>,
    },
    Artifact {
        artifact_id: String,
        title: String,
        kind: String,
        content: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        language: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        updated_at: Option<String>,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct UiSurfaceEnvelope {
    pub id: String,
    pub source: SurfaceSource,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub workspace_id: Option<String>,
    pub taint: SurfaceTaint,
    pub payload: UiSurfacePayload,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ui_surface_round_trips_with_flat_tag() {
        let env = UiSurfaceEnvelope {
            id: "surf_1".into(),
            source: SurfaceSource::ToolDeterministic,
            title: "Backtest KPIs".into(),
            workspace_id: Some("ws_1".into()),
            taint: SurfaceTaint::UntrustedData,
            payload: UiSurfacePayload::MetricGrid {
                title: Some("Summary".into()),
                items: vec![MetricItem {
                    label: "Sharpe".into(),
                    value: "1.82".into(),
                    delta: Some("+0.14".into()),
                    tone: Some(MetricTone::Positive),
                }],
            },
        };
        let val = serde_json::to_value(&env).expect("serialize");
        assert_eq!(val["payload"]["surface_type"], "metric_grid");
        let decoded: UiSurfaceEnvelope = serde_json::from_value(val).expect("deserialize");
        assert_eq!(decoded, env);
    }
}
