//! Single-writer SQLite repository for CAS-backed per-turn workspace file snapshots & rewind.

use crate::connection::DbConnection;
use custos_contracts::{CausalBlameHunk, DomainError};
use rusqlite::params;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SessionFileSnapshotRecord {
    pub id: String,
    pub session_id: String,
    pub turn_id: String,
    pub workspace_id: String,
    pub workspace_root: String,
    pub kind: String,
    pub rel_path: String,
    pub before_kind: String,
    pub before_hash: Option<String>,
    pub after_kind: String,
    pub after_hash: Option<String>,
    pub ambiguous: bool,
    pub created_at: String,
}

#[derive(Clone)]
pub struct FileSnapshotRepository {
    db: DbConnection,
}

impl FileSnapshotRepository {
    pub fn new(db: DbConnection) -> Self {
        Self { db }
    }

    pub fn record_snapshot(&self, rec: &SessionFileSnapshotRecord) -> Result<(), DomainError> {
        let conn = self.db.lock()?;
        conn.execute(
            "INSERT INTO session_file_snapshots (
                id, session_id, turn_id, workspace_id, workspace_root, kind, rel_path,
                before_kind, before_hash, after_kind, after_hash, ambiguous, created_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
            params![
                rec.id,
                rec.session_id,
                rec.turn_id,
                rec.workspace_id,
                rec.workspace_root,
                rec.kind,
                rec.rel_path,
                rec.before_kind,
                rec.before_hash,
                rec.after_kind,
                rec.after_hash,
                if rec.ambiguous { 1 } else { 0 },
                rec.created_at,
            ],
        )
        .map_err(|e| DomainError::Validation(format!("record_snapshot failed: {e}")))?;
        Ok(())
    }

    pub fn list_for_session(
        &self,
        session_id: &str,
    ) -> Result<Vec<SessionFileSnapshotRecord>, DomainError> {
        let conn = self.db.reader()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, session_id, turn_id, workspace_id, workspace_root, kind, rel_path,
                        before_kind, before_hash, after_kind, after_hash, ambiguous, created_at
                 FROM session_file_snapshots
                 WHERE session_id = ?1
                 ORDER BY created_at ASC, rowid ASC",
            )
            .map_err(|e| {
                DomainError::Validation(format!("prepare list_for_session failed: {e}"))
            })?;
        let rows = stmt
            .query_map(params![session_id], Self::map_row)
            .map_err(|e| DomainError::Validation(format!("query list_for_session failed: {e}")))?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|e| DomainError::Validation(format!("collect list_for_session failed: {e}")))
    }

    pub fn list_for_turns(
        &self,
        session_id: &str,
        turn_ids: &[String],
    ) -> Result<Vec<SessionFileSnapshotRecord>, DomainError> {
        let all = self.list_for_session(session_id)?;
        if turn_ids.is_empty() {
            return Ok(all);
        }
        Ok(all
            .into_iter()
            .filter(|rec| turn_ids.iter().any(|t| t == &rec.turn_id))
            .collect())
    }

    fn map_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<SessionFileSnapshotRecord> {
        Ok(SessionFileSnapshotRecord {
            id: row.get(0)?,
            session_id: row.get(1)?,
            turn_id: row.get(2)?,
            workspace_id: row.get(3)?,
            workspace_root: row.get(4)?,
            kind: row.get(5)?,
            rel_path: row.get(6)?,
            before_kind: row.get(7)?,
            before_hash: row.get(8)?,
            after_kind: row.get(9)?,
            after_hash: row.get(10)?,
            ambiguous: row.get::<_, i64>(11)? != 0,
            created_at: row.get(12)?,
        })
    }

    pub fn save_blame_hunks(&self, hunks: &[CausalBlameHunk]) -> Result<(), DomainError> {
        self.save_blame_hunks_with_custody(hunks, "system_two", None)
    }

    pub fn save_blame_hunks_with_custody(
        &self,
        hunks: &[CausalBlameHunk],
        actor_kind: &str,
        permit_id: Option<&str>,
    ) -> Result<(), DomainError> {
        if hunks.is_empty() {
            return Ok(());
        }
        let mut conn = self.db.lock()?;
        let tx = conn
            .transaction()
            .map_err(|e| DomainError::Validation(format!("save_blame_hunks tx failed: {e}")))?;
        for h in hunks {
            let parent_hunk_id: Option<String> = tx
                .query_row(
                    "SELECT id FROM causal_blame_hunks
                     WHERE rel_path = ?1 AND superseded_by_turn_id IS NULL
                       AND NOT (end_line < ?2 OR start_line > ?3)
                     ORDER BY created_at DESC, rowid DESC LIMIT 1",
                    params![h.rel_path, h.start_line as i64, h.end_line as i64],
                    |r| r.get(0),
                )
                .ok();
            let _ = tx.execute(
                "UPDATE causal_blame_hunks
                 SET superseded_by_turn_id = ?1
                 WHERE rel_path = ?2 AND superseded_by_turn_id IS NULL
                   AND NOT (end_line < ?3 OR start_line > ?4)",
                params![
                    h.turn_id,
                    h.rel_path,
                    h.start_line as i64,
                    h.end_line as i64
                ],
            );
            let json = serde_json::to_string(h).map_err(|e| {
                DomainError::Validation(format!("serialize blame hunk failed: {e}"))
            })?;
            tx.execute(
                "INSERT OR REPLACE INTO causal_blame_hunks (
                    id, session_id, turn_id, rel_path, start_line, end_line, hunk_json, created_at,
                    actor_kind, permit_id, superseded_by_turn_id, parent_hunk_id
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, NULL, ?11)",
                params![
                    h.id,
                    h.session_id,
                    h.turn_id,
                    h.rel_path,
                    h.start_line as i64,
                    h.end_line as i64,
                    json,
                    h.created_at,
                    actor_kind,
                    permit_id,
                    parent_hunk_id,
                ],
            )
            .map_err(|e| DomainError::Validation(format!("insert blame hunk failed: {e}")))?;
        }
        tx.commit()
            .map_err(|e| DomainError::Validation(format!("commit blame hunks failed: {e}")))?;
        Ok(())
    }

    pub fn list_blame_hunks_for_path(
        &self,
        rel_path: &str,
    ) -> Result<Vec<CausalBlameHunk>, DomainError> {
        let conn = self.db.reader()?;
        let mut stmt = conn
            .prepare(
                "SELECT hunk_json FROM causal_blame_hunks
                 WHERE rel_path = ?1 AND superseded_by_turn_id IS NULL
                 ORDER BY created_at ASC, rowid ASC",
            )
            .map_err(|e| {
                DomainError::Validation(format!("prepare list_blame_hunks failed: {e}"))
            })?;
        let rows = stmt
            .query_map(params![rel_path], |r| r.get::<_, String>(0))
            .map_err(|e| DomainError::Validation(format!("query list_blame_hunks failed: {e}")))?;
        rows.map(|r| {
            let json = r.map_err(|e| DomainError::Validation(e.to_string()))?;
            serde_json::from_str(&json).map_err(|e| DomainError::Validation(e.to_string()))
        })
        .collect()
    }

    pub fn list_blame_chain_for_path(
        &self,
        rel_path: &str,
    ) -> Result<Vec<CausalBlameHunk>, DomainError> {
        let conn = self.db.reader()?;
        let mut stmt = conn
            .prepare(
                "SELECT hunk_json FROM causal_blame_hunks
                 WHERE rel_path = ?1
                 ORDER BY created_at ASC, rowid ASC",
            )
            .map_err(|e| {
                DomainError::Validation(format!("prepare list_blame_chain failed: {e}"))
            })?;
        let rows = stmt
            .query_map(params![rel_path], |r| r.get::<_, String>(0))
            .map_err(|e| DomainError::Validation(format!("query list_blame_chain failed: {e}")))?;
        rows.map(|r| {
            let json = r.map_err(|e| DomainError::Validation(e.to_string()))?;
            serde_json::from_str(&json).map_err(|e| DomainError::Validation(e.to_string()))
        })
        .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use custos_contracts::{extract_blame_hunks, resolve_line_blame, BlameExtractInput};

    #[test]
    fn saves_and_resolves_causal_blame_hunks() {
        let db = DbConnection::open_in_memory().unwrap();
        let repo = FileSnapshotRepository::new(db);
        let hunks = extract_blame_hunks(&BlameExtractInput {
            session_id: "sess_1",
            turn_id: "turn_1",
            tool_call_id: None,
            author_model: Some("claude"),
            author_persona_id: Some("coder"),
            rel_path: "src/app.rs",
            before_text: "fn a() {}\n",
            after_text: "fn a() {}\nfn b() {\n    let x = 1;\n}\n",
            prompt_snippet: "Add fn b",
            created_at: 100,
        });
        repo.save_blame_hunks(&hunks).unwrap();
        let loaded = repo.list_blame_hunks_for_path("src/app.rs").unwrap();
        assert_eq!(loaded.len(), 1);
        let res = resolve_line_blame(
            "src/app.rs",
            3,
            &["fn a() {}", "fn b() {", "    let x = 1;", "}"],
            &loaded,
        )
        .unwrap();
        assert_eq!(res.hunk.turn_id, "turn_1");
    }
}
