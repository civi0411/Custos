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

    /// Copies rows from legacy tables in `custos.db` into a newly created `wb_<id>.sqlite` once.
    pub fn migrate_legacy_workbench_tables(
        &self,
        wb_conn: &Arc<Mutex<Connection>>,
        tables: &[&str],
    ) {
        let Some(main_path) = self.database_path() else {
            return;
        };
        if !main_path.exists() {
            return;
        }
        let Ok(conn) = wb_conn.lock() else {
            return;
        };
        let Some(main_str) = main_path.to_str() else {
            return;
        };
        if conn
            .execute("ATTACH DATABASE ?1 AS legacy_main;", [main_str])
            .is_err()
        {
            return;
        }

        let mut migrated_tables: Vec<&str> = Vec::new();
        for &table in tables {
            if !table.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
                continue;
            }
            let exists: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM legacy_main.sqlite_master WHERE type = 'table' AND name = ?1",
                    [table],
                    |r| r.get(0),
                )
                .unwrap_or(0);
            if exists > 0 {
                let sql = format!(
                    "INSERT OR IGNORE INTO main.{table} SELECT * FROM legacy_main.{table};"
                );
                if conn.execute_batch(&sql).is_ok() {
                    migrated_tables.push(table);
                }
            }
        }
        let _ = conn.execute_batch("DETACH DATABASE legacy_main;");
        drop(conn);

        // Drop verified legacy workbench tables from custos.db so uninstalled/isolated data is not duplicated.
        if !migrated_tables.is_empty() {
            if let Ok(main_conn) = self.lock() {
                for table in migrated_tables {
                    let _ = main_conn.execute_batch(&format!("DROP TABLE IF EXISTS {table};"));
                }
            }
        }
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

fn sqlite_family_paths(base: &Path) -> [PathBuf; 3] {
    let base_str = base.to_string_lossy();
    [
        base.to_path_buf(),
        PathBuf::from(format!("{base_str}-wal")),
        PathBuf::from(format!("{base_str}-shm")),
    ]
}
