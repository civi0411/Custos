//! Coordinated whole-profile snapshot export (SQLite + CAS + datasets, optional secret scrub)
//! and isolated fail-closed profile restore.

use super::DbConnection;
use custos_contracts::DomainError;
use rusqlite::{Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeSet;
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};

pub const PROFILE_BACKUP_FORMAT_VERSION: u32 = 2;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BackupEntry {
    pub rel_path: String,
    pub role: String,
    pub size_bytes: u64,
    pub sha256: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProfileBackupManifest {
    pub format_version: u32,
    pub created_at: String,
    pub sqlite_version: String,
    pub cas_included: bool,
    pub datasets_included: bool,
    pub secrets_excluded: bool,
    pub scrubbed_tables: Vec<String>,
    pub integrity_verified: bool,
    pub foreign_keys_verified: bool,
    pub entries: Vec<BackupEntry>,
}

/// Streams a file through SHA-256 using a fixed 64 KiB buffer (never buffers whole file in RAM).
pub fn stream_sha256_file(path: &Path) -> Result<(u64, String), DomainError> {
    let mut file = File::open(path).map_err(|e| {
        DomainError::Validation(format!(
            "Failed opening '{}' for hashing: {e}",
            path.display()
        ))
    })?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 65_536];
    let mut total = 0u64;
    loop {
        let n = file.read(&mut buf).map_err(|e| {
            DomainError::Validation(format!(
                "Failed reading '{}' for hashing: {e}",
                path.display()
            ))
        })?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
        total = total.saturating_add(n as u64);
    }
    Ok((total, format!("{:x}", hasher.finalize())))
}

fn copy_file_streaming_verified(src: &Path, dst: &Path) -> Result<(u64, String), DomainError> {
    if let Some(parent) = dst.parent() {
        fs::create_dir_all(parent).map_err(|e| {
            DomainError::Validation(format!("Failed creating '{}': {e}", parent.display()))
        })?;
    }
    let tmp = dst.with_extension(format!("tmp.{}", uuid::Uuid::new_v4().simple()));
    let res = (|| {
        let mut reader = File::open(src).map_err(|e| {
            DomainError::Validation(format!("Failed opening source '{}': {e}", src.display()))
        })?;
        let mut writer = File::create(&tmp).map_err(|e| {
            DomainError::Validation(format!("Failed creating temp '{}': {e}", tmp.display()))
        })?;
        let mut hasher = Sha256::new();
        let mut buf = [0u8; 65_536];
        let mut total = 0u64;
        loop {
            let n = reader.read(&mut buf).map_err(|e| {
                DomainError::Validation(format!("Failed reading '{}': {e}", src.display()))
            })?;
            if n == 0 {
                break;
            }
            writer.write_all(&buf[..n]).map_err(|e| {
                DomainError::Validation(format!("Failed writing '{}': {e}", tmp.display()))
            })?;
            hasher.update(&buf[..n]);
            total = total.saturating_add(n as u64);
        }
        writer.sync_all().map_err(|e| {
            DomainError::Validation(format!("Failed syncing '{}': {e}", tmp.display()))
        })?;
        drop(writer);
        fs::rename(&tmp, dst).map_err(|e| {
            DomainError::Validation(format!("Failed committing '{}': {e}", dst.display()))
        })?;
        Ok((total, format!("{:x}", hasher.finalize())))
    })();
    if res.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    res
}

fn verify_sqlite_snapshot(path: &Path) -> Result<(), DomainError> {
    let conn =
        Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_WRITE).map_err(|e| {
            DomainError::Validation(format!("Failed opening snapshot '{}': {e}", path.display()))
        })?;
    let integrity: String = conn
        .query_row("PRAGMA integrity_check(1)", [], |r| r.get(0))
        .map_err(|e| {
            DomainError::Validation(format!(
                "integrity_check failed on '{}': {e}",
                path.display()
            ))
        })?;
    if integrity != "ok" {
        return Err(DomainError::IntegrityCheckFailed {
            expected: "ok".into(),
            actual: integrity,
        });
    }
    let has_fk_err: bool = conn
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM pragma_foreign_key_check)",
            [],
            |r| r.get(0),
        )
        .map_err(|e| {
            DomainError::Validation(format!(
                "foreign_key_check failed on '{}': {e}",
                path.display()
            ))
        })?;
    if has_fk_err {
        return Err(DomainError::IntegrityCheckFailed {
            expected: "0 foreign key violations".into(),
            actual: format!("foreign key violations in '{}'", path.display()),
        });
    }
    Ok(())
}

fn table_exists(conn: &Connection, name: &str) -> bool {
    conn.query_row(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?1",
        [name],
        |_| Ok(()),
    )
    .is_ok()
}

/// Scrubs plaintext tokens, keys, and credential blobs from a **snapshot copy** (never live DB).
pub fn scrub_portable_secrets(snapshot_db_path: &Path) -> Result<Vec<String>, DomainError> {
    let conn = Connection::open_with_flags(snapshot_db_path, OpenFlags::SQLITE_OPEN_READ_WRITE)
        .map_err(|e| DomainError::Validation(format!("Failed opening snapshot to scrub: {e}")))?;
    let _ = conn.execute_batch("PRAGMA foreign_keys = OFF;");
    let mut scrubbed = Vec::new();
    for tbl in [
        "provider_oauth_tokens",
        "client_api_keys",
        "gateway_api_keys",
        "mobile_paired_devices",
        "mobile_pairing_state",
        "continuity_workspace_keys",
        "continuity_epochs",
    ] {
        if table_exists(&conn, tbl) {
            let sql = format!("DELETE FROM {tbl}");
            let _ = conn.execute(&sql, []).map_err(|e| {
                DomainError::Validation(format!("Failed scrubbing table '{tbl}': {e}"))
            })?;
            scrubbed.push(tbl.to_string());
        }
    }
    if table_exists(&conn, "mcp_servers") {
        conn.execute(
            "UPDATE mcp_servers SET env_json = '{}', headers_json = '{}', auth_secret_ref = NULL",
            [],
        )
        .map_err(|e| DomainError::Validation(format!("Failed scrubbing mcp_servers: {e}")))?;
        scrubbed.push("mcp_servers".to_string());
    }
    if table_exists(&conn, "remote_fleet_nodes") {
        conn.execute("UPDATE remote_fleet_nodes SET auth_method_json = '{}'", [])
            .map_err(|e| {
                DomainError::Validation(format!("Failed scrubbing remote_fleet_nodes: {e}"))
            })?;
        scrubbed.push("remote_fleet_nodes".to_string());
    }
    let _ = conn.execute_batch("PRAGMA foreign_keys = ON;");
    Ok(scrubbed)
}

/// Disables live authority grants, unconsumed permits, in-flight outbox entries, and enabled
/// automation jobs on a **restored snapshot copy** so restore never auto-replays side effects.
fn quiesce_restored_authority(restored_core_db: &Path) -> Result<Vec<String>, DomainError> {
    let conn = Connection::open_with_flags(restored_core_db, OpenFlags::SQLITE_OPEN_READ_WRITE)
        .map_err(|e| {
            DomainError::Validation(format!("Failed opening restored DB to quiesce: {e}"))
        })?;
    let mut quiesced = Vec::new();
    for (table, sql) in [
        (
            "capability_grants",
            "UPDATE capability_grants SET revoked_at = COALESCE(revoked_at, datetime('now')) WHERE revoked_at IS NULL",
        ),
        (
            "execution_permits",
            "UPDATE execution_permits SET status = 'revoked' WHERE status IN ('pending', 'approved')",
        ),
        (
            "outbox_entries",
            "UPDATE outbox_entries SET status = 'cancelled' WHERE status IN ('pending', 'approved', 'dispatching')",
        ),
        (
            "automation_jobs",
            "UPDATE automation_jobs SET enabled = 0 WHERE enabled != 0",
        ),
    ] {
        if table_exists(&conn, table) && conn.execute(sql, []).is_ok() {
            quiesced.push(table.to_string());
        }
    }
    Ok(quiesced)
}

fn validate_relative_path(raw: &str) -> Result<PathBuf, DomainError> {
    let p = Path::new(raw);
    if raw.is_empty() || p.is_absolute() {
        return Err(DomainError::Validation(format!(
            "Invalid backup entry path: '{raw}'"
        )));
    }
    for comp in p.components() {
        match comp {
            Component::Normal(_) => {}
            _ => {
                return Err(DomainError::Validation(format!(
                    "Unsafe backup entry path: '{raw}'"
                )));
            }
        }
    }
    Ok(p.to_path_buf())
}

impl DbConnection {
    /// Exports a verified whole-profile snapshot (Core DB + workbench DBs + CAS + datasets)
    /// into a new directory. By default (`include_secrets = false`) scrubs plaintext secrets
    /// from the snapshot copy and excludes vault/continuity private keys.
    pub fn export_profile_snapshot(
        &self,
        dest_dir: &Path,
        cas_roots: &[PathBuf],
        include_secrets: bool,
    ) -> Result<serde_json::Value, DomainError> {
        if self.is_memory() {
            return Err(DomainError::Validation(
                "Profile snapshot export is not supported for in-memory databases".into(),
            ));
        }
        if dest_dir.exists() {
            return Err(DomainError::Conflict(format!(
                "Backup destination already exists: '{}'",
                dest_dir.display()
            )));
        }
        let db_path = self.database_path().ok_or_else(|| {
            DomainError::Validation("Database path unavailable for profile snapshot".into())
        })?;
        let profile_dir = db_path
            .parent()
            .filter(|p| !p.as_os_str().is_empty())
            .ok_or_else(|| {
                DomainError::Validation("Profile directory unavailable for snapshot".into())
            })?
            .to_path_buf();
        if let Some(parent) = dest_dir.parent().filter(|p| !p.as_os_str().is_empty()) {
            fs::create_dir_all(parent).map_err(|e| {
                DomainError::Validation(format!("Failed creating backup parent: {e}"))
            })?;
        }
        fs::create_dir(dest_dir).map_err(|e| {
            DomainError::Validation(format!(
                "Failed creating backup dir '{}': {e}",
                dest_dir.display()
            ))
        })?;

        let result = (|| -> Result<ProfileBackupManifest, DomainError> {
            let mut entries = Vec::new();
            let core_dst = dest_dir.join("custos.db");
            let sqlite_version: String;
            {
                let writer = self.lock()?;
                sqlite_version = writer
                    .query_row("SELECT sqlite_version()", [], |r| r.get(0))
                    .map_err(|e| DomainError::Validation(format!("sqlite_version failed: {e}")))?;
                let escaped = core_dst.to_string_lossy().replace('\'', "''");
                writer
                    .execute_batch(&format!("VACUUM INTO '{escaped}';"))
                    .map_err(|e| {
                        DomainError::Validation(format!("Core VACUUM INTO failed: {e}"))
                    })?;
            }
            let scrubbed_tables = if include_secrets {
                Vec::new()
            } else {
                scrub_portable_secrets(&core_dst)?
            };
            verify_sqlite_snapshot(&core_dst)?;
            let (size_bytes, sha256) = stream_sha256_file(&core_dst)?;
            entries.push(BackupEntry {
                rel_path: "custos.db".into(),
                role: "required".into(),
                size_bytes,
                sha256,
            });

            // Workbench SQLite DBs + immutable datasets (skipping rebuildable indexes/)
            let wb_root = profile_dir.join("workbenches");
            if wb_root.is_dir() {
                for entry in
                    fs::read_dir(&wb_root).map_err(|e| DomainError::Validation(e.to_string()))?
                {
                    let entry = entry.map_err(|e| DomainError::Validation(e.to_string()))?;
                    let path = entry.path();
                    let name = entry.file_name().to_string_lossy().to_string();
                    if path.is_file() && name.starts_with("wb_") && name.ends_with(".sqlite") {
                        let dst = dest_dir.join("workbenches").join(&name);
                        if let Some(p) = dst.parent() {
                            fs::create_dir_all(p)
                                .map_err(|e| DomainError::Validation(e.to_string()))?;
                        }
                        let wb_conn =
                            Connection::open_with_flags(&path, OpenFlags::SQLITE_OPEN_READ_ONLY)
                                .map_err(|e| {
                                    DomainError::Validation(format!("Open '{name}' failed: {e}"))
                                })?;
                        let _ = wb_conn.busy_timeout(std::time::Duration::from_millis(2500));
                        let esc = dst.to_string_lossy().replace('\'', "''");
                        wb_conn
                            .execute_batch(&format!("VACUUM INTO '{esc}';"))
                            .map_err(|e| {
                                DomainError::Validation(format!("VACUUM '{name}' failed: {e}"))
                            })?;
                        verify_sqlite_snapshot(&dst)?;
                        let (size_bytes, sha256) = stream_sha256_file(&dst)?;
                        entries.push(BackupEntry {
                            rel_path: format!("workbenches/{name}"),
                            role: "required".into(),
                            size_bytes,
                            sha256,
                        });
                    } else if path.is_dir() {
                        let ds_dir = path.join("datasets");
                        if ds_dir.is_dir() {
                            for ds_entry in fs::read_dir(&ds_dir)
                                .map_err(|e| DomainError::Validation(e.to_string()))?
                            {
                                let ds_entry =
                                    ds_entry.map_err(|e| DomainError::Validation(e.to_string()))?;
                                let ds_path = ds_entry.path();
                                if !ds_path.is_file() {
                                    continue;
                                }
                                let ds_name = ds_entry.file_name().to_string_lossy().to_string();
                                let rel = format!("workbenches/{name}/datasets/{ds_name}");
                                let dst = dest_dir.join(&rel);
                                let (size_bytes, sha256) =
                                    copy_file_streaming_verified(&ds_path, &dst)?;
                                entries.push(BackupEntry {
                                    rel_path: rel,
                                    role: "required".into(),
                                    size_bytes,
                                    sha256,
                                });
                            }
                        }
                    }
                }
            }

            // CAS blobs (deduplicated across roots)
            let mut seen_cas = BTreeSet::new();
            for root in cas_roots {
                if !root.is_dir() {
                    continue;
                }
                for entry in
                    fs::read_dir(root).map_err(|e| DomainError::Validation(e.to_string()))?
                {
                    let entry = entry.map_err(|e| DomainError::Validation(e.to_string()))?;
                    let path = entry.path();
                    if !path.is_file() {
                        continue;
                    }
                    let name = entry.file_name().to_string_lossy().to_string();
                    if name.len() != 64 || !name.chars().all(|c| c.is_ascii_hexdigit()) {
                        continue;
                    }
                    if !seen_cas.insert(name.clone()) {
                        continue;
                    }
                    let rel = format!("cas/{name}");
                    let dst = dest_dir.join(&rel);
                    let (size_bytes, sha256) = copy_file_streaming_verified(&path, &dst)?;
                    if sha256 != name {
                        return Err(DomainError::IntegrityCheckFailed {
                            expected: name,
                            actual: sha256,
                        });
                    }
                    entries.push(BackupEntry {
                        rel_path: rel,
                        role: "required".into(),
                        size_bytes,
                        sha256,
                    });
                }
            }

            let manifest = ProfileBackupManifest {
                format_version: PROFILE_BACKUP_FORMAT_VERSION,
                created_at: chrono::Utc::now().to_rfc3339(),
                sqlite_version,
                cas_included: true,
                datasets_included: true,
                secrets_excluded: !include_secrets,
                scrubbed_tables,
                integrity_verified: true,
                foreign_keys_verified: true,
                entries,
            };
            let manifest_tmp = dest_dir.join("manifest.json.tmp");
            let manifest_bytes = serde_json::to_vec_pretty(&manifest)
                .map_err(|e| DomainError::Validation(format!("Manifest encode failed: {e}")))?;
            let mut mf = File::create(&manifest_tmp)
                .map_err(|e| DomainError::Validation(format!("Manifest create failed: {e}")))?;
            mf.write_all(&manifest_bytes)
                .and_then(|_| mf.sync_all())
                .map_err(|e| DomainError::Validation(format!("Manifest write failed: {e}")))?;
            drop(mf);
            fs::rename(&manifest_tmp, dest_dir.join("manifest.json"))
                .map_err(|e| DomainError::Validation(format!("Manifest publish failed: {e}")))?;
            Ok(manifest)
        })();

        match result {
            Ok(manifest) => serde_json::to_value(manifest)
                .map_err(|e| DomainError::Validation(format!("Manifest JSON failed: {e}"))),
            Err(e) => {
                let _ = fs::remove_dir_all(dest_dir);
                Err(e)
            }
        }
    }
}

/// Restores a verified profile backup manifest into a **new isolated target directory**.
/// Refuses symlinks, path traversal, duplicates, missing/corrupt files, and non-empty targets.
pub fn restore_profile_snapshot(
    archive_dir: &Path,
    target_profile_dir: &Path,
) -> Result<serde_json::Value, DomainError> {
    let manifest_path = archive_dir.join("manifest.json");
    let raw = fs::read(&manifest_path).map_err(|e| {
        DomainError::Validation(format!(
            "Missing or unreadable manifest '{}': {e}",
            manifest_path.display()
        ))
    })?;
    let manifest: ProfileBackupManifest = serde_json::from_slice(&raw)
        .map_err(|e| DomainError::Validation(format!("Invalid backup manifest JSON: {e}")))?;
    if manifest.format_version == 0 || manifest.format_version > PROFILE_BACKUP_FORMAT_VERSION {
        return Err(DomainError::Validation(format!(
            "Unsupported backup manifest format_version {} (max supported: {})",
            manifest.format_version, PROFILE_BACKUP_FORMAT_VERSION
        )));
    }
    if manifest.format_version >= 2 && !manifest.entries.iter().any(|e| e.rel_path == "custos.db") {
        return Err(DomainError::Validation(
            "Incomplete backup manifest: format_version 2 requires core SQLite database 'custos.db'"
                .into(),
        ));
    }
    if target_profile_dir.exists() {
        let non_empty = fs::read_dir(target_profile_dir)
            .map_err(|e| DomainError::Validation(e.to_string()))?
            .next()
            .is_some();
        if non_empty {
            return Err(DomainError::Conflict(format!(
                "Restore target '{}' must be empty or non-existent",
                target_profile_dir.display()
            )));
        }
    } else {
        fs::create_dir_all(target_profile_dir)
            .map_err(|e| DomainError::Validation(format!("Failed creating restore target: {e}")))?;
    }

    let mut seen = BTreeSet::new();
    let res = (|| -> Result<serde_json::Value, DomainError> {
        let (mut sqlite_files, mut cas_files, mut dataset_files) = (0usize, 0usize, 0usize);
        for entry in &manifest.entries {
            let rel = validate_relative_path(&entry.rel_path)?;
            if !seen.insert(entry.rel_path.clone()) {
                return Err(DomainError::Validation(format!(
                    "Duplicate entry in manifest: '{}'",
                    entry.rel_path
                )));
            }
            let src = archive_dir.join(&rel);
            let meta = fs::symlink_metadata(&src).map_err(|e| {
                DomainError::Validation(format!("Missing backup entry '{}': {e}", entry.rel_path))
            })?;
            if meta.file_type().is_symlink() || !meta.is_file() {
                return Err(DomainError::Validation(format!(
                    "Unsafe backup entry (symlink/non-file): '{}'",
                    entry.rel_path
                )));
            }
            let dst = target_profile_dir.join(&rel);
            let (size_bytes, sha256) = copy_file_streaming_verified(&src, &dst)?;
            if size_bytes != entry.size_bytes || sha256 != entry.sha256 {
                return Err(DomainError::IntegrityCheckFailed {
                    expected: format!("{} ({} bytes)", entry.sha256, entry.size_bytes),
                    actual: format!("{sha256} ({size_bytes} bytes)"),
                });
            }
            if entry.rel_path.ends_with(".db") || entry.rel_path.ends_with(".sqlite") {
                if entry.rel_path == "custos.db" {
                    let _ = quiesce_restored_authority(&dst)?;
                }
                verify_sqlite_snapshot(&dst)?;
                sqlite_files += 1;
            } else if entry.rel_path.starts_with("cas/") {
                cas_files += 1;
            } else if entry.rel_path.contains("/datasets/") {
                dataset_files += 1;
            }
        }
        Ok(serde_json::json!({
            "status": "restored",
            "target_profile_dir": target_profile_dir.to_string_lossy(),
            "restored_entries": manifest.entries.len(),
            "sqlite_files": sqlite_files,
            "cas_files": cas_files,
            "dataset_files": dataset_files,
            "secrets_excluded": manifest.secrets_excluded,
            "requires_reauth": true,
        }))
    })();

    if res.is_err() {
        let _ = fs::remove_dir_all(target_profile_dir);
    }
    res
}

#[cfg(test)]
#[path = "profile_backup_tests.rs"]
mod tests;
