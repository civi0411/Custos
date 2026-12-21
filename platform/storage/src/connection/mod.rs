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
    fn reader_pool_caps_active_connections_and_wakes_waiters() {
        let mut db = DbConnection::open_in_memory().expect("open in memory");
        db.reader_pool = Arc::new(ReaderPool::new(db.reader_pool.uri.clone(), true, 1));
        let held_reader = db.reader().expect("first reader slot");
        let (tx, rx) = std::sync::mpsc::channel();
        let db_clone = db.clone();
        let waiter = thread::spawn(move || {
            let reader = db_clone.reader().expect("waiter acquires released slot");
            tx.send(()).expect("notify test thread");
            drop(reader);
        });

        assert!(rx
            .recv_timeout(std::time::Duration::from_millis(30))
            .is_err());
        drop(held_reader);
        rx.recv_timeout(std::time::Duration::from_secs(2))
            .expect("released reader slot wakes waiter");
        waiter.join().expect("waiter completes");
        assert_eq!(db.reader_pool.state.lock().unwrap().total, 1);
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

    #[test]
    fn online_snapshot_preserves_wal_data_checks_integrity_and_never_overwrites() {
        let profile = tempfile::tempdir().expect("profile directory");
        let source_path = profile.path().join("custos.db");
        let snapshot_path = profile.path().join("backups").join("custos.db");
        let db = DbConnection::open(source_path.to_str().unwrap()).expect("open source db");
        {
            let writer = db.lock().expect("writer lock");
            writer
                .execute_batch(
                    "CREATE TABLE snapshot_probe (id TEXT PRIMARY KEY, value TEXT NOT NULL);
                     INSERT INTO snapshot_probe VALUES ('wal-row', 'visible in online backup');",
                )
                .expect("write source data");
        }

        let created = db
            .backup_to_file(&snapshot_path)
            .expect("verified snapshot");
        assert_eq!(created, snapshot_path);
        let snapshot =
            Connection::open_with_flags(&snapshot_path, OpenFlags::SQLITE_OPEN_READ_ONLY)
                .expect("open snapshot");
        let copied: String = snapshot
            .query_row(
                "SELECT value FROM snapshot_probe WHERE id = 'wal-row'",
                [],
                |row| row.get(0),
            )
            .expect("snapshot includes committed WAL data");
        assert_eq!(copied, "visible in online backup");
        assert!(matches!(
            db.backup_to_file(&snapshot_path),
            Err(DomainError::Conflict(_))
        ));
    }

    #[test]
    fn snapshot_publish_failure_boundaries_leave_recoverable_filesystem_state() {
        let profile = tempfile::tempdir().expect("profile directory");
        let source_path = profile.path().join("custos.db");
        let db = DbConnection::open(source_path.to_str().unwrap()).expect("open source db");
        {
            let writer = db.lock().expect("writer lock");
            writer
                .execute_batch(
                    "CREATE TABLE snapshot_probe (id TEXT PRIMARY KEY, value TEXT NOT NULL);
                     INSERT INTO snapshot_probe VALUES ('row', 'verified');",
                )
                .expect("write source data");
        }

        let before_publish = profile.path().join("backups/before.sqlite");
        let result = db.backup_to_file_with_publish_hook(&before_publish, |stage| {
            if stage == SnapshotPublishStage::BeforePublish {
                return Err(DomainError::Validation("injected before publish".into()));
            }
            Ok(())
        });
        assert!(matches!(result, Err(DomainError::Validation(_))));
        assert!(!before_publish.exists());

        let after_publish = profile.path().join("backups/after.sqlite");
        let result = db.backup_to_file_with_publish_hook(&after_publish, |stage| {
            if stage == SnapshotPublishStage::AfterPublish {
                return Err(DomainError::Validation("injected after publish".into()));
            }
            Ok(())
        });
        assert!(matches!(result, Err(DomainError::Validation(_))));
        assert!(after_publish.exists());
        let snapshot =
            Connection::open_with_flags(&after_publish, OpenFlags::SQLITE_OPEN_READ_ONLY)
                .expect("published snapshot remains readable after uncertain result");
        let value: String = snapshot
            .query_row(
                "SELECT value FROM snapshot_probe WHERE id = 'row'",
                [],
                |row| row.get(0),
            )
            .expect("published snapshot contains committed source data");
        assert_eq!(value, "verified");
        assert!(matches!(
            db.backup_to_file(&after_publish),
            Err(DomainError::Conflict(_))
        ));

        for entry in std::fs::read_dir(profile.path().join("backups")).unwrap() {
            let name = entry.unwrap().file_name();
            assert!(
                !name.to_string_lossy().ends_with(".snapshot-tmp"),
                "temporary snapshot file was not cleaned up"
            );
        }
    }

    #[test]
    fn snapshot_publication_recovers_after_abrupt_process_exit_at_publish_boundaries() {
        const DB_ENV: &str = "CUSTOS_SNAPSHOT_CRASH_TEST_DB";
        const DEST_ENV: &str = "CUSTOS_SNAPSHOT_CRASH_TEST_DEST";
        const STAGE_ENV: &str = "CUSTOS_SNAPSHOT_CRASH_TEST_STAGE";
        const EXIT_CODE: i32 = 86;

        if let (Ok(source), Ok(destination), Ok(stage)) = (
            std::env::var(DB_ENV),
            std::env::var(DEST_ENV),
            std::env::var(STAGE_ENV),
        ) {
            let db = DbConnection::open(&source).expect("child opens the prepared source DB");
            let destination = std::path::PathBuf::from(destination);
            let _ = db.backup_to_file_with_publish_hook(&destination, |current| {
                let matches_stage = matches!(
                    (stage.as_str(), current),
                    ("before", SnapshotPublishStage::BeforePublish)
                        | ("after", SnapshotPublishStage::AfterPublish)
                );
                if matches_stage {
                    // Exit without unwinding or running the snapshot temp cleanup.
                    std::process::exit(EXIT_CODE);
                }
                Ok(())
            });
            panic!("child did not reach the requested snapshot publish boundary");
        }

        let profile = tempfile::tempdir().expect("profile directory");
        let source = profile.path().join("custos.db");
        {
            let db = DbConnection::open(source.to_str().unwrap()).expect("open source db");
            let writer = db.lock().expect("writer lock");
            writer
                .execute_batch(
                    "CREATE TABLE snapshot_probe (id TEXT PRIMARY KEY, value TEXT NOT NULL);
                     INSERT INTO snapshot_probe VALUES ('row', 'verified after process exit');",
                )
                .expect("write source data");
        }

        for (stage, name, should_be_published) in [
            ("before", "before-exit.sqlite", false),
            ("after", "after-exit.sqlite", true),
        ] {
            let destination = profile.path().join("backups").join(name);
            let status = std::process::Command::new(
                std::env::current_exe().expect("resolve storage test executable"),
            )
            .arg("snapshot_publication_recovers_after_abrupt_process_exit_at_publish_boundaries")
            .arg("--nocapture")
            .env(DB_ENV, &source)
            .env(DEST_ENV, &destination)
            .env(STAGE_ENV, stage)
            .status()
            .expect("run snapshot crash-boundary child");

            assert_eq!(status.code(), Some(EXIT_CODE), "stage {stage}");
            assert_eq!(destination.exists(), should_be_published, "stage {stage}");

            let db = DbConnection::open(source.to_str().unwrap()).expect("reopen source db");
            if should_be_published {
                let snapshot =
                    Connection::open_with_flags(&destination, OpenFlags::SQLITE_OPEN_READ_ONLY)
                        .expect("published snapshot remains readable after process exit");
                let value: String = snapshot
                    .query_row(
                        "SELECT value FROM snapshot_probe WHERE id = 'row'",
                        [],
                        |row| row.get(0),
                    )
                    .expect("snapshot contains committed source data");
                assert_eq!(value, "verified after process exit");
                assert!(matches!(
                    db.backup_to_file(&destination),
                    Err(DomainError::Conflict(_))
                ));
            } else {
                let retried = db
                    .backup_to_file(&destination)
                    .expect("retry can publish after process exits before publication");
                assert_eq!(retried, destination);
            }
        }
    }
}
