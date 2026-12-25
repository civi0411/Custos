use custos_contracts::DomainError;
use rusqlite::Connection;

/// Applies sovereign WAL writer PRAGMAs: incremental auto-vacuum, foreign keys ON, WAL mode, 64 MiB WAL cap, FULL durability, memory temp store, 16 MiB cache, 128 MiB mmap.
pub fn apply_writer_pragmas(writer: &Connection) -> Result<(), DomainError> {
    writer
        .execute_batch(
            r#"
            PRAGMA auto_vacuum = INCREMENTAL;
            PRAGMA foreign_keys = ON;
            PRAGMA journal_mode = WAL;
            PRAGMA wal_autocheckpoint = 1000;
            PRAGMA journal_size_limit = 67108864;
            PRAGMA busy_timeout = 5000;
            PRAGMA synchronous = FULL;
            PRAGMA temp_store = MEMORY;
            PRAGMA cache_size = -16000;
            PRAGMA mmap_size = 134217728;
            "#,
        )
        .map_err(|e| {
            DomainError::Validation(format!("Failed to apply SQLite writer PRAGMAs: {}", e))
        })
}

/// Verified runtime metadata and effective durability PRAGMAs read back from SQLite.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct SqliteRuntimeInfo {
    pub version: String,
    pub source_id: String,
    pub synchronous: i64,
    pub journal_mode: String,
    pub auto_vacuum: i64,
    pub wal_autocheckpoint: i64,
    pub journal_size_limit: i64,
}

pub fn sqlite_runtime_info(conn: &Connection) -> Result<SqliteRuntimeInfo, DomainError> {
    let version: String = conn
        .query_row("SELECT sqlite_version()", [], |r| r.get(0))
        .map_err(|e| DomainError::Validation(format!("Failed reading sqlite_version(): {e}")))?;
    let source_id: String = conn
        .query_row("SELECT sqlite_source_id()", [], |r| r.get(0))
        .map_err(|e| DomainError::Validation(format!("Failed reading sqlite_source_id(): {e}")))?;
    let synchronous: i64 = conn
        .query_row("PRAGMA synchronous", [], |r| r.get(0))
        .map_err(|e| DomainError::Validation(format!("Failed reading PRAGMA synchronous: {e}")))?;
    let journal_mode: String = conn
        .query_row("PRAGMA journal_mode", [], |r| r.get(0))
        .map_err(|e| DomainError::Validation(format!("Failed reading PRAGMA journal_mode: {e}")))?;
    let auto_vacuum: i64 = conn
        .query_row("PRAGMA auto_vacuum", [], |r| r.get(0))
        .map_err(|e| DomainError::Validation(format!("Failed reading PRAGMA auto_vacuum: {e}")))?;
    let wal_autocheckpoint: i64 = conn
        .query_row("PRAGMA wal_autocheckpoint", [], |r| r.get(0))
        .map_err(|e| {
            DomainError::Validation(format!("Failed reading PRAGMA wal_autocheckpoint: {e}"))
        })?;
    let journal_size_limit: i64 = conn
        .query_row("PRAGMA journal_size_limit", [], |r| r.get(0))
        .map_err(|e| {
            DomainError::Validation(format!("Failed reading PRAGMA journal_size_limit: {e}"))
        })?;
    Ok(SqliteRuntimeInfo {
        version,
        source_id,
        synchronous,
        journal_mode,
        auto_vacuum,
        wal_autocheckpoint,
        journal_size_limit,
    })
}

/// Applies read-only PRAGMAs: foreign keys ON, busy timeout 5s, memory temp store, 4 MiB cache, 128 MiB mmap, query_only ON.
pub fn apply_reader_pragmas(reader: &Connection) -> Result<(), DomainError> {
    reader
        .execute_batch(
            r#"
            PRAGMA foreign_keys = ON;
            PRAGMA busy_timeout = 5000;
            PRAGMA temp_store = MEMORY;
            PRAGMA cache_size = -4000;
            PRAGMA mmap_size = 134217728;
            PRAGMA query_only = ON;
            "#,
        )
        .map_err(|e| DomainError::Validation(format!("Failed to configure reader PRAGMAs: {}", e)))
}

/// Returns `(wal_bytes, shm_bytes)` for a file-backed SQLite database, or `(0, 0)` if absent.
pub fn db_sidecar_bytes(db_path: &std::path::Path) -> (u64, u64) {
    let wal = std::fs::metadata(format!("{}-wal", db_path.display()))
        .map(|m| m.len())
        .unwrap_or(0);
    let shm = std::fs::metadata(format!("{}-shm", db_path.display()))
        .map(|m| m.len())
        .unwrap_or(0);
    (wal, shm)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writer_and_reader_pragmas_apply_cleanly() {
        let writer = Connection::open_in_memory().unwrap();
        apply_writer_pragmas(&writer).unwrap();
        let autovac: i64 = writer
            .query_row("PRAGMA auto_vacuum", [], |r| r.get(0))
            .unwrap();
        let jlimit: i64 = writer
            .query_row("PRAGMA journal_size_limit", [], |r| r.get(0))
            .unwrap();
        let wcache: i64 = writer
            .query_row("PRAGMA cache_size", [], |r| r.get(0))
            .unwrap();
        let wtemp: i64 = writer
            .query_row("PRAGMA temp_store", [], |r| r.get(0))
            .unwrap();
        assert_eq!(autovac, 2);
        assert_eq!(jlimit, 67_108_864);
        assert_eq!(wcache, -16000);
        assert_eq!(wtemp, 2);
        let info = sqlite_runtime_info(&writer).unwrap();
        assert_eq!(info.synchronous, 2, "writer must run with synchronous=FULL");
        assert!(!info.version.is_empty());
        assert!(!info.source_id.is_empty());
        let parts: Vec<u32> = info
            .version
            .split('.')
            .filter_map(|p| p.parse().ok())
            .collect();
        assert!(
            parts.len() >= 3 && (parts[0], parts[1], parts[2]) >= (3, 51, 3),
            "bundled SQLite {} must be >= 3.51.3 for WAL-reset race fix",
            info.version
        );

        let reader = Connection::open_in_memory().unwrap();
        apply_reader_pragmas(&reader).unwrap();
        let rcache: i64 = reader
            .query_row("PRAGMA cache_size", [], |r| r.get(0))
            .unwrap();
        let qonly: i64 = reader
            .query_row("PRAGMA query_only", [], |r| r.get(0))
            .unwrap();
        assert_eq!(rcache, -4000);
        assert_eq!(qonly, 1);
    }
}
