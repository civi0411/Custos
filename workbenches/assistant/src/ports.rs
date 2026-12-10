//! Zero-I/O Hexagonal Port for Assistant Workbench live context & automation scheduling.

use async_trait::async_trait;
use custos_contracts::DomainError;

#[derive(Debug, Clone, Default)]
pub struct AssistantContextSummary {
    pub drafts_count: usize,
    pub pending_outbox_count: usize,
    pub automations_count: usize,
    pub recent_note_titles: Vec<String>,
}

#[async_trait]
pub trait AssistantDomainPort: Send + Sync {
    async fn summarize_context(
        &self,
        _workspace_id: Option<&str>,
        _task_id: &str,
    ) -> Result<AssistantContextSummary, DomainError> {
        Ok(AssistantContextSummary::default())
    }

    async fn list_automation_jobs(&self) -> Result<serde_json::Value, DomainError>;

    async fn schedule_automation_job(
        &self,
        params: &serde_json::Value,
    ) -> Result<serde_json::Value, DomainError>;
}
