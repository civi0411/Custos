use super::StoragePruneOptions;
use crate::SqliteTaskStore;
use custos_contracts::Task;

#[test]
fn maintenance_prunes_expired_commands_outbox_and_cascades_task_delete() {
    let store = SqliteTaskStore::new_in_memory().unwrap();
    let task = Task::new("t-clean-1".into(), "Cleanable Task".into());
    store.tasks().save_task(&task).unwrap();
    let now_iso = chrono::Utc::now().to_rfc3339();
    let cas_hash = "a".repeat(64);
    {
        let conn = store.db.lock().unwrap();
        conn.execute(
            "INSERT INTO command_ledger (command_id, method, payload_digest, result_json, created_at, expires_at, state, expires_at_ms) VALUES ('c1', 'v1.system.metrics', 'd', '{}', '2020-01-01T00:00:00Z', '2020-01-02T00:00:00Z', 'completed', 1000)",
            [],
        ).unwrap();
        conn.execute(
            "INSERT INTO outbox_messages (id, topic, payload, status, created_at, retry_count) VALUES ('om_done_old', 'provider.models.probed', '{}', 'published', '2020-01-01T00:00:00Z', 0)",
            [],
        ).unwrap();
        conn.execute(
            "INSERT INTO outbox_messages (id, topic, payload, status, created_at, retry_count) VALUES ('om_done_fresh', 'provider.models.probed', '{}', 'published', ?1, 0)",
            [&now_iso],
        ).unwrap();
        conn.execute(
            "INSERT INTO outbox_messages (id, topic, payload, status, created_at, retry_count) VALUES ('om_uncertain', 'provider.models.probed', '{}', 'uncertain', '2020-01-01T00:00:00Z', 0)",
            [],
        ).unwrap();
        conn.execute(
            "INSERT INTO outbox_messages (id, topic, payload, status, created_at, retry_count) VALUES ('om_pending', 'assistant.draft.saved', '{}', 'pending', '2020-01-01T00:00:00Z', 0)",
            [],
        ).unwrap();
        conn.execute(
            "INSERT INTO cas_blobs (sha256, size_bytes, pin_count, last_accessed_at, created_at) VALUES (?1, 10, 1, 1000, 1000)",
            [&cas_hash],
        ).unwrap();
        conn.execute(
            "INSERT INTO artifact_versions (artifact_id, version, artifact_path, kind, title, cas_sha256, size_bytes, task_id, created_at) VALUES ('art-1', 1, 'notes/a.md', 'document', 'A', ?1, 10, 't-clean-1', 1000)",
            [&cas_hash],
        ).unwrap();
    }
    let before = store.maintenance().storage_stats().unwrap();
    assert_eq!(before.command_ledger_expired, 1);
    assert_eq!(before.outbox_messages, 4);

    let rep = store
        .maintenance()
        .prune_storage(&StoragePruneOptions {
            prune_expired_commands: true,
            prune_outbox_messages: true,
            prune_telemetry_older_than_days: Some(14),
            vacuum: true,
            ..Default::default()
        })
        .unwrap();
    assert_eq!(rep.commands_deleted, 1);
    assert_eq!(
        store
            .maintenance()
            .storage_stats()
            .unwrap()
            .command_ledger_expired,
        0
    );
    assert!(matches!(
        store
            .command_ledger()
            .admit("c1", "v1.system.metrics", "d", None, 2_000, 1_000)
            .unwrap(),
        custos_contracts::CommandAdmission::Conflict(msg) if msg.contains("expired")
    ));
    // Only om_done_old is pruned; fresh published, uncertain, and pending must survive.
    assert_eq!(rep.outbox_messages_deleted, 1);
    assert_eq!(
        store.maintenance().storage_stats().unwrap().outbox_messages,
        3
    );
    assert!(rep.vacuumed);

    assert!(store
        .maintenance()
        .delete_task_cascade("t-clean-1")
        .unwrap());
    assert!(store.tasks().get_task("t-clean-1").unwrap().is_none());
    let pin_count: i64 = store
        .db
        .lock()
        .unwrap()
        .query_row(
            "SELECT pin_count FROM cas_blobs WHERE sha256 = ?1",
            [&cas_hash],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(
        pin_count, 0,
        "task delete must unpin artifact_versions CAS blob"
    );
}

#[test]
fn maintenance_prunes_all_supervision_telemetry_tables_preserving_active_runs() {
    let store = SqliteTaskStore::new_in_memory().unwrap();
    {
        let conn = store.db.lock().unwrap();
        conn.execute(
            "INSERT INTO supervision_logs (id, run_id, timestamp_ms, level, message, metadata_json) VALUES ('l1', 'r1', 1000, 'info', 'old', '{}')",
            [],
        ).unwrap();
        conn.execute(
            "INSERT INTO run_step_spans (id, run_id, kind, name, status, started_at_ms, metadata_json) VALUES ('s1', 'r1', 'step', 'old', 'success', 1000, '{}')",
            [],
        ).unwrap();
        conn.execute(
            "INSERT INTO supervision_errors (id, run_id, error_type, message, agent, signature_hash, timestamp_ms) VALUES ('e1', 'r1', 'err', 'boom', 'bot', 'sig', 1000)",
            [],
        ).unwrap();
        conn.execute(
            "INSERT INTO supervision_findings (id, run_id, kind, severity, message, created_at_ms) VALUES ('f1', 'r1', 'stall', 'warning', 'slow', 1000)",
            [],
        ).unwrap();
        conn.execute(
            "INSERT INTO supervision_runs (run_id, agent, status, started_at_ms, ended_at_ms, usage_measurement_json, updated_at_ms) VALUES ('r1', 'bot', 'success', 900, 1000, '{}', 1000)",
            [],
        ).unwrap();
        conn.execute(
            "INSERT INTO supervision_runs (run_id, agent, status, started_at_ms, ended_at_ms, usage_measurement_json, updated_at_ms) VALUES ('r_live', 'bot', 'running', 900, NULL, '{}', 1000)",
            [],
        ).unwrap();
    }

    let rep = store
        .maintenance()
        .prune_storage(&StoragePruneOptions {
            prune_telemetry_older_than_days: Some(7),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(rep.telemetry_deleted, 5);

    let conn = store.db.lock().unwrap();
    let remaining_runs: i64 = conn
        .query_row("SELECT COUNT(*) FROM supervision_runs", [], |r| r.get(0))
        .unwrap();
    assert_eq!(remaining_runs, 1);
}

#[tokio::test]
async fn cas_gc_preserves_session_file_snapshots() {
    use custos_contracts::CasPort;
    let tmp = tempfile::tempdir().unwrap();
    let cas_root = tmp.path().join("cas");
    let store = SqliteTaskStore::new_in_memory().unwrap();
    let cas = crate::artifacts::FsArtifactStore::new(cas_root.clone());
    let snap_hash = cas.put(b"rewind snapshot bytes", None).await.unwrap().hash;
    let unpinned_hash = cas.put(b"unpinned blob bytes", None).await.unwrap().hash;
    {
        let conn = store.db.lock().unwrap();
        conn.execute(
            "INSERT INTO session_file_snapshots (id, session_id, turn_id, workspace_id, workspace_root, kind, rel_path, before_kind, before_hash, after_kind, after_hash, created_at) VALUES ('fs-1', 's-snap', 't-1', 'ws-1', '/tmp', 'tool', 'a.rs', 'blob', ?1, 'absent', NULL, '2026-01-01T00:00:00Z')",
            [&snap_hash],
        ).unwrap();
    }

    let _reclaimed = store
        .sovereign_spine()
        .enforce_cas_quota(&[cas_root], 0, 3600)
        .unwrap();
    assert!(
        cas.exists(&snap_hash).await.unwrap(),
        "live rewind snapshot must survive CAS GC"
    );
    assert!(
        !cas.exists(&unpinned_hash).await.unwrap(),
        "unpinned blob must be evicted under zero budget"
    );
}
