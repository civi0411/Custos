//! NightlyTidyUp (tool-free Sleep-Time Compute):
//! 1. Prunes stale `handled` persona triage items older than `retention_days`.
//! 2. Consolidates duplicate active memory facts deterministically (zero API cost by default)
//!    via `ConsolidationValidator` + atomic CAS `MemoryRepository::apply_consolidation`.

use chrono::{Duration, Utc};
use custos_contracts::context::memory::{ConsolidationPolicy, MemoryConsolidationDraft};
#[cfg(test)]
use custos_contracts::oi::PersonaItemBucket;
#[cfg(test)]
use custos_contracts::PersonaTriagePort;
use custos_engine::context::memory::consolidation::ConsolidationValidator;
use custos_storage::SqliteTaskStore;
use std::collections::HashMap;

#[derive(Debug, Clone, Default)]
pub struct TidyUpReport {
    pub pruned_handled_items: usize,
    pub archived_duplicate_facts: usize,
}

pub struct NightlyTidyUpService;

impl NightlyTidyUpService {
    /// Counts handled items older than `retention_days` eligible for archival.
    #[cfg(test)]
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

    /// Runs deterministic sleep-time maintenance: prunes stale handled items and deduplicates
    /// active memory facts within `ConsolidationPolicy` bounds (zero LLM token cost).
    pub async fn run_nightly_tidy(
        store: &SqliteTaskStore,
        retention_days: i64,
        policy: &ConsolidationPolicy,
    ) -> Result<TidyUpReport, String> {
        let store_cloned = store.clone();
        let policy_cloned = *policy;
        tokio::task::spawn_blocking(move || {
            Self::run_nightly_tidy_sync(&store_cloned, retention_days, &policy_cloned)
        })
        .await
        .map_err(|e| format!("NightlyTidyUp worker join failed: {e}"))?
    }

    fn run_nightly_tidy_sync(
        store: &SqliteTaskStore,
        retention_days: i64,
        policy: &ConsolidationPolicy,
    ) -> Result<TidyUpReport, String> {
        let cutoff = (Utc::now() - Duration::days(retention_days.max(1))).to_rfc3339();
        let pruned_handled_items = store
            .personas()
            .prune_handled_items_before_sync(&cutoff)
            .map_err(|e| e.to_string())?;

        let total_active_count = store
            .memory()
            .count_active_facts()
            .map_err(|e| e.to_string())?;
        let facts = store
            .memory()
            .list_active_facts(total_active_count.max(200), Some("*"))
            .map_err(|e| e.to_string())?;
        let active_count = total_active_count;
        if active_count < 2 {
            return Ok(TidyUpReport {
                pruned_handled_items,
                archived_duplicate_facts: 0,
            });
        }

        // Keep newest fact per normalized (persona_scope, subject, predicate), archive older duplicates.
        let mut seen: HashMap<(String, String, String), String> = HashMap::new();
        let mut archive_ids = Vec::new();
        let max_archive = ((active_count as f32) * policy.max_archive_ratio).floor() as usize;
        for fact in &facts {
            let key = (
                fact.persona_scope.clone().unwrap_or_default(),
                fact.subject.trim().to_ascii_lowercase(),
                fact.predicate.trim().to_ascii_lowercase(),
            );
            if let std::collections::hash_map::Entry::Vacant(entry) = seen.entry(key) {
                entry.insert(fact.id.clone());
            } else if archive_ids.len() < max_archive {
                archive_ids.push(fact.id.clone());
            }
        }

        if archive_ids.is_empty() {
            return Ok(TidyUpReport {
                pruned_handled_items,
                archived_duplicate_facts: 0,
            });
        }

        let draft = MemoryConsolidationDraft {
            new_facts: Vec::new(),
            archive_fact_ids: archive_ids,
        };
        ConsolidationValidator::validate(&draft, active_count, policy)
            .map_err(|e| e.to_string())?;
        let report = store
            .memory()
            .apply_consolidation("tidy_up:nightly", active_count, &draft, policy)
            .map_err(|e| e.to_string())?;

        Ok(TidyUpReport {
            pruned_handled_items,
            archived_duplicate_facts: report.archived_facts,
        })
    }
}
