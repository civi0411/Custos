//! Flag settlement & 1-time REMIND lifecycle on `ExperimentAttemptRepository`.

use super::experiment_attempt::ExperimentAttemptRepository;
use custos_contracts::{AttentionFlag, AttentionFlagKind, DomainError};
use rusqlite::params;

impl ExperimentAttemptRepository {
    pub fn settle_attention_flag(
        &self,
        flag_id: &str,
        decision: &str,
    ) -> Result<bool, DomainError> {
        if !matches!(
            decision,
            "kept" | "stopped" | "escalated" | "unsettled_auto"
        ) {
            return Err(DomainError::Validation(format!(
                "Invalid flag settlement '{decision}'"
            )));
        }
        let conn = self.conn.lock().map_err(|_| {
            DomainError::InvariantViolation("experiment_attempt mutex poisoned".into())
        })?;
        let updated = conn
            .execute(
                "UPDATE experiment_attention_flags SET settlement = ?1 WHERE id = ?2",
                params![decision, flag_id],
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(updated > 0)
    }

    pub fn list_pending_remind_flags(
        &self,
        older_than_epoch: i64,
    ) -> Result<Vec<AttentionFlag>, DomainError> {
        let conn = self.conn.lock().map_err(|_| {
            DomainError::InvariantViolation("experiment_attempt mutex poisoned".into())
        })?;
        let mut stmt = conn
            .prepare(
                "SELECT id, attempt_id, kind, fingerprint, summary, detail, created_at
                 FROM experiment_attention_flags
                 WHERE settlement = 'pending' AND remind_sent = 0 AND created_at <= ?1
                 ORDER BY created_at ASC",
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let rows = stmt
            .query_map(params![older_than_epoch], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, String>(5)?,
                    r.get::<_, i64>(6)?,
                ))
            })
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        rows.map(|row| {
            let (id, attempt_id, kind_raw, fingerprint, summary, detail, created_at) =
                row.map_err(|e| DomainError::Validation(e.to_string()))?;
            let kind: AttentionFlagKind = serde_json::from_str(&format!("\"{kind_raw}\""))
                .map_err(|e| DomainError::Validation(e.to_string()))?;
            Ok(AttentionFlag {
                id,
                attempt_id,
                kind,
                fingerprint,
                summary,
                detail,
                created_at,
            })
        })
        .collect()
    }

    pub fn mark_flag_reminded(&self, flag_id: &str) -> Result<bool, DomainError> {
        let conn = self.conn.lock().map_err(|_| {
            DomainError::InvariantViolation("experiment_attempt mutex poisoned".into())
        })?;
        let updated = conn
            .execute(
                "UPDATE experiment_attention_flags
                 SET remind_sent = 1
                 WHERE id = ?1 AND remind_sent = 0",
                params![flag_id],
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(updated > 0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use custos_contracts::{ComputeBackendKind, ExecutionAttempt};

    #[test]
    fn flag_remind_fires_once_and_stops_after_settlement() {
        let conn = rusqlite::Connection::open_in_memory().unwrap();
        crate::recovery::migrator::run_migrations(&conn).unwrap();
        let repo =
            ExperimentAttemptRepository::new(std::sync::Arc::new(std::sync::Mutex::new(conn)));

        let attempt = ExecutionAttempt::new("exp_r", "rcp_r", ComputeBackendKind::Local, None);
        repo.save_attempt(&attempt).unwrap();
        let flag = AttentionFlag::new(
            &attempt.id,
            AttentionFlagKind::SilentStall,
            "stall_600",
            "Stalled",
            "no output",
            100,
        );
        assert!(repo.save_attention_flag_idempotent(&flag).unwrap());
        assert_eq!(repo.list_pending_remind_flags(200).unwrap().len(), 1);
        assert!(repo.mark_flag_reminded(&flag.id).unwrap());
        assert!(repo.list_pending_remind_flags(200).unwrap().is_empty());
        assert!(repo.settle_attention_flag(&flag.id, "kept").unwrap());
    }
}
