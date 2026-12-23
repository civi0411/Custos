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
            expected_tree_oid: None,
            subject: "Ship reviewed change".into(),
            body: None,
            session_id: None,
            evidence_digest: None,
            study_id: None,
            actor_summary: None,
            approval_grant_id: None,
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
            expected_tree_oid: None,
            subject: "Ship stale review".into(),
            body: None,
            session_id: None,
            evidence_digest: None,
            study_id: None,
            actor_summary: None,
            approval_grant_id: None,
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
            expected_tree_oid: None,
            subject: "feat: ship clean".into(),
            body: None,
            session_id: Some("sess_9".into()),
            evidence_digest: Some(format!("sha256:{}", "0".repeat(64))),
            study_id: None,
            actor_summary: Some("human+agent".into()),
            approval_grant_id: None,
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
        expected_tree_oid: Some(git.worktree_tree_oid(tmp.path()).unwrap()),
        subject: "feat: durable ship".into(),
        body: None,
        session_id: Some("session-durable".into()),
        evidence_digest: None,
        study_id: None,
        actor_summary: None,
        approval_grant_id: None,
    };
    let store = SqliteTaskStore::new_in_memory().unwrap();
    let index_path = tmp.path().join(".git/index");
    let index_before = std::fs::read(&index_path).unwrap();

    let first = ship_clean_commit_durable(&git, &store, &request).unwrap();
    assert!(first.intent_id.is_some());
    let pin_ref = format!(
        "refs/custos/ship-intents/{}",
        first.intent_id.as_deref().unwrap()
    );
    assert_eq!(
        git.rev_parse(tmp.path(), &pin_ref).unwrap(),
        first.commit_oid
    );
    let expected_tree = request.expected_tree_oid.as_deref().unwrap();
    assert_eq!(first.tree_oid.as_deref(), Some(expected_tree));
    assert_eq!(
        git.rev_parse(tmp.path(), &format!("{}^{{tree}}", first.commit_oid))
            .unwrap(),
        expected_tree
    );
    assert_eq!(std::fs::read(index_path).unwrap(), index_before);
    assert_eq!(
        ship_clean_commit_durable(&git, &store, &request)
            .unwrap()
            .commit_oid,
        first.commit_oid
    );

    use std::process::Command;
    let moved_head = Command::new("git")
        .current_dir(tmp.path())
        .args([
            "update-ref",
            "HEAD",
            request.expected_head_oid.as_deref().unwrap(),
            &first.commit_oid,
        ])
        .status()
        .unwrap();
    assert!(moved_head.success());
    std::fs::write(tmp.path().join("later.txt"), "later\n").unwrap();
    git.create_clean_commit(tmp.path(), "later unrelated commit")
        .unwrap();
    let expired_reflogs = Command::new("git")
        .current_dir(tmp.path())
        .args(["reflog", "expire", "--expire=now", "--all"])
        .status()
        .unwrap();
    assert!(expired_reflogs.success());
    let gc = Command::new("git")
        .current_dir(tmp.path())
        .args(["gc", "--prune=now"])
        .status()
        .unwrap();
    assert!(gc.success());
    assert_eq!(
        git.rev_parse(tmp.path(), &pin_ref).unwrap(),
        first.commit_oid
    );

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

#[test]
fn durable_ship_rejects_worktree_changes_after_tree_review() {
    let tmp = tempfile::tempdir().unwrap();
    LocalShadowGitAdapter::init_test_repo(tmp.path()).unwrap();
    let git = LocalShadowGitAdapter::new();
    std::fs::write(tmp.path().join("README.md"), "base\n").unwrap();
    let base = git.create_clean_commit(tmp.path(), "init").unwrap();
    std::fs::write(tmp.path().join("README.md"), "reviewed\n").unwrap();
    let reviewed_tree = git.worktree_tree_oid(tmp.path()).unwrap();
    std::fs::write(tmp.path().join("README.md"), "changed after review\n").unwrap();

    let request = ShipProjectionRequest {
        workspace_root: tmp.path().to_string_lossy().into_owned(),
        expected_head_oid: Some(base.clone()),
        expected_tree_oid: Some(reviewed_tree),
        subject: "feat: reject stale tree review".into(),
        body: None,
        session_id: None,
        evidence_digest: None,
        study_id: None,
        actor_summary: Some("human".into()),
        approval_grant_id: None,
    };
    let store = SqliteTaskStore::new_in_memory().unwrap();
    let error = ship_clean_commit_durable(&git, &store, &request).unwrap_err();

    assert!(error
        .to_string()
        .contains("worktree changed from reviewed tree"));
    assert_eq!(git.rev_parse(tmp.path(), "HEAD").unwrap(), base);
    let pending = GitShipRepository::new(store.db().clone())
        .list_incomplete()
        .unwrap();
    assert_eq!(pending.len(), 1);
    assert_eq!(pending[0].state, "prepared");
}
