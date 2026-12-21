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
    let snapshot = Connection::open_with_flags(&snapshot_path, OpenFlags::SQLITE_OPEN_READ_ONLY)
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
    let snapshot = Connection::open_with_flags(&after_publish, OpenFlags::SQLITE_OPEN_READ_ONLY)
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
