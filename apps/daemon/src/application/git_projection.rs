//! Track C Git Projection Compiler: Clean Commits with RFC-822 `Custos-*` trailers
//! and `refs/notes/custos` provenance notes.

use crate::api::{ApiRequest, ApiResponse, LocalApiDispatcher};
use custos_contracts::{digest, DomainError, ShadowGitPort};
use custos_integrations::filesystem::workspace::LocalShadowGitAdapter;
use custos_storage::{GitShipIntent, GitShipRepository, SqliteTaskStore};
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Clone, Deserialize)]
pub(crate) struct ShipProjectionRequest {
    pub workspace_root: String,
    #[serde(default)]
    pub expected_head_oid: Option<String>,
    pub subject: String,
    pub body: Option<String>,
    pub session_id: Option<String>,
    pub evidence_digest: Option<String>,
    pub study_id: Option<String>,
    pub actor_summary: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub(crate) struct ShipProjectionReceipt {
    pub commit_oid: String,
    pub notes_ref: String,
    pub intent_id: Option<String>,
}

pub(crate) fn build_clean_commit_message(
    req: &ShipProjectionRequest,
) -> Result<String, DomainError> {
    let subject = req.subject.trim();
    if subject.is_empty() {
        return Err(DomainError::Validation(
            "Commit subject must not be empty".into(),
        ));
    }
    let mut out = subject.to_string();
    if let Some(body) = req.body.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        out.push_str("\n\n");
        out.push_str(body);
    }
    let sanitize_trailer = |field: &str, val: &str| -> Result<String, DomainError> {
        let trimmed = val.trim();
        if trimmed.contains('\r') || trimmed.contains('\n') {
            return Err(DomainError::Validation(format!(
                "{field} must not contain newline characters"
            )));
        }
        Ok(trimmed.to_string())
    };
    let mut trailers = Vec::new();
    if let Some(sid) = req
        .session_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        trailers.push(format!(
            "Custos-Session-Id: {}",
            sanitize_trailer("session_id", sid)?
        ));
    }
    if let Some(digest) = req
        .evidence_digest
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let clean = sanitize_trailer("evidence_digest", digest)?;
        let hex_part = clean.strip_prefix("sha256:").unwrap_or("");
        if hex_part.len() != 64 || !hex_part.chars().all(|c| c.is_ascii_hexdigit()) {
            return Err(DomainError::Validation(
                "evidence_digest must match sha256:<64-hex>".into(),
            ));
        }
        trailers.push(format!("Custos-Evidence-Digest: {clean}"));
    }
    if let Some(study) = req
        .study_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        trailers.push(format!(
            "Custos-Study-Id: {}",
            sanitize_trailer("study_id", study)?
        ));
    }
    if let Some(actor) = req
        .actor_summary
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        trailers.push(format!(
            "Custos-Actor-Summary: {}",
            sanitize_trailer("actor_summary", actor)?
        ));
    }
    if !trailers.is_empty() {
        out.push_str("\n\n");
        out.push_str(&trailers.join("\n"));
    }
    Ok(out)
}

#[cfg(test)]
pub(crate) fn ship_clean_commit(
    git: &dyn ShadowGitPort,
    req: &ShipProjectionRequest,
) -> Result<ShipProjectionReceipt, DomainError> {
    let root = Path::new(&req.workspace_root);
    let msg = build_clean_commit_message(req)?;
    let expected_head_oid = match req.expected_head_oid.as_deref().map(str::trim) {
        Some(expected) if !expected.is_empty() => expected.to_string(),
        _ => git.rev_parse(root, "HEAD")?,
    };
    let commit_oid = git.create_clean_commit_expected(root, &expected_head_oid, &msg)?;
    let notes_ref = "refs/notes/custos".to_string();
    let note_payload = serde_json::json!({
        "schema": "custos.trace.v1",
        "commit_oid": commit_oid,
        "session_id": req.session_id,
        "evidence_digest": req.evidence_digest,
        "study_id": req.study_id,
        "actor_summary": req.actor_summary,
        "shipped_at": chrono::Utc::now().to_rfc3339(),
    });
    git.write_note(root, &notes_ref, &commit_oid, &note_payload.to_string())
        .map_err(|error| DomainError::Conflict(format!(
            "Commit {commit_oid} was created, but provenance note {notes_ref} could not be written. Reconcile this commit before retrying Ship: {error}"
        )))?;
    Ok(ShipProjectionReceipt {
        commit_oid,
        notes_ref,
        intent_id: None,
    })
}

fn ship_clean_commit_durable(
    git: &dyn ShadowGitPort,
    store: &SqliteTaskStore,
    req: &ShipProjectionRequest,
) -> Result<ShipProjectionReceipt, DomainError> {
    let root = Path::new(&req.workspace_root);
    let canonical_root = root.canonicalize().map_err(|error| {
        DomainError::Validation(format!("Cannot resolve Git workspace root: {error}"))
    })?;
    let base = match req.expected_head_oid.as_deref().map(str::trim) {
        Some(expected) if !expected.is_empty() => expected.to_string(),
        _ => git.rev_parse(root, "HEAD")?,
    };
    let base_message = build_clean_commit_message(req)?;
    let intent_material = serde_json::to_vec(&(
        canonical_root.to_string_lossy().as_ref(),
        &base,
        &base_message,
        &req.session_id,
        &req.evidence_digest,
        &req.study_id,
        &req.actor_summary,
    ))
    .map_err(|error| DomainError::Validation(format!("Cannot fingerprint Git Ship: {error}")))?;
    let intent_id = format!("ship-{}", digest(&intent_material));
    let commit_message = format!("{base_message}\n\nCustos-Ship-Intent: {intent_id}");
    let notes_ref = "refs/notes/custos".to_string();
    let candidate_note_payload = serde_json::json!({
        "schema": "custos.trace.v1",
        "commit_oid": null,
        "session_id": req.session_id,
        "evidence_digest": req.evidence_digest,
        "study_id": req.study_id,
        "actor_summary": req.actor_summary,
        "shipped_at": chrono::Utc::now().to_rfc3339(),
        "ship_intent_id": intent_id,
    })
    .to_string();
    let payload_digest = format!(
        "sha256:{}",
        digest(format!("{}\0{}\0{}", canonical_root.display(), base, commit_message).as_bytes())
    );
    let repository = GitShipRepository::new(store.db().clone());
    let mut intent = repository.begin(&GitShipIntent {
        intent_id: intent_id.clone(),
        payload_digest,
        workspace_root: canonical_root.to_string_lossy().into_owned(),
        expected_head_oid: base.clone(),
        commit_message: commit_message.clone(),
        note_payload: candidate_note_payload,
        commit_oid: None,
        state: "prepared".into(),
    })?;

    if intent.state == "completed" {
        let commit_oid = intent.commit_oid.ok_or_else(|| {
            DomainError::Conflict(format!(
                "Completed Git Ship intent {intent_id} has no commit OID"
            ))
        })?;
        return Ok(ShipProjectionReceipt {
            commit_oid,
            notes_ref,
            intent_id: Some(intent_id),
        });
    }

    let commit_oid = if let Some(commit_oid) = intent.commit_oid.clone() {
        commit_oid
    } else if let Some(commit_oid) = git.find_clean_commit_by_intent(root, &base, &intent_id)? {
        repository.record_commit(&intent_id, &commit_oid)?;
        intent.commit_oid = Some(commit_oid.clone());
        intent.state = "committed".into();
        commit_oid
    } else {
        match git.create_clean_commit_expected(root, &base, &commit_message) {
            Ok(commit_oid) => {
                repository.record_commit(&intent_id, &commit_oid)?;
                intent.commit_oid = Some(commit_oid.clone());
                intent.state = "committed".into();
                commit_oid
            }
            Err(error) => {
                let _ = repository.record_error(&intent_id, &error.to_string());
                return Err(error);
            }
        }
    };

    let mut note: serde_json::Value =
        serde_json::from_str(&intent.note_payload).map_err(|error| {
            DomainError::Validation(format!("Persisted Git Ship note is invalid: {error}"))
        })?;
    note["commit_oid"] = serde_json::Value::String(commit_oid.clone());
    let note_payload = note.to_string();
    if let Err(error) = git.write_note(root, &notes_ref, &commit_oid, &note_payload) {
        let _ = repository.record_error(&intent_id, &error.to_string());
        return Err(DomainError::Conflict(format!(
            "Commit {commit_oid} exists; Git Ship intent {intent_id} remains durable for note reconciliation: {error}"
        )));
    }
    repository.mark_completed(&intent_id, &commit_oid)?;
    Ok(ShipProjectionReceipt {
        commit_oid,
        notes_ref,
        intent_id: Some(intent_id),
    })
}

impl LocalApiDispatcher {
    pub(crate) async fn handle_git_projection(&self, req: ApiRequest) -> ApiResponse {
        match req.method.as_str() {
            "v1.git.projection.ship" => {
                let parsed: ShipProjectionRequest = match serde_json::from_value(req.params) {
                    Ok(v) => v,
                    Err(e) => return ApiResponse::error(req.id, format!("Invalid params: {e}")),
                };
                let Some(store) = self.kernel.sqlite_store.as_ref() else {
                    return ApiResponse::error(
                        req.id,
                        "Git Ship requires the durable SQLite store to record its intent and receipt",
                    );
                };
                let git = LocalShadowGitAdapter::new();
                match ship_clean_commit_durable(&git, store, &parsed) {
                    Ok(receipt) => ApiResponse::success(req.id, serde_json::json!(receipt)),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.git.head.get" => {
                let Some(root) = req.params.get("workspace_root").and_then(|v| v.as_str()) else {
                    return ApiResponse::error(req.id, "workspace_root is required");
                };
                match LocalShadowGitAdapter::new().rev_parse(Path::new(root), "HEAD") {
                    Ok(head_oid) => {
                        ApiResponse::success(req.id, serde_json::json!({ "head_oid": head_oid }))
                    }
                    Err(error) => ApiResponse::error(req.id, error.to_string()),
                }
            }
            "v1.git.turn.commit" => {
                let Some(root) = req.params.get("workspace_root").and_then(|v| v.as_str()) else {
                    return ApiResponse::error(req.id, "workspace_root is required");
                };
                let Some(sid) = req.params.get("session_id").and_then(|v| v.as_str()) else {
                    return ApiResponse::error(req.id, "session_id is required");
                };
                let turn_id = req
                    .params
                    .get("turn_id")
                    .and_then(|v| v.as_str())
                    .unwrap_or("turn");
                let summary = req
                    .params
                    .get("summary")
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let p2 = req.params.get("second_parent_oid").and_then(|v| v.as_str());
                let git = LocalShadowGitAdapter::new();
                match super::turn_committer::commit_turn_spine(
                    &git,
                    Path::new(root),
                    sid,
                    turn_id,
                    summary,
                    p2,
                ) {
                    Ok(oid) => {
                        ApiResponse::success(req.id, serde_json::json!({ "commit_oid": oid }))
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.git.study.seal" => {
                let Some(root) = req.params.get("workspace_root").and_then(|v| v.as_str()) else {
                    return ApiResponse::error(req.id, "workspace_root is required");
                };
                let Some(col) = req.params.get("collection_id").and_then(|v| v.as_str()) else {
                    return ApiResponse::error(req.id, "collection_id is required");
                };
                let Some(att) = req.params.get("attempt_id").and_then(|v| v.as_str()) else {
                    return ApiResponse::error(req.id, "attempt_id is required");
                };
                let seal = req
                    .params
                    .get("seal_sha256")
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let git = LocalShadowGitAdapter::new();
                match super::turn_committer::seal_study_attempt(
                    &git,
                    Path::new(root),
                    col,
                    att,
                    seal,
                ) {
                    Ok(oid) => {
                        ApiResponse::success(req.id, serde_json::json!({ "commit_oid": oid }))
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.git.rebuild" => {
                let Some(root) = req.params.get("workspace_root").and_then(|v| v.as_str()) else {
                    return ApiResponse::error(req.id, "workspace_root is required");
                };
                if let (Some(ws_id), Some(store)) = (
                    req.params.get("workspace_id").and_then(|v| v.as_str()),
                    self.kernel.sqlite_store.as_ref(),
                ) {
                    if let Err(e) =
                        super::git_rebuild::rebuild_sqlite_scoped(store, Path::new(root), ws_id)
                    {
                        return ApiResponse::error(req.id, e.to_string());
                    }
                }
                match super::git_rebuild::rebuild_from_shadow_refs(Path::new(root)) {
                    Ok(index) => ApiResponse::success(req.id, serde_json::json!(index)),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.git.manifest.get" => {
                let Some(root) = req.params.get("workspace_root").and_then(|v| v.as_str()) else {
                    return ApiResponse::error(req.id, "workspace_root is required");
                };
                match super::project_manifest::load_project_manifest(Path::new(root)) {
                    Ok(manifest) => {
                        ApiResponse::success(req.id, serde_json::json!({ "manifest": manifest }))
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.git.actor.commit" => {
                let Some(root) = req.params.get("workspace_root").and_then(|v| v.as_str()) else {
                    return ApiResponse::error(req.id, "workspace_root is required");
                };
                let Some(actor_id) = req.params.get("actor_id").and_then(|v| v.as_str()) else {
                    return ApiResponse::error(req.id, "actor_id is required");
                };
                let stream = req
                    .params
                    .get("stream")
                    .and_then(|v| v.as_str())
                    .unwrap_or("journal");
                let summary = req
                    .params
                    .get("summary")
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let git = LocalShadowGitAdapter::new();
                match super::turn_committer::commit_actor_ref(
                    &git,
                    Path::new(root),
                    actor_id,
                    stream,
                    summary,
                ) {
                    Ok(oid) => {
                        ApiResponse::success(req.id, serde_json::json!({ "commit_oid": oid }))
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            _ => ApiResponse::error(
                req.id,
                format!("Unknown git projection method: {}", req.method),
            ),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn note_failure_reports_the_commit_that_already_exists() {
        let tmp = tempfile::tempdir().unwrap();
        LocalShadowGitAdapter::init_test_repo(tmp.path()).unwrap();
        let git = LocalShadowGitAdapter::new();
        std::fs::write(tmp.path().join("README.md"), "base").unwrap();
        let base = git.create_clean_commit(tmp.path(), "init").unwrap();

        let notes_dir = tmp.path().join(".git/refs/notes");
        std::fs::create_dir_all(&notes_dir).unwrap();
        std::fs::write(notes_dir.join("custos.lock"), "").unwrap();
        std::fs::write(tmp.path().join("README.md"), "reviewed").unwrap();
        let error = ship_clean_commit(
            &git,
            &ShipProjectionRequest {
                workspace_root: tmp.path().to_string_lossy().into_owned(),
                expected_head_oid: Some(base.clone()),
                subject: "Ship reviewed change".into(),
                body: None,
                session_id: None,
                evidence_digest: None,
                study_id: None,
                actor_summary: None,
            },
        )
        .unwrap_err();
        let actual = git.rev_parse(tmp.path(), "HEAD").unwrap();
        assert_ne!(actual, base);
        assert!(error.to_string().contains(&actual));
    }

    #[test]
    fn ship_rejects_a_stale_reviewed_head_before_creating_a_commit() {
        let tmp = tempfile::tempdir().unwrap();
        LocalShadowGitAdapter::init_test_repo(tmp.path()).unwrap();
        let git = LocalShadowGitAdapter::new();
        std::fs::write(tmp.path().join("README.md"), "base").unwrap();
        let head = git.create_clean_commit(tmp.path(), "init").unwrap();
        std::fs::write(tmp.path().join("README.md"), "reviewed").unwrap();

        let error = ship_clean_commit(
            &git,
            &ShipProjectionRequest {
                workspace_root: tmp.path().to_string_lossy().into_owned(),
                expected_head_oid: Some("0".repeat(head.len())),
                subject: "Ship stale review".into(),
                body: None,
                session_id: None,
                evidence_digest: None,
                study_id: None,
                actor_summary: None,
            },
        )
        .unwrap_err();

        assert!(error.to_string().contains("review again before Ship"));
        assert_eq!(git.rev_parse(tmp.path(), "HEAD").unwrap(), head);
    }

    #[test]
    fn clean_commit_writes_custos_trailers_and_notes() {
        let tmp = tempfile::tempdir().unwrap();
        LocalShadowGitAdapter::init_test_repo(tmp.path()).unwrap();
        std::fs::write(tmp.path().join("README.md"), "base\n").unwrap();
        let git = LocalShadowGitAdapter::new();
        git.create_clean_commit(tmp.path(), "init").unwrap();

        std::fs::write(tmp.path().join("app.rs"), "fn main() {}\n").unwrap();
        let receipt = ship_clean_commit(
            &git,
            &ShipProjectionRequest {
                workspace_root: tmp.path().to_string_lossy().to_string(),
                expected_head_oid: Some(git.rev_parse(tmp.path(), "HEAD").unwrap()),
                subject: "feat: ship clean".into(),
                body: None,
                session_id: Some("sess_9".into()),
                evidence_digest: Some(format!("sha256:{}", "0".repeat(64))),
                study_id: None,
                actor_summary: Some("human+agent".into()),
            },
        )
        .unwrap();
        let note_str =
            LocalShadowGitAdapter::show_note(tmp.path(), "refs/notes/custos", &receipt.commit_oid)
                .unwrap();
        assert!(note_str.contains(&format!("sha256:{}", "0".repeat(64))));
    }

    #[test]
    fn durable_ship_replays_completed_receipt_and_recovers_commit_before_receipt_crash() {
        let tmp = tempfile::tempdir().unwrap();
        LocalShadowGitAdapter::init_test_repo(tmp.path()).unwrap();
        let git = LocalShadowGitAdapter::new();
        std::fs::write(tmp.path().join("README.md"), "base\n").unwrap();
        git.create_clean_commit(tmp.path(), "init").unwrap();
        let base = git.rev_parse(tmp.path(), "HEAD").unwrap();
        std::fs::write(tmp.path().join("README.md"), "reviewed\n").unwrap();
        let request = ShipProjectionRequest {
            workspace_root: tmp.path().to_string_lossy().into_owned(),
            expected_head_oid: Some(base),
            subject: "feat: durable ship".into(),
            body: None,
            session_id: Some("session-durable".into()),
            evidence_digest: None,
            study_id: None,
            actor_summary: None,
        };
        let store = SqliteTaskStore::new_in_memory().unwrap();

        let first = ship_clean_commit_durable(&git, &store, &request).unwrap();
        assert!(first.intent_id.is_some());
        assert_eq!(
            ship_clean_commit_durable(&git, &store, &request)
                .unwrap()
                .commit_oid,
            first.commit_oid
        );

        std::fs::write(tmp.path().join("later.txt"), "later\n").unwrap();
        git.create_clean_commit(tmp.path(), "later unrelated commit")
            .unwrap();

        // Model a crash after Git moved HEAD but before the storage receipt was recorded.
        store
            .db()
            .lock()
            .unwrap()
            .execute(
                "UPDATE git_ship_intents SET state = 'prepared', commit_oid = NULL WHERE intent_id = ?1",
                [first.intent_id.as_deref().unwrap()],
            )
            .unwrap();
        let recovered = ship_clean_commit_durable(&git, &store, &request).unwrap();
        assert_eq!(recovered.commit_oid, first.commit_oid);
        assert_eq!(
            store
                .db()
                .lock()
                .unwrap()
                .query_row(
                    "SELECT state FROM git_ship_intents WHERE intent_id = ?1",
                    [first.intent_id.unwrap()],
                    |row| row.get::<_, String>(0),
                )
                .unwrap(),
            "completed"
        );
    }
}
