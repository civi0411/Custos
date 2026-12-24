use super::*;

#[test]
fn migrations_set_user_version_and_take_fast_path_unless_tables_missing() {
    let conn = Connection::open_in_memory().unwrap();
    run_migrations(&conn).unwrap();

    let ver: i32 = conn
        .query_row("PRAGMA user_version;", [], |r| r.get(0))
        .unwrap();
    assert_eq!(ver, CURRENT_SCHEMA_VERSION);

    // Fast-path re-entry succeeds quickly without error.
    let t0 = std::time::Instant::now();
    run_migrations(&conn).unwrap();
    assert!(t0.elapsed() < std::time::Duration::from_millis(50));

    conn.execute_batch("DROP TABLE artifact_publication_receipts;")
        .unwrap();
    run_migrations(&conn).unwrap();
    let receipt_table_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'artifact_publication_receipts'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(receipt_table_count, 1);

    // If user_version is spoofed on an empty DB without sanity tables, full migrations still run.
    let spoofed = Connection::open_in_memory().unwrap();
    spoofed.execute_batch("PRAGMA user_version = 59;").unwrap();
    run_migrations(&spoofed).unwrap();
    let tables: i64 = spoofed
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name IN ('tasks', 'persona_rooms')",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(tables, 2);

    let cols: Vec<String> = conn
        .prepare("PRAGMA table_info(local_model_load_profiles)")
        .unwrap()
        .query_map([], |r| r.get(1))
        .unwrap()
        .collect::<Result<Vec<_>, _>>()
        .unwrap();
    assert!(cols.iter().any(|c| c == "kv_cache_quant"));
    assert!(cols.iter().any(|c| c == "speculative_mode"));
    assert!(cols.iter().any(|c| c == "vision_enabled"));
}

#[test]
fn git_ship_tree_pin_migration_upgrades_legacy_schema_and_is_idempotent() {
    let conn = Connection::open_in_memory().unwrap();
    run_migrations(&conn).unwrap();
    conn.execute_batch(
        "ALTER TABLE git_ship_intents DROP COLUMN expected_tree_oid;
         PRAGMA user_version = 75;",
    )
    .unwrap();

    run_migrations(&conn).unwrap();
    run_migrations(&conn).unwrap();

    let columns: Vec<String> = conn
        .prepare("PRAGMA table_info(git_ship_intents)")
        .unwrap()
        .query_map([], |row| row.get(1))
        .unwrap()
        .collect::<Result<Vec<_>, _>>()
        .unwrap();
    assert!(columns.iter().any(|column| column == "expected_tree_oid"));
}

#[test]
fn global_authority_grant_migration_preserves_rows_and_permit_references() {
    let conn = Connection::open_in_memory().unwrap();
    run_migrations(&conn).unwrap();
    conn.execute_batch(
        "PRAGMA foreign_keys = OFF;
         DROP TABLE grants;
         CREATE TABLE grants (
             id TEXT PRIMARY KEY,
             task_id TEXT NOT NULL,
             capability TEXT NOT NULL,
             resource_pattern TEXT NOT NULL,
             max_risk TEXT NOT NULL,
             expires_at TEXT,
             created_at TEXT NOT NULL,
             grantee TEXT NOT NULL DEFAULT '*',
             constraints_json TEXT NOT NULL DEFAULT '{}',
             FOREIGN KEY(task_id) REFERENCES tasks(id)
         );
         PRAGMA foreign_keys = ON;",
    )
    .unwrap();
    conn.execute(
        "INSERT INTO tasks (id, title, status, created_at, updated_at) VALUES ('task-migration', 'Migration task', 'pending', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO grants (id, task_id, capability, resource_pattern, max_risk, created_at, grantee, constraints_json) VALUES ('grant-migration', 'task-migration', 'workspace.write', '/repo', 'medium', '2026-01-01T00:00:00Z', 'agent', '{}')",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO permits (id, grant_id, action_type, resource, allowed_operations, expires_at, created_at) VALUES ('permit-migration', 'grant-migration', 'workspace.write', '/repo', '[]', '2027-01-01T00:00:00Z', '2026-01-01T00:00:00Z')",
        [],
    )
    .unwrap();

    conn.execute_batch("PRAGMA user_version = 74;").unwrap();
    run_migrations(&conn).unwrap();

    let preserved_grants: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM grants WHERE id = 'grant-migration'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(preserved_grants, 1);
    let preserved_permits: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM permits WHERE id = 'permit-migration' AND grant_id = 'grant-migration'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(preserved_permits, 1);
    let fk_violations: i64 = conn
        .query_row("SELECT COUNT(*) FROM pragma_foreign_key_check", [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(fk_violations, 0);
    conn.execute(
        "INSERT INTO grants (id, task_id, capability, resource_pattern, max_risk, created_at, grantee, constraints_json) VALUES ('grant-global', 'global', 'workspace.write', '/repo', 'medium', '2026-01-01T00:00:00Z', 'agent', '{}')",
        [],
    )
    .unwrap();
}
