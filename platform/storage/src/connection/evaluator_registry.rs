//! Immutable Corpus Evaluator & Grader Revision Registry (`corpus_evaluator_registry`).

use custos_contracts::DomainError;
use rusqlite::{params, OptionalExtension};

use super::DbConnection;

impl DbConnection {
    pub fn register_evaluator_revision(
        &self,
        revision_id: &str,
        kind: &str,
        spec_digest: &str,
        description: &str,
        registered_by: &str,
    ) -> Result<(bool, i64), DomainError> {
        if !matches!(kind, "eval" | "grader") {
            return Err(DomainError::Validation(
                "kind must be 'eval' or 'grader'".into(),
            ));
        }
        let now = chrono::Utc::now().timestamp();
        let conn = self.lock()?;
        let existing: Option<(String, String, i64)> = conn
            .query_row(
                "SELECT kind, spec_digest, registered_at FROM corpus_evaluator_registry WHERE revision_id = ?1",
                params![revision_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        if let Some((existing_kind, existing_digest, ts)) = existing {
            if existing_kind == kind && existing_digest == spec_digest {
                return Ok((true, ts));
            }
            return Err(DomainError::Conflict(format!(
                "Evaluator revision '{revision_id}' is immutable and already registered with different kind/digest"
            )));
        }
        conn.execute(
            "INSERT INTO corpus_evaluator_registry (revision_id, kind, spec_digest, description, registered_by, registered_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![revision_id, kind, spec_digest, description, registered_by, now],
        )
        .map_err(|e| DomainError::Validation(format!("Register evaluator failed: {e}")))?;
        Ok((false, now))
    }

    pub fn list_evaluator_revisions(
        &self,
        kind_filter: Option<&str>,
    ) -> Result<Vec<serde_json::Value>, DomainError> {
        let conn = self.lock()?;
        let query = if kind_filter.is_some() {
            "SELECT revision_id, kind, spec_digest, description, registered_by, registered_at
             FROM corpus_evaluator_registry WHERE kind = ?1 ORDER BY registered_at DESC"
        } else {
            "SELECT revision_id, kind, spec_digest, description, registered_by, registered_at
             FROM corpus_evaluator_registry ORDER BY registered_at DESC"
        };
        let mut stmt = conn
            .prepare(query)
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let map_row = |r: &rusqlite::Row<'_>| {
            Ok(serde_json::json!({
                "revision_id": r.get::<_, String>(0)?,
                "kind": r.get::<_, String>(1)?,
                "spec_digest": r.get::<_, String>(2)?,
                "description": r.get::<_, String>(3)?,
                "registered_by": r.get::<_, String>(4)?,
                "registered_at": r.get::<_, i64>(5)?,
            }))
        };
        let rows: Result<Vec<_>, _> = if let Some(kind) = kind_filter {
            stmt.query_map(params![kind], map_row)
                .and_then(|iter| iter.collect())
        } else {
            stmt.query_map([], map_row).and_then(|iter| iter.collect())
        };
        rows.map_err(|e| DomainError::Validation(e.to_string()))
    }
}
