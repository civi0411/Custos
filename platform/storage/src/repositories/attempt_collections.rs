use crate::connection::DbConnection;
use chrono::Utc;
use custos_contracts::DomainError;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentKeeperRecord {
    pub keep_id: String,
    pub session_id: Option<String>,
    pub turn_id: Option<String>,
    pub harness_id: String,
    pub checkpoint_offset: i64,
    pub status: String,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AttemptCollectionRecord {
    pub attempt_id: String,
    pub kind: String,
    pub settled: bool,
    pub last_offset: i64,
    pub updated_at: i64,
    pub workbench_lens: String,
    pub frozen_control_globs: Vec<String>,
    pub control_manifest_hash: Option<String>,
    pub primary_metric_key: Option<String>,
    pub budget_cap_usd: Option<f64>,
    pub winner_attempt_id: Option<String>,
}

#[derive(Clone)]
pub struct AttemptCollectionsRepository {
    db: DbConnection,
}

impl AttemptCollectionsRepository {
    pub fn new(db: DbConnection) -> Self {
        Self { db }
    }

    pub fn upsert(&self, rec: &AttemptCollectionRecord) -> Result<(), DomainError> {
        let globs_json = serde_json::to_string(&rec.frozen_control_globs)
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let now = Utc::now().timestamp();
        let conn = self.db.lock()?;
        conn.execute(
            "INSERT INTO attempt_collections (
                attempt_id, kind, settled, last_offset, updated_at,
                workbench_lens, frozen_control_globs, control_manifest_hash,
                primary_metric_key, budget_cap_usd, winner_attempt_id
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
            ON CONFLICT(attempt_id, kind) DO UPDATE SET
                settled = excluded.settled,
                last_offset = excluded.last_offset,
                updated_at = excluded.updated_at,
                workbench_lens = excluded.workbench_lens,
                frozen_control_globs = excluded.frozen_control_globs,
                control_manifest_hash = COALESCE(excluded.control_manifest_hash, attempt_collections.control_manifest_hash),
                primary_metric_key = COALESCE(excluded.primary_metric_key, attempt_collections.primary_metric_key),
                budget_cap_usd = COALESCE(excluded.budget_cap_usd, attempt_collections.budget_cap_usd),
                winner_attempt_id = COALESCE(excluded.winner_attempt_id, attempt_collections.winner_attempt_id)",
            params![
                rec.attempt_id,
                rec.kind,
                i64::from(rec.settled),
                rec.last_offset,
                now,
                rec.workbench_lens,
                globs_json,
                rec.control_manifest_hash,
                rec.primary_metric_key,
                rec.budget_cap_usd,
                rec.winner_attempt_id,
            ],
        )
        .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(())
    }

    pub fn get(
        &self,
        attempt_id: &str,
        kind: &str,
    ) -> Result<Option<AttemptCollectionRecord>, DomainError> {
        let conn = self.db.reader()?;
        conn.query_row(
            "SELECT attempt_id, kind, settled, last_offset, updated_at,
                    workbench_lens, frozen_control_globs, control_manifest_hash,
                    primary_metric_key, budget_cap_usd, winner_attempt_id
             FROM attempt_collections WHERE attempt_id = ?1 AND kind = ?2",
            params![attempt_id, kind],
            map_row,
        )
        .optional()
        .map_err(|e| DomainError::Validation(e.to_string()))
    }

    pub fn list(&self) -> Result<Vec<AttemptCollectionRecord>, DomainError> {
        let conn = self.db.reader()?;
        let mut stmt = conn
            .prepare(
                "SELECT attempt_id, kind, settled, last_offset, updated_at,
                        workbench_lens, frozen_control_globs, control_manifest_hash,
                        primary_metric_key, budget_cap_usd, winner_attempt_id
                 FROM attempt_collections ORDER BY updated_at DESC",
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let rows = stmt
            .query_map([], map_row)
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| DomainError::Validation(e.to_string()))?);
        }
        Ok(out)
    }

    pub fn set_winner(
        &self,
        attempt_id: &str,
        kind: &str,
        winner_id: &str,
    ) -> Result<bool, DomainError> {
        let now = Utc::now().timestamp();
        let conn = self.db.lock()?;
        let changed = conn
            .execute(
                "UPDATE attempt_collections SET winner_attempt_id = ?1, settled = 1, updated_at = ?2
                 WHERE attempt_id = ?3 AND kind = ?4",
                params![winner_id, now, attempt_id, kind],
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(changed > 0)
    }

    pub fn upsert_agent_keeper(&self, rec: &AgentKeeperRecord) -> Result<(), DomainError> {
        let now = Utc::now().timestamp();
        let conn = self.db.lock()?;
        conn.execute(
            "INSERT INTO agent_keepers (keep_id, session_id, turn_id, harness_id, checkpoint_offset, status, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(keep_id) DO UPDATE SET
                 session_id = COALESCE(excluded.session_id, agent_keepers.session_id),
                 turn_id = COALESCE(excluded.turn_id, agent_keepers.turn_id),
                 harness_id = excluded.harness_id,
                 checkpoint_offset = MAX(agent_keepers.checkpoint_offset, excluded.checkpoint_offset),
                 status = excluded.status,
                 updated_at = excluded.updated_at",
            params![
                rec.keep_id,
                rec.session_id,
                rec.turn_id,
                rec.harness_id,
                rec.checkpoint_offset,
                rec.status,
                now,
            ],
        )
        .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(())
    }

    pub fn get_agent_keeper(
        &self,
        keep_id: &str,
    ) -> Result<Option<AgentKeeperRecord>, DomainError> {
        let conn = self.db.reader()?;
        conn.query_row(
            "SELECT keep_id, session_id, turn_id, harness_id, checkpoint_offset, status, updated_at
             FROM agent_keepers WHERE keep_id = ?1",
            params![keep_id],
            |row| {
                Ok(AgentKeeperRecord {
                    keep_id: row.get(0)?,
                    session_id: row.get(1)?,
                    turn_id: row.get(2)?,
                    harness_id: row.get(3)?,
                    checkpoint_offset: row.get(4)?,
                    status: row.get(5)?,
                    updated_at: row.get(6)?,
                })
            },
        )
        .optional()
        .map_err(|e| DomainError::Validation(e.to_string()))
    }
}

fn map_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<AttemptCollectionRecord> {
    let globs_raw: String = row.get(6)?;
    let frozen_control_globs = serde_json::from_str(&globs_raw).unwrap_or_default();
    Ok(AttemptCollectionRecord {
        attempt_id: row.get(0)?,
        kind: row.get(1)?,
        settled: row.get::<_, i64>(2)? != 0,
        last_offset: row.get(3)?,
        updated_at: row.get(4)?,
        workbench_lens: row.get(5)?,
        frozen_control_globs,
        control_manifest_hash: row.get(7)?,
        primary_metric_key: row.get(8)?,
        budget_cap_usd: row.get(9)?,
        winner_attempt_id: row.get(10)?,
    })
}
