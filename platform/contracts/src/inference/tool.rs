use crate::identity::DomainError;
use async_trait::async_trait;
use serde::{Deserialize, Serialize};

pub use crate::inference::events::ToolCall;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToolResult {
    pub call_id: String,
    pub output: String,
    pub is_error: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToolDefinition {
    pub name: String,
    pub description: String,
    pub parameters: serde_json::Value,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub output_schema: Option<serde_json::Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ui_resource_uri: Option<String>,
}

#[async_trait]
pub trait ToolPort: Send + Sync {
    fn definition(&self) -> ToolDefinition;
    async fn execute(&self, call: ToolCall) -> Result<ToolResult, DomainError>;
}
