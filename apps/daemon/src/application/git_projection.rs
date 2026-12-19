//! Track C Git Projection Compiler: Clean Commits with RFC-822 `Custos-*` trailers
//! and `refs/notes/custos` provenance notes.

use crate::api::{ApiRequest, ApiResponse, LocalApiDispatcher};
use custos_contracts::{DomainError, ShadowGitPort};
use custos_integrations::filesystem::workspace::LocalShadowGitAdapter;
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Clone, Deserialize)]
pub(crate) struct ShipProjectionRequest {
    pub workspace_root: String,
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

pub(crate) fn ship_clean_commit(
    git: &dyn ShadowGitPort,
    req: &ShipProjectionRequest,
) -> Result<ShipProjectionReceipt, DomainError> {
    let root = Path::new(&req.workspace_root);
    let msg = build_clean_commit_message(req)?;
    let commit_oid = git.create_clean_commit(root, &msg)?;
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
    git.write_note(root, &notes_ref, &commit_oid, &note_payload.to_string())?;
    Ok(ShipProjectionReceipt {
        commit_oid,
        notes_ref,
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
                let git = LocalShadowGitAdapter::new();
                match ship_clean_commit(&git, &parsed) {
                    Ok(receipt) => ApiResponse::success(req.id, serde_json::json!(receipt)),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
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
                subject: "feat: ship clean".into(),
                body: None,
                session_id: Some("sess_9".into()),
                evidence_digest: Some("sha256:deadbeef".into()),
                study_id: None,
                actor_summary: Some("human+agent".into()),
            },
        )
        .unwrap();
        let note_str =
            LocalShadowGitAdapter::show_note(tmp.path(), "refs/notes/custos", &receipt.commit_oid)
                .unwrap();
        assert!(note_str.contains("sha256:deadbeef"));
    }
}
