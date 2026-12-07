//! LookAround scheduler integration: wires `custos_engine::oi::LookAroundDedupFilter`
//! and `build_up_next_item` to push read-only findings into `Up Next`.

use crate::api::contexts::DaemonBroadcastEvent;
use custos_contracts::oi::{AgentPersonaProfile, PersonaItemBucket};
use custos_contracts::PersonaTriagePort;
use custos_engine::orchestration::oi::{
    build_up_next_item, LookAroundDedupFilter, LookAroundSuggestion,
};
use custos_storage::SqliteTaskStore;
use tokio::sync::broadcast;

pub struct PersonaLookAroundService;

impl PersonaLookAroundService {
    /// Filters suggestions against existing triage items (14d/30d dedup) and
    /// caps `Up Next` items to `profile.max_up_next_items`.
    pub async fn record_suggestions(
        store: &SqliteTaskStore,
        event_bus: &broadcast::Sender<DaemonBroadcastEvent>,
        profile: &AgentPersonaProfile,
        suggestions: Vec<LookAroundSuggestion>,
    ) -> Result<usize, String> {
        let existing = store
            .personas()
            .list_items(Some(&profile.id), None)
            .await
            .map_err(|e| e.to_string())?;
        let up_next_count = existing
            .iter()
            .filter(|i| i.bucket == PersonaItemBucket::UpNext)
            .count();
        let remaining_cap = usize::from(profile.max_up_next_items).saturating_sub(up_next_count);
        if remaining_cap == 0 {
            return Ok(0);
        }

        let mut dedup = LookAroundDedupFilter::default();
        for item in &existing {
            let Some(key) = item
                .payload_json
                .get("dedup_key")
                .and_then(|v| v.as_str())
                .filter(|k| !k.is_empty())
            else {
                continue;
            };
            let ts_str = item.resolved_at.as_deref().unwrap_or(&item.updated_at);
            if let Ok(dt) = chrono::DateTime::parse_from_rfc3339(ts_str) {
                let ts_ms = dt.timestamp_millis();
                match item.bucket {
                    PersonaItemBucket::NeedsYou
                    | PersonaItemBucket::Working
                    | PersonaItemBucket::UpNext => {
                        dedup.accepted_at_epoch_ms.insert(key.to_string(), ts_ms);
                    }
                    PersonaItemBucket::Handled => {
                        dedup.dismissed_at_epoch_ms.insert(key.to_string(), ts_ms);
                    }
                }
            }
        }
        let now_ms = chrono::Utc::now().timestamp_millis();
        let now_iso = chrono::Utc::now().to_rfc3339();
        let mut added = 0usize;
        for suggestion in suggestions.into_iter().take(remaining_cap) {
            if dedup.is_suppressed(&suggestion.dedup_key, now_ms) {
                continue;
            }
            let item = build_up_next_item(&profile.id, &suggestion, &now_iso);
            store
                .personas()
                .upsert_item(&item)
                .await
                .map_err(|e| e.to_string())?;
            let _ = event_bus.send(DaemonBroadcastEvent::PersonaItemUpdated {
                persona_id: profile.id.clone(),
                item_id: item.id,
                bucket: "up_next".into(),
            });
            added += 1;
        }
        Ok(added)
    }
}

