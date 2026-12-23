use super::*;

#[test]
fn hot_backup_exports_workbench_rows_and_preserves_existing_snapshots() {
    let profile = tempfile::tempdir().unwrap();
    let db_path = profile.path().join("custos.db");
    let db = DbConnection::open(db_path.to_str().unwrap()).unwrap();
    let (writer, _) = db.open_workbench_writer("research").unwrap();
    writer
        .lock()
        .unwrap()
        .execute_batch(
            "CREATE TABLE samples (title TEXT); INSERT INTO samples VALUES ('original');",
        )
        .unwrap();

    let destination = profile.path().join("snapshots/first");
    let receipt = db.export_hot_backup(&destination).unwrap();
    assert_eq!(receipt["files"].as_array().unwrap().len(), 2);
    let manifest = std::fs::read(destination.join("manifest.json")).unwrap();
    assert_eq!(
        serde_json::from_slice::<serde_json::Value>(&manifest).unwrap(),
        receipt
    );

    writer
        .lock()
        .unwrap()
        .execute("UPDATE samples SET title = 'new'", [])
        .unwrap();
    assert!(matches!(
        db.export_hot_backup(&destination),
        Err(DomainError::Conflict(_))
    ));
    assert_eq!(
        std::fs::read(destination.join("manifest.json")).unwrap(),
        manifest
    );
    let snapshot = Connection::open(destination.join("wb_research.sqlite")).unwrap();
    let title: String = snapshot
        .query_row("SELECT title FROM samples", [], |row| row.get(0))
        .unwrap();
    assert_eq!(title, "original");
}

#[test]
fn workbench_storage_is_scoped_to_each_profile_and_rejects_noncanonical_ids() {
    let profiles = tempfile::tempdir().unwrap();
    let first_path = profiles.path().join("profile-a/custos.db");
    let second_path = profiles.path().join("profile-b/custos.db");
    let first = DbConnection::open(first_path.to_str().unwrap()).unwrap();
    let second = DbConnection::open(second_path.to_str().unwrap()).unwrap();

    let (first_repo, _) = first.open_workbench_writer("research").unwrap();
    let (second_repo, _) = second.open_workbench_writer("research").unwrap();
    first_repo
        .lock()
        .unwrap()
        .execute_batch(
            "CREATE TABLE profile_value (value TEXT); INSERT INTO profile_value VALUES ('a');",
        )
        .unwrap();
    second_repo
        .lock()
        .unwrap()
        .execute_batch(
            "CREATE TABLE profile_value (value TEXT); INSERT INTO profile_value VALUES ('b');",
        )
        .unwrap();

    let read_value = |writer: &Arc<Mutex<Connection>>| {
        writer
            .lock()
            .unwrap()
            .query_row("SELECT value FROM profile_value", [], |row| {
                row.get::<_, String>(0)
            })
            .unwrap()
    };
    assert_eq!(read_value(&first_repo), "a");
    assert_eq!(read_value(&second_repo), "b");
    assert_ne!(
        first.workbench_db_path("research"),
        second.workbench_db_path("research")
    );
    assert_eq!(first.workbench_db_path("research/../../other"), None);
    assert!(first.open_workbench_writer("research/../../other").is_err());
}

#[test]
fn snapshots_restore_core_and_workbench_after_import() {
    let live = tempfile::tempdir().unwrap();
    let backup = tempfile::tempdir().unwrap();
    let live_path = live.path().join("custos.db");
    let backup_path = backup.path().join("custos.db");
    let db = DbConnection::open(live_path.to_str().unwrap()).unwrap();
    let (writer, _) = db.open_workbench_writer("research").unwrap();
    db.lock()
        .unwrap()
        .execute_batch(
            "CREATE TABLE recovery_fixture (id INTEGER PRIMARY KEY, value TEXT);
             INSERT INTO recovery_fixture VALUES (1, 'source');",
        )
        .unwrap();
    writer
        .lock()
        .unwrap()
        .execute_batch("CREATE TABLE recovery_fixture (id INTEGER PRIMARY KEY, value TEXT);")
        .unwrap();
    db.migrate_legacy_workbench_tables(&writer, &["recovery_fixture"])
        .unwrap();

    // Snapshot both files with writes paused, including committed WAL pages.
    let relative_workbench = db.workbench_db_path("research").unwrap();
    let backup_workbench = backup
        .path()
        .join(relative_workbench.strip_prefix(live.path()).unwrap());
    std::fs::create_dir_all(backup_workbench.parent().unwrap()).unwrap();
    db.lock()
        .unwrap()
        .execute("VACUUM INTO ?1", [backup_path.to_str().unwrap()])
        .unwrap();
    writer
        .lock()
        .unwrap()
        .execute("VACUUM INTO ?1", [backup_workbench.to_str().unwrap()])
        .unwrap();
    writer
        .lock()
        .unwrap()
        .execute("UPDATE recovery_fixture SET value = 'new live data'", [])
        .unwrap();

    let restored = DbConnection::open(backup_path.to_str().unwrap()).unwrap();
    let (restored_writer, is_new) = restored.open_workbench_writer("research").unwrap();
    assert!(!is_new);
    restored
        .migrate_legacy_workbench_tables(&restored_writer, &["recovery_fixture"])
        .unwrap();
    for conn in [
        &*restored.lock().unwrap(),
        &*restored_writer.lock().unwrap(),
    ] {
        let integrity: String = conn
            .query_row("PRAGMA integrity_check", [], |row| row.get(0))
            .unwrap();
        let value: String = conn
            .query_row(
                "SELECT value FROM recovery_fixture WHERE id = 1",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(integrity, "ok");
        assert_eq!(value, "source");
    }
}

#[test]
fn legacy_quant_import_resumes_and_preserves_unassigned_positions() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("custos.db");
    let db = DbConnection::open(path.to_str().unwrap()).unwrap();
    db.lock()
        .unwrap()
        .execute_batch(
            "DROP TABLE IF EXISTS quant_positions;
         CREATE TABLE quant_positions (id TEXT PRIMARY KEY, quantity REAL);
         INSERT INTO quant_positions VALUES ('position', 8);",
        )
        .unwrap();
    let (writer, _) = db.open_workbench_writer("quant").unwrap();
    writer.lock().unwrap().execute_batch(
        "CREATE TABLE quant_positions (id TEXT PRIMARY KEY, task_id TEXT NOT NULL, quantity REAL);
         INSERT INTO quant_positions VALUES ('position', '', 3);",
    ).unwrap();
    assert!(db
        .migrate_legacy_workbench_tables(&writer, &["quant_positions"])
        .is_err());
    writer
        .lock()
        .unwrap()
        .execute("DELETE FROM quant_positions", [])
        .unwrap();
    drop(writer);
    let (writer, is_new) = db.open_workbench_writer("quant").unwrap();
    assert!(!is_new);
    db.migrate_legacy_workbench_tables(&writer, &["quant_positions"])
        .unwrap();
    let task_id: String = writer
        .lock()
        .unwrap()
        .query_row(
            "SELECT task_id FROM quant_positions WHERE id = 'position' AND quantity = 8",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert!(task_id.is_empty());
    writer
        .lock()
        .unwrap()
        .execute("UPDATE quant_positions SET quantity = 9", [])
        .unwrap();
    db.migrate_legacy_workbench_tables(&writer, &["quant_positions"])
        .unwrap();
}

#[test]
fn legacy_copy_retains_conflicting_source_rows() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("custos.db");
    let db = DbConnection::open(path.to_str().unwrap()).unwrap();
    db.lock()
        .unwrap()
        .execute_batch(
            "CREATE TABLE legacy_fixture (id INTEGER PRIMARY KEY, quantity INTEGER);
             INSERT INTO legacy_fixture VALUES (1, 8), (2, 5);",
        )
        .unwrap();
    let (writer, _) = db.open_workbench_writer("quant").unwrap();
    writer
        .lock()
        .unwrap()
        .execute_batch(
            "CREATE TABLE legacy_fixture (id INTEGER PRIMARY KEY, quantity INTEGER);
             INSERT INTO legacy_fixture VALUES (1, 3);",
        )
        .unwrap();

    assert!(db
        .migrate_legacy_workbench_tables(&writer, &["legacy_fixture"])
        .is_err());

    let source_quantity: i64 = db
        .lock()
        .unwrap()
        .query_row(
            "SELECT quantity FROM legacy_fixture WHERE id = 1",
            [],
            |row| row.get(0),
        )
        .unwrap();
    let copied_count: i64 = writer
        .lock()
        .unwrap()
        .query_row(
            "SELECT COUNT(*) FROM legacy_fixture WHERE id = 2",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(source_quantity, 8);
    assert_eq!(copied_count, 0);
}
