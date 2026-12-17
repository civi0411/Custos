use crate::connection::DbConnection;
use custos_contracts::DomainError;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReviewSubthreadRecord {
    pub subthread_id: String,
    pub parent_session_id: String,
    pub parent_turn_id: Option<String>,
    pub parent_root: Option<PathBuf>,
    pub anchor_json: String,
    pub mode: String, // "virtual_peek" | "writable_fork"
    pub base_snapshot_oid: Option<String>,
    pub subthread_path: Option<String>,
    pub status: String, // "open" | "resolved" | "applied" | "conflicted" | "discarded"
    pub resolution_summary_md: Option<String>,
    pub created_at: i64,
    pub last_active_at: i64,
}

#[derive(Clone)]
pub struct ReviewSubthreadsRepository {
    db: DbConnection,
}

impl ReviewSubthreadsRepository {
    pub fn new(db: DbConnection) -> Self {
        Self { db }
    }

    pub fn upsert(&self, rec: &ReviewSubthreadRecord) -> Result<(), DomainError> {
        let conn = self.db.lock()?;
        let parent_root_str = rec
            .parent_root
            .as_deref()
            .map(|p| p.to_string_lossy().into_owned())
            .unwrap_or_default();
        conn.execute(
            "INSERT OR REPLACE INTO review_subthreads (
                subthread_id, parent_session_id, parent_turn_id, parent_root, anchor_json,
                mode, base_snapshot_oid, subthread_path, status, resolution_summary_md,
                created_at, last_active_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
            params![
                rec.subthread_id,
                rec.parent_session_id,
                rec.parent_turn_id,
                parent_root_str,
                rec.anchor_json,
                rec.mode,
                rec.base_snapshot_oid,
                rec.subthread_path,
                rec.status,
                rec.resolution_summary_md,
                rec.created_at,
                rec.last_active_at,
            ],
        )
        .map_err(|e| DomainError::Validation(format!("upsert review_subthread failed: {e}")))?;
        Ok(())
    }

    pub fn get(&self, subthread_id: &str) -> Result<Option<ReviewSubthreadRecord>, DomainError> {
        let conn = self.db.reader()?;
        let mut stmt = conn
            .prepare(
                "SELECT subthread_id, parent_session_id, parent_turn_id, parent_root, anchor_json,
                        mode, base_snapshot_oid, subthread_path, status, resolution_summary_md,
                        created_at, last_active_at
                 FROM review_subthreads WHERE subthread_id = ?1",
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let mut rows = stmt
            .query_map(params![subthread_id], Self::row_to_record)
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        match rows.next() {
            Some(Ok(rec)) => Ok(Some(rec)),
            Some(Err(e)) => Err(DomainError::Validation(e.to_string())),
            None => Ok(None),
        }
    }

    pub fn list_for_session(
        &self,
        parent_session_id: &str,
    ) -> Result<Vec<ReviewSubthreadRecord>, DomainError> {
        let conn = self.db.reader()?;
        let mut stmt = conn
            .prepare(
                "SELECT subthread_id, parent_session_id, parent_turn_id, parent_root, anchor_json,
                        mode, base_snapshot_oid, subthread_path, status, resolution_summary_md,
                        created_at, last_active_at
                 FROM review_subthreads
                 WHERE parent_session_id = ?1
                 ORDER BY last_active_at DESC",
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let rows = stmt
            .query_map(params![parent_session_id], Self::row_to_record)
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        rows.map(|r| r.map_err(|e| DomainError::Validation(e.to_string())))
            .collect()
    }

    fn row_to_record(row: &rusqlite::Row<'_>) -> Result<ReviewSubthreadRecord, rusqlite::Error> {
        let raw_root: String = row.get(3)?;
        let parent_root = if raw_root.trim().is_empty() {
            None
        } else {
            Some(PathBuf::from(raw_root))
        };
        Ok(ReviewSubthreadRecord {
            subthread_id: row.get(0)?,
            parent_session_id: row.get(1)?,
            parent_turn_id: row.get(2)?,
            parent_root,
            anchor_json: row.get(4)?,
            mode: row.get(5)?,
            base_snapshot_oid: row.get(6)?,
            subthread_path: row.get(7)?,
            status: row.get(8)?,
            resolution_summary_md: row.get(9)?,
            created_at: row.get(10)?,
            last_active_at: row.get(11)?,
        })
    }
}
