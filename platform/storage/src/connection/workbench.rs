//! Per-workbench isolated SQLite management (`workbenches/wb_<id>.sqlite`).
//!
//! Hosted in Ring 1 (`custos-storage`) so `custos-daemon` never links `rusqlite` directly
//! while uninstalled workbenches consume 0 bytes and 0 schema tables in `custos.db`.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use custos_contracts::DomainError;
use rusqlite::Connection;

use super::{apply_writer_pragmas, DbConnection};

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, serde::Serialize)]
pub struct WorkbenchStorageBreakdown {
    pub sqlite_bytes: u64,
    pub dataset_bytes: u64,
    pub index_bytes: u64,
    pub total_bytes: u64,
}

impl DbConnection {
    /// Opens an isolated SQLite writer handle for `workbench_id`.
    /// Returns `(writer_handle, is_brand_new_file)` for one-time legacy table migration.
    pub fn open_workbench_writer(
        &self,
        workbench_id: &str,
    ) -> Result<(Arc<Mutex<Connection>>, bool), DomainError> {
        if self.is_memory() {
            let conn = Connection::open_in_memory().map_err(|e| {
                DomainError::Validation(format!(
                    "Failed to open isolated in-memory SQLite for '{workbench_id}': {e}"
                ))
            })?;
            apply_writer_pragmas(&conn)?;
            return Ok((Arc::new(Mutex::new(conn)), false));
        }

        let Some(wb_path) = self.workbench_db_path(workbench_id) else {
            return Ok((self.writer_arc(), false));
        };

        if let Some(parent) = wb_path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| {
                DomainError::Validation(format!(
                    "Failed to create workbench storage directory '{}': {e}",
                    parent.display()
                ))
            })?;
        }

        let is_brand_new = !wb_path.exists();
        let conn = Connection::open(&wb_path).map_err(|e| {
            DomainError::Validation(format!(
                "Failed to open workbench SQLite '{}': {e}",
                wb_path.display()
            ))
        })?;
        apply_writer_pragmas(&conn)?;
        Ok((Arc::new(Mutex::new(conn)), is_brand_new))
    }

    /// Opens an isolated `wb_<id>.sqlite` writer and executes all idempotent DDL migrations.
    /// Keeps `rusqlite` strictly inside Ring 1 (`custos-storage`).
    pub fn init_workbench_sqlite_migrations(
        &self,
        workbench_id: &str,
        migrations: &[&str],
    ) -> Result<(), DomainError> {
        let (wb_conn, _) = self.open_workbench_writer(workbench_id)?;
        let conn = wb_conn.lock().map_err(|_| {
            DomainError::Validation(format!(
                "Workbench SQLite mutex poisoned for '{workbench_id}'"
            ))
        })?;
        for sql in migrations {
            conn.execute_batch(sql).map_err(|e| {
                DomainError::Validation(format!(
                    "Failed initializing isolated SQLite schema for '{workbench_id}': {e}"
                ))
            })?;
        }
        Ok(())
    }

    /// Copies and verifies legacy rows before allowing workbench writes.
    pub fn migrate_legacy_workbench_tables(
        &self,
        wb_conn: &Arc<Mutex<Connection>>,
        tables: &[&str],
    ) -> Result<(), DomainError> {
        let Some(main_path) = self.database_path().filter(|path| path.exists()) else {
            return Ok(());
        };
        let error = |err: rusqlite::Error| {
            DomainError::Validation(format!("Legacy workbench migration: {err}"))
        };
        let mut conn = wb_conn
            .lock()
            .map_err(|_| DomainError::Validation("Workbench SQLite mutex poisoned".into()))?;
        // Domain databases currently have no user_version migrations. Version 1 records
        // successful import in the same transaction as the copied rows.
        let version: i64 = conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(error)?;
        if version >= 1 {
            return Ok(());
        }
        let path = main_path
            .to_str()
            .ok_or_else(|| DomainError::Validation("Invalid legacy database path".into()))?;
        conn.execute("ATTACH DATABASE ?1 AS legacy_main", [path])
            .map_err(error)?;
        let migration = (|| {
            let tx = conn.transaction().map_err(error)?;
            for &table in tables {
                if table.is_empty()
                    || !table
                        .bytes()
                        .all(|c| c.is_ascii_alphanumeric() || c == b'_')
                {
                    return Err(DomainError::Validation("Invalid legacy table name".into()));
                }
                let columns = |schema: &str| -> Result<Vec<String>, DomainError> {
                    let mut stmt = tx
                        .prepare(&format!("PRAGMA {schema}.table_info({table})"))
                        .map_err(error)?;
                    let rows = stmt
                        .query_map([], |row| row.get::<_, String>(1))
                        .map_err(error)?;
                    rows.collect::<Result<Vec<_>, _>>().map_err(error)
                };
                let source = columns("legacy_main")?;
                if source.is_empty() {
                    continue;
                }
                let target = columns("main")?;
                let mut projection = Vec::with_capacity(target.len());
                let mut matched = 0;
                for field in &target {
                    if source.contains(field) {
                        projection.push(quote_identifier(field));
                        matched += 1;
                    } else if table == "quant_positions" && field == "task_id" {
                        projection.push("''".into());
                    } else {
                        return Err(DomainError::Validation(format!(
                            "Unmapped legacy column: {table}.{field}"
                        )));
                    }
                }
                if matched != source.len() {
                    return Err(DomainError::Validation(format!(
                        "Unmapped source columns in {table}"
                    )));
                }
                let target = target
                    .iter()
                    .map(|name| quote_identifier(name))
                    .collect::<Vec<_>>()
                    .join(", ");
                let select = format!("SELECT {} FROM legacy_main.{table}", projection.join(", "));
                tx.execute(
                    &format!("INSERT OR IGNORE INTO main.{table} ({target}) {select}"),
                    [],
                )
                .map_err(error)?;
                let mismatch: bool = tx
                    .query_row(
                        &format!(
                            "SELECT EXISTS ({select} EXCEPT SELECT {target} FROM main.{table})"
                        ),
                        [],
                        |row| row.get(0),
                    )
                    .map_err(error)?;
                if mismatch {
                    return Err(DomainError::Validation(format!(
                        "Legacy data conflict in {table}"
                    )));
                }
            }
            tx.pragma_update(None, "user_version", 1).map_err(error)?;
            tx.commit().map_err(error)
        })();
        let detached = conn
            .execute("DETACH DATABASE legacy_main", [])
            .map_err(error);
        migration.and(detached.map(|_| ()))
    }

    /// Returns 4-tier on-disk breakdown for `workbench_id` (`wb_<id>.sqlite` + `datasets/` + `indexes/`).
    pub fn workbench_storage_breakdown(&self, workbench_id: &str) -> WorkbenchStorageBreakdown {
        let Some(base) = self.workbench_db_path(workbench_id) else {
            return WorkbenchStorageBreakdown::default();
        };
        let sqlite_bytes: u64 = sqlite_family_paths(&base)
            .into_iter()
            .filter_map(|p| std::fs::metadata(p).ok().map(|m| m.len()))
            .sum();
        let clean_id: String = workbench_id
            .trim()
            .to_ascii_lowercase()
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
            .collect();
        let (dataset_bytes, index_bytes) = base
            .parent()
            .map(|dir| {
                let wb_root = dir.join(&clean_id);
                let ds =
                    crate::artifacts::dataset_store::measure_dir_bytes(&wb_root.join("datasets"))
                        .saturating_add(crate::artifacts::dataset_store::measure_dir_bytes(
                            &wb_root.join("market_series"),
                        ));
                (
                    ds,
                    crate::artifacts::dataset_store::measure_dir_bytes(&wb_root.join("indexes")),
                )
            })
            .unwrap_or((0, 0));
        WorkbenchStorageBreakdown {
            sqlite_bytes,
            dataset_bytes,
            index_bytes,
            total_bytes: sqlite_bytes
                .saturating_add(dataset_bytes)
                .saturating_add(index_bytes),
        }
    }

    /// Returns total on-disk bytes consumed by `wb_<id>.sqlite` (including `-wal`/`-shm`),
    /// plus any isolated `workbenches/<id>/{datasets,indexes}` directories.
    pub fn workbench_sqlite_bytes(&self, workbench_id: &str) -> u64 {
        self.workbench_storage_breakdown(workbench_id).total_bytes
    }

    /// Runs WAL truncate checkpoint and incremental vacuum on an existing `wb_<id>.sqlite`
    /// without ever creating a new file for uninstalled workbenches.
    pub fn checkpoint_workbench_sqlite(&self, workbench_id: &str) -> bool {
        let Some(wb_path) = self.workbench_db_path(workbench_id) else {
            return false;
        };
        if !wb_path.is_file() {
            return false;
        }
        let Ok(conn) = Connection::open(&wb_path) else {
            return false;
        };
        let _ = conn.busy_timeout(std::time::Duration::from_millis(2500));
        conn.execute_batch(
            "PRAGMA wal_checkpoint(PASSIVE); PRAGMA incremental_vacuum(256); PRAGMA optimize;",
        )
        .is_ok()
    }

    /// Deletes `wb_<id>.sqlite` (+ `-wal` / `-shm`) and isolated `workbenches/<id>/{datasets,indexes}`
    /// after its repository handle has been dropped.
    pub fn purge_workbench_sqlite(&self, workbench_id: &str) -> Result<u64, DomainError> {
        let Some(base) = self.workbench_db_path(workbench_id) else {
            return Ok(0);
        };
        let clean_id: String = workbench_id
            .trim()
            .to_ascii_lowercase()
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
            .collect();
        let mut reclaimed = 0u64;
        for candidate in sqlite_family_paths(&base) {
            if candidate.exists() {
                if let Ok(meta) = std::fs::metadata(&candidate) {
                    reclaimed += meta.len();
                }
                std::fs::remove_file(&candidate).map_err(|e| {
                    DomainError::Validation(format!(
                        "Failed to remove workbench database file '{}': {e}",
                        candidate.display()
                    ))
                })?;
            }
        }
        if let Some(wb_root) = base.parent() {
            let tier_dir = wb_root.join(&clean_id);
            reclaimed = reclaimed.saturating_add(
                crate::artifacts::dataset_store::remove_dir_reclaiming_bytes(&tier_dir)?,
            );
        }
        Ok(reclaimed)
    }

    /// Exports an atomic hot SQLite backup (`VACUUM INTO`) of `custos.db` and all active `wb_<id>.sqlite` pods,
    /// sealing SHA-256 digests into `<dest_dir>/manifest.json` without stopping live WAL readers.
    pub fn export_hot_backup(&self, dest_dir: &Path) -> Result<serde_json::Value, DomainError> {
        std::fs::create_dir_all(dest_dir).map_err(|e| {
            DomainError::Validation(format!(
                "Failed creating backup directory '{}': {e}",
                dest_dir.display()
            ))
        })?;
        let mut files_manifest = Vec::new();

        // 1. Hot-snapshot Sovereign Spine (`custos.db`)
        let spine_out = dest_dir.join("custos.db");
        if spine_out.exists() {
            let _ = std::fs::remove_file(&spine_out);
        }
        {
            let writer = self.lock()?;
            writer
                .execute(
                    "VACUUM INTO ?1",
                    rusqlite::params![spine_out.to_string_lossy().as_ref()],
                )
                .map_err(|e| {
                    DomainError::Validation(format!("VACUUM INTO custos.db failed: {e}"))
                })?;
        }
        let spine_bytes = std::fs::read(&spine_out).map_err(|e| {
            DomainError::Validation(format!("Failed hashing backup custos.db: {e}"))
        })?;
        files_manifest.push(serde_json::json!({
            "file": "custos.db",
            "bytes": spine_bytes.len(),
            "sha256": custos_contracts::digest(&spine_bytes),
        }));

        // 2. Hot-snapshot all active Workbench SQLite pods (`wb_<id>.sqlite`) discovered dynamically
        let mut wb_files: Vec<(String, std::path::PathBuf)> = Vec::new();
        if let Some(wb_dir) = self
            .workbench_db_path("coding")
            .and_then(|p| p.parent().map(|d| d.to_path_buf()))
        {
            if let Ok(entries) = std::fs::read_dir(&wb_dir) {
                for entry in entries.flatten() {
                    let path = entry.path();
                    if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
                        if name.starts_with("wb_") && name.ends_with(".sqlite") && path.is_file() {
                            wb_files.push((name.to_string(), path));
                        }
                    }
                }
            }
        }
        wb_files.sort_by(|a, b| a.0.cmp(&b.0));
        for (out_name, src_path) in wb_files {
            let out_path = dest_dir.join(&out_name);
            if out_path.exists() {
                let _ = std::fs::remove_file(&out_path);
            }
            let conn = Connection::open(&src_path)
                .map_err(|e| DomainError::Validation(format!("Open {out_name} failed: {e}")))?;
            let _ = conn.busy_timeout(std::time::Duration::from_millis(2500));
            conn.execute(
                "VACUUM INTO ?1",
                rusqlite::params![out_path.to_string_lossy().as_ref()],
            )
            .map_err(|e| DomainError::Validation(format!("VACUUM INTO {out_name} failed: {e}")))?;
            let wb_bytes = std::fs::read(&out_path)
                .map_err(|e| DomainError::Validation(format!("Hash {out_name} failed: {e}")))?;
            let wb = out_name
                .trim_start_matches("wb_")
                .trim_end_matches(".sqlite");
            files_manifest.push(serde_json::json!({
                "file": out_name,
                "workbench_id": wb,
                "bytes": wb_bytes.len(),
                "sha256": custos_contracts::digest(&wb_bytes),
            }));
        }

        let manifest = serde_json::json!({
            "format_version": 1,
            "created_at": chrono::Utc::now().to_rfc3339(),
            "backup_dir": dest_dir.to_string_lossy(),
            "files": files_manifest,
        });
        let manifest_bytes = serde_json::to_vec_pretty(&manifest)
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        std::fs::write(dest_dir.join("manifest.json"), manifest_bytes).map_err(|e| {
            DomainError::Validation(format!("Failed writing backup manifest.json: {e}"))
        })?;
        Ok(manifest)
    }
}

fn quote_identifier(name: &str) -> String {
    format!("\"{}\"", name.replace('"', "\"\""))
}

fn sqlite_family_paths(base: &Path) -> [PathBuf; 3] {
    let base_str = base.to_string_lossy();
    [
        base.to_path_buf(),
        PathBuf::from(format!("{base_str}-wal")),
        PathBuf::from(format!("{base_str}-shm")),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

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
}
