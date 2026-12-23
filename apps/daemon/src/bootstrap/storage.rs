//! Storage Reconciliation on Startup (SADE R8 §6.8)

use custos_contracts::DomainError;
use custos_contracts::ShadowGitPort;
use custos_integrations::filesystem::workspace::LocalShadowGitAdapter;
use custos_storage::{GitShipRepository, SqliteTaskStore};
use std::path::Path;

/// Performs crash recovery and reconciles orphaned runs and inflight commands on daemon startup.
pub fn reconcile_storage_on_startup(store: &SqliteTaskStore) -> Result<(), DomainError> {
    // Crash Recovery Reconcile (Gate 3): transition any InFlight effects to Uncertain on startup
    store.outbox().reconcile_on_startup()?;
    store.reconcile_runs_on_startup()?;
    store
        .command_ledger()
        .reconcile_orphaned_inflight_commands(0)?;
    reconcile_git_ship_intents_on_startup(store)?;
    Ok(())
}

/// Repairs Git Ship receipts and provenance notes whose daemon process stopped mid-effect.
/// Rows without enough Git evidence remain pending and are never converted to success.
pub fn reconcile_git_ship_intents_on_startup(
    store: &SqliteTaskStore,
) -> Result<usize, DomainError> {
    let repository = GitShipRepository::new(store.db().clone());
    let pending = repository.list_incomplete()?;
    let git = LocalShadowGitAdapter::new();
    let mut completed = 0;

    for intent in pending {
        let root = Path::new(&intent.workspace_root);
        if !root.is_dir() {
            repository.record_error(
                &intent.intent_id,
                "Workspace root is unavailable; Git Ship remains pending for reconciliation",
            )?;
            continue;
        }

        let commit_oid = match intent.commit_oid.as_deref() {
            Some(commit_oid) => Some(commit_oid.to_string()),
            None => match git.find_clean_commit_by_intent(
                root,
                &intent.expected_head_oid,
                &intent.intent_id,
            ) {
                Ok(commit_oid) => commit_oid,
                Err(error) => {
                    repository.record_error(&intent.intent_id, &error.to_string())?;
                    continue;
                }
            },
        };

        let Some(commit_oid) = commit_oid else {
            repository.record_error(
                &intent.intent_id,
                "No matching commit is visible yet; intent remains pending",
            )?;
            continue;
        };

        let parent = match git.rev_parse(root, &format!("{commit_oid}^")) {
            Ok(parent) => parent,
            Err(error) => {
                repository.record_error(&intent.intent_id, &error.to_string())?;
                continue;
            }
        };
        if parent != intent.expected_head_oid {
            repository.record_error(
                &intent.intent_id,
                &format!(
                    "Commit parent {parent} differs from reviewed {}",
                    intent.expected_head_oid
                ),
            )?;
            continue;
        }
        if let Some(expected_tree) = intent
            .expected_tree_oid
            .as_deref()
            .map(str::trim)
            .filter(|t| !t.is_empty())
        {
            match git.rev_parse(root, &format!("{commit_oid}^{{tree}}")) {
                Ok(actual_tree) if actual_tree == expected_tree => {}
                Ok(actual_tree) => {
                    repository.record_error(
                        &intent.intent_id,
                        &format!("Commit tree {actual_tree} differs from reviewed {expected_tree}"),
                    )?;
                    continue;
                }
                Err(error) => {
                    repository.record_error(&intent.intent_id, &error.to_string())?;
                    continue;
                }
            }
        }

        repository.record_commit(&intent.intent_id, &commit_oid)?;
        let mut note: serde_json::Value =
            serde_json::from_str(&intent.note_payload).map_err(|error| {
                DomainError::Validation(format!("Persisted Git Ship note is invalid: {error}"))
            })?;
        note["commit_oid"] = serde_json::Value::String(commit_oid.clone());
        if let Err(error) =
            git.write_note(root, "refs/notes/custos", &commit_oid, &note.to_string())
        {
            repository.record_error(&intent.intent_id, &error.to_string())?;
            continue;
        }
        repository.mark_completed(&intent.intent_id, &commit_oid)?;
        completed += 1;
    }
    Ok(completed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use custos_storage::{GitShipIntent, GitShipRepository};

    #[test]
    fn startup_reconciles_committed_git_ship_intent_and_leaves_uncommitted_intent_pending() {
        let tmp = tempfile::tempdir().unwrap();
        let repo_path = tmp.path().join("repo");
        std::fs::create_dir_all(&repo_path).unwrap();
        LocalShadowGitAdapter::init_test_repo(&repo_path).unwrap();
        let git = LocalShadowGitAdapter::new();
        std::fs::write(repo_path.join("README.md"), "base\n").unwrap();
        let base = git.create_clean_commit(&repo_path, "init").unwrap();
        std::fs::write(repo_path.join("README.md"), "shipped\n").unwrap();

        let store = SqliteTaskStore::new_in_memory().unwrap();
        let repo = GitShipRepository::new(store.db().clone());
        let intent = GitShipIntent {
            intent_id: "ship-startup-recovery".into(),
            payload_digest: "sha256:recovery-test".into(),
            workspace_root: repo_path.to_string_lossy().into_owned(),
            expected_head_oid: base.clone(),
            expected_tree_oid: None,
            commit_message: "recovered\n\nCustos-Ship-Intent: ship-startup-recovery".into(),
            note_payload: serde_json::json!({"schema":"custos.trace.v1","commit_oid":null})
                .to_string(),
            commit_oid: None,
            state: "prepared".into(),
        };
        repo.begin(&intent).unwrap();
        let commit = git
            .create_clean_commit_expected(&repo_path, &base, &intent.commit_message)
            .unwrap();

        // Move the temporary branch back, leaving the published commit in its reflog.
        let moved = std::process::Command::new("git")
            .current_dir(&repo_path)
            .args(["update-ref", "HEAD", &base, &commit])
            .status()
            .unwrap();
        assert!(moved.success());
        assert_eq!(git.rev_parse(&repo_path, "HEAD").unwrap(), base);

        // Simulate a second prepared entry whose Git effect never happened.
        let mut pending = intent.clone();
        pending.intent_id = "ship-not-yet-created".into();
        pending.commit_message = "not yet\n\nCustos-Ship-Intent: ship-not-yet-created".into();
        repo.begin(&pending).unwrap();

        assert_eq!(reconcile_git_ship_intents_on_startup(&store).unwrap(), 1);
        assert_eq!(
            repo.get(&intent.intent_id).unwrap().unwrap().state,
            "completed"
        );
        assert_eq!(
            repo.get(&pending.intent_id).unwrap().unwrap().state,
            "prepared"
        );
        assert!(
            LocalShadowGitAdapter::show_note(&repo_path, "refs/notes/custos", &commit)
                .unwrap()
                .contains(&commit)
        );
    }
}
