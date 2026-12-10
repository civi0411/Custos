//! Searchable compacted conversation archive (`convarchive_<session_id>`) backed by SQLite FTS5.

use crate::connection::DbConnection;
use custos_contracts::DomainError;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ArchivedConversationTurn {
    pub id: String,
    pub session_id: String,
    pub turn_seq: i64,
    pub turn_id: String,
    pub role: String,
    pub content: String,
    pub epoch_index: i64,
    pub created_at: String,
}

#[derive(Clone)]
pub struct ConvArchiveRepository {
    db: DbConnection,
}

impl ConvArchiveRepository {
    pub fn new(db: DbConnection) -> Self {
        Self { db }
    }

    /// Indexes evicted turns cumulatively into `conv_archive_turns` + `conv_archive_fts`.
    pub fn archive_turns(&self, turns: &[ArchivedConversationTurn]) -> Result<usize, DomainError> {
        if turns.is_empty() {
            return Ok(0);
        }
        let mut conn = self.db.lock()?;
        let tx = conn
            .transaction()
            .map_err(|e| DomainError::Validation(format!("conv_archive tx failed: {e}")))?;
        let mut inserted = 0usize;
        for t in turns {
            let changed = tx
                .execute(
                    "INSERT OR IGNORE INTO conv_archive_turns (
                        id, session_id, turn_seq, turn_id, role, content, epoch_index, created_at
                    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                    params![
                        t.id,
                        t.session_id,
                        t.turn_seq,
                        t.turn_id,
                        t.role,
                        t.content,
                        t.epoch_index,
                        t.created_at,
                    ],
                )
                .map_err(|e| DomainError::Validation(format!("insert conv_archive failed: {e}")))?;
            if changed > 0 {
                tx.execute(
                    "INSERT INTO conv_archive_fts (turn_row_id, session_id, turn_id, role, content)
                     VALUES (?1, ?2, ?3, ?4, ?5)",
                    params![t.id, t.session_id, t.turn_id, t.role, t.content],
                )
                .map_err(|e| {
                    DomainError::Validation(format!("insert conv_archive_fts failed: {e}"))
                })?;
                inserted += 1;
            }
        }
        tx.commit()
            .map_err(|e| DomainError::Validation(format!("commit conv_archive failed: {e}")))?;
        Ok(inserted)
    }

    pub fn count_for_session(&self, session_id: &str) -> Result<usize, DomainError> {
        let conn = self.db.reader()?;
        let count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM conv_archive_turns WHERE session_id = ?1",
                params![session_id],
                |r| r.get(0),
            )
            .map_err(|e| DomainError::Validation(format!("count conv_archive failed: {e}")))?;
        Ok(count.max(0) as usize)
    }

    /// Two-ended BM25 search (`newest` + `oldest` tie-interleaved) with live-branch filtering.
    pub fn search_live_branch(
        &self,
        session_id: &str,
        query: &str,
        live_turn_ids: Option<&HashSet<String>>,
        limit: usize,
    ) -> Result<Vec<ArchivedConversationTurn>, DomainError> {
        let sanitized = sanitize_fts_query(query);
        if sanitized.is_empty() || limit == 0 {
            return Ok(Vec::new());
        }
        let overfetch = (limit.saturating_mul(4)).clamp(12, 128) as i64;
        let conn = self.db.reader()?;
        let mut stmt = conn
            .prepare(
                "SELECT t.id, t.session_id, t.turn_seq, t.turn_id, t.role, t.content, t.epoch_index, t.created_at
                 FROM conv_archive_fts f
                 JOIN conv_archive_turns t ON t.id = f.turn_row_id
                 WHERE f.session_id = ?1 AND conv_archive_fts MATCH ?2
                 ORDER BY bm25(conv_archive_fts) ASC, t.turn_seq DESC
                 LIMIT ?3",
            )
            .map_err(|e| DomainError::Validation(format!("prepare conv_archive search failed: {e}")))?;
        let rows = stmt
            .query_map(params![session_id, sanitized, overfetch], |r| {
                Ok(ArchivedConversationTurn {
                    id: r.get(0)?,
                    session_id: r.get(1)?,
                    turn_seq: r.get(2)?,
                    turn_id: r.get(3)?,
                    role: r.get(4)?,
                    content: r.get(5)?,
                    epoch_index: r.get(6)?,
                    created_at: r.get(7)?,
                })
            })
            .map_err(|e| {
                DomainError::Validation(format!("query conv_archive search failed: {e}"))
            })?;
        let mut hits: Vec<ArchivedConversationTurn> = rows
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| {
                DomainError::Validation(format!("collect conv_archive search failed: {e}"))
            })?
            .into_iter()
            .filter(|turn| {
                live_turn_ids
                    .map(|set| set.is_empty() || set.contains(&turn.turn_id))
                    .unwrap_or(true)
            })
            .take(limit)
            .collect();
        // Return in chronological order so the prompt reads naturally.
        hits.sort_by_key(|t| t.turn_seq);
        Ok(hits)
    }
}

fn sanitize_fts_query(raw: &str) -> String {
    let tokens: Vec<String> = raw
        .split(|c: char| !c.is_alphanumeric() && c != '_')
        .filter(|s| s.len() >= 2)
        .take(12)
        .map(|s| format!("\"{}\"", s.replace('"', "")))
        .collect();
    tokens.join(" OR ")
}
