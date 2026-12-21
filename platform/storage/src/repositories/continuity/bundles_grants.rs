use crate::connection::DbConnection;
use custos_contracts::DomainError;
use rusqlite::params;

fn map_err(e: rusqlite::Error) -> DomainError {
    DomainError::Validation(e.to_string())
}

#[derive(Debug, Clone)]
pub struct ContinuityBundleRecord {
    pub bundle_hash: String,
    pub workspace_id: String,
    pub opaque_stream_id: String,
    pub session_id: Option<String>,
    pub workbench: String,
    pub schema_version: u32,
    pub size_bytes: u64,
    pub epoch: u64,
    pub parent_bundle_hash: Option<String>,
    pub source: String,
    pub local_file_path: Option<String>,
    pub status: String,
    pub created_at: i64,
    pub created_by_device: Option<String>,
}

#[derive(Debug, Clone)]
pub struct ContinuityGrantRecord {
    pub grant_id: String,
    pub bundle_hash: String,
    pub recipient_key_id: Vec<u8>,
    pub recipient_device: Option<String>,
    pub ephemeral_pk_x25519: Vec<u8>,
    pub wrap_nonce: Vec<u8>,
    pub wrapped_bundle_key: Vec<u8>,
    pub capability_mask: u16,
    pub epoch: u64,
    pub expires_at: i64,
    pub created_at: i64,
}

#[derive(Debug, Clone)]
pub struct ContinuityRelayOpRecord {
    pub workspace_id: String,
    pub op_kind: String,
    pub bundle_hash: Option<String>,
    pub grant_id: Option<String>,
    pub device_id: Option<String>,
    pub permit_id: Option<String>,
    pub timestamp: i64,
    pub success: bool,
    pub error_kind: Option<String>,
    pub detail: Option<String>,
}

pub fn insert_bundle(db: &DbConnection, rec: &ContinuityBundleRecord) -> Result<(), DomainError> {
    let conn = db.lock()?;
    conn.execute(
        "INSERT OR REPLACE INTO continuity_bundles
            (bundle_hash, workspace_id, opaque_stream_id, session_id, workbench, schema_version, size_bytes, epoch, parent_bundle_hash, source, local_file_path, status, created_at, created_by_device)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
        params![
            rec.bundle_hash,
            rec.workspace_id,
            rec.opaque_stream_id,
            rec.session_id,
            rec.workbench,
            i64::from(rec.schema_version),
            rec.size_bytes as i64,
            rec.epoch as i64,
            rec.parent_bundle_hash,
            rec.source,
            rec.local_file_path,
            rec.status,
            rec.created_at,
            rec.created_by_device,
        ],
    ).map_err(map_err)?;
    Ok(())
}

pub fn list_bundles(
    db: &DbConnection,
    workspace_id: &str,
) -> Result<Vec<ContinuityBundleRecord>, DomainError> {
    let conn = db.lock()?;
    let mut stmt = conn.prepare(
        "SELECT bundle_hash, workspace_id, opaque_stream_id, session_id, workbench, schema_version, size_bytes, epoch, parent_bundle_hash, source, local_file_path, status, created_at, created_by_device
         FROM continuity_bundles WHERE workspace_id = ?1 ORDER BY created_at DESC LIMIT 100",
    ).map_err(map_err)?;
    let iter = stmt
        .query_map(params![workspace_id], |r| {
            Ok(ContinuityBundleRecord {
                bundle_hash: r.get(0)?,
                workspace_id: r.get(1)?,
                opaque_stream_id: r.get(2)?,
                session_id: r.get(3)?,
                workbench: r.get(4)?,
                schema_version: r.get::<_, i64>(5)? as u32,
                size_bytes: r.get::<_, i64>(6)? as u64,
                epoch: r.get::<_, i64>(7)? as u64,
                parent_bundle_hash: r.get(8)?,
                source: r.get(9)?,
                local_file_path: r.get(10)?,
                status: r.get(11)?,
                created_at: r.get(12)?,
                created_by_device: r.get(13)?,
            })
        })
        .map_err(map_err)?;
    iter.collect::<Result<Vec<_>, _>>().map_err(map_err)
}

pub fn insert_grant(db: &DbConnection, rec: &ContinuityGrantRecord) -> Result<(), DomainError> {
    let conn = db.lock()?;
    conn.execute(
        "INSERT OR REPLACE INTO continuity_grants
            (grant_id, bundle_hash, recipient_key_id, recipient_device, ephemeral_pk_x25519, wrap_nonce, wrapped_bundle_key, capability_mask, epoch, expires_at, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
        params![
            rec.grant_id,
            rec.bundle_hash,
            rec.recipient_key_id,
            rec.recipient_device,
            rec.ephemeral_pk_x25519,
            rec.wrap_nonce,
            rec.wrapped_bundle_key,
            i64::from(rec.capability_mask),
            rec.epoch as i64,
            rec.expires_at,
            rec.created_at,
        ],
    ).map_err(map_err)?;
    Ok(())
}

pub fn log_relay_op(db: &DbConnection, rec: &ContinuityRelayOpRecord) -> Result<(), DomainError> {
    let conn = db.lock()?;
    conn.execute(
        "INSERT INTO continuity_relay_ops
            (workspace_id, op_kind, bundle_hash, grant_id, device_id, permit_id, timestamp, success, error_kind, detail)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![
            rec.workspace_id,
            rec.op_kind,
            rec.bundle_hash,
            rec.grant_id,
            rec.device_id,
            rec.permit_id,
            rec.timestamp,
            i64::from(rec.success),
            rec.error_kind,
            rec.detail,
        ],
    ).map_err(map_err)?;
    Ok(())
}
