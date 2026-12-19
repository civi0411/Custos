pub mod bundles_grants;
pub mod devices_cursors;
pub mod keys_epochs;

pub use bundles_grants::*;
pub use devices_cursors::*;
pub use keys_epochs::*;

use crate::connection::DbConnection;
use custos_contracts::DomainError;

#[derive(Clone)]
pub struct ContinuityRepository {
    db: DbConnection,
}

impl ContinuityRepository {
    pub fn new(db: DbConnection) -> Self {
        Self { db }
    }

    pub fn upsert_workspace_key(&self, rec: &WorkspaceKeyRecord) -> Result<(), DomainError> {
        keys_epochs::upsert_workspace_key(&self.db, rec)
    }

    pub fn get_workspace_key(
        &self,
        workspace_id: &str,
    ) -> Result<Option<WorkspaceKeyRecord>, DomainError> {
        keys_epochs::get_workspace_key(&self.db, workspace_id)
    }

    pub fn put_epoch_key(&self, rec: &EpochKeyRecord) -> Result<(), DomainError> {
        keys_epochs::put_epoch_key(&self.db, rec)
    }

    pub fn get_epoch_key(
        &self,
        workspace_id: &str,
        epoch: u64,
    ) -> Result<Option<EpochKeyRecord>, DomainError> {
        keys_epochs::get_epoch_key(&self.db, workspace_id, epoch)
    }

    pub fn forget_epochs_below(
        &self,
        workspace_id: &str,
        min_epoch: u64,
        now: i64,
    ) -> Result<usize, DomainError> {
        keys_epochs::forget_epochs_below(&self.db, workspace_id, min_epoch, now)
    }

    pub fn upsert_device(&self, rec: &ContinuityDeviceRecord) -> Result<(), DomainError> {
        devices_cursors::upsert_device(&self.db, rec)
    }

    pub fn list_devices(
        &self,
        workspace_id: &str,
    ) -> Result<Vec<ContinuityDeviceRecord>, DomainError> {
        devices_cursors::list_devices(&self.db, workspace_id)
    }

    pub fn revoke_device(
        &self,
        workspace_id: &str,
        device_id: &str,
        now: i64,
    ) -> Result<bool, DomainError> {
        devices_cursors::revoke_device(&self.db, workspace_id, device_id, now)
    }

    pub fn get_mailbox_cursor(&self, device_id: &str) -> Result<u64, DomainError> {
        devices_cursors::get_mailbox_cursor(&self.db, device_id)
    }

    pub fn set_mailbox_cursor(
        &self,
        device_id: &str,
        seq: u64,
        now: i64,
    ) -> Result<(), DomainError> {
        devices_cursors::set_mailbox_cursor(&self.db, device_id, seq, now)
    }

    pub fn insert_bundle(&self, rec: &ContinuityBundleRecord) -> Result<(), DomainError> {
        bundles_grants::insert_bundle(&self.db, rec)
    }

    pub fn list_bundles(
        &self,
        workspace_id: &str,
    ) -> Result<Vec<ContinuityBundleRecord>, DomainError> {
        bundles_grants::list_bundles(&self.db, workspace_id)
    }

    pub fn insert_grant(&self, rec: &ContinuityGrantRecord) -> Result<(), DomainError> {
        bundles_grants::insert_grant(&self.db, rec)
    }

    pub fn log_relay_op(&self, rec: &ContinuityRelayOpRecord) -> Result<(), DomainError> {
        bundles_grants::log_relay_op(&self.db, rec)
    }

    pub fn rebuild_workspace_turns(
        &self,
        workspace_id: &str,
        turn_entries: &[(String, String, String)],
    ) -> Result<usize, DomainError> {
        let conn = self.db.lock()?;
        let map_sql = |e: rusqlite::Error| DomainError::Validation(e.to_string());
        conn.execute_batch("BEGIN IMMEDIATE;").map_err(map_sql)?;
        let res = (|| -> Result<usize, DomainError> {
            conn.execute(
                "DELETE FROM session_messages WHERE session_id IN (SELECT session_id FROM sessions WHERE attached_to = ?1)",
                rusqlite::params![workspace_id],
            ).map_err(map_sql)?;
            conn.execute(
                "DELETE FROM sessions WHERE attached_to = ?1",
                rusqlite::params![workspace_id],
            )
            .map_err(map_sql)?;
            let now = chrono::Utc::now().to_rfc3339();
            let mut restored = 0usize;
            for (sid, tid, summary) in turn_entries {
                conn.execute(
                    "INSERT OR IGNORE INTO sessions (session_id, mode, status, current_goal, promotion_score, attached_to, promoted_to, created_at, updated_at)
                     VALUES (?1, 'bare', 'active', ?2, 0.0, ?3, NULL, ?4, ?4)",
                    rusqlite::params![sid, format!("Restored {sid}"), workspace_id, now],
                ).map_err(map_sql)?;
                conn.execute(
                    "INSERT OR REPLACE INTO session_messages (message_id, session_id, role, content_ref, tokens, created_at)
                     VALUES (?1, ?2, 'assistant', ?3, 0, ?4)",
                    rusqlite::params![format!("{sid}:{tid}"), sid, summary, now],
                ).map_err(map_sql)?;
                restored += 1;
            }
            Ok(restored)
        })();
        match res {
            Ok(n) => {
                conn.execute_batch("COMMIT;").map_err(map_sql)?;
                Ok(n)
            }
            Err(e) => {
                let _ = conn.execute_batch("ROLLBACK;");
                Err(e)
            }
        }
    }
}
