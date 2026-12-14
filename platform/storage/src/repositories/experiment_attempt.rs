//! Experiment Attempt & Promotion Repository (F10 / P3).
//!
//! Provides single-writer SQLite persistence for `ExecutionAttempt`, idempotency-keyed `Invocation`s,
//! generation-CAS checkpoint promotions (fencing stale writers), and startup crash reconciliation.

use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use std::sync::{Arc, Mutex};

use custos_contracts::PromotionOutcome;
use custos_contracts::{
    new_id, AttentionFlag, AttentionFlagKind, DomainError, ExecState, ExecutionAttempt, Invocation,
    InvocationOutcome, ResourceState,
};

#[derive(Clone)]
pub struct ExperimentAttemptRepository {
    pub(crate) conn: Arc<Mutex<Connection>>,
}

impl ExperimentAttemptRepository {
    pub fn new(conn: Arc<Mutex<Connection>>) -> Self {
        Self { conn }
    }

    /// Saves or updates an ExecutionAttempt atomically with an outbox event
    pub fn save_attempt(&self, attempt: &ExecutionAttempt) -> Result<(), DomainError> {
        let mut conn = self.conn.lock().map_err(|_| {
            DomainError::InvariantViolation("experiment_attempt mutex poisoned".into())
        })?;
        let tx = conn
            .transaction()
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        let attempt_json =
            serde_json::to_string(attempt).map_err(|e| DomainError::Validation(e.to_string()))?;
        let ext_json = attempt
            .external_ref
            .as_ref()
            .map(serde_json::to_string)
            .transpose()
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        let env_json = attempt
            .env_receipt
            .as_ref()
            .map(serde_json::to_string)
            .transpose()
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        let now = Utc::now().timestamp();

        tx.execute(
            "INSERT INTO experiment_attempts (
                id, experiment_id, recipe_id, backend, external_ref_json, exec_state,
                resource_state, parent_checkpoint_id, generation, output_prefix,
                attempt_json, created_at, updated_at, source_digest, env_receipt_json
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)
            ON CONFLICT(id) DO UPDATE SET
                exec_state = excluded.exec_state,
                resource_state = excluded.resource_state,
                external_ref_json = excluded.external_ref_json,
                generation = excluded.generation,
                attempt_json = excluded.attempt_json,
                updated_at = excluded.updated_at,
                source_digest = COALESCE(excluded.source_digest, experiment_attempts.source_digest),
                env_receipt_json = COALESCE(excluded.env_receipt_json, experiment_attempts.env_receipt_json)",
            params![
                attempt.id,
                attempt.experiment_id,
                attempt.recipe_id,
                attempt.backend.to_string(),
                ext_json,
                format!("{:?}", attempt.exec_state).to_lowercase(),
                format!("{:?}", attempt.resource_state).to_lowercase(),
                attempt.parent_checkpoint_id,
                attempt.generation,
                attempt.output_prefix,
                attempt_json,
                now,
                now,
                attempt.source_digest,
                env_json,
            ],
        )
        .map_err(|e| DomainError::Validation(e.to_string()))?;

        // Outbox event
        tx.execute(
            "INSERT INTO outbox_messages (id, topic, payload, created_at) VALUES (?1, ?2, ?3, ?4)",
            params![
                new_id("attempt_event"),
                "experiment.attempt.saved",
                serde_json::json!({
                    "attempt_id": attempt.id,
                    "experiment_id": attempt.experiment_id,
                    "exec_state": format!("{:?}", attempt.exec_state).to_lowercase(),
                    "resource_state": format!("{:?}", attempt.resource_state).to_lowercase(),
                    "generation": attempt.generation
                })
                .to_string(),
                now
            ],
        )
        .map_err(|e| DomainError::Validation(e.to_string()))?;

        tx.commit()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(())
    }

    /// Fetches an attempt by ID
    pub fn get_attempt(&self, id: &str) -> Result<Option<ExecutionAttempt>, DomainError> {
        let conn = self.conn.lock().map_err(|_| {
            DomainError::InvariantViolation("experiment_attempt mutex poisoned".into())
        })?;
        let json_opt: Option<String> = conn
            .query_row(
                "SELECT attempt_json FROM experiment_attempts WHERE id = ?1",
                params![id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        match json_opt {
            Some(json) => {
                let attempt = serde_json::from_str(&json)
                    .map_err(|e| DomainError::Validation(e.to_string()))?;
                Ok(Some(attempt))
            }
            None => Ok(None),
        }
    }

    /// Lists all attempts for an experiment ordered chronologically
    pub fn list_attempts_for_experiment(
        &self,
        experiment_id: &str,
    ) -> Result<Vec<ExecutionAttempt>, DomainError> {
        let conn = self.conn.lock().map_err(|_| {
            DomainError::InvariantViolation("experiment_attempt mutex poisoned".into())
        })?;
        let mut stmt = conn
            .prepare(
                "SELECT attempt_json FROM experiment_attempts WHERE experiment_id = ?1 ORDER BY created_at ASC",
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        let rows = stmt
            .query_map(params![experiment_id], |row| row.get::<_, String>(0))
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        let mut attempts = Vec::new();
        for r in rows {
            let json = r.map_err(|e| DomainError::Validation(e.to_string()))?;
            let attempt: ExecutionAttempt =
                serde_json::from_str(&json).map_err(|e| DomainError::Validation(e.to_string()))?;
            attempts.push(attempt);
        }
        Ok(attempts)
    }

    /// Lists persisted experiment attempts ordered chronologically.
    pub fn list_all_attempts(&self) -> Result<Vec<ExecutionAttempt>, DomainError> {
        let conn = self.conn.lock().map_err(|_| {
            DomainError::InvariantViolation("experiment_attempt mutex poisoned".into())
        })?;
        let mut stmt = conn
            .prepare("SELECT attempt_json FROM experiment_attempts ORDER BY created_at ASC, id ASC")
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let rows = stmt
            .query_map([], |row| row.get::<_, String>(0))
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        rows.map(|row| {
            let json = row.map_err(|e| DomainError::Validation(e.to_string()))?;
            serde_json::from_str(&json).map_err(|e| DomainError::Validation(e.to_string()))
        })
        .collect()
    }

    /// Lists in-flight attempts that have been submitted/started and not yet reached `collected`/`abandoned`.
    pub fn list_active_attempts(&self) -> Result<Vec<ExecutionAttempt>, DomainError> {
        let conn = self.conn.lock().map_err(|_| {
            DomainError::InvariantViolation("experiment_attempt mutex poisoned".into())
        })?;
        let mut stmt = conn
            .prepare(
                "SELECT attempt_json FROM experiment_attempts
                 WHERE exec_state NOT IN ('planned', 'preflighted', 'collected', 'abandoned')
                 ORDER BY created_at ASC, id ASC",
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let rows = stmt
            .query_map([], |row| row.get::<_, String>(0))
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        rows.map(|row| {
            let json = row.map_err(|e| DomainError::Validation(e.to_string()))?;
            serde_json::from_str(&json).map_err(|e| DomainError::Validation(e.to_string()))
        })
        .collect()
    }

    /// Persists an `AttentionFlag` idempotently by `(attempt_id, fingerprint)`.
    /// Returns `true` if newly inserted, `false` if already present.
    pub fn save_attention_flag_idempotent(&self, flag: &AttentionFlag) -> Result<bool, DomainError> {
        let conn = self.conn.lock().map_err(|_| {
            DomainError::InvariantViolation("experiment_attempt mutex poisoned".into())
        })?;
        let kind_json =
            serde_json::to_string(&flag.kind).map_err(|e| DomainError::Validation(e.to_string()))?;
        let kind_str = kind_json.trim_matches('"');
        let inserted = conn
            .execute(
                "INSERT INTO experiment_attention_flags (
                    id, attempt_id, kind, fingerprint, summary, detail, created_at
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                ON CONFLICT(attempt_id, fingerprint) DO NOTHING",
                params![
                    flag.id,
                    flag.attempt_id,
                    kind_str,
                    flag.fingerprint,
                    flag.summary,
                    flag.detail,
                    flag.created_at,
                ],
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(inserted > 0)
    }

    /// Lists all `AttentionFlag`s recorded for an attempt, newest first.
    pub fn list_attention_flags(&self, attempt_id: &str) -> Result<Vec<AttentionFlag>, DomainError> {
        let conn = self.conn.lock().map_err(|_| {
            DomainError::InvariantViolation("experiment_attempt mutex poisoned".into())
        })?;
        let mut stmt = conn
            .prepare(
                "SELECT id, attempt_id, kind, fingerprint, summary, detail, created_at
                 FROM experiment_attention_flags
                 WHERE attempt_id = ?1
                 ORDER BY created_at DESC, id ASC",
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let rows = stmt
            .query_map(params![attempt_id], |r| {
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
            Ok(AttentionFlag { id, attempt_id, kind, fingerprint, summary, detail, created_at })
        })
        .collect()
    }

    /// Records an Invocation with strict idempotency key uniqueness
    pub fn record_invocation(&self, invocation: &Invocation) -> Result<(), DomainError> {
        let conn = self.conn.lock().map_err(|_| {
            DomainError::InvariantViolation("experiment_attempt mutex poisoned".into())
        })?;
        let outcome_str = match invocation.outcome {
            InvocationOutcome::Ok => "ok",
            InvocationOutcome::Err => "err",
            InvocationOutcome::Unknown => "unknown",
        };
        let now = Utc::now().timestamp();

        let affected = conn
            .execute(
                "INSERT INTO attempt_invocations (
                    id, attempt_id, op, idempotency_key, argv_fingerprint, outcome, created_at
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                ON CONFLICT(idempotency_key) DO NOTHING",
                params![
                    invocation.id,
                    invocation.attempt_id,
                    invocation.op,
                    invocation.idempotency_key,
                    invocation.argv_fingerprint,
                    outcome_str,
                    now,
                ],
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        if affected == 0 {
            return Err(DomainError::Conflict(format!(
                "Invocation with idempotency key '{}' already exists",
                invocation.idempotency_key
            )));
        }
        Ok(())
    }

    /// Promotes a checkpoint with generation CAS fencing (D4: stale writers rejected)
    pub fn promote_checkpoint(
        &self,
        experiment_id: &str,
        expected_generation: u64,
        checkpoint_id: &str,
        canonical_step: u64,
    ) -> Result<PromotionOutcome, DomainError> {
        let mut conn = self.conn.lock().map_err(|_| {
            DomainError::InvariantViolation("experiment_attempt mutex poisoned".into())
        })?;
        let tx = conn
            .transaction()
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        // Query current max generation promoted for this experiment
        let current_max_gen: Option<u64> = tx
            .query_row(
                "SELECT MAX(generation) FROM checkpoint_promotions WHERE experiment_id = ?1",
                params![experiment_id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| DomainError::Validation(e.to_string()))?
            .flatten();

        if let Some(cur) = current_max_gen {
            if expected_generation < cur {
                return Ok(PromotionOutcome::StaleGeneration {
                    actual_generation: cur,
                });
            }
        }

        let now = Utc::now().timestamp();
        let insert_res = tx.execute(
            "INSERT INTO checkpoint_promotions (experiment_id, generation, checkpoint_id, promoted_at)
             VALUES (?1, ?2, ?3, ?4)",
            params![experiment_id, expected_generation, checkpoint_id, now],
        );

        match insert_res {
            Ok(_) => {
                tx.commit()
                    .map_err(|e| DomainError::Validation(e.to_string()))?;
                Ok(PromotionOutcome::Promoted { canonical_step })
            }
            Err(rusqlite::Error::SqliteFailure(err, _))
                if err.code == rusqlite::ErrorCode::ConstraintViolation =>
            {
                Ok(PromotionOutcome::StaleGeneration {
                    actual_generation: expected_generation,
                })
            }
            Err(e) => Err(DomainError::Validation(e.to_string())),
        }
    }

    /// Reconciles in-flight attempts on daemon crash/startup:
    /// In-flight states -> Uncertain, ReleaseRequested -> Unknown
    pub fn reconcile_attempts_on_startup(&self) -> Result<usize, DomainError> {
        let mut conn = self.conn.lock().map_err(|_| {
            DomainError::InvariantViolation("experiment_attempt mutex poisoned".into())
        })?;
        let tx = conn
            .transaction()
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        let mut stmt = tx
            .prepare(
                "SELECT id, attempt_json FROM experiment_attempts
                 WHERE exec_state IN ('submitting', 'submitted', 'running', 'stopping')
                    OR resource_state = 'releaserequested'",
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        let rows = stmt
            .query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })
            .map_err(|e| DomainError::Validation(e.to_string()))?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        drop(stmt);

        let mut count = 0;
        let now = Utc::now().timestamp();

        for (id, json) in rows {
            let mut attempt: ExecutionAttempt =
                serde_json::from_str(&json).map_err(|e| DomainError::Validation(e.to_string()))?;

            if matches!(
                attempt.exec_state,
                ExecState::Submitting
                    | ExecState::Submitted
                    | ExecState::Running
                    | ExecState::Stopping
            ) {
                attempt.exec_state = ExecState::Uncertain;
            }
            if attempt.resource_state == ResourceState::ReleaseRequested {
                attempt.resource_state = ResourceState::Unknown;
            }

            let updated_json = serde_json::to_string(&attempt)
                .map_err(|e| DomainError::Validation(e.to_string()))?;

            tx.execute(
                "UPDATE experiment_attempts
                 SET exec_state = ?1, resource_state = ?2, attempt_json = ?3, updated_at = ?4
                 WHERE id = ?5",
                params![
                    format!("{:?}", attempt.exec_state).to_lowercase(),
                    format!("{:?}", attempt.resource_state).to_lowercase(),
                    updated_json,
                    now,
                    id,
                ],
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;

            count += 1;
        }

        tx.commit()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(count)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use custos_contracts::ComputeBackendKind;

    fn in_memory_repo() -> ExperimentAttemptRepository {
        let conn = Connection::open_in_memory().unwrap();
        crate::migrations::run_migrations(&conn).unwrap();
        ExperimentAttemptRepository::new(Arc::new(Mutex::new(conn)))
    }

    #[test]
    fn test_attempt_crud_and_outbox() {
        let repo = in_memory_repo();
        let attempt = ExecutionAttempt::new("exp_1", "recipe_1", ComputeBackendKind::Local, None);
        repo.save_attempt(&attempt).unwrap();

        let fetched = repo
            .get_attempt(&attempt.id)
            .unwrap()
            .expect("Must find attempt");
        assert_eq!(fetched.id, attempt.id);
        assert_eq!(fetched.experiment_id, "exp_1");
        assert_eq!(fetched.exec_state, ExecState::Planned);

        let list = repo.list_attempts_for_experiment("exp_1").unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].id, attempt.id);
        assert_eq!(repo.list_all_attempts().unwrap(), vec![attempt]);
    }

    #[test]
    fn list_all_attempts_keeps_distinct_experiments() {
        let repo = in_memory_repo();
        let first = ExecutionAttempt::new("exp_1", "recipe_1", ComputeBackendKind::Local, None);
        let second = ExecutionAttempt::new("exp_2", "recipe_2", ComputeBackendKind::Local, None);
        repo.save_attempt(&first).unwrap();
        repo.save_attempt(&second).unwrap();

        let attempts = repo.list_all_attempts().unwrap();
        assert_eq!(attempts.len(), 2);
        assert!(attempts.iter().any(|item| item.experiment_id == "exp_1"));
        assert!(attempts.iter().any(|item| item.experiment_id == "exp_2"));
    }

    #[test]
    fn test_invocation_idempotency_conflict() {
        let repo = in_memory_repo();
        let attempt = ExecutionAttempt::new("exp_1", "recipe_1", ComputeBackendKind::Local, None);
        repo.save_attempt(&attempt).unwrap();

        let inv = Invocation {
            id: new_id("inv"),
            attempt_id: attempt.id.clone(),
            op: "submit".into(),
            idempotency_key: "idem_123".into(),
            argv_fingerprint: "sha256:abc".into(),
            outcome: InvocationOutcome::Ok,
        };
        repo.record_invocation(&inv).unwrap();

        // Duplicate idempotency key must return Conflict error
        let dup = Invocation {
            id: new_id("inv"),
            attempt_id: attempt.id.clone(),
            op: "submit".into(),
            idempotency_key: "idem_123".into(),
            argv_fingerprint: "sha256:abc".into(),
            outcome: InvocationOutcome::Ok,
        };
        assert!(repo.record_invocation(&dup).is_err());
    }

    #[test]
    fn test_d4_checkpoint_promotion_generation_fencing() {
        let repo = in_memory_repo();
        let exp = "exp_fencing";

        // Generation 1 promotes successfully
        let res1 = repo.promote_checkpoint(exp, 1, "ckpt_1", 100).unwrap();
        assert_eq!(
            res1,
            PromotionOutcome::Promoted {
                canonical_step: 100
            }
        );

        // Generation 2 promotes successfully
        let res2 = repo.promote_checkpoint(exp, 2, "ckpt_2", 200).unwrap();
        assert_eq!(
            res2,
            PromotionOutcome::Promoted {
                canonical_step: 200
            }
        );

        // D4: Stale writer with Generation 1 tries to promote -> rejected with StaleGeneration
        let stale = repo.promote_checkpoint(exp, 1, "ckpt_stale", 150).unwrap();
        assert_eq!(
            stale,
            PromotionOutcome::StaleGeneration {
                actual_generation: 2
            }
        );
    }

    #[test]
    fn test_crash_reconciliation_to_uncertain() {
        let repo = in_memory_repo();
        let mut attempt =
            ExecutionAttempt::new("exp_crash", "recipe_1", ComputeBackendKind::Local, None);
        attempt.exec_state = ExecState::Running;
        attempt.resource_state = ResourceState::ReleaseRequested;
        repo.save_attempt(&attempt).unwrap();

        // Reconcile on crash
        let count = repo.reconcile_attempts_on_startup().unwrap();
        assert_eq!(count, 1);

        let reconciled = repo.get_attempt(&attempt.id).unwrap().unwrap();
        assert_eq!(reconciled.exec_state, ExecState::Uncertain);
        assert_eq!(reconciled.resource_state, ResourceState::Unknown);
    }

    #[test]
    fn test_active_attempts_and_idempotent_attention_flags() {
        let repo = in_memory_repo();
        let mut active = ExecutionAttempt::new("exp_1", "rcp_1", ComputeBackendKind::Local, None);
        active.exec_state = ExecState::Running;
        active.source_digest = Some("sha256:abc".into());
        repo.save_attempt(&active).unwrap();

        let mut collected = ExecutionAttempt::new("exp_1", "rcp_1", ComputeBackendKind::Local, None);
        collected.exec_state = ExecState::Collected;
        repo.save_attempt(&collected).unwrap();

        let listed = repo.list_active_attempts().unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].id, active.id);
        assert_eq!(listed[0].source_digest.as_deref(), Some("sha256:abc"));

        let flag = AttentionFlag::new(
            &active.id,
            AttentionFlagKind::NonFinite,
            "nan_step_10",
            "NaN loss",
            "loss=nan at step 10",
            1000,
        );
        assert!(repo.save_attention_flag_idempotent(&flag).unwrap());
        assert!(!repo.save_attention_flag_idempotent(&flag).unwrap());
        let flags = repo.list_attention_flags(&active.id).unwrap();
        assert_eq!(flags.len(), 1);
        assert_eq!(flags[0].fingerprint, "nan_step_10");
    }
}
