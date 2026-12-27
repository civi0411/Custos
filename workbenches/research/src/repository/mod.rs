pub mod claims;
pub mod executions;
pub mod sources;
pub mod synthesis;

use custos_contracts::DomainError;
use std::sync::{Arc, Mutex};

#[derive(Clone)]
pub struct DbConnection(pub Arc<Mutex<rusqlite::Connection>>);

impl DbConnection {
    fn apply_pragmas(conn: &rusqlite::Connection) -> Result<(), DomainError> {
        conn.execute_batch(
            "PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;",
        )
        .map_err(|e| DomainError::Validation(format!("Failed to configure SQLite PRAGMAs: {e}")))
    }

    pub fn new(conn: Arc<Mutex<rusqlite::Connection>>) -> Self {
        Self(conn)
    }

    #[cfg(any(test, feature = "test-support"))]
    pub fn open(path: &str) -> Result<Self, DomainError> {
        let conn =
            rusqlite::Connection::open(path).map_err(|e| DomainError::Validation(e.to_string()))?;
        Self::apply_pragmas(&conn)?;
        Ok(Self(Arc::new(Mutex::new(conn))))
    }

    pub fn open_in_memory() -> Result<Self, DomainError> {
        let conn = rusqlite::Connection::open_in_memory()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Self::apply_pragmas(&conn)?;
        Ok(Self(Arc::new(Mutex::new(conn))))
    }

    pub fn lock(&self) -> Result<std::sync::MutexGuard<'_, rusqlite::Connection>, DomainError> {
        self.0
            .lock()
            .map_err(|e| DomainError::Validation(format!("Database mutex poisoned: {e}")))
    }
}

#[derive(Clone)]
pub struct ResearchRepository {
    pub(crate) db: DbConnection,
}

impl ResearchRepository {
    /// Fallible startup constructor: schema initialization must succeed before the repository is usable.
    pub fn try_new(db: DbConnection) -> Result<Self, DomainError> {
        let repo = Self { db };
        repo.ensure_tables()?;
        Ok(repo)
    }

    /// Convenience constructor that treats schema initialization failure as fatal.
    /// Runtime startup should use [`Self::try_new`] and propagate the error.
    pub fn new(db: DbConnection) -> Self {
        Self::try_new(db).expect("research repository schema initialization must succeed")
    }

    pub fn try_from_raw(writer: Arc<Mutex<rusqlite::Connection>>) -> Result<Self, DomainError> {
        Self::try_new(DbConnection::new(writer))
    }

    pub fn from_raw(writer: Arc<Mutex<rusqlite::Connection>>) -> Self {
        Self::try_from_raw(writer).expect("research repository schema initialization must succeed")
    }

    fn ensure_column(
        conn: &rusqlite::Connection,
        table: &str,
        col: &str,
        col_type: &str,
    ) -> Result<(), DomainError> {
        let pragma_sql = format!("PRAGMA table_info({table})");
        let mut stmt = conn
            .prepare(&pragma_sql)
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let exists = stmt
            .query_map([], |row| row.get::<_, String>(1))
            .map_err(|e| DomainError::Validation(e.to_string()))?
            .filter_map(|r| r.ok())
            .any(|c| c.eq_ignore_ascii_case(col));
        if !exists {
            conn.execute_batch(&format!("ALTER TABLE {table} ADD COLUMN {col} {col_type};"))
                .map_err(|e| DomainError::Validation(e.to_string()))?;
        }
        Ok(())
    }

    fn ensure_study_scope(conn: &rusqlite::Connection) -> Result<(), DomainError> {
        let legacy_tables = [
            "research_sources",
            "research_passage_anchors",
            "research_claims",
            "research_claim_evidence_links",
            "research_experiment_runs",
            "research_recipes",
            "research_execution_records",
            "research_artifacts",
        ];
        for table in legacy_tables {
            let exists: bool = conn
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?1)",
                    [table],
                    |row| row.get(0),
                )
                .map_err(|e| DomainError::Validation(e.to_string()))?;
            if exists {
                Self::ensure_column(conn, table, "study_id", "TEXT NOT NULL DEFAULT 'default'")?;
            }
        }
        Ok(())
    }

    pub fn ensure_tables(&self) -> Result<(), DomainError> {
        let conn = self.db.lock()?;
        // Ensure legacy pre-studies tables have `study_id` before schema CREATE INDEX runs.
        Self::ensure_study_scope(&conn)?;
        conn.execute_batch(include_str!("../../migrations/research_schema.sql"))
            .map_err(|e| {
                DomainError::Validation(format!("Failed to initialize research schema: {e}"))
            })?;
        Self::ensure_column(&conn, "research_execution_records", "record_json", "TEXT")?;
        Self::ensure_column(&conn, "research_sources", "workspace_id", "TEXT")?;
        Self::ensure_column(&conn, "research_sources", "full_text", "TEXT")?;
        Self::ensure_column(
            &conn,
            "research_sources",
            "visibility",
            "TEXT NOT NULL DEFAULT 'workspace'",
        )?;
        Self::ensure_column(&conn, "research_claims", "workspace_id", "TEXT")?;
        Self::ensure_column(
            &conn,
            "research_claims",
            "visibility",
            "TEXT NOT NULL DEFAULT 'workspace'",
        )?;
        Ok(())
    }
}

#[cfg(test)]
mod tests_checkpoint;
#[cfg(test)]
mod tests_lifecycle;

#[cfg(test)]
mod constructor_tests {
    use super::*;

    #[test]
    fn try_new_returns_schema_initialization_failure() {
        let path = std::env::temp_dir().join(format!(
            "custos-research-readonly-{}-{}.sqlite",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        rusqlite::Connection::open(&path).unwrap();
        let connection = rusqlite::Connection::open_with_flags(
            &path,
            rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
        )
        .unwrap();

        let result =
            ResearchRepository::try_new(DbConnection::new(Arc::new(Mutex::new(connection))));

        assert!(
            result.is_err(),
            "read-only schema initialization must fail closed"
        );
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn ensure_tables_upgrades_pre_studies_database() {
        let db = DbConnection::open_in_memory().unwrap();
        {
            let conn = db.lock().unwrap();
            conn.execute_batch(
                "CREATE TABLE research_sources (
                    id TEXT PRIMARY KEY,
                    source_type TEXT NOT NULL,
                    title TEXT NOT NULL,
                    doi TEXT,
                    authors_json TEXT NOT NULL,
                    year INTEGER,
                    content_hash TEXT NOT NULL,
                    local_path TEXT,
                    verified INTEGER NOT NULL DEFAULT 0,
                    abstract_text TEXT,
                    created_at INTEGER NOT NULL
                );",
            )
            .unwrap();
        }
        let repo = ResearchRepository::try_new(db).expect("legacy upgrade must succeed");
        let conn = repo.db.lock().unwrap();
        let study_id: String = conn
            .query_row(
                "SELECT id FROM research_studies WHERE id = 'default'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(study_id, "default");
    }
}
