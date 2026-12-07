mod proposals;
mod recall;

use crate::connection::DbConnection;
use async_trait::async_trait;
use chrono::{DateTime, Utc};
use custos_contracts::contracts::memory::MemoryPort;
use custos_contracts::{
    new_id, ConsolidationPolicy, ConsolidationReport, DomainError, FactProposal,
    MemoryConsolidationDraft, MemoryEntry, MemoryError, MemoryScope, PersonalFact, ProposalReceipt,
    ProposalStatus, RecallQuery, WorkerRunId,
};
use rusqlite::params;

pub use proposals::MemoryProposalRecord;

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct StoredMemoryFact {
    pub id: String,
    pub tier: String,
    pub subject: String,
    pub predicate: String,
    pub object: String,
    pub content: String,
    pub confidence: f32,
    pub recorded_at: String,
    pub persona_scope: Option<String>,
}

const AUTO_ACCEPT_CONFIDENCE: f32 = 0.85;

#[derive(Clone)]
pub struct MemoryRepository {
    pub(super) db: DbConnection,
}

impl MemoryRepository {
    pub fn new(db: DbConnection) -> Self {
        Self { db }
    }

    pub fn apply_consolidation(
        &self,
        worker_run_id: &str,
        expected_active_count: usize,
        draft: &MemoryConsolidationDraft,
        policy: &ConsolidationPolicy,
    ) -> Result<ConsolidationReport, DomainError> {
        if draft.new_facts.len() > policy.max_new_facts {
            return Err(DomainError::Validation(
                "Consolidation exceeds max_new_facts".into(),
            ));
        }
        let mut conn = self.db.lock()?;
        let tx = conn
            .transaction()
            .map_err(|e| DomainError::Validation(format!("Consolidation tx failed: {e}")))?;
        let active_count: i64 = tx
            .query_row(
                "SELECT COUNT(*) FROM memory_facts WHERE valid_to IS NULL",
                [],
                |r| r.get(0),
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        if usize::try_from(active_count).unwrap_or(0) != expected_active_count {
            return Err(DomainError::Validation(
                "Concurrent memory mutation detected".into(),
            ));
        }
        let now = Utc::now().to_rfc3339();
        let mut archived = 0usize;
        for id in &draft.archive_fact_ids {
            archived += tx
                .execute(
                    "UPDATE memory_facts SET valid_to = ?1 WHERE id = ?2 AND valid_to IS NULL",
                    params![&now, id],
                )
                .map_err(|e| DomainError::Validation(e.to_string()))?;
            let _ = tx.execute("DELETE FROM memory_facts_fts WHERE id = ?1", params![id]);
        }
        for fact in &draft.new_facts {
            let refs = serde_json::to_string(&fact.evidence_refs).unwrap_or_else(|_| "[]".into());
            insert_fact_tx(
                &tx,
                "semantic",
                None,
                None,
                fact.persona_scope.as_deref(),
                &fact.subject,
                &fact.predicate,
                &fact.object,
                fact.confidence,
                &now,
                Some(worker_run_id),
                &refs,
            )?;
        }
        tx.commit()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(ConsolidationReport {
            accepted_facts: draft.new_facts.len(),
            archived_facts: archived,
        })
    }

    pub fn list_active_facts(
        &self,
        limit: usize,
        persona_scope: Option<&str>,
    ) -> Result<Vec<StoredMemoryFact>, DomainError> {
        let conn = self.db.lock()?;
        let limit_i64 = i64::try_from(limit.clamp(1, 200)).unwrap_or(50);
        let sql = match persona_scope {
            Some("*") => {
                "SELECT id, tier, subject, predicate, object, content, confidence, recorded_at, persona_scope
                 FROM memory_facts WHERE valid_to IS NULL
                 ORDER BY recorded_at DESC LIMIT ?1"
            }
            Some(_) => {
                "SELECT id, tier, subject, predicate, object, content, confidence, recorded_at, persona_scope
                 FROM memory_facts WHERE valid_to IS NULL AND persona_scope = ?2
                 ORDER BY recorded_at DESC LIMIT ?1"
            }
            None => {
                "SELECT id, tier, subject, predicate, object, content, confidence, recorded_at, persona_scope
                 FROM memory_facts WHERE valid_to IS NULL AND persona_scope IS NULL
                 ORDER BY recorded_at DESC LIMIT ?1"
            }
        };
        let mut stmt = conn
            .prepare(sql)
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let map_row = |row: &rusqlite::Row<'_>| -> rusqlite::Result<StoredMemoryFact> {
            Ok(StoredMemoryFact {
                id: row.get(0)?,
                tier: row.get(1)?,
                subject: row.get(2)?,
                predicate: row.get(3)?,
                object: row.get(4)?,
                content: row.get(5)?,
                confidence: row.get(6)?,
                recorded_at: row.get(7)?,
                persona_scope: row.get(8)?,
            })
        };
        let mut out = Vec::new();
        if let Some(scope) = persona_scope.filter(|s| *s != "*") {
            let rows = stmt
                .query_map(params![limit_i64, scope], map_row)
                .map_err(|e| DomainError::Validation(e.to_string()))?;
            for row in rows {
                out.push(row.map_err(|e| DomainError::Validation(e.to_string()))?);
            }
        } else {
            let rows = stmt
                .query_map(params![limit_i64], map_row)
                .map_err(|e| DomainError::Validation(e.to_string()))?;
            for row in rows {
                out.push(row.map_err(|e| DomainError::Validation(e.to_string()))?);
            }
        }
        Ok(out)
    }

    pub fn list_archived_facts(
        &self,
        limit: usize,
        persona_scope: Option<&str>,
    ) -> Result<Vec<StoredMemoryFact>, DomainError> {
        let conn = self.db.lock()?;
        let limit_i64 = i64::try_from(limit.clamp(1, 100)).unwrap_or(20);
        let sql = match persona_scope {
            Some("*") => {
                "SELECT id, tier, subject, predicate, object, content, confidence, recorded_at, persona_scope
                 FROM memory_facts WHERE valid_to IS NOT NULL
                 ORDER BY valid_to DESC LIMIT ?1"
            }
            Some(_) => {
                "SELECT id, tier, subject, predicate, object, content, confidence, recorded_at, persona_scope
                 FROM memory_facts WHERE valid_to IS NOT NULL AND persona_scope = ?2
                 ORDER BY valid_to DESC LIMIT ?1"
            }
            None => {
                "SELECT id, tier, subject, predicate, object, content, confidence, recorded_at, persona_scope
                 FROM memory_facts WHERE valid_to IS NOT NULL AND persona_scope IS NULL
                 ORDER BY valid_to DESC LIMIT ?1"
            }
        };
        let mut stmt = conn
            .prepare(sql)
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let map_row = |row: &rusqlite::Row<'_>| -> rusqlite::Result<StoredMemoryFact> {
            Ok(StoredMemoryFact {
                id: row.get(0)?,
                tier: row.get(1)?,
                subject: row.get(2)?,
                predicate: row.get(3)?,
                object: row.get(4)?,
                content: row.get(5)?,
                confidence: row.get(6)?,
                recorded_at: row.get(7)?,
                persona_scope: row.get(8)?,
            })
        };
        let mut out = Vec::new();
        if let Some(scope) = persona_scope.filter(|s| *s != "*") {
            let rows = stmt
                .query_map(params![limit_i64, scope], map_row)
                .map_err(|e| DomainError::Validation(e.to_string()))?;
            for row in rows {
                out.push(row.map_err(|e| DomainError::Validation(e.to_string()))?);
            }
        } else {
            let rows = stmt
                .query_map(params![limit_i64], map_row)
                .map_err(|e| DomainError::Validation(e.to_string()))?;
            for row in rows {
                out.push(row.map_err(|e| DomainError::Validation(e.to_string()))?);
            }
        }
        Ok(out)
    }

    pub fn count_active_facts(&self) -> Result<usize, DomainError> {
        let conn = self.db.lock()?;
        let count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM memory_facts WHERE valid_to IS NULL",
                [],
                |r| r.get(0),
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(count.max(0) as usize)
    }

    pub fn restore_fact(&self, fact_id: &str) -> Result<bool, DomainError> {
        let mut conn = self.db.lock()?;
        let tx = conn
            .transaction()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let updated = tx
            .execute(
                "UPDATE memory_facts SET valid_to = NULL WHERE id = ?1 AND valid_to IS NOT NULL",
                params![fact_id],
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        if updated > 0 {
            let (content, subject, predicate, object) = tx
                .query_row(
                    "SELECT content, subject, predicate, object FROM memory_facts WHERE id = ?1",
                    params![fact_id],
                    |r| {
                        Ok((
                            r.get::<_, String>(0)?,
                            r.get::<_, String>(1)?,
                            r.get::<_, String>(2)?,
                            r.get::<_, String>(3)?,
                        ))
                    },
                )
                .map_err(|e| DomainError::Validation(e.to_string()))?;
            tx.execute(
                "DELETE FROM memory_facts_fts WHERE id = ?1",
                params![fact_id],
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
            tx.execute(
                "INSERT INTO memory_facts_fts (id, content, subject, predicate, object) VALUES (?1, ?2, ?3, ?4, ?5)",
                params![fact_id, content, subject, predicate, object],
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        }
        tx.commit()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(updated > 0)
    }

    pub fn archive_fact(&self, id: &str) -> Result<bool, DomainError> {
        let mut conn = self.db.lock()?;
        let tx = conn
            .transaction()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let now = Utc::now().to_rfc3339();
        let changed = tx
            .execute(
                "UPDATE memory_facts SET valid_to = ?1 WHERE id = ?2 AND valid_to IS NULL",
                params![&now, id],
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        if changed > 0 {
            tx.execute("DELETE FROM memory_facts_fts WHERE id = ?1", params![id])
                .map_err(|e| DomainError::Validation(e.to_string()))?;
        }
        tx.commit()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(changed > 0)
    }
}

#[async_trait]
impl MemoryPort for MemoryRepository {
    async fn recall_context(
        &self,
        query: &RecallQuery,
        scope: &MemoryScope,
    ) -> Result<Vec<MemoryEntry>, MemoryError> {
        self.recall_context_inner(query, scope)
    }

    async fn recall_temporal_fact(
        &self,
        subject: &str,
        predicate: &str,
        at_time: DateTime<Utc>,
    ) -> Result<Option<PersonalFact>, MemoryError> {
        self.recall_temporal_fact_inner(subject, predicate, at_time)
    }

    async fn propose_fact(
        &self,
        proposal: FactProposal,
        worker_run_id: WorkerRunId,
    ) -> Result<ProposalReceipt, MemoryError> {
        self.propose_fact_inner(proposal, worker_run_id)
    }
}

#[allow(clippy::too_many_arguments)]
pub(super) fn insert_fact_tx(
    tx: &rusqlite::Transaction<'_>,
    tier: &str,
    project_id: Option<&str>,
    task_id: Option<&str>,
    persona_scope: Option<&str>,
    subject: &str,
    predicate: &str,
    object: &str,
    confidence: f32,
    now_rfc3339: &str,
    source_run_id: Option<&str>,
    evidence_refs_json: &str,
) -> Result<String, DomainError> {
    let fact_id = new_id("mfact");
    let content = format!("{subject} {predicate}: {object}");
    tx.execute(
        "INSERT INTO memory_facts
         (id, tier, project_id, task_id, persona_scope, subject, predicate, object, content, confidence, valid_from, valid_to, recorded_at, source_run_id, evidence_refs_json)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, NULL, ?11, ?12, ?13)",
        params![
            &fact_id,
            tier,
            project_id,
            task_id,
            persona_scope,
            subject,
            predicate,
            object,
            &content,
            confidence,
            now_rfc3339,
            source_run_id,
            evidence_refs_json,
        ],
    )
    .map_err(|e| DomainError::Validation(format!("Failed to insert memory fact: {e}")))?;

    tx.execute(
        "INSERT INTO memory_facts_fts (id, content, subject, predicate, object)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![&fact_id, &content, subject, predicate, object],
    )
    .map_err(|e| DomainError::Validation(format!("Failed to index memory fact FTS5: {e}")))?;

    Ok(fact_id)
}

pub(super) fn status_to_str(status: ProposalStatus) -> &'static str {
    match status {
        ProposalStatus::Pending => "pending",
        ProposalStatus::Accepted => "accepted",
        ProposalStatus::Rejected => "rejected",
    }
}

pub(super) fn str_to_status(s: &str) -> ProposalStatus {
    match s {
        "accepted" => ProposalStatus::Accepted,
        "rejected" => ProposalStatus::Rejected,
        _ => ProposalStatus::Pending,
    }
}

pub(super) fn parse_rfc3339(raw: &str) -> Result<DateTime<Utc>, DomainError> {
    DateTime::parse_from_rfc3339(raw)
        .map(|dt| dt.with_timezone(&Utc))
        .map_err(|e| DomainError::Validation(format!("Invalid RFC3339 timestamp '{raw}': {e}")))
}

#[cfg(test)]
#[path = "../memory_tests.rs"]
mod tests;
