//! Thin Sovereign Spine Repository:
//! - First-class `projects` (Tier 1 of Project -> Workspace -> Worktree)
//! - Dedicated `blackboard_artifacts` (HandoffCapsules strictly separated from user `notes`)
//! - Ref-counted True-LRU `cas_blobs`
//! - Multi-parent `artifact_lineage_edges` DAG

use crate::connection::DbConnection;
use custos_contracts::DomainError;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectRecord {
    pub id: String,
    pub name: String,
    pub root_path: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BlackboardArtifactRow {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub summary: String,
    pub content: String,
    pub content_hash: String,
    pub version: i64,
    pub room_id: Option<String>,
    pub task_id: Option<String>,
    pub workspace_id: Option<String>,
    pub project_id: Option<String>,
    pub author_persona_id: Option<String>,
    pub urr_ref: Option<String>,
    pub verifier_seal: Option<String>,
    pub cas_preview_hash: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArtifactLineageEdgeRow {
    pub id: String,
    pub child_urr: String,
    pub parent_urr: String,
    pub run_id: Option<String>,
    pub workbench_id: Option<String>,
    pub workspace_id: Option<String>,
    pub edge_kind: String,
    pub created_at: i64,
}

#[derive(Clone)]
pub struct SovereignSpineRepository {
    pub(crate) db: DbConnection,
}

impl SovereignSpineRepository {
    pub fn new(db: DbConnection) -> Self {
        Self { db }
    }

    pub fn upsert_project(&self, rec: &ProjectRecord) -> Result<(), DomainError> {
        let conn = self.db.lock()?;
        conn.execute(
            "INSERT INTO projects (id, name, root_path, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(id) DO UPDATE SET
               name = excluded.name,
               root_path = COALESCE(excluded.root_path, projects.root_path),
               updated_at = excluded.updated_at",
            params![
                rec.id,
                rec.name,
                rec.root_path,
                rec.created_at,
                rec.updated_at
            ],
        )
        .map_err(|e| DomainError::Validation(format!("Failed upserting project: {e}")))?;
        Ok(())
    }

    pub fn list_projects(&self) -> Result<Vec<ProjectRecord>, DomainError> {
        let reader = self.db.reader()?;
        let mut stmt = reader
            .prepare(
                "SELECT id, name, root_path, created_at, updated_at
                 FROM projects ORDER BY updated_at DESC",
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let rows = stmt
            .query_map([], |r| {
                Ok(ProjectRecord {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    root_path: r.get(2)?,
                    created_at: r.get(3)?,
                    updated_at: r.get(4)?,
                })
            })
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(rows.filter_map(Result::ok).collect())
    }

    pub fn upsert_blackboard_artifact(
        &self,
        row: &BlackboardArtifactRow,
    ) -> Result<(), DomainError> {
        let conn = self.db.lock()?;
        conn.execute(
            "INSERT INTO blackboard_artifacts (
                id, kind, title, summary, content, content_hash, version,
                room_id, task_id, workspace_id, project_id, author_persona_id,
                urr_ref, verifier_seal, cas_preview_hash, created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)
             ON CONFLICT(id) DO UPDATE SET
                kind = excluded.kind,
                title = excluded.title,
                summary = excluded.summary,
                content = excluded.content,
                content_hash = excluded.content_hash,
                version = excluded.version,
                room_id = COALESCE(excluded.room_id, blackboard_artifacts.room_id),
                task_id = COALESCE(excluded.task_id, blackboard_artifacts.task_id),
                workspace_id = COALESCE(excluded.workspace_id, blackboard_artifacts.workspace_id),
                project_id = COALESCE(excluded.project_id, blackboard_artifacts.project_id),
                author_persona_id = COALESCE(excluded.author_persona_id, blackboard_artifacts.author_persona_id),
                urr_ref = COALESCE(excluded.urr_ref, blackboard_artifacts.urr_ref),
                verifier_seal = COALESCE(excluded.verifier_seal, blackboard_artifacts.verifier_seal),
                cas_preview_hash = COALESCE(excluded.cas_preview_hash, blackboard_artifacts.cas_preview_hash),
                updated_at = excluded.updated_at",
            params![
                row.id,
                row.kind,
                row.title,
                row.summary,
                row.content,
                row.content_hash,
                row.version,
                row.room_id,
                row.task_id,
                row.workspace_id,
                row.project_id,
                row.author_persona_id,
                row.urr_ref,
                row.verifier_seal,
                row.cas_preview_hash,
                row.created_at,
                row.updated_at
            ],
        )
        .map_err(|e| DomainError::Validation(format!("Failed upserting blackboard artifact: {e}")))?;
        Ok(())
    }

    pub fn get_blackboard_artifact(
        &self,
        id: &str,
    ) -> Result<Option<BlackboardArtifactRow>, DomainError> {
        let reader = self.db.reader()?;
        reader
            .query_row(
                "SELECT id, kind, title, summary, content, content_hash, version,
                        room_id, task_id, workspace_id, project_id, author_persona_id,
                        urr_ref, verifier_seal, cas_preview_hash, created_at, updated_at
                 FROM blackboard_artifacts WHERE id = ?1",
                params![id],
                Self::map_blackboard_row,
            )
            .optional()
            .map_err(|e| DomainError::Validation(e.to_string()))
    }

    pub fn list_blackboard_artifacts(
        &self,
        room_id: Option<&str>,
        task_id: Option<&str>,
        workspace_id: Option<&str>,
        kind: Option<&str>,
        limit: usize,
    ) -> Result<Vec<BlackboardArtifactRow>, DomainError> {
        let reader = self.db.reader()?;
        let mut stmt = reader
            .prepare(
                "SELECT id, kind, title, summary, content, content_hash, version,
                        room_id, task_id, workspace_id, project_id, author_persona_id,
                        urr_ref, verifier_seal, cas_preview_hash, created_at, updated_at
                 FROM blackboard_artifacts
                 WHERE (?1 IS NULL OR room_id = ?1)
                   AND (?2 IS NULL OR task_id = ?2)
                   AND (?3 IS NULL OR workspace_id = ?3)
                   AND (?4 IS NULL OR kind = ?4)
                 ORDER BY updated_at DESC
                 LIMIT ?5",
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let rows = stmt
            .query_map(
                params![
                    room_id,
                    task_id,
                    workspace_id,
                    kind,
                    limit.clamp(1, 200) as i64
                ],
                Self::map_blackboard_row,
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(rows.filter_map(Result::ok).collect())
    }

    pub fn delete_blackboard_for_room(&self, room_id: &str) -> Result<usize, DomainError> {
        let conn = self.db.lock()?;
        conn.execute(
            "DELETE FROM blackboard_artifacts WHERE room_id = ?1",
            params![room_id],
        )
        .map_err(|e| DomainError::Validation(e.to_string()))
    }

    pub fn record_cas_blob(
        &self,
        sha256: &str,
        size_bytes: u64,
        pin: bool,
    ) -> Result<(), DomainError> {
        let now = chrono::Utc::now().timestamp();
        let conn = self.db.lock()?;
        let delta = if pin { 1i64 } else { 0i64 };
        conn.execute(
            "INSERT INTO cas_blobs (sha256, size_bytes, pin_count, last_accessed_at, created_at)
             VALUES (?1, ?2, ?3, ?4, ?4)
             ON CONFLICT(sha256) DO UPDATE SET
               pin_count = MAX(0, cas_blobs.pin_count + excluded.pin_count),
               last_accessed_at = excluded.last_accessed_at",
            params![sha256, size_bytes as i64, delta, now],
        )
        .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(())
    }

    pub fn touch_cas_blob(&self, sha256: &str) -> Result<(), DomainError> {
        let now = chrono::Utc::now().timestamp();
        let conn = self.db.lock()?;
        conn.execute(
            "UPDATE cas_blobs SET last_accessed_at = ?2 WHERE sha256 = ?1",
            params![sha256, now],
        )
        .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(())
    }

    pub fn unpin_cas_blob(&self, sha256: &str) -> Result<(), DomainError> {
        let conn = self.db.lock()?;
        conn.execute(
            "UPDATE cas_blobs SET pin_count = MAX(0, pin_count - 1) WHERE sha256 = ?1",
            params![sha256],
        )
        .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(())
    }

    pub fn list_pinned_cas_hashes(&self) -> Result<std::collections::HashSet<String>, DomainError> {
        let reader = self.db.reader()?;
        let mut stmt = reader
            .prepare("SELECT sha256 FROM cas_blobs WHERE pin_count > 0")
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let rows = stmt
            .query_map([], |r| r.get::<_, String>(0))
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        rows.collect::<Result<std::collections::HashSet<_>, _>>()
            .map_err(|error| {
                DomainError::Validation(format!("Failed reading pinned CAS hashes: {error}"))
            })
    }

    pub fn record_lineage_edge(&self, edge: &ArtifactLineageEdgeRow) -> Result<(), DomainError> {
        let conn = self.db.lock()?;
        conn.execute(
            "INSERT OR IGNORE INTO artifact_lineage_edges
             (id, child_urr, parent_urr, run_id, workbench_id, workspace_id, edge_kind, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                edge.id,
                edge.child_urr,
                edge.parent_urr,
                edge.run_id,
                edge.workbench_id,
                edge.workspace_id,
                edge.edge_kind,
                edge.created_at
            ],
        )
        .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(())
    }

    pub fn list_lineage_edges_for_urr(
        &self,
        urr: &str,
    ) -> Result<Vec<ArtifactLineageEdgeRow>, DomainError> {
        let reader = self.db.reader()?;
        let mut stmt = reader
            .prepare(
                "SELECT id, child_urr, parent_urr, run_id, workbench_id, workspace_id, edge_kind, created_at
                 FROM artifact_lineage_edges
                 WHERE child_urr = ?1 OR parent_urr = ?1
                 ORDER BY created_at DESC",
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let rows = stmt
            .query_map(params![urr], |r| {
                Ok(ArtifactLineageEdgeRow {
                    id: r.get(0)?,
                    child_urr: r.get(1)?,
                    parent_urr: r.get(2)?,
                    run_id: r.get(3)?,
                    workbench_id: r.get(4)?,
                    workspace_id: r.get(5)?,
                    edge_kind: r.get(6)?,
                    created_at: r.get(7)?,
                })
            })
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(rows.filter_map(Result::ok).collect())
    }

    fn map_blackboard_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<BlackboardArtifactRow> {
        Ok(BlackboardArtifactRow {
            id: r.get(0)?,
            kind: r.get(1)?,
            title: r.get(2)?,
            summary: r.get(3)?,
            content: r.get(4)?,
            content_hash: r.get(5)?,
            version: r.get(6)?,
            room_id: r.get(7)?,
            task_id: r.get(8)?,
            workspace_id: r.get(9)?,
            project_id: r.get(10)?,
            author_persona_id: r.get(11)?,
            urr_ref: r.get(12)?,
            verifier_seal: r.get(13)?,
            cas_preview_hash: r.get(14)?,
            created_at: r.get(15)?,
            updated_at: r.get(16)?,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::SqliteTaskStore;

    #[test]
    fn blackboard_is_isolated_from_notes_and_cas_pins_track_refcounts() {
        let store = SqliteTaskStore::new_in_memory().unwrap();
        let spine = store.sovereign_spine();
        spine
            .upsert_blackboard_artifact(&BlackboardArtifactRow {
                id: "bb_1".into(),
                kind: "plan_spec".into(),
                title: "Plan".into(),
                summary: "Summary".into(),
                content: "Body".into(),
                content_hash: "h1".into(),
                version: 1,
                room_id: Some("dm:boss".into()),
                task_id: Some("t1".into()),
                workspace_id: Some("ws_a".into()),
                project_id: Some("proj_1".into()),
                author_persona_id: Some("boss".into()),
                urr_ref: Some("urr://quant/tearsheet/ts1#abcd".into()),
                verifier_seal: Some("ok".into()),
                cas_preview_hash: None,
                created_at: 1,
                updated_at: 2,
            })
            .unwrap();
        assert_eq!(
            spine
                .list_blackboard_artifacts(None, None, Some("ws_a"), None, 10)
                .unwrap()
                .len(),
            1
        );
        assert_eq!(
            spine
                .list_blackboard_artifacts(None, None, Some("ws_b"), None, 10)
                .unwrap()
                .len(),
            0
        );
        assert!(store
            .shared_capabilities()
            .list_notes(None)
            .unwrap()
            .is_empty());

        spine.record_cas_blob("abc123", 1024, true).unwrap();
        assert!(spine.list_pinned_cas_hashes().unwrap().contains("abc123"));
        spine.unpin_cas_blob("abc123").unwrap();
        assert!(!spine.list_pinned_cas_hashes().unwrap().contains("abc123"));
    }
}
