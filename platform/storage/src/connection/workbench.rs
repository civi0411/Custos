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

        let wb_path = self.workbench_db_path(workbench_id).ok_or_else(|| {
            DomainError::Validation(format!(
                "Cannot resolve isolated SQLite path for workbench '{workbench_id}'"
            ))
        })?;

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

    /// Runs a non-blocking PASSIVE WAL checkpoint on an already-locked connection and
    /// returns `(busy, log_frames, checkpointed_frames)`.
    pub fn checkpoint_connection(conn: &Connection) -> Result<(i64, i64, i64), DomainError> {
        let _ = conn.execute_batch("PRAGMA incremental_vacuum(256); PRAGMA optimize;");
        conn.query_row("PRAGMA wal_checkpoint(PASSIVE)", [], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?))
        })
        .map_err(|e| DomainError::Validation(format!("WAL checkpoint failed: {e}")))
    }

    /// Runs a PASSIVE WAL checkpoint and incremental vacuum on an existing `wb_<id>.sqlite`
    /// without creating a new file for uninstalled workbenches. Returns `false` if missing,
    /// SQL fails, or SQLite reports `busy != 0`.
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
        matches!(Self::checkpoint_connection(&conn), Ok((0, _, _)))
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

    /// Exports individual SQLite snapshots to a new directory while the daemon is running.
    /// The manifest lists the completed export. Databases may be captured at different times.
    pub fn export_hot_backup(&self, dest_dir: &Path) -> Result<serde_json::Value, DomainError> {
        if self.is_memory() {
            return Err(DomainError::Validation(
                "Hot backup is not supported for in-memory databases".into(),
            ));
        }
        if let Some(parent) = dest_dir
            .parent()
            .filter(|path| !path.as_os_str().is_empty())
        {
            std::fs::create_dir_all(parent).map_err(|e| {
                DomainError::Validation(format!(
                    "Failed creating backup parent directory '{}': {e}",
                    parent.display()
                ))
            })?;
        }
        std::fs::create_dir(dest_dir).map_err(|e| {
            if e.kind() == std::io::ErrorKind::AlreadyExists {
                return DomainError::Conflict(format!(
                    "Backup destination already exists: '{}'",
                    dest_dir.display()
                ));
            }
            DomainError::Validation(format!(
                "Failed creating backup directory '{}': {e}",
                dest_dir.display()
            ))
        })?;
        let result = self.export_hot_backup_inner(dest_dir);
        if result.is_err() {
            let _ = std::fs::remove_dir_all(dest_dir);
        }
        result
    }

    fn verify_exported_sqlite(path: &Path, label: &str) -> Result<(), DomainError> {
        let check_conn =
            Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_WRITE)
                .map_err(|e| {
                    DomainError::Validation(format!("Open exported {label} failed: {e}"))
                })?;
        let integrity: String = check_conn
            .query_row("PRAGMA integrity_check(1)", [], |r| r.get(0))
            .map_err(|e| {
                DomainError::Validation(format!("PRAGMA integrity_check on {label} failed: {e}"))
            })?;
        if integrity != "ok" {
            return Err(DomainError::Validation(format!(
                "Exported {label} failed integrity check: {integrity}"
            )));
        }
        let fk_violations: i64 = check_conn
            .prepare("PRAGMA foreign_key_check")
            .and_then(|mut stmt| {
                let rows = stmt.query_map([], |_row| Ok(()))?;
                Ok(rows.count() as i64)
            })
            .map_err(|e| {
                DomainError::Validation(format!("PRAGMA foreign_key_check on {label} failed: {e}"))
            })?;
        if fk_violations > 0 {
            return Err(DomainError::Validation(format!(
                "Exported {label} has {fk_violations} foreign key violation(s)"
            )));
        }
        Ok(())
    }

    fn export_hot_backup_inner(&self, dest_dir: &Path) -> Result<serde_json::Value, DomainError> {
        let mut files_manifest = Vec::new();

        // 1. Hot-snapshot Sovereign Spine (`custos.db`)
        let spine_out = dest_dir.join("custos.db");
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
        Self::verify_exported_sqlite(&spine_out, "custos.db")?;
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
            let entries = match std::fs::read_dir(&wb_dir) {
                Ok(entries) => Some(entries),
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => None,
                Err(error) => {
                    return Err(DomainError::Validation(format!(
                        "Failed reading workbench database directory: {error}"
                    )));
                }
            };
            if let Some(entries) = entries {
                for entry in entries {
                    let entry = entry.map_err(|error| {
                        DomainError::Validation(format!("Failed reading workbench entry: {error}"))
                    })?;
                    let path = entry.path();
                    let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
                        continue;
                    };
                    if !name.starts_with("wb_") || !name.ends_with(".sqlite") {
                        continue;
                    }
                    let kind = entry.file_type().map_err(|error| {
                        DomainError::Validation(format!("Failed inspecting {name}: {error}"))
                    })?;
                    if !kind.is_file() {
                        return Err(DomainError::Validation(format!(
                            "Expected regular workbench database file: {name}"
                        )));
                    }
                    wb_files.push((name.to_string(), path));
                }
            }
        }
        wb_files.sort_by(|a, b| a.0.cmp(&b.0));
        for (out_name, src_path) in wb_files {
            let out_path = dest_dir.join(&out_name);
            let conn =
                Connection::open_with_flags(&src_path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
                    .map_err(|e| DomainError::Validation(format!("Open {out_name} failed: {e}")))?;
            let _ = conn.busy_timeout(std::time::Duration::from_millis(2500));
            conn.execute(
                "VACUUM INTO ?1",
                rusqlite::params![out_path.to_string_lossy().as_ref()],
            )
            .map_err(|e| DomainError::Validation(format!("VACUUM INTO {out_name} failed: {e}")))?;
            Self::verify_exported_sqlite(&out_path, &out_name)?;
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
            "integrity_verified": true,
            "foreign_keys_verified": true,
            "cas_included": false,
            "files": files_manifest,
        });
        let manifest_bytes = serde_json::to_vec_pretty(&manifest)
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let pending_manifest = dest_dir.join(".manifest.pending");
        std::fs::write(&pending_manifest, manifest_bytes)
            .and_then(|()| std::fs::hard_link(&pending_manifest, dest_dir.join("manifest.json")))
            .map_err(|e| {
                DomainError::Validation(format!("Failed publishing backup manifest.json: {e}"))
            })?;
        let _ = std::fs::remove_file(pending_manifest);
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
#[path = "workbench_tests.rs"]
mod tests;
