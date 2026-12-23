pub mod evaluator_registry;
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

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum SnapshotPublishStage {
    BeforePublish,
    AfterPublish,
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

    /// Creates a non-overwriting, integrity-checked SQLite snapshot using SQLite's online
    /// backup API. The writer lock freezes this process's mutations for the snapshot; callers
    /// coordinating a whole profile must quiesce every workbench store before invoking it.
    pub fn backup_to_file(
        &self,
        destination: impl AsRef<std::path::Path>,
    ) -> Result<std::path::PathBuf, DomainError> {
        self.backup_to_file_with_publish_hook(destination, |_| Ok(()))
    }

    fn backup_to_file_with_publish_hook<F>(
        &self,
        destination: impl AsRef<std::path::Path>,
        mut publish_hook: F,
    ) -> Result<std::path::PathBuf, DomainError>
    where
        F: FnMut(SnapshotPublishStage) -> Result<(), DomainError>,
    {
        use rusqlite::DatabaseName;

        let destination = destination.as_ref();
        if self.is_memory() {
            return Err(DomainError::Validation(
                "Cannot create a durable profile snapshot from an in-memory database".into(),
            ));
        }
        if destination.exists() {
            return Err(DomainError::Conflict(format!(
                "Snapshot destination already exists: {}",
                destination.display()
            )));
        }
        let parent = destination
            .parent()
            .filter(|path| !path.as_os_str().is_empty())
            .unwrap_or_else(|| std::path::Path::new("."));
        std::fs::create_dir_all(parent).map_err(|error| {
            DomainError::Validation(format!(
                "Failed creating snapshot directory '{}': {error}",
                parent.display()
            ))
        })?;
        let file_name = destination
            .file_name()
            .and_then(|name| name.to_str())
            .ok_or_else(|| {
                DomainError::Validation("Snapshot destination needs a valid file name".into())
            })?;
        let temporary = parent.join(format!(
            ".{file_name}.{}.snapshot-tmp",
            uuid::Uuid::new_v4().simple()
        ));

        let backup_result = (|| {
            let writer = self.lock()?;
            writer
                .backup(DatabaseName::Main, &temporary, None)
                .map_err(|error| {
                    DomainError::Validation(format!(
                        "SQLite online backup to '{}' failed: {error}",
                        temporary.display()
                    ))
                })?;
            drop(writer);

            // FTS5 integrity_check may repair its inverted index while validating, so run this
            // only on the private temporary copy with a writable connection.
            let snapshot = Connection::open(&temporary).map_err(|error| {
                DomainError::Validation(format!(
                    "Failed reopening SQLite snapshot '{}': {error}",
                    temporary.display()
                ))
            })?;
            let integrity: String = snapshot
                .query_row("PRAGMA integrity_check", [], |row| row.get(0))
                .map_err(|error| {
                    DomainError::Validation(format!("Snapshot integrity check failed: {error}"))
                })?;
            if integrity != "ok" {
                return Err(DomainError::IntegrityCheckFailed {
                    expected: "ok".into(),
                    actual: integrity,
                });
            }
            let has_foreign_key_violation: bool = snapshot
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM pragma_foreign_key_check)",
                    [],
                    |row| row.get(0),
                )
                .map_err(|error| {
                    DomainError::Validation(format!("Snapshot foreign-key check failed: {error}"))
                })?;
            if has_foreign_key_violation {
                return Err(DomainError::Validation(
                    "SQLite snapshot contains foreign-key violations".into(),
                ));
            }
            drop(snapshot);

            publish_hook(SnapshotPublishStage::BeforePublish)?;

            // A hard link publishes the verified file atomically and fails if another caller
            // already claimed the destination; rename would silently overwrite that snapshot.
            std::fs::hard_link(&temporary, destination).map_err(|error| {
                DomainError::Validation(format!(
                    "Failed publishing SQLite snapshot '{}': {error}",
                    destination.display()
                ))
            })?;
            publish_hook(SnapshotPublishStage::AfterPublish)?;
            Ok(destination.to_path_buf())
        })();

        let _ = std::fs::remove_file(&temporary);
        for suffix in ["-wal", "-shm"] {
            let mut sidecar = temporary.as_os_str().to_os_string();
            sidecar.push(suffix);
            let _ = std::fs::remove_file(std::path::PathBuf::from(sidecar));
        }
        backup_result
    }

    /// Resolves the isolated per-workbench SQLite path (`<db_dir>/workbenches/wb_<id>.sqlite`)
    /// without touching the filesystem until the workbench is actually activated.
    pub fn workbench_db_path(&self, workbench_id: &str) -> Option<std::path::PathBuf> {
        if workbench_id.is_empty()
            || !workbench_id
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')
        {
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
                .join(format!("wb_{workbench_id}.sqlite")),
        )
    }

    /// Acquires a pooled reader connection from the WAL reader pool.
    pub fn reader(&self) -> Result<PooledReader, DomainError> {
        // Reserve one of the bounded reader slots before opening a connection. Waiting here is
        // intentional: opening another SQLite handle would violate the configured pool cap.
        {
            let mut state = self.reader_pool.state.lock().map_err(|e| {
                DomainError::Validation(format!("Reader pool mutex poisoned: {}", e))
            })?;
            loop {
                if let Some(conn) = state.idle.pop() {
                    return Ok(PooledReader {
                        conn: Some(conn),
                        pool: self.reader_pool.clone(),
                    });
                }
                if state.total < self.reader_pool.max_size {
                    state.total += 1;
                    break;
                }
                state = self.reader_pool.available.wait(state).map_err(|e| {
                    DomainError::Validation(format!("Reader pool mutex poisoned: {}", e))
                })?;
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
        .map_err(|e| {
            if let Ok(mut state) = self.reader_pool.state.lock() {
                state.total = state.total.saturating_sub(1);
                self.reader_pool.available.notify_one();
            }
            DomainError::Validation(format!("Failed to open reader connection: {}", e))
        })?;

        if let Err(error) = apply_reader_pragmas(&conn) {
            if let Ok(mut state) = self.reader_pool.state.lock() {
                state.total = state.total.saturating_sub(1);
                self.reader_pool.available.notify_one();
            }
            return Err(error);
        }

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
mod tests;
