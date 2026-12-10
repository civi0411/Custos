pub mod pool;
pub mod pragmas;
pub mod workbench;

pub use pool::{PooledReader, ReaderPool, DEFAULT_POOL_MAX_SIZE};
pub use pragmas::{apply_reader_pragmas, apply_writer_pragmas};
pub use workbench::WorkbenchStorageBreakdown;

use crate::migrations::run_migrations;
use custos_contracts::DomainError;
use rusqlite::{Connection, OpenFlags};
use std::sync::{Arc, Mutex, MutexGuard};

/// Managed thread-safe SQLite connection handle with dedicated WAL Reader Pool.
/// Writes acquire the single sovereign writer lock.
/// Reads acquire independent read-only connections from the reader pool,
/// enabling high-concurrency read fan-out without serializing workers.
#[derive(Clone)]
pub struct DbConnection {
    writer: Arc<Mutex<Connection>>,
    reader_pool: Arc<ReaderPool>,
}

impl DbConnection {
    /// Opens an in-memory database with shared cache for reader pool and runs all migrations.
    pub fn open_in_memory() -> Result<Self, DomainError> {
        let mem_id = uuid::Uuid::new_v4().simple();
        let uri = format!("file:custos_mem_{}?mode=memory&cache=shared", mem_id);

        let writer = Connection::open_with_flags(
            &uri,
            OpenFlags::SQLITE_OPEN_READ_WRITE
                | OpenFlags::SQLITE_OPEN_CREATE
                | OpenFlags::SQLITE_OPEN_URI,
        )
        .map_err(|e| {
            DomainError::Validation(format!("Failed to open shared in-memory SQLite: {}", e))
        })?;

        Self::configure_and_init(writer, uri, true)
    }

    /// Opens a file-backed SQLite database in WAL mode and runs all migrations.
    pub fn open(path: &str) -> Result<Self, DomainError> {
        if path != ":memory:" && !path.starts_with("file:") {
            if let Some(parent) = std::path::Path::new(path).parent() {
                if !parent.as_os_str().is_empty() {
                    std::fs::create_dir_all(parent).map_err(|e| {
                        DomainError::Validation(format!(
                            "Failed to create SQLite parent directory for {}: {}",
                            path, e
                        ))
                    })?;
                }
            }
        }
        let writer = Connection::open(path).map_err(|e| {
            DomainError::Validation(format!("Failed to open SQLite at {}: {}", path, e))
        })?;

        Self::configure_and_init(writer, path.to_string(), false)
    }

    /// Configures connection PRAGMAs, runs migrations on writer, and initializes reader pool.
    fn configure_and_init(
        writer: Connection,
        uri: String,
        is_memory: bool,
    ) -> Result<Self, DomainError> {
        apply_writer_pragmas(&writer)?;

        run_migrations(&writer)
            .map_err(|e| DomainError::Validation(format!("Failed to run migrations: {}", e)))?;

        let reader_pool = Arc::new(ReaderPool::new(uri, is_memory, DEFAULT_POOL_MAX_SIZE));

        Ok(Self {
            writer: Arc::new(Mutex::new(writer)),
            reader_pool,
        })
    }

    /// Acquires a lock on the underlying sovereign writer connection.
    pub fn lock(&self) -> Result<MutexGuard<'_, Connection>, DomainError> {
        self.writer
            .lock()
            .map_err(|e| DomainError::Validation(format!("Database writer mutex poisoned: {}", e)))
    }

    /// Returns a clone of the sovereign writer Arc mutex handle.
    pub fn writer_arc(&self) -> Arc<Mutex<Connection>> {
        self.writer.clone()
    }

    /// Returns true when backed by an in-memory SQLite database.
    pub fn is_memory(&self) -> bool {
        self.reader_pool.is_memory
    }

    /// Returns the filesystem path of the primary database when file-backed.
    pub fn database_path(&self) -> Option<std::path::PathBuf> {
        if self.reader_pool.is_memory
            || self.reader_pool.uri == ":memory:"
            || self.reader_pool.uri.starts_with("file:")
        {
            None
        } else {
            Some(std::path::PathBuf::from(&self.reader_pool.uri))
        }
    }

    /// Resolves the isolated per-workbench SQLite path (`<db_dir>/workbenches/wb_<id>.sqlite`)
    /// without touching the filesystem until the workbench is actually activated.
    pub fn workbench_db_path(&self, workbench_id: &str) -> Option<std::path::PathBuf> {
        let sanitized: String = workbench_id
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
            .collect();
        if sanitized.is_empty() {
            return None;
        }
        let main_path = self.database_path()?;
        let parent = main_path
            .parent()
            .filter(|p| !p.as_os_str().is_empty())
            .unwrap_or_else(|| std::path::Path::new("."));
        Some(
            parent
                .join("workbenches")
                .join(format!("wb_{sanitized}.sqlite")),
        )
    }

    /// Acquires a pooled reader connection from the WAL reader pool.
    pub fn reader(&self) -> Result<PooledReader, DomainError> {
        // Try to pop from idle pool
        {
            let mut idle = self.reader_pool.idle.lock().map_err(|e| {
                DomainError::Validation(format!("Reader pool mutex poisoned: {}", e))
            })?;
            if let Some(conn) = idle.pop() {
                return Ok(PooledReader {
                    conn: Some(conn),
                    pool: self.reader_pool.clone(),
                });
            }
        }

        // Open a new reader connection
        let conn = if self.reader_pool.is_memory {
            Connection::open_with_flags(
                &self.reader_pool.uri,
                OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_URI,
            )
        } else {
            Connection::open_with_flags(
                &self.reader_pool.uri,
                OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_URI,
            )
        }
        .map_err(|e| DomainError::Validation(format!("Failed to open reader connection: {}", e)))?;

        apply_reader_pragmas(&conn)?;

        Ok(PooledReader {
            conn: Some(conn),
            pool: self.reader_pool.clone(),
        })
    }

    /// Runs a read-only closure using a pooled reader connection.
    pub fn read<F, R>(&self, f: F) -> Result<R, DomainError>
    where
        F: FnOnce(&Connection) -> Result<R, DomainError>,
    {
        let reader = self.reader()?;
        f(&reader)
    }

    /// Attaches an auxiliary SQLite database file under a schema alias (e.g. "quant", "research").
    pub fn attach_partition(&self, schema_alias: &str, file_path: &str) -> Result<(), DomainError> {
        let conn = self.lock()?;
        if !schema_alias
            .chars()
            .all(|c| c.is_alphanumeric() || c == '_')
            || schema_alias.is_empty()
        {
            return Err(DomainError::Validation(format!(
                "Invalid SQLite schema alias: '{schema_alias}'. Must be non-empty alphanumeric.",
            )));
        }
        let sql = format!("ATTACH DATABASE ?1 AS {schema_alias};");
        conn.execute(&sql, [file_path]).map_err(|e| {
            DomainError::Validation(format!(
                "Failed to ATTACH database '{file_path}' as '{schema_alias}': {e}"
            ))
        })?;
        Ok(())
    }

    /// Detaches an auxiliary SQLite database schema alias.
    pub fn detach_partition(&self, schema_alias: &str) -> Result<(), DomainError> {
        let conn = self.lock()?;
        if !schema_alias
            .chars()
            .all(|c| c.is_alphanumeric() || c == '_')
            || schema_alias.is_empty()
        {
            return Err(DomainError::Validation(format!(
                "Invalid SQLite schema alias: '{schema_alias}'.",
            )));
        }
        let sql = format!("DETACH DATABASE {schema_alias};");
        conn.execute(&sql, []).map_err(|e| {
            DomainError::Validation(format!(
                "Failed to DETACH database schema '{schema_alias}': {e}"
            ))
        })?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::thread;

    #[test]
    fn test_concurrent_readers_in_memory() {
        let db = DbConnection::open_in_memory().expect("open in memory");

        // Insert test data via writer
        {
            let conn = db.lock().expect("writer lock");
            conn.execute(
                "INSERT INTO tasks (id, title, status, epoch, created_at, updated_at)
                 VALUES ('task_pool_1', 'Pool Test', 'pending', 1, '2026-10-04T00:00:00Z', '2026-10-04T00:00:00Z')",
                [],
            )
            .expect("insert task");
        }

        // Concurrently read via 8 worker threads using reader pool
        let success_count = Arc::new(AtomicUsize::new(0));
        let mut handles = Vec::new();

        for _ in 0..8 {
            let db_clone = db.clone();
            let count_clone = success_count.clone();
            handles.push(thread::spawn(move || {
                let reader = db_clone.reader().expect("acquire reader");
                let mut stmt = reader
                    .prepare("SELECT title FROM tasks WHERE id = 'task_pool_1'")
                    .unwrap();
                let title: String = stmt.query_row([], |row| row.get(0)).unwrap();
                if title == "Pool Test" {
                    count_clone.fetch_add(1, Ordering::SeqCst);
                }
            }));
        }

        for h in handles {
            h.join().unwrap();
        }

        assert_eq!(success_count.load(Ordering::SeqCst), 8);
    }

    #[test]
    fn test_concurrent_readers_file_wal() {
        let tmp = tempfile::NamedTempFile::new().expect("create temp file");
        let path = tmp.path().to_str().expect("valid path");

        let db = DbConnection::open(path).expect("open file db");

        // Insert test data via writer
        {
            let conn = db.lock().expect("writer lock");
            conn.execute(
                "INSERT INTO tasks (id, title, status, epoch, created_at, updated_at)
                 VALUES ('task_wal_1', 'WAL Test', 'pending', 1, '2026-10-04T00:00:00Z', '2026-10-04T00:00:00Z')",
                [],
            )
            .expect("insert task");
        }

        // Concurrently read via 8 worker threads while writer performs updates
        let success_count = Arc::new(AtomicUsize::new(0));
        let mut handles = Vec::new();

        for _ in 0..8 {
            let db_clone = db.clone();
            let count_clone = success_count.clone();
            handles.push(thread::spawn(move || {
                let reader = db_clone.reader().expect("acquire reader");
                let mut stmt = reader
                    .prepare("SELECT title FROM tasks WHERE id = 'task_wal_1'")
                    .unwrap();
                let title: String = stmt.query_row([], |row| row.get(0)).unwrap();
                if title == "WAL Test" {
                    count_clone.fetch_add(1, Ordering::SeqCst);
                }
            }));
        }

        for h in handles {
            h.join().unwrap();
        }

        assert_eq!(success_count.load(Ordering::SeqCst), 8);
    }

    #[test]
    fn test_attach_and_detach_partition() {
        let db = DbConnection::open_in_memory().expect("open in memory");
        let aux_file = tempfile::NamedTempFile::new().expect("aux temp file");
        let aux_path = aux_file.path().to_str().expect("valid aux path");

        // Initialize aux db table
        {
            let aux_conn = Connection::open(aux_path).expect("open aux");
            aux_conn
                .execute("CREATE TABLE aux_records (id TEXT PRIMARY KEY);", [])
                .expect("create table in aux");
            aux_conn
                .execute("INSERT INTO aux_records VALUES ('rec_1');", [])
                .expect("insert in aux");
        }

        // Attach to main connection
        db.attach_partition("aux", aux_path).expect("attach aux");

        // Query through main writer
        {
            let conn = db.lock().expect("lock writer");
            let mut stmt = conn
                .prepare("SELECT id FROM aux.aux_records WHERE id = 'rec_1'")
                .expect("prepare attached query");
            let id: String = stmt
                .query_row([], |row| row.get(0))
                .expect("query attached row");
            assert_eq!(id, "rec_1");
        }

        // Detach
        db.detach_partition("aux").expect("detach aux");
    }
}
