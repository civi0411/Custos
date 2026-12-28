//! Durable Quant study-family trial ledger & atomic holdout-burn quota enforcement.

use custos_contracts::DomainError;
use rusqlite::{params, OptionalExtension};

use super::QuantRepository;

impl QuantRepository {
    pub fn ensure_study_family(
        &self,
        family_id: &str,
        max_holdout_burns: i64,
    ) -> Result<(), DomainError> {
        let fid = family_id.trim();
        if fid.is_empty() {
            return Err(DomainError::Validation(
                "family_id must not be empty".into(),
            ));
        }
        if max_holdout_burns < 0 {
            return Err(DomainError::Validation(
                "max_holdout_burns must be non-negative".into(),
            ));
        }
        let now = chrono::Utc::now().timestamp();
        let conn = self.lock_db()?;
        conn.execute(
            "INSERT OR IGNORE INTO quant_study_families (family_id, max_holdout_burns, burns_used, created_at)
             VALUES (?1, ?2, 0, ?3)",
            params![fid, max_holdout_burns, now],
        )
        .map_err(|e| DomainError::Validation(format!("Ensure study family failed: {e}")))?;
        Ok(())
    }

    pub fn record_family_trial(
        &self,
        trial_id: &str,
        family_id: &str,
        candidate_revision: &str,
        dataset_revision: &str,
        split_revision: &str,
        oos_sharpe: f64,
    ) -> Result<(), DomainError> {
        if !oos_sharpe.is_finite() {
            return Err(DomainError::Validation("oos_sharpe must be finite".into()));
        }
        let now = chrono::Utc::now().timestamp();
        let mut conn = self.lock_db()?;
        let tx = conn
            .transaction()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        tx.execute(
            "INSERT OR IGNORE INTO quant_study_families (family_id, max_holdout_burns, burns_used, created_at)
             VALUES (?1, 1, 0, ?2)",
            params![family_id.trim(), now],
        )
        .map_err(|e| DomainError::Validation(e.to_string()))?;
        tx.execute(
            "INSERT INTO quant_trial_ledger (
                trial_id, family_id, candidate_revision, dataset_revision, split_revision, oos_sharpe, created_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                trial_id.trim(),
                family_id.trim(),
                candidate_revision.trim(),
                dataset_revision.trim(),
                split_revision.trim(),
                oos_sharpe,
                now,
            ],
        )
        .map_err(|e| DomainError::Validation(format!("Record trial failed: {e}")))?;
        tx.commit()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(())
    }

    pub fn count_family_trials(&self, family_id: &str) -> Result<i64, DomainError> {
        let conn = self.lock_db()?;
        conn.query_row(
            "SELECT COUNT(*) FROM quant_trial_ledger WHERE family_id = ?1",
            params![family_id.trim()],
            |row| row.get(0),
        )
        .map_err(|e| DomainError::Validation(format!("Count family trials failed: {e}")))
    }

    /// Atomically consumes one holdout burn slot for `family_id`.
    /// Fails closed when the study family does not exist or its quota is exhausted.
    pub fn consume_holdout_burn(
        &self,
        burn_id: &str,
        family_id: &str,
        candidate_revision: &str,
        dataset_revision: &str,
        split_revision: &str,
        actor: &str,
    ) -> Result<(), DomainError> {
        let fid = family_id.trim();
        let now = chrono::Utc::now().timestamp();
        let mut conn = self.lock_db()?;
        let tx = conn
            .transaction()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let trials_count: i64 = tx
            .query_row(
                "SELECT COUNT(*) FROM quant_trial_ledger WHERE family_id = ?1",
                params![fid],
                |r| r.get(0),
            )
            .map_err(|e| DomainError::Validation(format!("Count family trials failed: {e}")))?;
        if trials_count < 1 {
            return Err(DomainError::Conflict(format!(
                "Cannot burn holdout for study family '{fid}' before recording at least one trial"
            )));
        }
        let updated = tx
            .execute(
                "UPDATE quant_study_families
                 SET burns_used = burns_used + 1
                 WHERE family_id = ?1 AND burns_used < max_holdout_burns",
                params![fid],
            )
            .map_err(|e| DomainError::Validation(format!("Update holdout quota failed: {e}")))?;
        if updated == 0 {
            let state: Option<(i64, i64)> = tx
                .query_row(
                    "SELECT burns_used, max_holdout_burns FROM quant_study_families WHERE family_id = ?1",
                    params![fid],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .optional()
                .map_err(|e| DomainError::Validation(e.to_string()))?;
            return match state {
                Some((used, max)) => Err(DomainError::Conflict(format!(
                    "Holdout burn quota exhausted for study family '{fid}' ({used}/{max})"
                ))),
                None => Err(DomainError::NotFound {
                    kind: "quant_study_family".into(),
                    id: fid.to_string(),
                }),
            };
        }
        let existing_burn: Option<String> = tx
            .query_row(
                "SELECT family_id FROM quant_holdout_burns
                 WHERE dataset_revision = ?1 AND split_revision = ?2 LIMIT 1",
                params![dataset_revision.trim(), split_revision.trim()],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| DomainError::Validation(format!("Check holdout reuse failed: {e}")))?;
        if let Some(prev_family) = existing_burn {
            return Err(DomainError::Conflict(format!(
                "Holdout dataset/split already burned under study family '{prev_family}'"
            )));
        }
        tx.execute(
            "INSERT INTO quant_holdout_burns (
                burn_id, family_id, candidate_revision, dataset_revision, split_revision, actor, burned_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                burn_id.trim(),
                fid,
                candidate_revision.trim(),
                dataset_revision.trim(),
                split_revision.trim(),
                actor.trim(),
                now,
            ],
        )
        .map_err(|e| DomainError::Validation(format!("Insert holdout burn failed: {e}")))?;
        tx.commit()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};

    #[test]
    fn study_family_records_trials_and_enforces_single_shot_holdout_burn() {
        let conn = rusqlite::Connection::open_in_memory().unwrap();
        let repo = QuantRepository::try_new(Arc::new(Mutex::new(conn))).unwrap();
        repo.ensure_study_family("fam-momentum", 1).unwrap();
        repo.record_family_trial("t1", "fam-momentum", "c1", "d1", "s1", 1.25)
            .unwrap();
        repo.record_family_trial("t2", "fam-momentum", "c2", "d1", "s1", 0.85)
            .unwrap();
        assert_eq!(repo.count_family_trials("fam-momentum").unwrap(), 2);

        repo.consume_holdout_burn("b1", "fam-momentum", "c1", "d1", "s1", "human")
            .unwrap();
        let second = repo
            .consume_holdout_burn("b2", "fam-momentum", "c2", "d1", "s1", "human")
            .unwrap_err();
        assert!(second.to_string().contains("quota exhausted"));

        // Zero-trial family must fail closed.
        repo.ensure_study_family("fam-empty", 1).unwrap();
        let no_trial = repo
            .consume_holdout_burn("b3", "fam-empty", "c3", "d2", "s2", "human")
            .unwrap_err();
        assert!(no_trial.to_string().contains("at least one trial"));

        // Renaming family_id must not bypass an already-burned (dataset, split) holdout.
        repo.record_family_trial("t3", "fam-renamed", "c4", "d1", "s1", 1.1)
            .unwrap();
        let bypassed = repo
            .consume_holdout_burn("b4", "fam-renamed", "c4", "d1", "s1", "human")
            .unwrap_err();
        assert!(bypassed.to_string().contains("already burned"));
    }
}
