//! Git-Anchored Rebuild (`v1.git.rebuild`): reconstructs shadow session/study refs,
//! `refs/notes/custos-turns`, and Custos provenance notes directly from `.git`, plus
//! scoped SQLite `BEGIN IMMEDIATE` recovery preserving Copilot `workspace_id IS NULL`.

use custos_contracts::DomainError;
use custos_integrations::filesystem::workspace::LocalShadowGitAdapter;
use custos_storage::SqliteTaskStore;
use serde::Serialize;
use std::path::Path;

#[derive(Debug, Clone, Serialize)]
pub(crate) struct RebuiltGitIndex {
    pub session_refs: Vec<(String, String)>,
    pub study_refs: Vec<(String, String)>,
    pub actor_refs: Vec<(String, String)>,
    pub note_entries: Vec<serde_json::Value>,
    pub turn_entries: Vec<serde_json::Value>,
}

fn read_json_notes(repo_dir: &Path, notes_ref: &str) -> Vec<serde_json::Value> {
    let targets = LocalShadowGitAdapter::list_notes(repo_dir, notes_ref).unwrap_or_default();
    let mut out = Vec::new();
    for oid in targets {
        if let Ok(body) = LocalShadowGitAdapter::show_note(repo_dir, notes_ref, &oid) {
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(body.trim()) {
                out.push(val);
            }
        }
    }
    out
}

pub(crate) fn rebuild_from_shadow_refs(repo_dir: &Path) -> Result<RebuiltGitIndex, DomainError> {
    let session_refs =
        LocalShadowGitAdapter::list_refs_with_prefix(repo_dir, "refs/custos/sessions/")
            .unwrap_or_default();
    let study_refs = LocalShadowGitAdapter::list_refs_with_prefix(repo_dir, "refs/custos/studies/")
        .unwrap_or_default();
    let actor_refs = LocalShadowGitAdapter::list_refs_with_prefix(repo_dir, "refs/custos/actors/")
        .unwrap_or_default();
    let note_entries = read_json_notes(repo_dir, "refs/notes/custos");
    let turn_entries = read_json_notes(repo_dir, "refs/notes/custos-turns");
    Ok(RebuiltGitIndex {
        session_refs,
        study_refs,
        actor_refs,
        note_entries,
        turn_entries,
    })
}

/// Scoped `BEGIN IMMEDIATE` SQLite rebuild for a single `workspace_id`:
/// removes only sessions bound to `workspace_id` (never touches `workspace_id IS NULL` Copilot sessions)
/// and restores sessions/messages from `refs/notes/custos-turns`.
pub(crate) fn rebuild_sqlite_scoped(
    store: &SqliteTaskStore,
    repo_dir: &Path,
    workspace_id: &str,
) -> Result<usize, DomainError> {
    let rebuilt = rebuild_from_shadow_refs(repo_dir)?;
    let entries: Vec<(String, String, String)> = rebuilt
        .turn_entries
        .iter()
        .filter_map(|t| {
            let sid = t.get("session_id").and_then(|v| v.as_str())?.to_string();
            let tid = t
                .get("turn_id")
                .and_then(|v| v.as_str())
                .unwrap_or("turn")
                .to_string();
            let summary = t
                .get("summary")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            Some((sid, tid, summary))
        })
        .collect();
    store
        .continuity()
        .rebuild_workspace_turns(workspace_id, &entries)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::application::git_projection::{ship_clean_commit, ShipProjectionRequest};
    use crate::application::turn_committer::{commit_turn_spine, seal_study_attempt};
    use custos_contracts::ShadowGitPort;

    #[tokio::test]
    async fn rebuild_recovers_sessions_studies_and_notes_from_git() {
        let tmp = tempfile::tempdir().unwrap();
        LocalShadowGitAdapter::init_test_repo(tmp.path()).unwrap();
        std::fs::write(tmp.path().join("README.md"), "init\n").unwrap();
        let git = LocalShadowGitAdapter::new();
        git.create_clean_commit(tmp.path(), "init").unwrap();

        std::fs::write(tmp.path().join("a.rs"), "pub fn x() {}\n").unwrap();
        commit_turn_spine(
            &git,
            tmp.path(),
            "sess_r",
            "turn_1",
            "restored turn summary",
            None,
        )
        .unwrap();
        seal_study_attempt(&git, tmp.path(), "col_r", "att_1", "sha_r").unwrap();
        ship_clean_commit(
            &git,
            &ShipProjectionRequest {
                workspace_root: tmp.path().to_string_lossy().to_string(),
                expected_head_oid: Some(git.rev_parse(tmp.path(), "HEAD").unwrap()),
                expected_tree_oid: None,
                subject: "feat: rebuildable".into(),
                body: None,
                session_id: Some("sess_r".into()),
                evidence_digest: Some(format!("sha256:{}", "0".repeat(64))),
                study_id: Some("col_r".into()),
                actor_summary: None,
                approval_grant_id: None,
            },
        )
        .unwrap();

        let rebuilt = rebuild_from_shadow_refs(tmp.path()).unwrap();
        assert_eq!(rebuilt.session_refs.len(), 1);
        assert_eq!(rebuilt.study_refs.len(), 1);
        assert_eq!(rebuilt.note_entries.len(), 1);
        assert_eq!(rebuilt.turn_entries.len(), 1);

        let store = SqliteTaskStore::new_in_memory().unwrap();
        let copilot_sess = custos_contracts::Session::new(
            custos_contracts::SessionId::new("copilot_keep"),
            custos_contracts::SessionMode::Bare,
        );
        let copilot_id = copilot_sess.id.clone();
        use custos_contracts::kernel::SessionStore;
        store.save_session(&copilot_sess).await.unwrap();

        let restored = rebuild_sqlite_scoped(&store, tmp.path(), "ws_A").unwrap();
        assert_eq!(restored, 1);
        assert!(store.get_session(&copilot_id).await.unwrap().is_some());
    }
}
