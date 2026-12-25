//! Durable Quant emergency kill-switch persistence (`0047_quant_risk_state.sql`).

use custos_contracts::DomainError;
use rusqlite::params;

use super::QuantRepository;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct KillSwitchRecord {
    pub active: bool,
    pub reason: Option<String>,
    pub triggered_by: Option<String>,
    pub triggered_at: Option<i64>,
}

impl QuantRepository {
    pub fn get_kill_switch_record(&self) -> Result<KillSwitchRecord, DomainError> {
        let conn = self.lock_db()?;
        conn.query_row(
            "SELECT kill_switch_active, reason, triggered_by, triggered_at
             FROM quant_risk_state WHERE id = 1",
            [],
            |row| {
                let active_int: i64 = row.get(0)?;
                Ok(KillSwitchRecord {
                    active: active_int != 0,
                    reason: row.get(1)?,
                    triggered_by: row.get(2)?,
                    triggered_at: row.get(3)?,
                })
            },
        )
        .map_err(|e| DomainError::Validation(format!("Failed to read quant_risk_state: {e}")))
    }

    pub fn set_kill_switch_record(
        &self,
        active: bool,
        reason: &str,
        triggered_by: &str,
    ) -> Result<(), DomainError> {
        let now = chrono::Utc::now().timestamp();
        let conn = self.lock_db()?;
        conn.execute(
            "INSERT INTO quant_risk_state (id, kill_switch_active, reason, triggered_by, triggered_at, updated_at)
             VALUES (1, ?1, ?2, ?3, ?4, ?4)
             ON CONFLICT(id) DO UPDATE SET
               kill_switch_active = excluded.kill_switch_active,
               reason = excluded.reason,
               triggered_by = excluded.triggered_by,
               triggered_at = excluded.triggered_at,
               updated_at = excluded.updated_at",
            params![if active { 1i64 } else { 0i64 }, reason, triggered_by, now],
        )
        .map_err(|e| DomainError::Validation(format!("Failed to persist quant_risk_state: {e}")))?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};

    #[test]
    fn kill_switch_persists_across_repository_reopen() {
        let db_path = std::env::temp_dir().join(format!(
            "custos_quant_risk_state_test_{}.sqlite",
            chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0)
        ));
        let _ = std::fs::remove_file(&db_path);

        {
            let conn = rusqlite::Connection::open(&db_path).unwrap();
            let repo = QuantRepository::try_new(Arc::new(Mutex::new(conn))).unwrap();
            assert!(!repo.get_kill_switch_record().unwrap().active);
            repo.set_kill_switch_record(true, "drawdown breach", "owner")
                .unwrap();
            assert!(repo.get_kill_switch_record().unwrap().active);
        }

        // Reopen fresh handle simulating daemon restart
        let conn2 = rusqlite::Connection::open(&db_path).unwrap();
        let repo2 = QuantRepository::try_new(Arc::new(Mutex::new(conn2))).unwrap();
        let rec = repo2.get_kill_switch_record().unwrap();
        assert!(rec.active);
        assert_eq!(rec.reason.as_deref(), Some("drawdown breach"));
        assert_eq!(rec.triggered_by.as_deref(), Some("owner"));
        let _ = std::fs::remove_file(&db_path);
    }
}
