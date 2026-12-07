//! Typed Shared Artifact Blackboard (`v1.blackboard.artifacts.*`) and `spill_refs` capsule loader.

use crate::api::contexts::DaemonBroadcastEvent;
use crate::api::*;
use custos_contracts::{new_id, DomainError, NoteRecord};
use custos_storage::SqliteTaskStore;
use serde::{Deserialize, Serialize};

pub const VALID_BLACKBOARD_KINDS: &[&str] = &[
    "plan_spec",
    "interface_contract",
    "code_patch",
    "test_verdict",
    "research_evidence",
];

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct BlackboardTagMeta {
    #[serde(default)]
    summary: String,
    #[serde(default)]
    room_id: Option<String>,
    #[serde(default)]
    task_id: Option<String>,
    #[serde(default)]
    author_persona_id: Option<String>,
    #[serde(default)]
    workspace_id: Option<String>,
}

#[derive(Debug, Clone)]
pub(crate) struct PublishBlackboardInput {
    pub artifact_id: Option<String>,
    pub kind: String,
    pub title: String,
    pub summary: String,
    pub content: String,
    pub task_id: Option<String>,
    pub room_id: Option<String>,
    pub author_persona_id: Option<String>,
    pub workspace_id: Option<String>,
}

pub(crate) fn publish_blackboard_artifact_record(
    store: &SqliteTaskStore,
    event_bus: Option<&crate::api::contexts::GlobalEventBus>,
    input: PublishBlackboardInput,
) -> Result<serde_json::Value, DomainError> {
    let kind = input.kind.trim().to_ascii_lowercase();
    if !VALID_BLACKBOARD_KINDS.contains(&kind.as_str()) {
        return Err(DomainError::Validation(format!(
            "Unsupported blackboard artifact kind '{kind}'; expected one of: {}",
            VALID_BLACKBOARD_KINDS.join(", ")
        )));
    }
    let title = input.title.trim();
    if title.is_empty() {
        return Err(DomainError::Validation(
            "Blackboard artifact requires non-empty 'title'".into(),
        ));
    }
    if input.content.trim().is_empty() {
        return Err(DomainError::Validation(
            "Blackboard artifact requires non-empty 'content'".into(),
        ));
    }
    let summary = if input.summary.trim().is_empty() {
        input.content.chars().take(180).collect::<String>()
    } else {
        input.summary.trim().chars().take(280).collect::<String>()
    };
    let artifact_id = input
        .artifact_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
        .unwrap_or_else(|| new_id("bb"));

    let meta = BlackboardTagMeta {
        summary,
        room_id: input.room_id.clone(),
        task_id: input.task_id.clone(),
        author_persona_id: input.author_persona_id.clone(),
        workspace_id: input.workspace_id.clone(),
    };
    let meta_json = serde_json::to_string(&meta).unwrap_or_else(|_| "{}".into());
    let now = chrono::Utc::now().timestamp_millis();
    let existing = store
        .shared_capabilities()
        .get_note(&artifact_id)
        .ok()
        .flatten();
    let note = NoteRecord {
        id: artifact_id.clone(),
        title: title.to_string(),
        content: input.content.clone(),
        version: existing
            .as_ref()
            .map(|n| n.version.saturating_add(1))
            .unwrap_or(1),
        content_hash: custos_contracts::digest(input.content.as_bytes()),
        session_id: input.room_id.clone(),
        task_id: input.task_id.clone(),
        tags: vec![format!("blackboard:{kind}"), format!("bb_meta:{meta_json}")],
        created_at: existing.as_ref().map(|n| n.created_at).unwrap_or(now),
        updated_at: now,
    };
    store.shared_capabilities().save_note(&note)?;

    if let Some(bus) = event_bus {
        let _ = bus.send(DaemonBroadcastEvent::BlackboardUpdated {
            artifact_id,
            kind: kind.clone(),
            task_id: input.task_id,
            room_id: input.room_id,
        });
    }

    Ok(note_to_blackboard_json(&note, &kind, &meta))
}

/// Upserts a `PersonaItem`, gracefully falling back to `('up_next', 'task_result')` only when
/// SQLite still enforces the legacy `0050_personas.sql` CHECK constraint without `'working'`/`'deliverable'`.
pub(crate) async fn upsert_persona_item_compat(
    store: &SqliteTaskStore,
    item: &custos_contracts::oi::PersonaItem,
) -> Result<(), DomainError> {
    use custos_contracts::oi::{PersonaItemBucket, PersonaItemKind};
    use custos_contracts::PersonaTriagePort;

    match store.personas().upsert_item(item).await {
        Ok(()) => Ok(()),
        Err(DomainError::Validation(ref msg)) if msg.contains("CHECK constraint failed") => {
            let mut compat = item.clone();
            if compat.bucket == PersonaItemBucket::Working {
                compat.bucket = PersonaItemBucket::UpNext;
            }
            if compat.kind == PersonaItemKind::Deliverable {
                compat.kind = PersonaItemKind::TaskResult;
            }
            store.personas().upsert_item(&compat).await
        }
        Err(e) => Err(e),
    }
}

fn parse_blackboard_note(note: &NoteRecord) -> Option<(String, BlackboardTagMeta)> {
    let kind = note
        .tags
        .iter()
        .find_map(|t| t.strip_prefix("blackboard:"))?
        .to_string();
    let mut meta = note
        .tags
        .iter()
        .find_map(|t| t.strip_prefix("bb_meta:"))
        .and_then(|raw| serde_json::from_str::<BlackboardTagMeta>(raw).ok())
        .unwrap_or_default();
    if meta.task_id.is_none() {
        meta.task_id = note.task_id.clone();
    }
    if meta.room_id.is_none() {
        meta.room_id = note.session_id.clone();
    }
    if meta.summary.is_empty() {
        meta.summary = note.content.chars().take(180).collect();
    }
    Some((kind, meta))
}

fn note_to_blackboard_json(
    note: &NoteRecord,
    kind: &str,
    meta: &BlackboardTagMeta,
) -> serde_json::Value {
    serde_json::json!({
        "id": note.id,
        "kind": kind,
        "title": note.title,
        "summary": meta.summary,
        "content": note.content,
        "version": note.version,
        "content_hash": note.content_hash,
        "task_id": meta.task_id,
        "room_id": meta.room_id,
        "author_persona_id": meta.author_persona_id,
        "workspace_id": meta.workspace_id,
        "created_at": note.created_at,
        "updated_at": note.updated_at,
    })
}

pub(crate) fn list_blackboard_artifacts_sync(
    store: &SqliteTaskStore,
    task_id: Option<&str>,
    room_id: Option<&str>,
    kind_filter: Option<&str>,
    limit: usize,
) -> Result<Vec<serde_json::Value>, DomainError> {
    let mut notes = store.shared_capabilities().list_notes(None)?;
    notes.sort_by_key(|n| std::cmp::Reverse(n.updated_at));
    let mut out = Vec::new();
    for note in notes {
        let Some((kind, meta)) = parse_blackboard_note(&note) else {
            continue;
        };
        if let Some(k) = kind_filter.filter(|s| !s.is_empty()) {
            if !kind.eq_ignore_ascii_case(k) {
                continue;
            }
        }
        let matches_scope = match (
            task_id.filter(|s| !s.is_empty()),
            room_id.filter(|s| !s.is_empty()),
        ) {
            (Some(tid), Some(rid)) => {
                meta.task_id.as_deref() == Some(tid) || meta.room_id.as_deref() == Some(rid)
            }
            (Some(tid), None) => meta.task_id.as_deref() == Some(tid),
            (None, Some(rid)) => meta.room_id.as_deref() == Some(rid),
            (None, None) => true,
        };
        if !matches_scope {
            continue;
        }
        out.push(note_to_blackboard_json(&note, &kind, &meta));
        if out.len() >= limit.clamp(1, 100) {
            break;
        }
    }
    Ok(out)
}

/// Builds compact `[Blackboard <kind> #<id> by <author>: <title> — <summary>]` capsules for `spill_refs`.
pub(crate) fn load_blackboard_spill_refs(
    store: &SqliteTaskStore,
    task_id: Option<&str>,
    room_id: Option<&str>,
    limit: usize,
) -> Vec<String> {
    let Ok(items) = list_blackboard_artifacts_sync(store, task_id, room_id, None, limit) else {
        return Vec::new();
    };
    items
        .into_iter()
        .map(|item| {
            let kind = item
                .get("kind")
                .and_then(|v| v.as_str())
                .unwrap_or("artifact");
            let id = item.get("id").and_then(|v| v.as_str()).unwrap_or("bb");
            let author = item
                .get("author_persona_id")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
                .unwrap_or("agent");
            let title = item
                .get("title")
                .and_then(|v| v.as_str())
                .unwrap_or("Untitled");
            let summary = item.get("summary").and_then(|v| v.as_str()).unwrap_or("");
            format!("[Blackboard {kind} #{id} by {author}: {title} — {summary}]")
        })
        .collect()
}

impl LocalApiDispatcher {
    pub(crate) async fn handle_blackboard(&self, req: ApiRequest) -> ApiResponse {
        let Some(store) = self.kernel.sqlite_store.clone() else {
            return ApiResponse::error(req.id, "SqliteTaskStore not configured on daemon");
        };
        match req.method.as_str() {
            METHOD_BLACKBOARD_ARTIFACTS_LIST => {
                let task_id = req
                    .params
                    .get("task_id")
                    .and_then(|v| v.as_str())
                    .map(String::from);
                let room_id = req
                    .params
                    .get("room_id")
                    .and_then(|v| v.as_str())
                    .map(String::from);
                let kind = req
                    .params
                    .get("kind")
                    .and_then(|v| v.as_str())
                    .map(String::from);
                let limit = req
                    .params
                    .get("limit")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(30) as usize;
                match tokio::task::spawn_blocking(move || {
                    list_blackboard_artifacts_sync(
                        &store,
                        task_id.as_deref(),
                        room_id.as_deref(),
                        kind.as_deref(),
                        limit,
                    )
                })
                .await
                {
                    Ok(Ok(artifacts)) => {
                        ApiResponse::success(req.id, serde_json::json!({ "artifacts": artifacts }))
                    }
                    Ok(Err(e)) => ApiResponse::error(req.id, e.to_string()),
                    Err(e) => ApiResponse::error(req.id, format!("Blackboard list failed: {e}")),
                }
            }
            METHOD_BLACKBOARD_ARTIFACTS_PUBLISH => {
                let input = PublishBlackboardInput {
                    artifact_id: req
                        .params
                        .get("artifact_id")
                        .and_then(|v| v.as_str())
                        .map(String::from),
                    kind: req
                        .params
                        .get("kind")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string(),
                    title: req
                        .params
                        .get("title")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string(),
                    summary: req
                        .params
                        .get("summary")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string(),
                    content: req
                        .params
                        .get("content")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string(),
                    task_id: req
                        .params
                        .get("task_id")
                        .and_then(|v| v.as_str())
                        .map(String::from),
                    room_id: req
                        .params
                        .get("room_id")
                        .and_then(|v| v.as_str())
                        .map(String::from),
                    author_persona_id: req
                        .params
                        .get("author_persona_id")
                        .and_then(|v| v.as_str())
                        .map(String::from),
                    workspace_id: req
                        .params
                        .get("workspace_id")
                        .and_then(|v| v.as_str())
                        .map(String::from),
                };
                let bus = self.kernel.event_bus.clone();
                match tokio::task::spawn_blocking(move || {
                    publish_blackboard_artifact_record(&store, Some(&bus), input)
                })
                .await
                {
                    Ok(Ok(artifact)) => {
                        ApiResponse::success(req.id, serde_json::json!({ "artifact": artifact }))
                    }
                    Ok(Err(e)) => ApiResponse::error(req.id, e.to_string()),
                    Err(e) => ApiResponse::error(req.id, format!("Blackboard publish failed: {e}")),
                }
            }
            unknown => ApiResponse::error(req.id, format!("Unknown blackboard method: {unknown}")),
        }
    }
}
