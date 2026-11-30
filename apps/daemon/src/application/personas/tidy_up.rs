//! NightlyTidyUp (tool-free): summarizes/prunes stale handled items without
//! giving any write/delete tools to an LLM.

use chrono::{Duration, Utc};
use custos_contracts::oi::PersonaItemBucket;
use custos_contracts::PersonaTriagePort;
use custos_storage::SqliteTaskStore;

pub struct NightlyTidyUpService;

impl NightlyTidyUpService {
    /// Counts handled items older than `retention_days` eligible for archival.
    pub async fn count_stale_handled(
        store: &SqliteTaskStore,
        retention_days: i64,
    ) -> Result<usize, String> {
        let cutoff = (Utc::now() - Duration::days(retention_days.max(1))).to_rfc3339();
        let items = store
            .personas()
            .list_items(None, Some(PersonaItemBucket::Handled))
            .await
            .map_err(|e| e.to_string())?;
        Ok(items.iter().filter(|i| i.updated_at < cutoff).count())
    }
}

