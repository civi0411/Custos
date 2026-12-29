//! Assistant Draft Repository (SQLite Implementation)
//!
//! Handles durable persistence of assistant communication drafts,
//! meeting proposals, and locked payloads for the Assistant Workbench.

use crate::domain::{AssistantDraft, AssistantDraftPort};
use async_trait::async_trait;
use custos_contracts::DomainError;
use rusqlite::{params, OptionalExtension};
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
pub struct AssistantRepository {
    pub(crate) db: DbConnection,
}

impl AssistantRepository {
    /// Fallible startup constructor: schema initialization must succeed before the repository is usable.
    pub fn try_new(db: DbConnection) -> Result<Self, DomainError> {
        let repo = Self { db };
        repo.ensure_tables()?;
        Ok(repo)
    }

    /// Convenience constructor that treats schema initialization failure as fatal.
    /// Runtime startup should use [`Self::try_new`] and propagate the error.
    pub fn new(db: DbConnection) -> Self {
        Self::try_new(db).expect("assistant repository schema initialization must succeed")
    }

    pub fn try_from_raw(writer: Arc<Mutex<rusqlite::Connection>>) -> Result<Self, DomainError> {
        Self::try_new(DbConnection::new(writer))
    }

    pub fn from_raw(writer: Arc<Mutex<rusqlite::Connection>>) -> Self {
        Self::try_from_raw(writer).expect("assistant repository schema initialization must succeed")
    }

    pub fn ensure_tables(&self) -> Result<(), DomainError> {
        let conn = self.db.lock()?;
        conn.execute_batch(include_str!("../migrations/assistant_schema.sql"))
            .map_err(|e| {
                DomainError::Validation(format!("Failed to initialize assistant schema: {e}"))
            })?;
        Ok(())
    }

    pub fn save_draft_sync(&self, draft: &AssistantDraft) -> Result<(), DomainError> {
        let mut conn = self.db.lock()?;
        let tx = conn
            .transaction()
            .map_err(|error| DomainError::Validation(error.to_string()))?;
        let affected = tx
            .execute(
                "INSERT INTO assistant_drafts (id, task_id, session_id, title, kind, content, recipient, status, payload_lock, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
                 ON CONFLICT(id) DO UPDATE SET
                    title = excluded.title,
                    kind = excluded.kind,
                    content = excluded.content,
                    recipient = excluded.recipient,
                    status = excluded.status,
                    payload_lock = excluded.payload_lock,
                    updated_at = excluded.updated_at
                 WHERE excluded.updated_at >= assistant_drafts.updated_at",
                params![
                    draft.id,
                    draft.task_id,
                    draft.session_id,
                    draft.title,
                    draft.kind,
                    draft.content,
                    draft.recipient,
                    draft.status,
                    draft.payload_lock,
                    draft.created_at,
                    draft.updated_at,
                ],
            )
            .map_err(|e| DomainError::Validation(format!("Failed to save draft: {}", e)))?;
        if affected == 0 {
            return Err(DomainError::Conflict(format!(
                "Stale draft write rejected for '{}' (updated_at '{}')",
                draft.id, draft.updated_at
            )));
        }
        tx.execute(
            "INSERT INTO outbox_messages (id, topic, payload, created_at) VALUES (?1, ?2, ?3, ?4)",
            params![
                custos_contracts::new_id("draft_event"),
                "assistant.draft.saved",
                serde_json::json!({
                    "draft_id": draft.id,
                    "session_id": draft.session_id,
                    "status": draft.status
                })
                .to_string(),
                chrono::Utc::now().to_rfc3339()
            ],
        )
        .map_err(|e| DomainError::Validation(format!("Failed to record draft event: {e}")))?;
        tx.commit()
            .map_err(|error| DomainError::Validation(error.to_string()))?;
        Ok(())
    }

    pub fn get_draft_sync(&self, id: &str) -> Result<Option<AssistantDraft>, DomainError> {
        let conn = self.db.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, task_id, session_id, title, kind, content, recipient, status, payload_lock, created_at, updated_at
                 FROM assistant_drafts WHERE id = ?1",
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        let res = stmt
            .query_row(params![id], |row| {
                Ok(AssistantDraft {
                    id: row.get(0)?,
                    task_id: row.get(1)?,
                    session_id: row.get(2)?,
                    title: row.get(3)?,
                    kind: row.get(4)?,
                    content: row.get(5)?,
                    recipient: row.get(6)?,
                    status: row.get(7)?,
                    payload_lock: row.get(8)?,
                    created_at: row.get(9)?,
                    updated_at: row.get(10)?,
                })
            })
            .optional()
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        Ok(res)
    }

    pub fn list_drafts_sync(
        &self,
        session_id: Option<&str>,
        task_id: Option<&str>,
    ) -> Result<Vec<AssistantDraft>, DomainError> {
        let conn = self.db.lock()?;
        let mut query = "SELECT id, task_id, session_id, title, kind, content, recipient, status, payload_lock, created_at, updated_at FROM assistant_drafts WHERE 1=1".to_string();
        let mut param_values: Vec<String> = Vec::new();

        if let Some(sid) = session_id {
            query.push_str(" AND session_id = ?");
            param_values.push(sid.to_string());
        }
        if let Some(tid) = task_id {
            query.push_str(" AND task_id = ?");
            param_values.push(tid.to_string());
        }
        query.push_str(" ORDER BY created_at DESC");

        let mut stmt = conn
            .prepare(&query)
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let rusqlite_params = rusqlite::params_from_iter(param_values.iter());

        let rows = stmt
            .query_map(rusqlite_params, |row| {
                Ok(AssistantDraft {
                    id: row.get(0)?,
                    task_id: row.get(1)?,
                    session_id: row.get(2)?,
                    title: row.get(3)?,
                    kind: row.get(4)?,
                    content: row.get(5)?,
                    recipient: row.get(6)?,
                    status: row.get(7)?,
                    payload_lock: row.get(8)?,
                    created_at: row.get(9)?,
                    updated_at: row.get(10)?,
                })
            })
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        let mut drafts = Vec::new();
        for r in rows {
            drafts.push(r.map_err(|e| DomainError::Validation(e.to_string()))?);
        }
        Ok(drafts)
    }

    pub fn delete_draft_sync(&self, id: &str) -> Result<bool, DomainError> {
        let mut conn = self.db.lock()?;
        let tx = conn
            .transaction()
            .map_err(|error| DomainError::Validation(error.to_string()))?;
        let affected = tx
            .execute("DELETE FROM assistant_drafts WHERE id = ?1", params![id])
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        if affected > 0 {
            tx.execute(
                "INSERT INTO outbox_messages (id, topic, payload, created_at) VALUES (?1, ?2, ?3, ?4)",
                params![
                    custos_contracts::new_id("draft_event"),
                    "assistant.draft.deleted",
                    serde_json::json!({"draft_id": id}).to_string(),
                    chrono::Utc::now().to_rfc3339()
                ],
            )
            .map_err(|e| DomainError::Validation(format!("Failed to record draft deletion: {e}")))?;
        }
        tx.commit()
            .map_err(|error| DomainError::Validation(error.to_string()))?;
        Ok(affected > 0)
    }
}

#[async_trait]
impl AssistantDraftPort for AssistantRepository {
    async fn save_draft(&self, draft: &AssistantDraft) -> Result<(), DomainError> {
        self.save_draft_sync(draft)
    }

    async fn get_draft(&self, id: &str) -> Result<Option<AssistantDraft>, DomainError> {
        self.get_draft_sync(id)
    }

    async fn list_drafts(
        &self,
        session_id: Option<&str>,
        task_id: Option<&str>,
    ) -> Result<Vec<AssistantDraft>, DomainError> {
        self.list_drafts_sync(session_id, task_id)
    }

    async fn delete_draft(&self, id: &str) -> Result<bool, DomainError> {
        self.delete_draft_sync(id)
    }
}

#[cfg(test)]
mod constructor_tests {
    use super::*;

    #[test]
    fn try_new_returns_schema_initialization_failure() {
        let path = std::env::temp_dir().join(format!(
            "custos-assistant-readonly-{}-{}.sqlite",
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
            AssistantRepository::try_new(DbConnection::new(Arc::new(Mutex::new(connection))));

        assert!(
            result.is_err(),
            "read-only schema initialization must fail closed"
        );
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn save_draft_sync_rejects_stale_updated_at_without_emitting_outbox_event() {
        let repo = AssistantRepository::try_new(DbConnection::open_in_memory().unwrap()).unwrap();
        let fresh = AssistantDraft {
            id: "draft-cas-1".into(),
            task_id: None,
            session_id: Some("sess-1".into()),
            title: "Fresh".into(),
            kind: "email".into(),
            content: "fresh body".into(),
            recipient: None,
            status: "draft".into(),
            payload_lock: None,
            created_at: "2026-01-01T00:00:00Z".into(),
            updated_at: "2026-01-01T00:00:03Z".into(),
        };
        repo.save_draft_sync(&fresh).unwrap();

        let mut stale = fresh.clone();
        stale.content = "stale body".into();
        stale.updated_at = "2026-01-01T00:00:02Z".into();
        assert!(matches!(
            repo.save_draft_sync(&stale),
            Err(DomainError::Conflict(_))
        ));
        assert_eq!(
            repo.get_draft_sync("draft-cas-1").unwrap().unwrap().content,
            "fresh body"
        );
        let outbox_count: i64 = repo
            .db
            .lock()
            .unwrap()
            .query_row("SELECT COUNT(*) FROM outbox_messages", [], |r| r.get(0))
            .unwrap();
        assert_eq!(outbox_count, 1);
    }
}
