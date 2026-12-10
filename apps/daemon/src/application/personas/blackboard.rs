//! Typed Shared Artifact Blackboard (`v1.blackboard.artifacts.*`) and `spill_refs` capsule loader.

use crate::api::contexts::DaemonBroadcastEvent;
use crate::api::*;
use custos_contracts::{new_id, DomainError};
use custos_storage::{BlackboardArtifactRow, SqliteTaskStore};

pub const VALID_BLACKBOARD_KINDS: &[&str] = &[
    "plan_spec",
    "interface_contract",
    "code_patch",
    "test_verdict",
    "research_evidence",
    "dataset_handle",
];

fn normalize_blackboard_kind(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "planspec" | "plan_spec" => "plan_spec".into(),
        "interfacecontract" | "interface_contract" => "interface_contract".into(),
        "codepatch" | "code_patch" => "code_patch".into(),
        "testverdict" | "test_verdict" => "test_verdict".into(),
        "researchevidence" | "research_evidence" => "research_evidence".into(),
        "datasethandle" | "dataset_handle" => "dataset_handle".into(),
        other => other.into(),
    }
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
    let kind = normalize_blackboard_kind(&input.kind);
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
    let mut urr_ref: Option<String> = None;
    if kind == "dataset_handle" {
        let trimmed = input.content.trim();
        let valid_urr_or_handle = if trimmed.starts_with("urr://") {
            let ok = custos_contracts::UniversalResourceRef::parse(trimmed).is_ok();
            if ok {
                urr_ref = Some(trimmed.to_string());
            }
            ok
        } else if let Ok(h) =
            serde_json::from_str::<custos_contracts::pipeline::DatasetHandle>(trimmed)
        {
            urr_ref = Some(h.urr.to_uri());
            true
        } else {
            false
        };
        if !valid_urr_or_handle {
            return Err(DomainError::Validation(
                "Blackboard 'dataset_handle' content must be a valid DatasetHandle JSON or 'urr://' URI"
                    .into(),
            ));
        }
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

    let now = chrono::Utc::now().timestamp();
    let existing = store
        .sovereign_spine()
        .get_blackboard_artifact(&artifact_id)
        .ok()
        .flatten();
    if let (Some(ref ex), Some(ref ws)) = (&existing, &input.workspace_id) {
        if let Some(ref ex_ws) = ex.workspace_id {
            if ex_ws != ws {
                return Err(DomainError::Unauthorized(format!(
                    "Cannot overwrite blackboard artifact '{artifact_id}' owned by another workspace"
                )));
            }
        }
    }
    let row = BlackboardArtifactRow {
        id: artifact_id.clone(),
        kind: kind.clone(),
        title: title.to_string(),
        summary,
        content: input.content.clone(),
        content_hash: custos_contracts::digest(input.content.as_bytes()),
        version: existing
            .as_ref()
            .map(|r| r.version.saturating_add(1))
            .unwrap_or(1),
        room_id: input.room_id.clone(),
        task_id: input.task_id.clone(),
        workspace_id: input.workspace_id.clone(),
        project_id: None,
        author_persona_id: input.author_persona_id.clone(),
        urr_ref,
        verifier_seal: None,
        cas_preview_hash: None,
        created_at: existing.as_ref().map(|r| r.created_at).unwrap_or(now),
        updated_at: now,
    };
    store.sovereign_spine().upsert_blackboard_artifact(&row)?;

    if let Some(bus) = event_bus {
        let _ = bus.send(DaemonBroadcastEvent::BlackboardUpdated {
            artifact_id,
            kind,
            task_id: input.task_id,
            room_id: input.room_id,
        });
    }

    Ok(row_to_blackboard_json(&row))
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

fn row_to_blackboard_json(row: &BlackboardArtifactRow) -> serde_json::Value {
    serde_json::json!({
        "id": row.id,
        "kind": row.kind,
        "title": row.title,
        "summary": row.summary,
        "content": row.content,
        "version": row.version,
        "content_hash": row.content_hash,
        "task_id": row.task_id,
        "room_id": row.room_id,
        "author_persona_id": row.author_persona_id,
        "workspace_id": row.workspace_id,
        "urr_ref": row.urr_ref,
        "verifier_seal": row.verifier_seal,
        "created_at": row.created_at,
        "updated_at": row.updated_at,
    })
}

pub(crate) fn list_blackboard_artifacts_sync(
    store: &SqliteTaskStore,
    task_id: Option<&str>,
    room_id: Option<&str>,
    kind_filter: Option<&str>,
    limit: usize,
) -> Result<Vec<serde_json::Value>, DomainError> {
    let normalized_kind = kind_filter
        .filter(|s| !s.trim().is_empty())
        .map(normalize_blackboard_kind);
    let rows = match (
        task_id.filter(|s| !s.is_empty()),
        room_id.filter(|s| !s.is_empty()),
    ) {
        (Some(tid), Some(rid)) => {
            // Union room and task blackboard artifacts, deduplicated by id
            let mut combined = store.sovereign_spine().list_blackboard_artifacts(
                Some(rid),
                None,
                None,
                normalized_kind.as_deref(),
                limit,
            )?;
            let task_rows = store.sovereign_spine().list_blackboard_artifacts(
                None,
                Some(tid),
                None,
                normalized_kind.as_deref(),
                limit,
            )?;
            for r in task_rows {
                if !combined.iter().any(|c| c.id == r.id) {
                    combined.push(r);
                }
            }
            combined.sort_by_key(|r| std::cmp::Reverse(r.updated_at));
            combined.truncate(limit.clamp(1, 100));
            combined
        }
        (tid, rid) => store.sovereign_spine().list_blackboard_artifacts(
            rid,
            tid,
            None,
            normalized_kind.as_deref(),
            limit.clamp(1, 100),
        )?,
    };
    Ok(rows.iter().map(row_to_blackboard_json).collect())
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
