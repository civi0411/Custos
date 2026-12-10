//! Zero-I/O Hexagonal Port for Coding Workbench workspace symbol intelligence & context.

use async_trait::async_trait;
use custos_contracts::DomainError;

#[derive(Debug, Clone, Default)]
pub struct CodingContextSummary {
    pub workspace_name: Option<String>,
    pub indexed_blobs: usize,
    pub top_symbols: Vec<String>,
}

#[async_trait]
pub trait CodingInsightPort: Send + Sync {
    async fn summarize_workspace(
        &self,
        workspace_id: Option<&str>,
        task_id: &str,
    ) -> Result<CodingContextSummary, DomainError>;

    async fn rank_symbols(
        &self,
        workspace_id: Option<&str>,
        focus_query: &str,
        top_k: usize,
    ) -> Result<serde_json::Value, DomainError>;
}
