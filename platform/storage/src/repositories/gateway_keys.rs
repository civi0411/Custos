//! Repository for scoped `sk-custos-...` gateway API keys, external import marks, and skill overrides.

use crate::connection::DbConnection;
use custos_contracts::DomainError;
use rusqlite::params;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GatewayApiKeyRecord {
    pub id: String,
    pub name: String,
    pub key_prefix: String,
    pub allowed_workbenches: Vec<String>,
    pub allowed_models: Vec<String>,
    pub owner_pid: Option<i64>,
    pub run_budget_tokens: Option<u64>,
    pub created_at: String,
    pub expires_at: Option<String>,
    pub revoked_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ExternalImportMark {
    pub source: String,
    pub external_session_id: String,
    pub custos_session_id: String,
    pub turns_imported: usize,
    pub revision: String,
    pub updated_at: String,
}

#[derive(Debug, Clone)]
pub struct CreateGatewayKeyParams<'a> {
    pub id: &'a str,
    pub name: &'a str,
    pub raw_key: &'a str,
    pub allowed_workbenches: &'a [String],
    pub allowed_models: &'a [String],
    pub owner_pid: Option<i64>,
    pub run_budget_tokens: Option<u64>,
    pub expires_at: Option<&'a str>,
}

#[derive(Clone)]
pub struct GatewayKeysRepository {
    db: DbConnection,
}

impl GatewayKeysRepository {
    pub fn new(db: DbConnection) -> Self {
        Self { db }
    }

    pub fn hash_key(raw_key: &str) -> String {
        custos_contracts::digest(raw_key.as_bytes())
    }

    pub fn create_key(
        &self,
        p: CreateGatewayKeyParams<'_>,
    ) -> Result<GatewayApiKeyRecord, DomainError> {
        let now = chrono::Utc::now().to_rfc3339();
        let prefix: String = p.raw_key.chars().take(16).collect();
        let key_hash = Self::hash_key(p.raw_key);
        let wb_json = serde_json::to_string(p.allowed_workbenches).unwrap_or_else(|_| "[]".into());
        let mod_json = serde_json::to_string(p.allowed_models).unwrap_or_else(|_| "[]".into());
        let conn = self.db.lock()?;
        conn.execute(
            "INSERT INTO gateway_api_keys (
                id, name, key_prefix, key_hash, allowed_workbenches_json,
                allowed_models_json, owner_pid, run_budget_tokens, created_at, expires_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                p.id,
                p.name,
                prefix,
                key_hash,
                wb_json,
                mod_json,
                p.owner_pid,
                p.run_budget_tokens.map(|v| v as i64),
                now,
                p.expires_at
            ],
        )
        .map_err(|e| DomainError::Validation(format!("create gateway key failed: {e}")))?;
        Ok(GatewayApiKeyRecord {
            id: p.id.to_string(),
            name: p.name.to_string(),
            key_prefix: prefix,
            allowed_workbenches: p.allowed_workbenches.to_vec(),
            allowed_models: p.allowed_models.to_vec(),
            owner_pid: p.owner_pid,
            run_budget_tokens: p.run_budget_tokens,
            created_at: now,
            expires_at: p.expires_at.map(str::to_string),
            revoked_at: None,
        })
    }

    pub fn verify_key(&self, raw_key: &str) -> Result<Option<GatewayApiKeyRecord>, DomainError> {
        let hash = Self::hash_key(raw_key);
        let conn = self.db.reader()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, name, key_prefix, allowed_workbenches_json, allowed_models_json,
                        owner_pid, run_budget_tokens, created_at, expires_at, revoked_at
                 FROM gateway_api_keys
                 WHERE key_hash = ?1 AND revoked_at IS NULL",
            )
            .map_err(|e| DomainError::Validation(format!("prepare verify_key failed: {e}")))?;
        let mut rows = stmt
            .query_map(params![hash], Self::map_key_row)
            .map_err(|e| DomainError::Validation(format!("query verify_key failed: {e}")))?;
        if let Some(row) = rows.next() {
            let rec = row
                .map_err(|e| DomainError::Validation(format!("decode gateway key failed: {e}")))?;
            if let Some(ref exp) = rec.expires_at {
                if let Ok(dt) = chrono::DateTime::parse_from_rfc3339(exp) {
                    if dt.with_timezone(&chrono::Utc) <= chrono::Utc::now() {
                        return Ok(None);
                    }
                }
            }
            return Ok(Some(rec));
        }
        Ok(None)
    }

    pub fn list_keys(&self) -> Result<Vec<GatewayApiKeyRecord>, DomainError> {
        let conn = self.db.reader()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, name, key_prefix, allowed_workbenches_json, allowed_models_json,
                        owner_pid, run_budget_tokens, created_at, expires_at, revoked_at
                 FROM gateway_api_keys
                 ORDER BY created_at DESC",
            )
            .map_err(|e| DomainError::Validation(format!("prepare list_keys failed: {e}")))?;
        let rows = stmt
            .query_map([], Self::map_key_row)
            .map_err(|e| DomainError::Validation(format!("query list_keys failed: {e}")))?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|e| DomainError::Validation(format!("collect list_keys failed: {e}")))
    }

    pub fn revoke_key(&self, id: &str) -> Result<bool, DomainError> {
        let now = chrono::Utc::now().to_rfc3339();
        let conn = self.db.lock()?;
        let changed = conn
            .execute(
                "UPDATE gateway_api_keys SET revoked_at = ?1 WHERE id = ?2 AND revoked_at IS NULL",
                params![now, id],
            )
            .map_err(|e| DomainError::Validation(format!("revoke_key failed: {e}")))?;
        Ok(changed > 0)
    }

    pub fn get_import_mark(
        &self,
        source: &str,
        external_session_id: &str,
    ) -> Result<Option<ExternalImportMark>, DomainError> {
        let conn = self.db.reader()?;
        let mut stmt = conn
            .prepare(
                "SELECT source, external_session_id, custos_session_id, turns_imported, revision, updated_at
                 FROM external_import_marks
                 WHERE source = ?1 AND external_session_id = ?2",
            )
            .map_err(|e| DomainError::Validation(format!("prepare get_import_mark failed: {e}")))?;
        let mut rows = stmt
            .query_map(params![source, external_session_id], |r| {
                Ok(ExternalImportMark {
                    source: r.get(0)?,
                    external_session_id: r.get(1)?,
                    custos_session_id: r.get(2)?,
                    turns_imported: r.get::<_, i64>(3)?.max(0) as usize,
                    revision: r.get(4)?,
                    updated_at: r.get(5)?,
                })
            })
            .map_err(|e| DomainError::Validation(format!("query get_import_mark failed: {e}")))?;
        match rows.next() {
            Some(row) => row
                .map(Some)
                .map_err(|e| DomainError::Validation(format!("decode import mark failed: {e}"))),
            None => Ok(None),
        }
    }

    pub fn upsert_import_mark(&self, mark: &ExternalImportMark) -> Result<(), DomainError> {
        let conn = self.db.lock()?;
        conn.execute(
            "INSERT INTO external_import_marks (
                source, external_session_id, custos_session_id, turns_imported, revision, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
            ON CONFLICT(source, external_session_id) DO UPDATE SET
                custos_session_id = excluded.custos_session_id,
                turns_imported = excluded.turns_imported,
                revision = excluded.revision,
                updated_at = excluded.updated_at",
            params![
                mark.source,
                mark.external_session_id,
                mark.custos_session_id,
                mark.turns_imported as i64,
                mark.revision,
                mark.updated_at,
            ],
        )
        .map_err(|e| DomainError::Validation(format!("upsert_import_mark failed: {e}")))?;
        Ok(())
    }

    pub fn set_skill_enabled(&self, skill_id: &str, enabled: bool) -> Result<(), DomainError> {
        let now = chrono::Utc::now().to_rfc3339();
        let conn = self.db.lock()?;
        conn.execute(
            "INSERT INTO skill_overrides (skill_id, enabled, updated_at)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(skill_id) DO UPDATE SET enabled = excluded.enabled, updated_at = excluded.updated_at",
            params![skill_id, if enabled { 1 } else { 0 }, now],
        )
        .map_err(|e| DomainError::Validation(format!("set_skill_enabled failed: {e}")))?;
        Ok(())
    }

    pub fn list_skill_overrides(
        &self,
    ) -> Result<std::collections::HashMap<String, bool>, DomainError> {
        let conn = self.db.reader()?;
        let mut stmt = conn
            .prepare("SELECT skill_id, enabled FROM skill_overrides")
            .map_err(|e| DomainError::Validation(format!("list_skill_overrides failed: {e}")))?;
        let rows = stmt
            .query_map([], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)? != 0))
            })
            .map_err(|e| DomainError::Validation(format!("query skill_overrides failed: {e}")))?;
        let mut map = std::collections::HashMap::new();
        for row in rows {
            let (id, enabled) = row.map_err(|e| {
                DomainError::Validation(format!("decode skill_override failed: {e}"))
            })?;
            map.insert(id, enabled);
        }
        Ok(map)
    }

    fn map_key_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<GatewayApiKeyRecord> {
        let wb_json: String = row.get(3)?;
        let mod_json: String = row.get(4)?;
        let budget_opt: Option<i64> = row.get(6)?;
        Ok(GatewayApiKeyRecord {
            id: row.get(0)?,
            name: row.get(1)?,
            key_prefix: row.get(2)?,
            allowed_workbenches: serde_json::from_str(&wb_json).unwrap_or_default(),
            allowed_models: serde_json::from_str(&mod_json).unwrap_or_default(),
            owner_pid: row.get(5)?,
            run_budget_tokens: budget_opt.and_then(|v| u64::try_from(v).ok()),
            created_at: row.get(7)?,
            expires_at: row.get(8)?,
            revoked_at: row.get(9)?,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gateway_key_lifecycle_verify_and_revoke() {
        let db = DbConnection::open_in_memory().unwrap();
        let repo = GatewayKeysRepository::new(db);
        let rec = repo
            .create_key(CreateGatewayKeyParams {
                id: "gk_1",
                name: "cli",
                raw_key: "sk-custos-1234567890abcdef",
                allowed_workbenches: &["coding".into()],
                allowed_models: &[],
                owner_pid: None,
                run_budget_tokens: Some(42_000),
                expires_at: None,
            })
            .unwrap();
        assert_eq!(rec.key_prefix, "sk-custos-123456");
        assert_eq!(rec.run_budget_tokens, Some(42_000));
        assert!(repo
            .verify_key("sk-custos-1234567890abcdef")
            .unwrap()
            .is_some());
        assert!(repo.revoke_key("gk_1").unwrap());
        assert!(repo
            .verify_key("sk-custos-1234567890abcdef")
            .unwrap()
            .is_none());
    }
}
