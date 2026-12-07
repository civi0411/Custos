//! SQLite repository for Mobile QR Pairing host state & paired devices.

use crate::connection::DbConnection;
use custos_contracts::{digest, DomainError};
use rusqlite::{params, OptionalExtension};
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct PairedDeviceRow {
    pub device_id: String,
    pub device_name: String,
    pub public_key_hex: String,
    pub push_token: Option<String>,
    pub paired_at: u64,
    pub authority_epoch: u64,
    pub revoked: bool,
}

#[derive(Debug, Clone)]
pub struct HostPairingState {
    pub host_id: String,
    pub host_pk_hex: String,
    pub authority_epoch: u64,
}

#[derive(Debug, Clone)]
pub struct NewPairedDevice<'a> {
    pub device_id: &'a str,
    pub device_name: &'a str,
    pub public_key_hex: &'a str,
    pub raw_token: &'a str,
    pub push_token: Option<&'a str>,
    pub paired_at: u64,
    pub authority_epoch: u64,
}

#[derive(Clone)]
pub struct MobilePairingRepository {
    db: DbConnection,
}

impl MobilePairingRepository {
    pub fn new(db: DbConnection) -> Self {
        Self { db }
    }

    pub fn ensure_host_state(
        &self,
        default_host_id: &str,
        default_pk_hex: &str,
    ) -> Result<HostPairingState, DomainError> {
        let conn = self.db.lock()?;
        conn.execute(
            "INSERT OR IGNORE INTO mobile_pairing_state (id, host_id, host_pk_hex, authority_epoch)
             VALUES (1, ?1, ?2, 1)",
            params![default_host_id, default_pk_hex],
        )
        .map_err(|e| DomainError::Validation(e.to_string()))?;

        conn.query_row(
            "SELECT host_id, host_pk_hex, authority_epoch FROM mobile_pairing_state WHERE id = 1",
            [],
            |row| {
                Ok(HostPairingState {
                    host_id: row.get(0)?,
                    host_pk_hex: row.get(1)?,
                    authority_epoch: row.get::<_, i64>(2)?.max(1) as u64,
                })
            },
        )
        .map_err(|e| DomainError::Validation(e.to_string()))
    }

    pub fn insert_device(&self, device: &NewPairedDevice<'_>) -> Result<(), DomainError> {
        let token_hash = digest(device.raw_token.as_bytes());
        let conn = self.db.lock()?;
        conn.execute(
            "INSERT INTO mobile_paired_devices
             (device_id, device_name, public_key_hex, device_token_hash, push_token, paired_at, authority_epoch, revoked)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0)",
            params![
                device.device_id,
                device.device_name,
                device.public_key_hex,
                token_hash,
                device.push_token,
                device.paired_at as i64,
                device.authority_epoch as i64,
            ],
        )
        .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(())
    }

    pub fn list_devices(&self) -> Result<Vec<PairedDeviceRow>, DomainError> {
        let conn = self.db.reader()?;
        let mut stmt = conn
            .prepare(
                "SELECT device_id, device_name, public_key_hex, push_token, paired_at, authority_epoch, revoked
                 FROM mobile_paired_devices ORDER BY paired_at DESC",
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let rows = stmt
            .query_map([], |row| {
                Ok(PairedDeviceRow {
                    device_id: row.get(0)?,
                    device_name: row.get(1)?,
                    public_key_hex: row.get(2)?,
                    push_token: row.get(3)?,
                    paired_at: row.get::<_, i64>(4)?.max(0) as u64,
                    authority_epoch: row.get::<_, i64>(5)?.max(1) as u64,
                    revoked: row.get::<_, i64>(6)? != 0,
                })
            })
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|e| DomainError::Validation(e.to_string()))
    }

    pub fn revoke_device(&self, device_id: &str) -> Result<u64, DomainError> {
        let conn = self.db.lock()?;
        let updated = conn
            .execute(
                "UPDATE mobile_paired_devices SET revoked = 1 WHERE device_id = ?1",
                params![device_id],
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        if updated == 0 {
            return Err(DomainError::NotFound {
                kind: "mobile_device".into(),
                id: device_id.into(),
            });
        }
        conn.execute(
            "UPDATE mobile_pairing_state SET authority_epoch = authority_epoch + 1 WHERE id = 1",
            [],
        )
        .map_err(|e| DomainError::Validation(e.to_string()))?;
        let epoch: i64 = conn
            .query_row(
                "SELECT authority_epoch FROM mobile_pairing_state WHERE id = 1",
                [],
                |row| row.get(0),
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(epoch.max(1) as u64)
    }

    /// Validates a per-device Bearer token against non-revoked rows (per-device revocation
    /// isolates revoked devices without locking out other paired devices or post-restart pairings).
    pub fn validate_device_token(&self, raw_token: &str) -> Result<bool, DomainError> {
        let token_hash = digest(raw_token.as_bytes());
        let conn = self.db.reader()?;
        let found: Option<i64> = conn
            .query_row(
                "SELECT d.authority_epoch
                 FROM mobile_paired_devices d
                 WHERE d.device_token_hash = ?1 AND d.revoked = 0
                 LIMIT 1",
                params![token_hash],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(found.is_some())
    }
}

#[cfg(test)]
mod tests {
    use super::NewPairedDevice;
    use crate::SqliteTaskStore;

    #[test]
    fn sqlite_mobile_pairing_persists_validates_and_revokes() {
        let store = SqliteTaskStore::new_in_memory().unwrap();
        let repo = store.mobile_pairing();
        let host = repo.ensure_host_state("host-1", "pk-hex-1").unwrap();
        assert_eq!(host.authority_epoch, 1);

        repo.insert_device(&NewPairedDevice {
            device_id: "mob-1",
            device_name: "iPhone",
            public_key_hex: "mob-pk",
            raw_token: "tok-secret",
            push_token: None,
            paired_at: 100,
            authority_epoch: 1,
        })
        .unwrap();
        assert!(repo.validate_device_token("tok-secret").unwrap());
        assert!(!repo.validate_device_token("wrong-tok").unwrap());

        let next_epoch = repo.revoke_device("mob-1").unwrap();
        assert_eq!(next_epoch, 2);
        assert!(!repo.validate_device_token("tok-secret").unwrap());
        assert_eq!(repo.list_devices().unwrap().len(), 1);
    }
}
