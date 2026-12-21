use crate::connection::DbConnection;
use custos_contracts::DomainError;
use rusqlite::{params, OptionalExtension};

fn map_err(e: rusqlite::Error) -> DomainError {
    DomainError::Validation(e.to_string())
}

#[derive(Debug, Clone)]
pub struct ContinuityDeviceRecord {
    pub device_id: String,
    pub workspace_id: String,
    pub role: String,
    pub holds_wrk_backup: bool,
    pub pubkey_ed25519: Vec<u8>,
    pub pubkey_x25519: Vec<u8>,
    pub x25519_binding_sig: Vec<u8>,
    pub recipient_key_id: Vec<u8>,
    pub label: Option<String>,
    pub paired_at: i64,
    pub last_seen_at: Option<i64>,
    pub epoch_at_pair: u64,
    pub status: String,
    pub iroh_node_id: Option<String>,
    pub revoked_at: Option<i64>,
}

pub fn upsert_device(db: &DbConnection, rec: &ContinuityDeviceRecord) -> Result<(), DomainError> {
    let conn = db.lock()?;
    conn.execute(
        "INSERT INTO continuity_devices
            (device_id, workspace_id, role, holds_wrk_backup, pubkey_ed25519, pubkey_x25519, x25519_binding_sig, recipient_key_id, label, paired_at, last_seen_at, epoch_at_pair, status, iroh_node_id, revoked_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)
         ON CONFLICT(device_id) DO UPDATE SET
            label = COALESCE(excluded.label, continuity_devices.label),
            last_seen_at = COALESCE(excluded.last_seen_at, continuity_devices.last_seen_at),
            status = excluded.status,
            iroh_node_id = COALESCE(excluded.iroh_node_id, continuity_devices.iroh_node_id),
            revoked_at = excluded.revoked_at",
        params![
            rec.device_id,
            rec.workspace_id,
            rec.role,
            i64::from(rec.holds_wrk_backup),
            rec.pubkey_ed25519,
            rec.pubkey_x25519,
            rec.x25519_binding_sig,
            rec.recipient_key_id,
            rec.label,
            rec.paired_at,
            rec.last_seen_at,
            rec.epoch_at_pair as i64,
            rec.status,
            rec.iroh_node_id,
            rec.revoked_at,
        ],
    ).map_err(map_err)?;
    Ok(())
}

pub fn list_devices(
    db: &DbConnection,
    workspace_id: &str,
) -> Result<Vec<ContinuityDeviceRecord>, DomainError> {
    let conn = db.lock()?;
    let mut stmt = conn.prepare(
        "SELECT device_id, workspace_id, role, holds_wrk_backup, pubkey_ed25519, pubkey_x25519, x25519_binding_sig, recipient_key_id, label, paired_at, last_seen_at, epoch_at_pair, status, iroh_node_id, revoked_at
         FROM continuity_devices WHERE workspace_id = ?1 ORDER BY paired_at DESC",
    ).map_err(map_err)?;
    let iter = stmt
        .query_map(params![workspace_id], |r| {
            Ok(ContinuityDeviceRecord {
                device_id: r.get(0)?,
                workspace_id: r.get(1)?,
                role: r.get(2)?,
                holds_wrk_backup: r.get::<_, i64>(3)? != 0,
                pubkey_ed25519: r.get(4)?,
                pubkey_x25519: r.get(5)?,
                x25519_binding_sig: r.get(6)?,
                recipient_key_id: r.get(7)?,
                label: r.get(8)?,
                paired_at: r.get(9)?,
                last_seen_at: r.get(10)?,
                epoch_at_pair: r.get::<_, i64>(11)? as u64,
                status: r.get(12)?,
                iroh_node_id: r.get(13)?,
                revoked_at: r.get(14)?,
            })
        })
        .map_err(map_err)?;
    iter.collect::<Result<Vec<_>, _>>().map_err(map_err)
}

pub fn revoke_device(
    db: &DbConnection,
    workspace_id: &str,
    device_id: &str,
    now: i64,
) -> Result<bool, DomainError> {
    let conn = db.lock()?;
    let n = conn
        .execute(
            "UPDATE continuity_devices SET status = 'revoked', revoked_at = ?3
         WHERE workspace_id = ?1 AND device_id = ?2 AND status = 'active'",
            params![workspace_id, device_id, now],
        )
        .map_err(map_err)?;
    Ok(n > 0)
}

pub fn get_mailbox_cursor(db: &DbConnection, device_id: &str) -> Result<u64, DomainError> {
    let conn = db.lock()?;
    let seq = conn
        .query_row(
            "SELECT last_seen_seq FROM continuity_mailbox_cursors WHERE device_id = ?1",
            params![device_id],
            |r| r.get::<_, i64>(0),
        )
        .optional()
        .map_err(map_err)?;
    Ok(seq.unwrap_or(0) as u64)
}

pub fn set_mailbox_cursor(
    db: &DbConnection,
    device_id: &str,
    seq: u64,
    now: i64,
) -> Result<(), DomainError> {
    let conn = db.lock()?;
    conn.execute(
        "INSERT INTO continuity_mailbox_cursors (device_id, last_seen_seq, updated_at)
         VALUES (?1, ?2, ?3)
         ON CONFLICT(device_id) DO UPDATE SET last_seen_seq = excluded.last_seen_seq, updated_at = excluded.updated_at",
        params![device_id, seq as i64, now],
    ).map_err(map_err)?;
    Ok(())
}
