//! Versioned Sovereign Stage artifact metadata persistence (`artifact_versions`).
//! Raw payload bytes are stored in `FsArtifactStore` (CAS) and pinned via `artifact_lineage`.

use crate::repositories::sovereign_spine::SovereignSpineRepository;
use custos_contracts::{ArtifactScopeFilter, ArtifactVersionRecord, DomainError};
use rusqlite::{params, types::Value as SqlValue, OptionalExtension};

pub const MAX_ARTIFACT_KV_TOTAL_BYTES: usize = 5 * 1024 * 1024;
pub const MAX_ARTIFACT_KV_KEY_CHARS: usize = 128;

const COLUMNS: &str = "artifact_id, version, artifact_path, kind, domain, title, language, mime,
    cas_sha256, size_bytes, structured_json, digest, source_urr, profile_id, project_id,
    workspace_id, session_id, task_id, room_id, run_id, workbench_id, author,
    author_persona_id, created_at";

fn map_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<ArtifactVersionRecord> {
    let ver: i64 = r.get(1)?;
    let size: i64 = r.get(9)?;
    Ok(ArtifactVersionRecord {
        artifact_id: r.get(0)?,
        version: ver.max(0) as u32,
        artifact_path: r.get(2)?,
        kind: r.get(3)?,
        domain: r.get(4)?,
        title: r.get(5)?,
        language: r.get(6)?,
        mime: r.get(7)?,
        cas_sha256: r.get(8)?,
        size_bytes: size.max(0) as u64,
        structured_json: r.get(10)?,
        digest: r.get(11)?,
        source_urr: r.get(12)?,
        profile_id: r.get(13)?,
        project_id: r.get(14)?,
        workspace_id: r.get(15)?,
        session_id: r.get(16)?,
        task_id: r.get(17)?,
        room_id: r.get(18)?,
        run_id: r.get(19)?,
        workbench_id: r.get(20)?,
        author: r.get(21)?,
        author_persona_id: r.get(22)?,
        created_at: r.get(23)?,
    })
}

pub(super) fn insert_artifact_version_row(
    conn: &rusqlite::Connection,
    rec: &ArtifactVersionRecord,
) -> Result<(), DomainError> {
    conn.execute(
        &format!(
            "INSERT INTO artifact_versions ({COLUMNS}) VALUES (
            ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8,
            ?9, ?10, ?11, ?12, ?13, ?14, ?15,
            ?16, ?17, ?18, ?19, ?20, ?21, ?22,
            ?23, ?24
        )"
        ),
        params![
            rec.artifact_id,
            rec.version as i64,
            rec.artifact_path,
            rec.kind,
            rec.domain,
            rec.title,
            rec.language,
            rec.mime,
            rec.cas_sha256,
            rec.size_bytes as i64,
            rec.structured_json,
            rec.digest,
            rec.source_urr,
            rec.profile_id,
            rec.project_id,
            rec.workspace_id,
            rec.session_id,
            rec.task_id,
            rec.room_id,
            rec.run_id,
            rec.workbench_id,
            rec.author,
            rec.author_persona_id,
            rec.created_at,
        ],
    )
    .map_err(|e| DomainError::Validation(format!("Failed inserting artifact_version: {e}")))?;
    Ok(())
}

impl SovereignSpineRepository {
    /// Returns the committed record for an idempotent artifact publication retry.
    pub fn get_artifact_publication_receipt(
        &self,
        publication_id: &str,
    ) -> Result<Option<(ArtifactVersionRecord, Option<String>)>, DomainError> {
        let conn = self.db.lock()?;
        let row: Option<(String, Option<String>)> = conn
            .query_row(
                "SELECT artifact_record_json, parent_hash
                 FROM artifact_publication_receipts WHERE publication_id = ?1",
                [publication_id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()
            .map_err(|error| {
                DomainError::Validation(format!(
                    "Failed reading artifact publication receipt: {error}"
                ))
            })?;
        row.map(|(record, parent)| {
            serde_json::from_str(&record)
                .map(|record| (record, parent))
                .map_err(|error| {
                    DomainError::Validation(format!(
                        "Stored artifact publication receipt is invalid: {error}"
                    ))
                })
        })
        .transpose()
    }

    pub fn insert_artifact_version(&self, rec: &ArtifactVersionRecord) -> Result<(), DomainError> {
        let conn = self.db.lock()?;
        insert_artifact_version_row(&conn, rec)
    }

    pub fn get_artifact_version(
        &self,
        artifact_id: &str,
        version: Option<u32>,
    ) -> Result<Option<ArtifactVersionRecord>, DomainError> {
        let reader = self.db.reader()?;
        let row = match version {
            Some(v) => reader
                .query_row(
                    &format!(
                        "SELECT {COLUMNS} FROM artifact_versions WHERE artifact_id = ?1 AND version = ?2"
                    ),
                    params![artifact_id, v as i64],
                    map_row,
                )
                .optional()
                .map_err(|e| DomainError::Validation(e.to_string()))?,
            None => reader
                .query_row(
                    &format!(
                        "SELECT {COLUMNS} FROM artifact_versions WHERE artifact_id = ?1 ORDER BY version DESC LIMIT 1"
                    ),
                    params![artifact_id],
                    map_row,
                )
                .optional()
                .map_err(|e| DomainError::Validation(e.to_string()))?,
        };
        Ok(row)
    }

    pub fn get_artifact_version_by_path(
        &self,
        artifact_path: &str,
        version: Option<u32>,
    ) -> Result<Option<ArtifactVersionRecord>, DomainError> {
        let reader = self.db.reader()?;
        let row = match version {
            Some(v) => reader
                .query_row(
                    &format!(
                        "SELECT {COLUMNS} FROM artifact_versions WHERE artifact_path = ?1 AND version = ?2"
                    ),
                    params![artifact_path, v as i64],
                    map_row,
                )
                .optional()
                .map_err(|e| DomainError::Validation(e.to_string()))?,
            None => reader
                .query_row(
                    &format!(
                        "SELECT {COLUMNS} FROM artifact_versions WHERE artifact_path = ?1 ORDER BY version DESC LIMIT 1"
                    ),
                    params![artifact_path],
                    map_row,
                )
                .optional()
                .map_err(|e| DomainError::Validation(e.to_string()))?,
        };
        Ok(row)
    }

    pub fn list_artifact_versions_for_id(
        &self,
        artifact_id: &str,
    ) -> Result<Vec<ArtifactVersionRecord>, DomainError> {
        let reader = self.db.reader()?;
        let mut stmt = reader
            .prepare(&format!(
                "SELECT {COLUMNS} FROM artifact_versions WHERE artifact_id = ?1 ORDER BY version ASC"
            ))
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let rows = stmt
            .query_map(params![artifact_id], map_row)
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|e| DomainError::Validation(format!("Invalid artifact version row: {e}")))
    }

    pub fn list_artifact_versions_by_run(
        &self,
        run_id: &str,
    ) -> Result<Vec<ArtifactVersionRecord>, DomainError> {
        let reader = self.db.reader()?;
        let mut stmt = reader
            .prepare(&format!(
                "SELECT {COLUMNS} FROM artifact_versions WHERE run_id = ?1 ORDER BY created_at ASC, version ASC"
            ))
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let rows = stmt
            .query_map(params![run_id], map_row)
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|e| DomainError::Validation(format!("Invalid artifact version row: {e}")))
    }

    pub fn list_artifact_versions_scoped(
        &self,
        filter: &ArtifactScopeFilter,
    ) -> Result<Vec<ArtifactVersionRecord>, DomainError> {
        let reader = self.db.reader()?;
        let mut clauses: Vec<String> = Vec::new();
        let mut values: Vec<SqlValue> = Vec::new();
        let mut bind = |col: &str, val: Option<&str>| {
            if let Some(v) = val.map(str::trim).filter(|s| !s.is_empty()) {
                values.push(SqlValue::Text(v.to_string()));
                clauses.push(format!("v.{col} = ?{}", values.len()));
            }
        };
        bind("workbench_id", filter.workbench_id.as_deref());
        bind("workspace_id", filter.workspace_id.as_deref());
        bind("task_id", filter.task_id.as_deref());
        bind("room_id", filter.room_id.as_deref());
        bind("session_id", filter.session_id.as_deref());

        let where_sql = if clauses.is_empty() {
            String::new()
        } else {
            format!("WHERE {}", clauses.join(" AND "))
        };
        let limit = if filter.limit == 0 {
            50
        } else {
            filter.limit.min(200)
        } as i64;
        values.push(SqlValue::Integer(limit));
        let limit_idx = values.len();

        let sql = format!(
            "SELECT {prefixed} FROM artifact_versions v
             INNER JOIN (
                SELECT artifact_id, MAX(version) AS max_v
                FROM artifact_versions
                GROUP BY artifact_id
             ) latest ON v.artifact_id = latest.artifact_id AND v.version = latest.max_v
             {where_sql}
             ORDER BY v.created_at DESC
             LIMIT ?{limit_idx}",
            prefixed = COLUMNS
                .split(',')
                .map(|c| format!("v.{}", c.trim()))
                .collect::<Vec<_>>()
                .join(", "),
        );

        let mut stmt = reader
            .prepare(&sql)
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let params_refs: Vec<&dyn rusqlite::ToSql> =
            values.iter().map(|v| v as &dyn rusqlite::ToSql).collect();
        let rows = stmt
            .query_map(params_refs.as_slice(), map_row)
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|e| DomainError::Validation(format!("Invalid artifact version row: {e}")))
    }

    pub fn delete_artifacts_by_scope(
        &self,
        workspace_id: Option<&str>,
        task_id: Option<&str>,
        room_id: Option<&str>,
    ) -> Result<usize, DomainError> {
        let mut clauses: Vec<String> = Vec::new();
        let mut values: Vec<SqlValue> = Vec::new();
        for (col, val) in [
            ("workspace_id", workspace_id),
            ("task_id", task_id),
            ("room_id", room_id),
        ] {
            if let Some(v) = val.map(str::trim).filter(|s| !s.is_empty()) {
                values.push(SqlValue::Text(v.to_string()));
                clauses.push(format!("{col} = ?{}", values.len()));
            }
        }
        if clauses.is_empty() {
            return Ok(0);
        }
        let where_sql = clauses.join(" OR ");
        let conn = self.db.lock()?;
        let params_refs: Vec<&dyn rusqlite::ToSql> =
            values.iter().map(|v| v as &dyn rusqlite::ToSql).collect();

        // Unpin matching CAS & lineage entries first so reaper can reclaim orphaned CAS blobs.
        let _ = conn.execute(
            &format!(
                "UPDATE cas_blobs SET pin_count = MAX(0, pin_count - 1) WHERE sha256 IN (
                    SELECT cas_sha256 FROM artifact_lineage WHERE cas_sha256 IS NOT NULL AND artifact_path IN (
                        SELECT artifact_path FROM artifact_versions WHERE {where_sql}
                    )
                )"
            ),
            params_refs.as_slice(),
        );
        let _ = conn.execute(
            &format!(
                "DELETE FROM artifact_kv_state WHERE artifact_id IN (
                    SELECT artifact_id FROM artifact_versions WHERE {where_sql}
                )"
            ),
            params_refs.as_slice(),
        );
        let _ = conn.execute(
            &format!(
                "DELETE FROM artifact_lineage_edges WHERE EXISTS (
                    SELECT 1 FROM artifact_versions v WHERE {where_sql}
                    AND (
                        artifact_lineage_edges.child_urr LIKE '%/artifact/' || v.artifact_id || '#%'
                        OR artifact_lineage_edges.parent_urr LIKE '%/artifact/' || v.artifact_id || '#%'
                    )
                )"
            ),
            params_refs.as_slice(),
        );
        let _ = conn.execute(
            &format!(
                "DELETE FROM artifact_lineage WHERE artifact_path IN (
                    SELECT artifact_path FROM artifact_versions WHERE {where_sql}
                )"
            ),
            params_refs.as_slice(),
        );
        let removed = conn
            .execute(
                &format!("DELETE FROM artifact_versions WHERE {where_sql}"),
                params_refs.as_slice(),
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(removed)
    }

    pub fn get_artifact_kv(
        &self,
        artifact_id: &str,
        key: &str,
    ) -> Result<Option<String>, DomainError> {
        let aid = artifact_id.trim();
        let k = key.trim();
        if aid.is_empty() || k.is_empty() {
            return Err(DomainError::Validation(
                "artifact_id and key must be non-empty".into(),
            ));
        }
        let reader = self.db.reader()?;
        reader
            .query_row(
                "SELECT value_json FROM artifact_kv_state WHERE artifact_id = ?1 AND kv_key = ?2",
                params![aid, k],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| DomainError::Validation(e.to_string()))
    }

    pub fn set_artifact_kv(
        &self,
        artifact_id: &str,
        key: &str,
        value_json: &str,
    ) -> Result<(), DomainError> {
        let aid = artifact_id.trim();
        let k = key.trim();
        if aid.is_empty() || k.is_empty() || k.len() > MAX_ARTIFACT_KV_KEY_CHARS {
            return Err(DomainError::Validation(format!(
                "artifact_id and key (<= {MAX_ARTIFACT_KV_KEY_CHARS} chars) are required"
            )));
        }
        let mut conn = self.db.lock()?;
        let tx = conn
            .transaction()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let existing_other_bytes: i64 = tx
            .query_row(
                "SELECT COALESCE(SUM(LENGTH(CAST(value_json AS BLOB))), 0)
                 FROM artifact_kv_state WHERE artifact_id = ?1 AND kv_key != ?2",
                params![aid, k],
                |r| r.get(0),
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let projected = existing_other_bytes.max(0) as usize + value_json.len();
        if projected > MAX_ARTIFACT_KV_TOTAL_BYTES {
            return Err(DomainError::Validation(format!(
                "Artifact KV quota exceeded: {projected} > {MAX_ARTIFACT_KV_TOTAL_BYTES} bytes"
            )));
        }
        let now = chrono::Utc::now().timestamp();
        tx.execute(
            "INSERT INTO artifact_kv_state (artifact_id, kv_key, value_json, updated_at)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(artifact_id, kv_key) DO UPDATE SET
                value_json = excluded.value_json,
                updated_at = excluded.updated_at",
            params![aid, k, value_json, now],
        )
        .map_err(|e| DomainError::Validation(e.to_string()))?;
        tx.commit()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(())
    }
}

#[cfg(test)]
#[path = "artifact_versions_tests.rs"]
mod tests;
