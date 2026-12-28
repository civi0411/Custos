use super::*;
use crate::SqliteTaskStore;
use custos_contracts::ArtifactLineageNode;

fn sample_record(id: &str, version: u32, ws: &str, hash: &str) -> ArtifactVersionRecord {
    ArtifactVersionRecord {
        artifact_id: id.into(),
        version,
        artifact_path: format!("artifacts/{id}.react"),
        kind: "react".into(),
        domain: Some("coding.component".into()),
        title: "Component".into(),
        language: Some("tsx".into()),
        mime: Some("text/tsx".into()),
        cas_sha256: hash.into(),
        size_bytes: 128,
        structured_json: None,
        digest: Some("Short digest".into()),
        source_urr: None,
        profile_id: None,
        project_id: None,
        workspace_id: Some(ws.into()),
        session_id: Some("ses_1".into()),
        task_id: Some("task_1".into()),
        room_id: None,
        run_id: Some("run_1".into()),
        workbench_id: Some("coding".into()),
        author: "agent".into(),
        author_persona_id: None,
        created_at: 100 + version as i64,
    }
}

#[test]
fn corrupt_artifact_metadata_is_reported_instead_of_hidden() {
    let store = SqliteTaskStore::new_in_memory().unwrap();
    let spine = store.sovereign_spine();
    spine
        .insert_artifact_version(&sample_record("broken", 1, "ws_a", &"a".repeat(64)))
        .unwrap();
    store
        .db()
        .lock()
        .unwrap()
        .execute(
            "UPDATE artifact_versions SET title = X'00' WHERE artifact_id = 'broken'",
            [],
        )
        .unwrap();

    assert!(spine
        .list_artifact_versions_scoped(&ArtifactScopeFilter {
            workspace_id: Some("ws_a".into()),
            limit: 10,
            ..Default::default()
        })
        .is_err());
}

#[test]
fn artifact_versions_crud_scope_and_pin_cleanup() {
    let store = SqliteTaskStore::new_in_memory().unwrap();
    let spine = store.sovereign_spine();
    let shared = store.shared_capabilities();
    let hash1 = "a".repeat(64);
    let hash2 = "b".repeat(64);

    shared
        .record_artifact_lineage(&ArtifactLineageNode {
            artifact_path: "artifacts/comp-1.react".into(),
            version: 1,
            content_hash: hash1.clone(),
            produced_by_run_id: Some("run_1".into()),
            parent_version_hash: None,
            timestamp: 101,
        })
        .unwrap();
    spine
        .insert_artifact_version(&sample_record("comp-1", 1, "ws_a", &hash1))
        .unwrap();
    spine
        .insert_artifact_version(&sample_record("comp-1", 2, "ws_a", &hash2))
        .unwrap();

    let latest = spine.get_artifact_version("comp-1", None).unwrap().unwrap();
    assert_eq!(latest.version, 2);
    assert_eq!(latest.cas_sha256, hash2);

    let v1 = spine
        .get_artifact_version("comp-1", Some(1))
        .unwrap()
        .unwrap();
    assert_eq!(v1.cas_sha256, hash1);

    // Reaper pin check via artifact_lineage
    assert!(shared
        .list_pinned_content_hashes()
        .unwrap()
        .contains(&hash1));

    let scoped_a = spine
        .list_artifact_versions_scoped(&ArtifactScopeFilter {
            workspace_id: Some("ws_a".into()),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(scoped_a.len(), 1);
    assert_eq!(scoped_a[0].version, 2);

    let scoped_b = spine
        .list_artifact_versions_scoped(&ArtifactScopeFilter {
            workspace_id: Some("ws_b".into()),
            ..Default::default()
        })
        .unwrap();
    assert!(scoped_b.is_empty());

    let deleted = spine
        .delete_artifacts_by_scope(Some("ws_a"), None, None)
        .unwrap();
    assert_eq!(deleted, 2);
    assert!(spine
        .get_artifact_version("comp-1", None)
        .unwrap()
        .is_none());
    assert!(!shared
        .list_pinned_content_hashes()
        .unwrap()
        .contains(&hash1));
}

#[test]
fn append_artifact_version_allocates_immutable_version_and_lineage_atomically() {
    let store = SqliteTaskStore::new_in_memory().unwrap();
    let spine = store.sovereign_spine();
    let first_hash = "c".repeat(64);
    let second_hash = "d".repeat(64);
    let first = sample_record("append-artifact", 0, "ws_a", &first_hash);
    let (first, first_parent) = spine.append_artifact_version(first).unwrap();
    assert_eq!(first.version, 1);
    assert!(first_parent.is_none());

    let second = sample_record("append-artifact", 0, "ws_a", &second_hash);
    let (second, parent) = spine.append_artifact_version(second).unwrap();
    assert_eq!(second.version, 2);
    assert_eq!(parent.as_deref(), Some(first_hash.as_str()));

    let lineage = store
        .shared_capabilities()
        .list_artifact_lineage(&second.artifact_path)
        .unwrap();
    assert_eq!(lineage.len(), 2);
    assert_eq!(lineage[0].content_hash, first_hash);
    assert_eq!(lineage[1].content_hash, second_hash);
    assert_eq!(
        lineage[1].parent_version_hash.as_deref(),
        Some(first.cas_sha256.as_str())
    );
}

#[test]
fn scoped_list_and_room_delete_preserve_peer_versions_kv_and_monotonic_version_numbers() {
    let store = SqliteTaskStore::new_in_memory().unwrap();
    let spine = store.sovereign_spine();
    let h1 = "1".repeat(64);
    let h2 = "2".repeat(64);
    let h3 = "3".repeat(64);

    let mut r1 = sample_record("shared-id", 0, "ws_s0", &h1);
    r1.room_id = Some("room_x".into());
    let (v1, _) = spine.append_artifact_version(r1).unwrap();
    assert_eq!(v1.version, 1);

    let mut r2 = sample_record("shared-id", 0, "ws_s0", &h2);
    r2.room_id = Some("room_y".into());
    let (v2, _) = spine.append_artifact_version(r2).unwrap();
    assert_eq!(v2.version, 2);

    spine.set_artifact_kv("shared-id", "flag", "1").unwrap();

    let x_list = spine
        .list_artifact_versions_scoped(&ArtifactScopeFilter {
            workspace_id: Some("ws_s0".into()),
            room_id: Some("room_x".into()),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(x_list.len(), 1);
    assert_eq!(x_list[0].version, 1);

    assert_eq!(
        spine
            .delete_artifacts_by_scope(None, None, Some("room_y"))
            .unwrap(),
        1
    );
    assert_eq!(
        spine.get_artifact_kv("shared-id", "flag").unwrap(),
        Some("1".into())
    );
    let surviving_lineage = store
        .shared_capabilities()
        .list_artifact_lineage(&v1.artifact_path)
        .unwrap();
    assert_eq!(surviving_lineage.len(), 1);
    assert_eq!(surviving_lineage[0].version, 1);

    // Purged version 2 must never be reused.
    let mut r3 = sample_record("shared-id", 0, "ws_s0", &h3);
    r3.room_id = Some("room_z".into());
    let (v3, _) = spine.append_artifact_version(r3).unwrap();
    assert_eq!(v3.version, 3);
}

#[test]
fn prepared_artifact_append_fences_stale_head_and_consumes_cas_intent_atomically() {
    let store = SqliteTaskStore::new_in_memory().unwrap();
    let spine = store.sovereign_spine();
    let first_hash = "e".repeat(64);
    let (first, _) = spine
        .append_artifact_version(sample_record("prepared-artifact", 0, "ws_a", &first_hash))
        .unwrap();

    let second_hash = "f".repeat(64);
    let publication_id = "caspub_test_stale_head";
    spine
        .begin_cas_publication(publication_id, &second_hash, 23)
        .unwrap();
    assert!(matches!(
        spine.begin_cas_publication(publication_id, &second_hash, 24),
        Err(DomainError::Conflict(_))
    ));
    let mut second = sample_record("prepared-artifact", 0, "ws_a", &second_hash);
    second.size_bytes = 23;
    assert!(spine
        .append_prepared_artifact_version(second.clone(), publication_id, Some(9))
        .is_err());
    assert!(spine
        .list_pinned_cas_hashes()
        .unwrap()
        .contains(&second_hash));

    let (second, parent) = spine
        .append_prepared_artifact_version(second, publication_id, Some(first.version))
        .unwrap();
    assert_eq!(second.version, first.version + 1);
    assert_eq!(parent.as_deref(), Some(first_hash.as_str()));
    assert!(spine
        .list_pinned_cas_hashes()
        .unwrap()
        .contains(&second_hash));
    assert!(spine
        .append_prepared_artifact_version(
            sample_record("prepared-artifact", 0, "ws_a", &second_hash),
            publication_id,
            Some(second.version),
        )
        .is_err());
    assert!(store
        .shared_capabilities()
        .list_pinned_content_hashes()
        .unwrap()
        .contains(&second_hash));
}

#[tokio::test]
async fn stale_cas_intent_is_released_inside_gc_transaction() {
    use crate::artifacts::{ArtifactStore, FsArtifactStore};

    let db_root = tempfile::tempdir().unwrap();
    let db_path = db_root.path().join("cas-gc-restart.sqlite");
    let store = SqliteTaskStore::new(db_path.to_str().unwrap()).unwrap();
    let spine = store.sovereign_spine();
    let root = tempfile::tempdir().unwrap();
    let cas = FsArtifactStore::new(root.path().to_path_buf());
    let artifact = cas.put(b"uncommitted artifact", None).await.unwrap();
    spine
        .begin_cas_publication("caspub_stale_gc_test", &artifact.hash, artifact.size_bytes)
        .unwrap();
    assert!(spine
        .list_pinned_cas_hashes()
        .unwrap()
        .contains(&artifact.hash));

    store
        .db()
        .lock()
        .unwrap()
        .execute(
            "UPDATE cas_publication_intents SET created_at = 0 WHERE id = ?1",
            ["caspub_stale_gc_test"],
        )
        .unwrap();
    drop(store);
    let reopened = SqliteTaskStore::new(db_path.to_str().unwrap()).unwrap();
    let spine = reopened.sovereign_spine();
    assert!(spine
        .list_pinned_cas_hashes()
        .unwrap()
        .contains(&artifact.hash));
    let reclaimed = spine
        .enforce_cas_quota(&[root.path().to_path_buf()], 0, 1)
        .unwrap();

    assert!(reclaimed >= artifact.size_bytes);
    assert!(!spine
        .list_pinned_cas_hashes()
        .unwrap()
        .contains(&artifact.hash));
    assert!(cas.get(&artifact.hash).await.unwrap().is_none());
}

#[tokio::test]
async fn concurrent_publishers_and_gc_keep_old_and_winning_bytes_readable() {
    use crate::artifacts::{ArtifactStore, FsArtifactStore};
    use std::sync::{Arc, Barrier};

    let db_root = tempfile::tempdir().unwrap();
    let db_path = db_root.path().join("artifact-race.sqlite");
    let store = Arc::new(SqliteTaskStore::new(db_path.to_str().unwrap()).unwrap());
    let spine = store.sovereign_spine();
    let cas_root = tempfile::tempdir().unwrap();
    let cas = Arc::new(FsArtifactStore::new(cas_root.path().to_path_buf()));

    let old_bytes = b"artifact version one";
    let old_blob = cas.put(old_bytes, None).await.unwrap();
    let mut old_record = sample_record("artifact-race", 0, "workspace-race", &old_blob.hash);
    old_record.size_bytes = old_blob.size_bytes;
    let (old_record, _) = spine.append_artifact_version(old_record).unwrap();

    let candidates = [
        b"publisher alpha payload".as_slice(),
        b"publisher beta payload".as_slice(),
    ];
    let mut publications = Vec::new();
    for (index, bytes) in candidates.iter().enumerate() {
        let blob = cas.put(bytes, None).await.unwrap();
        let id = format!("race-intent-{index}");
        spine
            .begin_cas_publication(&id, &blob.hash, blob.size_bytes)
            .unwrap();
        let mut record = sample_record("artifact-race", 0, "workspace-race", &blob.hash);
        record.size_bytes = blob.size_bytes;
        publications.push((id, record));
    }

    let start = Arc::new(Barrier::new(3));
    let expected_version = old_record.version;
    let mut writers = Vec::new();
    for (id, record) in publications {
        let repository = store.sovereign_spine().clone();
        let barrier = start.clone();
        writers.push(tokio::task::spawn_blocking(move || {
            barrier.wait();
            repository.append_prepared_artifact_version(record, &id, Some(expected_version))
        }));
    }
    let gc_repository = store.sovereign_spine().clone();
    let gc_root = cas_root.path().to_path_buf();
    let gc_barrier = start.clone();
    let gc = tokio::task::spawn_blocking(move || {
        gc_barrier.wait();
        gc_repository.enforce_cas_quota(&[gc_root], 0, 3600)
    });
    let mut results = Vec::new();
    for writer in writers {
        results.push(writer.await.unwrap());
    }
    let gc_result = gc.await.unwrap().unwrap();
    assert_eq!(gc_result, 0);
    let mut successes = results
        .into_iter()
        .filter_map(|result| result.ok())
        .collect::<Vec<_>>();
    assert_eq!(successes.len(), 1);
    let (winner, parent) = successes.pop().unwrap();
    assert_eq!(winner.version, old_record.version + 1);
    assert_eq!(parent.as_deref(), Some(old_blob.hash.as_str()));

    let old_loaded = spine
        .get_artifact_version("artifact-race", Some(old_record.version))
        .unwrap()
        .unwrap();
    assert_eq!(
        cas.get(&old_loaded.cas_sha256).await.unwrap().unwrap(),
        old_bytes
    );
    let winner_loaded = spine
        .get_artifact_version("artifact-race", Some(winner.version))
        .unwrap()
        .unwrap();
    let winning_bytes = cas.get(&winner_loaded.cas_sha256).await.unwrap().unwrap();
    assert!(candidates.contains(&winning_bytes.as_slice()));

    // The losing publisher's unconsumed intent remains a pin for later recovery.
    assert_eq!(spine.list_pinned_cas_hashes().unwrap().len(), 3);
}

#[tokio::test]
async fn prepared_publication_survives_reopen_and_append_rollback_keeps_blob_pinned() {
    use crate::artifacts::{ArtifactStore, FsArtifactStore};

    let root = tempfile::tempdir().unwrap();
    let db_path = root.path().join("publication-recovery.sqlite");
    let cas_root = root.path().join("cas");
    let cas = FsArtifactStore::new(cas_root.clone());
    let bytes = b"bytes written before the process stopped";
    let blob = cas.put(bytes, None).await.unwrap();
    let intent_id = "caspub-reopen-rollback";

    {
        let store = SqliteTaskStore::new(db_path.to_str().unwrap()).unwrap();
        let spine = store.sovereign_spine();
        spine
            .begin_cas_publication(intent_id, &blob.hash, blob.size_bytes)
            .unwrap();
        store
            .db()
            .lock()
            .unwrap()
            .execute_batch(
                "CREATE TRIGGER fail_artifact_lineage BEFORE INSERT ON artifact_lineage
                     BEGIN SELECT RAISE(ABORT, 'injected lineage failure'); END;",
            )
            .unwrap();
        let mut record = sample_record("publication-recovery", 0, "workspace-recovery", &blob.hash);
        record.size_bytes = blob.size_bytes;
        assert!(spine
            .append_prepared_artifact_version(record, intent_id, None)
            .is_err());
        assert!(spine
            .get_artifact_version("publication-recovery", None)
            .unwrap()
            .is_none());
        assert!(spine.list_pinned_cas_hashes().unwrap().contains(&blob.hash));
    }

    // Reopen after an append transaction failed, then retry from the durable intent.
    let reopened = SqliteTaskStore::new(db_path.to_str().unwrap()).unwrap();
    let spine = reopened.sovereign_spine();
    spine
        .begin_cas_publication(intent_id, &blob.hash, blob.size_bytes)
        .unwrap();
    assert_eq!(
        spine
            .enforce_cas_quota(std::slice::from_ref(&cas_root), 0, 3_600)
            .unwrap(),
        0,
        "a reopened intent must keep the pre-appended CAS blob pinned"
    );
    let pin_count: i64 = reopened
        .db()
        .lock()
        .unwrap()
        .query_row(
            "SELECT pin_count FROM cas_blobs WHERE sha256 = ?1",
            [&blob.hash],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(pin_count, 1, "intent replay must not add another CAS pin");
    reopened
        .db()
        .lock()
        .unwrap()
        .execute_batch("DROP TRIGGER fail_artifact_lineage;")
        .unwrap();
    let mut record = sample_record("publication-recovery", 0, "workspace-recovery", &blob.hash);
    record.size_bytes = blob.size_bytes;
    let (published, _) = spine
        .append_prepared_artifact_version(record, intent_id, None)
        .unwrap();
    assert_eq!(published.version, 1);
    assert_eq!(
        cas.get(&published.cas_sha256).await.unwrap().unwrap(),
        bytes
    );
    assert!(spine.list_pinned_cas_hashes().unwrap().contains(&blob.hash));
}

#[test]
fn artifact_kv_roundtrip_and_five_mib_quota_enforcement() {
    let store = SqliteTaskStore::new_in_memory().unwrap();
    let spine = store.sovereign_spine();

    assert_eq!(spine.get_artifact_kv("art-kv-1", "state").unwrap(), None);
    spine
        .set_artifact_kv("art-kv-1", "state", r#"{"step":1}"#)
        .unwrap();
    assert_eq!(
        spine
            .get_artifact_kv("art-kv-1", "state")
            .unwrap()
            .as_deref(),
        Some(r#"{"step":1}"#)
    );

    let too_large = "x".repeat(MAX_ARTIFACT_KV_TOTAL_BYTES + 1);
    let err = spine
        .set_artifact_kv("art-kv-1", "overflow", &too_large)
        .unwrap_err();
    assert!(err.to_string().contains("quota exceeded"));
}

#[test]
fn append_cannot_extend_an_artifact_from_another_workspace() {
    let store = SqliteTaskStore::new_in_memory().unwrap();
    let spine = store.sovereign_spine();
    let first = sample_record("shared-title", 0, "workspace-a", &"a".repeat(64));
    let second = sample_record("shared-title", 0, "workspace-b", &"b".repeat(64));
    let mut foreign_path = sample_record("different-id", 0, "workspace-b", &"c".repeat(64));
    foreign_path.artifact_path = first.artifact_path.clone();
    let mut missing_workspace = sample_record("shared-title", 0, "workspace-a", &"d".repeat(64));
    missing_workspace.workspace_id = None;
    missing_workspace.artifact_path = "artifacts/unscoped.react".into();
    spine.append_artifact_version(first).unwrap();

    let error = spine.append_artifact_version(second).unwrap_err();
    assert!(error.to_string().contains("another workspace"));
    assert!(matches!(
        spine.append_artifact_version(foreign_path),
        Err(DomainError::Conflict(_))
    ));
    assert!(matches!(
        spine.append_artifact_version(missing_workspace),
        Err(DomainError::Conflict(_))
    ));
    let versions = spine.list_artifact_versions_for_id("shared-title").unwrap();
    assert_eq!(versions.len(), 1);
    assert_eq!(versions[0].workspace_id.as_deref(), Some("workspace-a"));
}

#[test]
fn prepared_publication_receipt_replays_exact_version_and_fences_payload_reuse() {
    let store = SqliteTaskStore::new_in_memory().unwrap();
    let spine = store.sovereign_spine();
    let bytes = b"idempotent artifact publication";
    let hash = custos_contracts::digest(bytes);
    let publication_id = "caspub_receipt_replay";
    spine
        .begin_cas_publication(publication_id, &hash, bytes.len() as u64)
        .unwrap();
    let mut record = sample_record("receipt-replay", 0, "workspace-replay", &hash);
    record.size_bytes = bytes.len() as u64;

    let (first, first_parent) = spine
        .append_prepared_artifact_version(record.clone(), publication_id, None)
        .unwrap();
    spine
        .begin_cas_publication(publication_id, &hash, bytes.len() as u64)
        .unwrap();
    let (replayed, replay_parent) = spine
        .append_prepared_artifact_version(record.clone(), publication_id, None)
        .unwrap();
    assert_eq!(replayed, first);
    assert_eq!(replay_parent, first_parent);
    assert_eq!(
        spine
            .list_artifact_versions_for_id("receipt-replay")
            .unwrap()
            .len(),
        1
    );
    let pin_count: i64 = store
        .db()
        .lock()
        .unwrap()
        .query_row(
            "SELECT pin_count FROM cas_blobs WHERE sha256 = ?1",
            [&hash],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(pin_count, 1, "receipt replay must not add another CAS pin");

    record.title = "different payload".into();
    let conflict = spine.append_prepared_artifact_version(record, publication_id, None);
    assert!(conflict
        .unwrap_err()
        .to_string()
        .contains("reused with different content or scope"));
}
