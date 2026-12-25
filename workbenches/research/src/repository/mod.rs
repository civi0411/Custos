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

    /// Adds `study_id` to pre-studies databases before indexing it (the schema script cannot: `CREATE TABLE IF NOT EXISTS` skips old tables).
    fn ensure_study_scope(
        conn: &rusqlite::Connection,
        table: &str,
        index: &str,
    ) -> Result<(), DomainError> {
        Self::ensure_column(conn, table, "study_id", "TEXT NOT NULL DEFAULT 'default'")?;
        conn.execute_batch(&format!(
            "CREATE INDEX IF NOT EXISTS {index} ON {table}(study_id);"
        ))
        .map_err(|e| DomainError::Validation(e.to_string()))
    }

    pub fn ensure_tables(&self) -> Result<(), DomainError> {
        let conn = self.db.lock()?;
        conn.execute_batch(include_str!("../../migrations/research_schema.sql"))
            .map_err(|e| {
                DomainError::Validation(format!("Failed to initialize research schema: {e}"))
            })?;
        Self::ensure_study_scope(&conn, "research_sources", "idx_research_sources_study")?;
        Self::ensure_study_scope(
            &conn,
            "research_passage_anchors",
            "idx_research_anchors_study",
        )?;
        Self::ensure_study_scope(&conn, "research_claims", "idx_research_claims_study")?;
        Self::ensure_study_scope(
            &conn,
            "research_claim_evidence_links",
            "idx_research_evidence_study",
        )?;
        Self::ensure_study_scope(&conn, "research_experiment_runs", "idx_research_runs_study")?;
        Self::ensure_study_scope(&conn, "research_recipes", "idx_research_recipes_study")?;
        Self::ensure_study_scope(
            &conn,
            "research_execution_records",
            "idx_research_exec_study",
        )?;
        Self::ensure_study_scope(
            &conn,
            "research_synthesis_proposals",
            "idx_research_synthesis_study",
        )?;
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
}
