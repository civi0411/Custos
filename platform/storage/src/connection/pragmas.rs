use custos_contracts::DomainError;
use rusqlite::Connection;

/// Applies sovereign WAL writer PRAGMAs: incremental auto-vacuum, foreign keys ON, WAL mode, 64 MiB WAL cap, memory temp store, 16 MiB cache, 128 MiB mmap.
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
            PRAGMA synchronous = NORMAL;
            PRAGMA temp_store = MEMORY;
            PRAGMA cache_size = -16000;
            PRAGMA mmap_size = 134217728;
            "#,
        )
        .map_err(|e| {
            DomainError::Validation(format!("Failed to apply SQLite writer PRAGMAs: {}", e))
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
