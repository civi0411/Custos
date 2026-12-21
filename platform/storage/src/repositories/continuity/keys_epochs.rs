use crate::connection::DbConnection;
use custos_contracts::DomainError;
use rusqlite::{params, OptionalExtension};

fn map_err(e: rusqlite::Error) -> DomainError {
    DomainError::Validation(e.to_string())
}

#[derive(Debug, Clone)]
pub struct WorkspaceKeyRecord {
    pub workspace_id: String,
    pub opaque_stream_id: String,
    pub key_handle: Vec<u8>,
    pub kdf_backend: String,
    pub policy_mode: String,
    pub relay_url: Option<String>,
    pub current_epoch: u64,
    pub recovery_verified_at: Option<i64>,
    pub created_at: i64,
    pub rotated_at: Option<i64>,
}

#[derive(Debug, Clone)]
pub struct EpochKeyRecord {
    pub workspace_id: String,
    pub epoch: u64,
    pub wrapped_epoch_key: Vec<u8>,
    pub wrap_nonce: Vec<u8>,
    pub created_at: i64,
    pub forgotten_at: Option<i64>,
}

pub fn upsert_workspace_key(
    db: &DbConnection,
    rec: &WorkspaceKeyRecord,
) -> Result<(), DomainError> {
    let conn = db.lock()?;
    conn.execute(
        "INSERT INTO continuity_workspace_keys
            (workspace_id, opaque_stream_id, key_handle, kdf_backend, policy_mode, relay_url, current_epoch, recovery_verified_at, created_at, rotated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
         ON CONFLICT(workspace_id) DO UPDATE SET
            key_handle = excluded.key_handle,
            kdf_backend = excluded.kdf_backend,
            policy_mode = excluded.policy_mode,
            relay_url = excluded.relay_url,
            current_epoch = excluded.current_epoch,
            recovery_verified_at = COALESCE(excluded.recovery_verified_at, continuity_workspace_keys.recovery_verified_at),
            rotated_at = excluded.rotated_at",
        params![
            rec.workspace_id,
            rec.opaque_stream_id,
            rec.key_handle,
            rec.kdf_backend,
            rec.policy_mode,
            rec.relay_url,
            rec.current_epoch as i64,
            rec.recovery_verified_at,
            rec.created_at,
            rec.rotated_at,
        ],
    ).map_err(map_err)?;
    Ok(())
}

pub fn get_workspace_key(
    db: &DbConnection,
    workspace_id: &str,
) -> Result<Option<WorkspaceKeyRecord>, DomainError> {
    let conn = db.lock()?;
    conn.query_row(
        "SELECT workspace_id, opaque_stream_id, key_handle, kdf_backend, policy_mode, relay_url, current_epoch, recovery_verified_at, created_at, rotated_at
         FROM continuity_workspace_keys WHERE workspace_id = ?1",
        params![workspace_id],
        |r| {
            Ok(WorkspaceKeyRecord {
                workspace_id: r.get(0)?,
                opaque_stream_id: r.get(1)?,
                key_handle: r.get(2)?,
                kdf_backend: r.get(3)?,
                policy_mode: r.get(4)?,
                relay_url: r.get(5)?,
                current_epoch: r.get::<_, i64>(6)? as u64,
                recovery_verified_at: r.get(7)?,
                created_at: r.get(8)?,
                rotated_at: r.get(9)?,
            })
        },
    ).optional().map_err(map_err)
}

pub fn put_epoch_key(db: &DbConnection, rec: &EpochKeyRecord) -> Result<(), DomainError> {
    let conn = db.lock()?;
    conn.execute(
        "INSERT OR REPLACE INTO continuity_epochs
            (workspace_id, epoch, wrapped_epoch_key, wrap_nonce, created_at, forgotten_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![
            rec.workspace_id,
            rec.epoch as i64,
            rec.wrapped_epoch_key,
            rec.wrap_nonce,
            rec.created_at,
            rec.forgotten_at,
        ],
    )
    .map_err(map_err)?;
    Ok(())
}

pub fn get_epoch_key(
    db: &DbConnection,
    workspace_id: &str,
    epoch: u64,
) -> Result<Option<EpochKeyRecord>, DomainError> {
    let conn = db.lock()?;
    conn.query_row(
        "SELECT workspace_id, epoch, wrapped_epoch_key, wrap_nonce, created_at, forgotten_at
         FROM continuity_epochs WHERE workspace_id = ?1 AND epoch = ?2",
        params![workspace_id, epoch as i64],
        |r| {
            Ok(EpochKeyRecord {
                workspace_id: r.get(0)?,
                epoch: r.get::<_, i64>(1)? as u64,
                wrapped_epoch_key: r.get(2)?,
                wrap_nonce: r.get(3)?,
                created_at: r.get(4)?,
                forgotten_at: r.get(5)?,
            })
        },
    )
    .optional()
    .map_err(map_err)
}

pub fn forget_epochs_below(
    db: &DbConnection,
    workspace_id: &str,
    min_epoch: u64,
    now: i64,
) -> Result<usize, DomainError> {
    let conn = db.lock()?;
    conn.execute(
        "UPDATE continuity_epochs SET wrapped_epoch_key = zeroblob(0), forgotten_at = ?3
         WHERE workspace_id = ?1 AND epoch < ?2 AND forgotten_at IS NULL",
        params![workspace_id, min_epoch as i64, now],
    )
    .map_err(map_err)
}
