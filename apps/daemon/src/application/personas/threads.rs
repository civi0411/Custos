//! Multi-thread listing (`v1.personas.threads.list`) for Boss & Specialist Bots.
//!
//! Reuses `persona_rooms` (`dm:<persona_id>` as Home Chat and `thread:<persona_id>:<slug>`
//! as independent Topic Threads) enriched with live `Working` / `NeedsYou` item counts.

use crate::api::*;
use crate::custos_local_api::ListPersonaThreadsParams;
use custos_contracts::oi::{
    parse_persona_thread_owner, persona_home_room_id, persona_thread_room_id, AgentPersonaProfile,
    PersonaItemBucket,
};
use custos_storage::SqliteTaskStore;

pub(super) fn resolve_ask_thread_target(
    profile: &AgentPersonaProfile,
    thread_id: Option<&str>,
    thread_title: Option<&str>,
    prompt: &str,
) -> Result<(String, String), String> {
    match thread_id.map(str::trim).filter(|s| !s.is_empty()) {
        None => Ok((
            persona_home_room_id(&profile.id),
            format!("{} Home", profile.name),
        )),
        Some("new") => {
            let raw_title = thread_title
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or(prompt.trim());
            let title: String = raw_title.chars().take(52).collect();
            let suffix = &custos_contracts::new_id("th")[3..11];
            Ok((
                persona_thread_room_id(&profile.id, suffix),
                if title.is_empty() {
                    "New Topic".into()
                } else {
                    title
                },
            ))
        }
        Some(tid) => {
            if parse_persona_thread_owner(tid) != Some(profile.id.as_str()) {
                return Err(format!(
                    "Thread '{tid}' does not belong to persona '{}'",
                    profile.id
                ));
            }
            let title = thread_title
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("Topic Thread")
                .to_string();
            Ok((tid.to_string(), title))
        }
    }
}

impl LocalApiDispatcher {
    pub(crate) async fn handle_persona_threads_list(
        &self,
        req: ApiRequest,
        store: &SqliteTaskStore,
    ) -> ApiResponse {
        let params: ListPersonaThreadsParams = serde_json::from_value(req.params)
            .unwrap_or(ListPersonaThreadsParams { persona_id: None });
        let filter_pid = params
            .persona_id
            .as_deref()
            .map(|s| s.trim().trim_start_matches('@'))
            .filter(|s| !s.is_empty());

        let rooms = match store.personas().list_rooms_sync() {
            Ok(r) => r,
            Err(e) => return ApiResponse::error(req.id, e.to_string()),
        };
        let working_items = store
            .personas()
            .list_items_sync(filter_pid, Some(PersonaItemBucket::Working))
            .unwrap_or_default();
        let finished_race_items: Vec<_> = store
            .personas()
            .list_items_sync(filter_pid, Some(PersonaItemBucket::Handled))
            .unwrap_or_default()
            .into_iter()
            .filter(|item| {
                item.payload_json
                    .get("race_group_id")
                    .and_then(|v| v.as_str())
                    .is_some_and(|s| !s.is_empty())
            })
            .collect();
        let needs_items = store
            .personas()
            .list_items_sync(filter_pid, Some(PersonaItemBucket::NeedsYou))
            .unwrap_or_default();

        let mut threads = Vec::new();
        for room in rooms {
            let Some(owner_pid) = parse_persona_thread_owner(&room.id) else {
                continue;
            };
            if let Some(pid) = filter_pid {
                if owner_pid != pid {
                    continue;
                }
            }
            let is_home = room.id.starts_with("dm:");
            let active_workers: Vec<serde_json::Value> = working_items
                .iter()
                .chain(finished_race_items.iter())
                .filter(|item| {
                    (item.persona_id == owner_pid || owner_pid == "boss")
                        && item.payload_json.get("thread_id").and_then(|v| v.as_str())
                            == Some(room.id.as_str())
                })
                .map(|item| {
                    serde_json::json!({
                        "item_id": item.id,
                        "title": item.title,
                        "run_id": item.run_id,
                        "workspace_id": item.payload_json.get("workspace_id"),
                        "workspace_name": item.payload_json.get("workspace_name"),
                        "branch": item.payload_json.get("branch"),
                        "worker_status": item.payload_json.get("worker_status"),
                    })
                })
                .collect();
            let needs_you_count = needs_items
                .iter()
                .filter(|item| {
                    item.resolved_at.is_none()
                        && item.persona_id == owner_pid
                        && item.payload_json.get("thread_id").and_then(|v| v.as_str())
                            == Some(room.id.as_str())
                })
                .count();

            threads.push(serde_json::json!({
                "id": room.id,
                "persona_id": owner_pid,
                "title": if is_home { "Home Chat".to_string() } else { room.title },
                "is_home": is_home,
                "active_session_id": room.active_session_id,
                "workspace_id": room.workspace_id,
                "active_workers": active_workers,
                "needs_you_count": needs_you_count,
                "created_at": room.created_at,
                "updated_at": room.updated_at,
            }));
        }

        ApiResponse::success(req.id, serde_json::json!({ "threads": threads }))
    }
}
