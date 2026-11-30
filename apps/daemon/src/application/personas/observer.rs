//! RunCompletionObserver: closes the feedback loop after a persona run finishes.
//!
//! - Writes `PersonaItem(TaskResult)` into `handled` (on success) or `needs_you` (on failure).
//! - If the run originated from a `PersonaRoom`, posts the bot's 2-way reply into `persona_room_messages`
//!   (unless the output carries `CUSTOS_QUIET_MARKER`).
//! - Emits `DaemonBroadcastEvent` so Desktop/Mobile UI updates live.

use crate::api::contexts::DaemonBroadcastEvent;
use chrono::Utc;
use custos_contracts::oi::{
    PersonaItem, PersonaItemBucket, PersonaItemKind, PersonaRoomMessage, PersonaRoomSenderKind,
    CUSTOS_QUIET_MARKER,
};
use custos_contracts::{new_id, PersonaRoomPort, PersonaTriagePort};
use custos_storage::SqliteTaskStore;
use tokio::sync::broadcast;

#[derive(Debug, Clone)]
pub struct ObservedRunOutcome {
    pub persona_id: String,
    pub task_id: String,
    pub run_id: String,
    pub succeeded: bool,
    pub summary: String,
    pub room_id: Option<String>,
    pub root_request_id: Option<String>,
}

pub struct RunCompletionObserver;

impl RunCompletionObserver {
    pub async fn record_outcome(
        store: &SqliteTaskStore,
        event_bus: &broadcast::Sender<DaemonBroadcastEvent>,
        outcome: ObservedRunOutcome,
    ) -> Result<PersonaItem, String> {
        let now = Utc::now().to_rfc3339();
        let bucket = if outcome.succeeded {
            PersonaItemBucket::Handled
        } else {
            PersonaItemBucket::NeedsYou
        };
        let bucket_str = if outcome.succeeded {
            "handled"
        } else {
            "needs_you"
        };

        let item = PersonaItem {
            id: new_id("pitem"),
            persona_id: outcome.persona_id.clone(),
            bucket,
            kind: PersonaItemKind::TaskResult,
            title: if outcome.succeeded {
                format!("Completed task {}", outcome.task_id)
            } else {
                format!("Run failed for task {}", outcome.task_id)
            },
            summary: outcome.summary.clone(),
            ask_questions: Vec::new(),
            source_ref: None,
            task_id: Some(outcome.task_id.clone()),
            run_id: Some(outcome.run_id.clone()),
            priority: if outcome.succeeded { 10 } else { 90 },
            payload_json: serde_json::json!({
                "succeeded": outcome.succeeded,
                "room_id": outcome.room_id,
            }),
            created_at: now.clone(),
            updated_at: now.clone(),
            resolved_at: if outcome.succeeded { Some(now.clone()) } else { None },
        };

        store
            .personas()
            .upsert_item(&item)
            .await
            .map_err(|e| e.to_string())?;

        let _ = event_bus.send(DaemonBroadcastEvent::PersonaItemUpdated {
            persona_id: outcome.persona_id.clone(),
            item_id: item.id.clone(),
            bucket: bucket_str.into(),
        });

        // 2-way Group Room reply (suppress if bot returned CUSTOS_QUIET_MARKER)
        if let Some(room_id) = outcome.room_id {
            if !outcome.summary.contains(CUSTOS_QUIET_MARKER) {
                let msg = PersonaRoomMessage {
                    id: new_id("pmsg"),
                    room_id: room_id.clone(),
                    sender: outcome.persona_id.clone(),
                    sender_kind: PersonaRoomSenderKind::Persona,
                    target_persona_id: None,
                    root_request_id: outcome.root_request_id,
                    content: outcome.summary,
                    task_id: Some(outcome.task_id),
                    run_id: Some(outcome.run_id),
                    created_at: now,
                };
                store
                    .personas()
                    .append_room_message(&msg)
                    .await
                    .map_err(|e| e.to_string())?;
                let _ = event_bus.send(DaemonBroadcastEvent::PersonaRoomMessageAdded {
                    room_id,
                    message_id: msg.id,
                    persona_id: outcome.persona_id,
                });
            }
        }

        Ok(item)
    }
}

