use super::*;
use crate::SqliteTaskStore;
use custos_contracts::{CasPort, Task};

#[tokio::test]
async fn profile_snapshot_scrubs_secrets_includes_cas_and_datasets_and_restores() {
    let tmp = tempfile::tempdir().unwrap();
    let profile_dir = tmp.path().join("profile_src");
    fs::create_dir_all(&profile_dir).unwrap();
    let db_path = profile_dir.join("custos.db");
    let store = SqliteTaskStore::new(db_path.to_str().unwrap()).unwrap();

    // Seed non-secret task + secret credential row
    let task = Task::new("t-backup-1".into(), "Backup Verified Task".into());
    store.tasks().save_task(&task).unwrap();
    {
        let conn = store.db().lock().unwrap();
        conn.execute(
            "INSERT INTO client_api_keys (id, label, token_hash, token_prefix, created_at) VALUES ('k1', 'lbl', 'hash1', 'pref', '2026-01-01T00:00:00Z')",
            [],
        )
        .ok();
    }

    // Seed a CAS blob
    let cas_root = profile_dir.join("artifacts");
    let cas = crate::artifacts::FsArtifactStore::new(cas_root.clone());
    let cas_hash = cas.put(b"immutable cas payload", None).await.unwrap().hash;

    // Seed a dataset file
    let ds_dir = profile_dir.join("workbenches/quant/datasets");
    fs::create_dir_all(&ds_dir).unwrap();
    fs::write(ds_dir.join("prices.dat"), b"ohlcv-bytes").unwrap();
    fs::write(ds_dir.join("prices.meta.json"), b"{\"rows\":1}").unwrap();

    // Export portable snapshot (scrubs secrets by default)
    let archive_dir = tmp.path().join("archive");
    let manifest_val = store
        .db()
        .export_profile_snapshot(&archive_dir, &[cas_root], false)
        .unwrap();
    assert_eq!(manifest_val["cas_included"], true);
    assert_eq!(manifest_val["datasets_included"], true);
    assert_eq!(manifest_val["secrets_excluded"], true);

    // Restore into isolated directory
    let restored_dir = tmp.path().join("profile_restored");
    let report = restore_profile_snapshot(&archive_dir, &restored_dir).unwrap();
    assert_eq!(report["status"], "restored");
    assert_eq!(report["cas_files"], 1);
    assert_eq!(report["dataset_files"], 2);
    assert_eq!(report["requires_reauth"], true);

    // Verify restored task survives & CAS/dataset bytes match
    let restored_store =
        SqliteTaskStore::new(restored_dir.join("custos.db").to_str().unwrap()).unwrap();
    assert!(restored_store
        .tasks()
        .get_task("t-backup-1")
        .unwrap()
        .is_some());
    assert_eq!(
        fs::read(restored_dir.join("cas").join(&cas_hash)).unwrap(),
        b"immutable cas payload"
    );
    assert_eq!(
        fs::read(restored_dir.join("workbenches/quant/datasets/prices.dat")).unwrap(),
        b"ohlcv-bytes"
    );
}

#[test]
fn restore_rejects_corrupt_blob_and_leaves_no_partial_target() {
    let tmp = tempfile::tempdir().unwrap();
    let profile_dir = tmp.path().join("src");
    fs::create_dir_all(&profile_dir).unwrap();
    let store = SqliteTaskStore::new(profile_dir.join("custos.db").to_str().unwrap()).unwrap();
    let archive_dir = tmp.path().join("archive");
    store
        .db()
        .export_profile_snapshot(&archive_dir, &[], false)
        .unwrap();

    // Corrupt custos.db inside the archive
    fs::write(archive_dir.join("custos.db"), b"corrupted").unwrap();

    let target = tmp.path().join("restored_fail");
    let err = restore_profile_snapshot(&archive_dir, &target).unwrap_err();
    assert!(err.to_string().to_lowercase().contains("integrity"));
    assert!(
        !target.exists(),
        "failed restore must clean up partial target directory"
    );
}

#[test]
fn restore_rejects_unsupported_format_version() {
    let tmp = tempfile::tempdir().unwrap();
    let profile_dir = tmp.path().join("src");
    fs::create_dir_all(&profile_dir).unwrap();
    let store = SqliteTaskStore::new(profile_dir.join("custos.db").to_str().unwrap()).unwrap();
    let archive_dir = tmp.path().join("archive");
    let mut manifest = store
        .db()
        .export_profile_snapshot(&archive_dir, &[], false)
        .unwrap();
    manifest["format_version"] = 999.into();
    fs::write(archive_dir.join("manifest.json"), manifest.to_string()).unwrap();

    let target = tmp.path().join("restored_future");
    let err = restore_profile_snapshot(&archive_dir, &target).unwrap_err();
    assert!(err.to_string().contains("format_version"));
    assert!(!target.exists());
}

#[test]
fn restore_rejects_v2_manifest_missing_core_sqlite_database() {
    let tmp = tempfile::tempdir().unwrap();
    let profile_dir = tmp.path().join("src");
    fs::create_dir_all(&profile_dir).unwrap();
    let store = SqliteTaskStore::new(profile_dir.join("custos.db").to_str().unwrap()).unwrap();
    let cas_root = profile_dir.join("artifacts");
    fs::create_dir_all(&cas_root).unwrap();
    fs::write(cas_root.join("dummy"), b"cas").unwrap();
    let archive_dir = tmp.path().join("archive");
    let mut manifest = store
        .db()
        .export_profile_snapshot(&archive_dir, &[cas_root], false)
        .unwrap();

    // Drop custos.db from entries while leaving format_version=2 and any CAS entry intact.
    manifest["entries"]
        .as_array_mut()
        .unwrap()
        .retain(|e| e["rel_path"] != "custos.db");
    fs::write(archive_dir.join("manifest.json"), manifest.to_string()).unwrap();

    let target = tmp.path().join("restored_missing_core");
    let err = restore_profile_snapshot(&archive_dir, &target).unwrap_err();
    assert!(err.to_string().contains("custos.db"));
    assert!(!target.exists());

    // Empty entries list with current format_version must also fail closed.
    manifest["entries"] = serde_json::json!([]);
    fs::write(archive_dir.join("manifest.json"), manifest.to_string()).unwrap();
    let target_empty = tmp.path().join("restored_empty_entries");
    let err_empty = restore_profile_snapshot(&archive_dir, &target_empty).unwrap_err();
    assert!(err_empty.to_string().contains("custos.db"));
    assert!(!target_empty.exists());
}
