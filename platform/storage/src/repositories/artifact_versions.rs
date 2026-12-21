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
mod tests {
    use super::*;
    use crate::SqliteTaskStore;
    use custos_contracts::ArtifactLineageNode;

    fn sample_record(id: &str, version: u32, ws: &str, hash: &str) -> ArtifactVersionRecord {
        ArtifactVersionRecord {
            artifact_id: id.into(),
            version,
            artifact_path: format!("artifacts/{id}.react"),
            kind: "react".into(),
            domain: Some("coding.component".into()),
            title: "Component".into(),
            language: Some("tsx".into()),
            mime: Some("text/tsx".into()),
            cas_sha256: hash.into(),
            size_bytes: 128,
            structured_json: None,
            digest: Some("Short digest".into()),
            source_urr: None,
            profile_id: None,
            project_id: None,
            workspace_id: Some(ws.into()),
            session_id: Some("ses_1".into()),
            task_id: Some("task_1".into()),
            room_id: None,
            run_id: Some("run_1".into()),
            workbench_id: Some("coding".into()),
            author: "agent".into(),
            author_persona_id: None,
            created_at: 100 + version as i64,
        }
    }

    #[test]
    fn corrupt_artifact_metadata_is_reported_instead_of_hidden() {
        let store = SqliteTaskStore::new_in_memory().unwrap();
        let spine = store.sovereign_spine();
        spine
            .insert_artifact_version(&sample_record("broken", 1, "ws_a", &"a".repeat(64)))
            .unwrap();
        store
            .db()
            .lock()
            .unwrap()
            .execute(
                "UPDATE artifact_versions SET title = X'00' WHERE artifact_id = 'broken'",
                [],
            )
            .unwrap();

        assert!(spine
            .list_artifact_versions_scoped(&ArtifactScopeFilter {
                workspace_id: Some("ws_a".into()),
                limit: 10,
                ..Default::default()
            })
            .is_err());
    }

    #[test]
    fn artifact_versions_crud_scope_and_pin_cleanup() {
        let store = SqliteTaskStore::new_in_memory().unwrap();
        let spine = store.sovereign_spine();
        let shared = store.shared_capabilities();
        let hash1 = "a".repeat(64);
        let hash2 = "b".repeat(64);

        shared
            .record_artifact_lineage(&ArtifactLineageNode {
                artifact_path: "artifacts/comp-1.react".into(),
                version: 1,
                content_hash: hash1.clone(),
                produced_by_run_id: Some("run_1".into()),
                parent_version_hash: None,
                timestamp: 101,
            })
            .unwrap();
        spine
            .insert_artifact_version(&sample_record("comp-1", 1, "ws_a", &hash1))
            .unwrap();
        spine
            .insert_artifact_version(&sample_record("comp-1", 2, "ws_a", &hash2))
            .unwrap();

        let latest = spine.get_artifact_version("comp-1", None).unwrap().unwrap();
        assert_eq!(latest.version, 2);
        assert_eq!(latest.cas_sha256, hash2);

        let v1 = spine
            .get_artifact_version("comp-1", Some(1))
            .unwrap()
            .unwrap();
        assert_eq!(v1.cas_sha256, hash1);

        // Reaper pin check via artifact_lineage
        assert!(shared
            .list_pinned_content_hashes()
            .unwrap()
            .contains(&hash1));

        let scoped_a = spine
            .list_artifact_versions_scoped(&ArtifactScopeFilter {
                workspace_id: Some("ws_a".into()),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(scoped_a.len(), 1);
        assert_eq!(scoped_a[0].version, 2);

        let scoped_b = spine
            .list_artifact_versions_scoped(&ArtifactScopeFilter {
                workspace_id: Some("ws_b".into()),
                ..Default::default()
            })
            .unwrap();
        assert!(scoped_b.is_empty());

        let deleted = spine
            .delete_artifacts_by_scope(Some("ws_a"), None, None)
            .unwrap();
        assert_eq!(deleted, 2);
        assert!(spine
            .get_artifact_version("comp-1", None)
            .unwrap()
            .is_none());
        assert!(!shared
            .list_pinned_content_hashes()
            .unwrap()
            .contains(&hash1));
    }

    #[test]
    fn append_artifact_version_allocates_immutable_version_and_lineage_atomically() {
        let store = SqliteTaskStore::new_in_memory().unwrap();
        let spine = store.sovereign_spine();
        let first_hash = "c".repeat(64);
        let second_hash = "d".repeat(64);
        let first = sample_record("append-artifact", 0, "ws_a", &first_hash);
        let (first, first_parent) = spine.append_artifact_version(first).unwrap();
        assert_eq!(first.version, 1);
        assert!(first_parent.is_none());

        let second = sample_record("append-artifact", 0, "ws_a", &second_hash);
        let (second, parent) = spine.append_artifact_version(second).unwrap();
        assert_eq!(second.version, 2);
        assert_eq!(parent.as_deref(), Some(first_hash.as_str()));

        let lineage = store
            .shared_capabilities()
            .list_artifact_lineage(&second.artifact_path)
            .unwrap();
        assert_eq!(lineage.len(), 2);
        assert_eq!(lineage[0].content_hash, first_hash);
        assert_eq!(lineage[1].content_hash, second_hash);
        assert_eq!(
            lineage[1].parent_version_hash.as_deref(),
            Some(first.cas_sha256.as_str())
        );
    }

    #[test]
    fn prepared_artifact_append_fences_stale_head_and_consumes_cas_intent_atomically() {
        let store = SqliteTaskStore::new_in_memory().unwrap();
        let spine = store.sovereign_spine();
        let first_hash = "e".repeat(64);
        let (first, _) = spine
            .append_artifact_version(sample_record("prepared-artifact", 0, "ws_a", &first_hash))
            .unwrap();

        let second_hash = "f".repeat(64);
        let publication_id = "caspub_test_stale_head";
        spine
            .begin_cas_publication(publication_id, &second_hash, 23)
            .unwrap();
        let mut second = sample_record("prepared-artifact", 0, "ws_a", &second_hash);
        second.size_bytes = 23;
        assert!(spine
            .append_prepared_artifact_version(second.clone(), publication_id, Some(9))
            .is_err());
        assert!(spine
            .list_pinned_cas_hashes()
            .unwrap()
            .contains(&second_hash));

        let (second, parent) = spine
            .append_prepared_artifact_version(second, publication_id, Some(first.version))
            .unwrap();
        assert_eq!(second.version, first.version + 1);
        assert_eq!(parent.as_deref(), Some(first_hash.as_str()));
        assert!(spine
            .list_pinned_cas_hashes()
            .unwrap()
            .contains(&second_hash));
        assert!(spine
            .append_prepared_artifact_version(
                sample_record("prepared-artifact", 0, "ws_a", &second_hash),
                publication_id,
                Some(second.version),
            )
            .is_err());
        assert!(store
            .shared_capabilities()
            .list_pinned_content_hashes()
            .unwrap()
            .contains(&second_hash));
    }

    #[tokio::test]
    async fn stale_cas_intent_is_released_inside_gc_transaction() {
        use crate::artifacts::{ArtifactStore, FsArtifactStore};

        let db_root = tempfile::tempdir().unwrap();
        let db_path = db_root.path().join("cas-gc-restart.sqlite");
        let store = SqliteTaskStore::new(db_path.to_str().unwrap()).unwrap();
        let spine = store.sovereign_spine();
        let root = tempfile::tempdir().unwrap();
        let cas = FsArtifactStore::new(root.path().to_path_buf());
        let artifact = cas.put(b"uncommitted artifact", None).await.unwrap();
        spine
            .begin_cas_publication("caspub_stale_gc_test", &artifact.hash, artifact.size_bytes)
            .unwrap();
        assert!(spine
            .list_pinned_cas_hashes()
            .unwrap()
            .contains(&artifact.hash));

        store
            .db()
            .lock()
            .unwrap()
            .execute(
                "UPDATE cas_publication_intents SET created_at = 0 WHERE id = ?1",
                ["caspub_stale_gc_test"],
            )
            .unwrap();
        drop(store);
        let reopened = SqliteTaskStore::new(db_path.to_str().unwrap()).unwrap();
        let spine = reopened.sovereign_spine();
        assert!(spine
            .list_pinned_cas_hashes()
            .unwrap()
            .contains(&artifact.hash));
        let reclaimed = spine
            .enforce_cas_quota(&[root.path().to_path_buf()], 0, 1)
            .unwrap();

        assert!(reclaimed >= artifact.size_bytes);
        assert!(!spine
            .list_pinned_cas_hashes()
            .unwrap()
            .contains(&artifact.hash));
        assert!(cas.get(&artifact.hash).await.unwrap().is_none());
    }

    #[tokio::test]
    async fn concurrent_publishers_and_gc_keep_old_and_winning_bytes_readable() {
        use crate::artifacts::{ArtifactStore, FsArtifactStore};
        use std::sync::{Arc, Barrier};

        let db_root = tempfile::tempdir().unwrap();
        let db_path = db_root.path().join("artifact-race.sqlite");
        let store = Arc::new(SqliteTaskStore::new(db_path.to_str().unwrap()).unwrap());
        let spine = store.sovereign_spine();
        let cas_root = tempfile::tempdir().unwrap();
        let cas = Arc::new(FsArtifactStore::new(cas_root.path().to_path_buf()));

        let old_bytes = b"artifact version one";
        let old_blob = cas.put(old_bytes, None).await.unwrap();
        let mut old_record = sample_record("artifact-race", 0, "workspace-race", &old_blob.hash);
        old_record.size_bytes = old_blob.size_bytes;
        let (old_record, _) = spine.append_artifact_version(old_record).unwrap();

        let candidates = [
            b"publisher alpha payload".as_slice(),
            b"publisher beta payload".as_slice(),
        ];
        let mut publications = Vec::new();
        for (index, bytes) in candidates.iter().enumerate() {
            let blob = cas.put(bytes, None).await.unwrap();
            let id = format!("race-intent-{index}");
            spine
                .begin_cas_publication(&id, &blob.hash, blob.size_bytes)
                .unwrap();
            let mut record = sample_record("artifact-race", 0, "workspace-race", &blob.hash);
            record.size_bytes = blob.size_bytes;
            publications.push((id, record));
        }

        let start = Arc::new(Barrier::new(3));
        let expected_version = old_record.version;
        let mut writers = Vec::new();
        for (id, record) in publications {
            let repository = store.sovereign_spine().clone();
            let barrier = start.clone();
            writers.push(tokio::task::spawn_blocking(move || {
                barrier.wait();
                repository.append_prepared_artifact_version(record, &id, Some(expected_version))
            }));
        }
        let gc_repository = store.sovereign_spine().clone();
        let gc_root = cas_root.path().to_path_buf();
        let gc_barrier = start.clone();
        let gc = tokio::task::spawn_blocking(move || {
            gc_barrier.wait();
            gc_repository.enforce_cas_quota(&[gc_root], 0, 3600)
        });
        let mut results = Vec::new();
        for writer in writers {
            results.push(writer.await.unwrap());
        }
        let gc_result = gc.await.unwrap().unwrap();
        assert_eq!(gc_result, 0);
        let mut successes = results
            .into_iter()
            .filter_map(|result| result.ok())
            .collect::<Vec<_>>();
        assert_eq!(successes.len(), 1);
        let (winner, parent) = successes.pop().unwrap();
        assert_eq!(winner.version, old_record.version + 1);
        assert_eq!(parent.as_deref(), Some(old_blob.hash.as_str()));

        let old_loaded = spine
            .get_artifact_version("artifact-race", Some(old_record.version))
            .unwrap()
            .unwrap();
        assert_eq!(
            cas.get(&old_loaded.cas_sha256).await.unwrap().unwrap(),
            old_bytes
        );
        let winner_loaded = spine
            .get_artifact_version("artifact-race", Some(winner.version))
            .unwrap()
            .unwrap();
        let winning_bytes = cas.get(&winner_loaded.cas_sha256).await.unwrap().unwrap();
        assert!(candidates.contains(&winning_bytes.as_slice()));

        // The losing publisher's unconsumed intent remains a pin for later recovery.
        assert_eq!(spine.list_pinned_cas_hashes().unwrap().len(), 3);
    }

    #[tokio::test]
    async fn prepared_publication_survives_reopen_and_append_rollback_keeps_blob_pinned() {
        use crate::artifacts::{ArtifactStore, FsArtifactStore};

        let root = tempfile::tempdir().unwrap();
        let db_path = root.path().join("publication-recovery.sqlite");
        let cas_root = root.path().join("cas");
        let cas = FsArtifactStore::new(cas_root.clone());
        let bytes = b"bytes written before the process stopped";
        let blob = cas.put(bytes, None).await.unwrap();
        let intent_id = "caspub-reopen-rollback";

        {
            let store = SqliteTaskStore::new(db_path.to_str().unwrap()).unwrap();
            let spine = store.sovereign_spine();
            spine
                .begin_cas_publication(intent_id, &blob.hash, blob.size_bytes)
                .unwrap();
            store
                .db()
                .lock()
                .unwrap()
                .execute_batch(
                    "CREATE TRIGGER fail_artifact_lineage BEFORE INSERT ON artifact_lineage
                     BEGIN SELECT RAISE(ABORT, 'injected lineage failure'); END;",
                )
                .unwrap();
            let mut record =
                sample_record("publication-recovery", 0, "workspace-recovery", &blob.hash);
            record.size_bytes = blob.size_bytes;
            assert!(spine
                .append_prepared_artifact_version(record, intent_id, None)
                .is_err());
            assert!(spine
                .get_artifact_version("publication-recovery", None)
                .unwrap()
                .is_none());
            assert!(spine.list_pinned_cas_hashes().unwrap().contains(&blob.hash));
        }

        // Reopen after an append transaction failed, then retry from the durable intent.
        let reopened = SqliteTaskStore::new(db_path.to_str().unwrap()).unwrap();
        let spine = reopened.sovereign_spine();
        reopened
            .db()
            .lock()
            .unwrap()
            .execute_batch("DROP TRIGGER fail_artifact_lineage;")
            .unwrap();
        let mut record = sample_record("publication-recovery", 0, "workspace-recovery", &blob.hash);
        record.size_bytes = blob.size_bytes;
        spine
            .begin_cas_publication(intent_id, &blob.hash, blob.size_bytes)
            .unwrap();
        let (published, _) = spine
            .append_prepared_artifact_version(record, intent_id, None)
            .unwrap();
        assert_eq!(published.version, 1);
        assert_eq!(
            cas.get(&published.cas_sha256).await.unwrap().unwrap(),
            bytes
        );
        assert!(spine.list_pinned_cas_hashes().unwrap().contains(&blob.hash));
    }

    #[test]
    fn artifact_kv_roundtrip_and_five_mib_quota_enforcement() {
        let store = SqliteTaskStore::new_in_memory().unwrap();
        let spine = store.sovereign_spine();

        assert_eq!(spine.get_artifact_kv("art-kv-1", "state").unwrap(), None);
        spine
            .set_artifact_kv("art-kv-1", "state", r#"{"step":1}"#)
            .unwrap();
        assert_eq!(
            spine
                .get_artifact_kv("art-kv-1", "state")
                .unwrap()
                .as_deref(),
            Some(r#"{"step":1}"#)
        );

        let too_large = "x".repeat(MAX_ARTIFACT_KV_TOTAL_BYTES + 1);
        let err = spine
            .set_artifact_kv("art-kv-1", "overflow", &too_large)
            .unwrap_err();
        assert!(err.to_string().contains("quota exceeded"));
    }

    #[test]
    fn append_cannot_extend_an_artifact_from_another_workspace() {
        let store = SqliteTaskStore::new_in_memory().unwrap();
        let spine = store.sovereign_spine();
        let first = sample_record("shared-title", 0, "workspace-a", &"a".repeat(64));
        let second = sample_record("shared-title", 0, "workspace-b", &"b".repeat(64));
        let mut foreign_path = sample_record("different-id", 0, "workspace-b", &"c".repeat(64));
        foreign_path.artifact_path = first.artifact_path.clone();
        let mut missing_workspace =
            sample_record("shared-title", 0, "workspace-a", &"d".repeat(64));
        missing_workspace.workspace_id = None;
        missing_workspace.artifact_path = "artifacts/unscoped.react".into();
        spine.append_artifact_version(first).unwrap();

        let error = spine.append_artifact_version(second).unwrap_err();
        assert!(error.to_string().contains("another workspace"));
        assert!(matches!(
            spine.append_artifact_version(foreign_path),
            Err(DomainError::Conflict(_))
        ));
        assert!(matches!(
            spine.append_artifact_version(missing_workspace),
            Err(DomainError::Conflict(_))
        ));
        let versions = spine.list_artifact_versions_for_id("shared-title").unwrap();
        assert_eq!(versions.len(), 1);
        assert_eq!(versions[0].workspace_id.as_deref(), Some("workspace-a"));
    }

    #[test]
    fn prepared_publication_receipt_replays_exact_version_and_fences_payload_reuse() {
        let store = SqliteTaskStore::new_in_memory().unwrap();
        let spine = store.sovereign_spine();
        let bytes = b"idempotent artifact publication";
        let hash = custos_contracts::digest(bytes);
        let publication_id = "caspub_receipt_replay";
        spine
            .begin_cas_publication(publication_id, &hash, bytes.len() as u64)
            .unwrap();
        let mut record = sample_record("receipt-replay", 0, "workspace-replay", &hash);
        record.size_bytes = bytes.len() as u64;

        let (first, first_parent) = spine
            .append_prepared_artifact_version(record.clone(), publication_id, None)
            .unwrap();
        spine
            .begin_cas_publication(publication_id, &hash, bytes.len() as u64)
            .unwrap();
        let (replayed, replay_parent) = spine
            .append_prepared_artifact_version(record.clone(), publication_id, None)
            .unwrap();
        assert_eq!(replayed, first);
        assert_eq!(replay_parent, first_parent);
        assert_eq!(
            spine
                .list_artifact_versions_for_id("receipt-replay")
                .unwrap()
                .len(),
            1
        );
        let pin_count: i64 = store
            .db()
            .lock()
            .unwrap()
            .query_row(
                "SELECT pin_count FROM cas_blobs WHERE sha256 = ?1",
                [&hash],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(pin_count, 1, "receipt replay must not add another CAS pin");

        record.title = "different payload".into();
        let conflict = spine.append_prepared_artifact_version(record, publication_id, None);
        assert!(conflict
            .unwrap_err()
            .to_string()
            .contains("reused with different content or scope"));
    }
}
