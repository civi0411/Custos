//! Dual-Track Shadow Commit Engine (Track A: Living Turn Spine, Track B: Immutable Scientific DAG).

use custos_contracts::{DomainError, ShadowGitPort};
use std::path::Path;

fn sanitize_ref_segment(raw: &str) -> Result<String, DomainError> {
    let cleaned: String = raw
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    if cleaned.is_empty() {
        return Err(DomainError::Validation(
            "Empty shadow ref identifier".into(),
        ));
    }
    Ok(cleaned)
}

/// Track A (`refs/custos/sessions/{session_id}`): appends a co-atomic turn commit onto the
/// session's living spine without touching `.git/index` or `HEAD`.
pub(crate) fn commit_turn_spine(
    git: &dyn ShadowGitPort,
    repo_dir: &Path,
    session_id: &str,
    turn_id: &str,
    summary: &str,
    second_parent_oid: Option<&str>,
) -> Result<String, DomainError> {
    let safe_sid = sanitize_ref_segment(session_id)?;
    let shadow_ref = format!("refs/custos/sessions/{safe_sid}");
    let mut parents = Vec::new();
    if let Ok(tip) = git.rev_parse(repo_dir, &shadow_ref) {
        parents.push(tip);
    } else if let Ok(head) = git.rev_parse(repo_dir, "HEAD") {
        parents.push(head);
    }
    if let Some(p2) = second_parent_oid.filter(|s| !s.trim().is_empty()) {
        parents.push(p2.trim().to_string());
    }
    let msg = format!(
        "custos(turn): {turn_id}\n\n{}\n\nCustos-Session-Id: {session_id}\nCustos-Turn-Id: {turn_id}",
        summary.trim()
    );
    let commit_oid = git.commit_shadow_snapshot(repo_dir, &shadow_ref, &parents, &msg)?;
    let turn_projection = serde_json::json!({
        "schema": "custos.turn.v1",
        "session_id": session_id,
        "turn_id": turn_id,
        "summary": summary.trim(),
        "commit_oid": commit_oid,
        "second_parent_oid": second_parent_oid,
        "recorded_at_ms": chrono::Utc::now().timestamp_millis(),
    });
    let _ = git.write_note(
        repo_dir,
        "refs/notes/custos-turns",
        &commit_oid,
        &turn_projection.to_string(),
    );
    Ok(commit_oid)
}

/// Track B (`refs/custos/studies/{collection_id}/{attempt_id}`): seals an immutable
/// scientific/quant attempt snapshot.
pub(crate) fn seal_study_attempt(
    git: &dyn ShadowGitPort,
    repo_dir: &Path,
    collection_id: &str,
    attempt_id: &str,
    seal_sha256: &str,
) -> Result<String, DomainError> {
    let safe_col = sanitize_ref_segment(collection_id)?;
    let safe_att = sanitize_ref_segment(attempt_id)?;
    let shadow_ref = format!("refs/custos/studies/{safe_col}/{safe_att}");
    let mut parents = Vec::new();
    if let Ok(head) = git.rev_parse(repo_dir, "HEAD") {
        parents.push(head);
    }
    let msg = format!(
        "custos(study): {safe_col}/{safe_att}\n\nCustos-Study-Id: {collection_id}\nCustos-Attempt-Id: {attempt_id}\nCustos-Seal-Sha256: {seal_sha256}"
    );
    git.commit_shadow_snapshot(repo_dir, &shadow_ref, &parents, &msg)
}

/// Per-Actor append-only ref (`refs/custos/actors/{actor_id}/{stream}`): keeps
/// multi-device/multi-actor shadow commits fast-forwardable without contention.
pub(crate) fn commit_actor_ref(
    git: &dyn ShadowGitPort,
    repo_dir: &Path,
    actor_id: &str,
    stream: &str,
    summary: &str,
) -> Result<String, DomainError> {
    let safe_actor = sanitize_ref_segment(actor_id)?;
    let safe_stream = sanitize_ref_segment(stream)?;
    let shadow_ref = format!("refs/custos/actors/{safe_actor}/{safe_stream}");
    let mut parents = Vec::new();
    if let Ok(tip) = git.rev_parse(repo_dir, &shadow_ref) {
        parents.push(tip);
    } else if let Ok(head) = git.rev_parse(repo_dir, "HEAD") {
        parents.push(head);
    }
    let msg = format!(
        "custos(actor): {safe_actor}/{safe_stream}\n\n{}\n\nCustos-Actor-Id: {actor_id}",
        summary.trim()
    );
    git.commit_shadow_snapshot(repo_dir, &shadow_ref, &parents, &msg)
}

#[cfg(test)]
mod tests {
    use super::*;
    use custos_integrations::filesystem::workspace::LocalShadowGitAdapter;

    fn init_repo(dir: &Path) {
        LocalShadowGitAdapter::init_test_repo(dir).unwrap();
        std::fs::write(dir.join("README.md"), "hello\n").unwrap();
        LocalShadowGitAdapter::new()
            .create_clean_commit(dir, "init")
            .unwrap();
    }

    #[test]
    fn turn_spine_and_study_seal_leave_head_and_status_clean() {
        let tmp = tempfile::tempdir().unwrap();
        init_repo(tmp.path());
        let git = LocalShadowGitAdapter::new();
        let head_before = git.rev_parse(tmp.path(), "HEAD").unwrap();

        std::fs::write(tmp.path().join("lib.rs"), "pub fn a() -> i32 { 1 }\n").unwrap();
        let oid1 = commit_turn_spine(&git, tmp.path(), "sess_1", "turn_1", "add a", None).unwrap();
        assert_ne!(oid1, head_before);
        assert_eq!(git.rev_parse(tmp.path(), "HEAD").unwrap(), head_before);

        let study_oid = seal_study_attempt(&git, tmp.path(), "col_1", "att_1", "abc123").unwrap();
        assert_ne!(study_oid, head_before);
        assert_eq!(git.rev_parse(tmp.path(), "HEAD").unwrap(), head_before);

        let actor_oid = commit_actor_ref(
            &git,
            tmp.path(),
            "ed25519_abc",
            "journal",
            "actor checkpoint",
        )
        .unwrap();
        assert_ne!(actor_oid, head_before);
        assert_eq!(git.rev_parse(tmp.path(), "HEAD").unwrap(), head_before);
    }
}
