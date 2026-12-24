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
    #[serde(default)]
    pub expected_tree_oid: Option<String>,
    pub subject: String,
    pub body: Option<String>,
    pub session_id: Option<String>,
    pub evidence_digest: Option<String>,
    pub study_id: Option<String>,
    pub actor_summary: Option<String>,
    #[serde(default)]
    pub approval_grant_id: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub(crate) struct ShipProjectionReceipt {
    pub commit_oid: String,
    pub tree_oid: Option<String>,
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
        tree_oid: Some(git.rev_parse(root, &format!("{commit_oid}^{{tree}}"))?),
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
    let base = req
        .expected_head_oid
        .as_deref()
        .map(str::trim)
        .filter(|expected| !expected.is_empty())
        .map(str::to_string)
        .ok_or_else(|| DomainError::Validation("Git Ship requires expected_head_oid".into()))?;
    let reviewed_tree = req
        .expected_tree_oid
        .as_deref()
        .map(str::trim)
        .filter(|tree| !tree.is_empty())
        .ok_or_else(|| DomainError::Validation("Git Ship requires the reviewed tree OID".into()))?;
    let verified_approver = match req
        .approval_grant_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some(grant_id) => {
            let grant = custos_contracts::authority::ports::GrantPersistencePort::list_grants(
                store.authority(),
                None,
            )
            .map_err(|e| DomainError::Validation(format!("Could not verify approval grant: {e}")))?
            .into_iter()
            .find(|g| g.id == grant_id && g.is_valid())
            .ok_or_else(|| {
                DomainError::Unauthorized(format!(
                    "Approval grant '{grant_id}' is missing, revoked, or expired"
                ))
            })?;
            Some((grant.id, grant.grantee))
        }
        None => None,
    };
    let base_message = build_clean_commit_message(req)?;
    let intent_material = serde_json::to_vec(&(
        canonical_root.to_string_lossy().as_ref(),
        &base,
        reviewed_tree,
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
        "verified_approval_grant_id": verified_approver.as_ref().map(|(id, _)| id),
        "verified_approver": verified_approver.as_ref().map(|(_, g)| g),
        "shipped_at": chrono::Utc::now().to_rfc3339(),
        "ship_intent_id": intent_id,
        "reviewed_tree_oid": reviewed_tree,
    })
    .to_string();
    let payload_digest = format!(
        "sha256:{}",
        digest(
            format!(
                "{}\0{}\0{}\0{}",
                canonical_root.display(),
                base,
                reviewed_tree,
                commit_message
            )
            .as_bytes()
        )
    );
    let repository = GitShipRepository::new(store.db().clone());
    let mut intent = repository.begin(&GitShipIntent {
        intent_id: intent_id.clone(),
        payload_digest,
        workspace_root: canonical_root.to_string_lossy().into_owned(),
        expected_head_oid: base.clone(),
        expected_tree_oid: Some(reviewed_tree.to_string()),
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
            tree_oid: intent.expected_tree_oid.clone(),
            notes_ref,
            intent_id: Some(intent_id),
        });
    }

    let commit_oid = if let Some(commit_oid) = intent.commit_oid.clone() {
        let actual_tree = git.rev_parse(root, &format!("{commit_oid}^{{tree}}"))?;
        if actual_tree != reviewed_tree {
            let msg = format!(
                "Persisted Git Ship commit tree {actual_tree} differs from reviewed {reviewed_tree}"
            );
            let _ = repository.record_error(&intent_id, &msg);
            return Err(DomainError::Conflict(msg));
        }
        commit_oid
    } else if let Some(commit_oid) = git.find_clean_commit_by_intent(root, &base, &intent_id)? {
        let actual_tree = git.rev_parse(root, &format!("{commit_oid}^{{tree}}"))?;
        if actual_tree != reviewed_tree {
            let msg = format!(
                "Recovered Git Ship commit tree {actual_tree} differs from reviewed {reviewed_tree}"
            );
            let _ = repository.record_error(&intent_id, &msg);
            return Err(DomainError::Conflict(msg));
        }
        repository.record_commit(&intent_id, &commit_oid)?;
        intent.commit_oid = Some(commit_oid.clone());
        intent.state = "committed".into();
        commit_oid
    } else {
        match git.create_clean_commit_expected_tree_pinned(
            root,
            &base,
            reviewed_tree,
            &commit_message,
            &intent_id,
        ) {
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
        tree_oid: Some(reviewed_tree.to_string()),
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
                let _write_guard = match crate::application::workspace_write_lock::WorkspaceWriteCoordinator::global()
                    .lock_exclusive(Path::new(&parsed.workspace_root), "git_projection_ship")
                    .await
                {
                    Ok(guard) => guard,
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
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
                let git = LocalShadowGitAdapter::new();
                let path = Path::new(root);
                match git.rev_parse(path, "HEAD").and_then(|head_oid| {
                    let tree_oid = git.worktree_tree_oid(path)?;
                    let confirmed_head = git.rev_parse(path, "HEAD")?;
                    if confirmed_head != head_oid {
                        return Err(DomainError::Conflict(
                            "Git HEAD changed while the review snapshot was captured".into(),
                        ));
                    }
                    Ok((head_oid, tree_oid))
                }) {
                    Ok((head_oid, tree_oid)) => ApiResponse::success(
                        req.id,
                        serde_json::json!({ "head_oid": head_oid, "tree_oid": tree_oid }),
                    ),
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
#[path = "git_projection_tests.rs"]
mod tests;
