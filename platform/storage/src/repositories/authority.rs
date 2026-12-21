use crate::connection::DbConnection;
use chrono::{DateTime, Utc};
use custos_contracts::authority::{Grant, GrantPersistencePort};
use custos_contracts::DomainError;
use rusqlite::params;

#[derive(Clone)]
pub struct AuthorityRepository {
    db: DbConnection,
}

impl AuthorityRepository {
    pub fn new(db: DbConnection) -> Self {
        Self { db }
    }

    pub fn record_permit_issued(
        &self,
        permit: &custos_contracts::Permit,
    ) -> Result<(), DomainError> {
        self.record_permit_issued_with_digest(permit, "")
    }

    pub fn record_permit_issued_with_digest(
        &self,
        permit: &custos_contracts::Permit,
        arguments_digest: &str,
    ) -> Result<(), DomainError> {
        let grant_id = permit.grant_id.as_ref().ok_or_else(|| {
            DomainError::Validation(format!(
                "Cannot persist permit {} without a grant binding",
                permit.id
            ))
        })?;
        let conn = self.db.lock()?;
        conn.execute(
            "INSERT OR REPLACE INTO permits (id, grant_id, action_type, resource, allowed_operations, single_use, used, expires_at, created_at, arguments_digest)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                permit.id,
                grant_id,
                permit.capability,
                permit.task_id,
                "[]",
                permit.max_uses <= 1,
                permit.used_at.is_some(),
                permit.expires_at.to_rfc3339(),
                permit.issued_at.to_rfc3339(),
                arguments_digest.trim(),
            ],
        )
        .map_err(|e| DomainError::Validation(format!("Failed to persist permit {}: {e}", permit.id)))?;
        Ok(())
    }

    pub fn record_permit_consumed(&self, permit_id: &str) -> Result<(), DomainError> {
        let conn = self.db.lock()?;
        let changed = conn
            .execute(
                "UPDATE permits SET used = 1 WHERE id = ?1 AND used = 0",
                params![permit_id],
            )
            .map_err(|e| {
                DomainError::Validation(format!(
                    "Failed to persist permit consumption {permit_id}: {e}"
                ))
            })?;
        if changed != 1 {
            return Err(DomainError::NotFound {
                kind: "Permit".into(),
                id: permit_id.into(),
            });
        }
        Ok(())
    }

    /// Mints a short-lived, single-use persisted permit for an approved Outbox MCP dispatch.
    pub fn mint_outbox_mcp_permit(
        &self,
        entry_id: &str,
        task_id: &str,
        permit_id: &str,
        resource: &str,
        arguments_digest: &str,
    ) -> Result<String, DomainError> {
        let digest = arguments_digest.trim();
        if digest.is_empty() {
            return Err(DomainError::Validation(
                "Outbox permit requires a non-empty arguments_digest".into(),
            ));
        }
        let grant_id = format!("grant_outbox_{entry_id}");
        let now = Utc::now();
        let expires_at = now + chrono::Duration::seconds(120);
        let mut conn = self.db.lock()?;
        let tx = conn
            .transaction()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let permit_id = permit_id.trim();
        let prior_permit_exists: bool = tx
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM permits WHERE id = ?1)",
                [permit_id],
                |row| row.get(0),
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let pid = if permit_id.is_empty() || prior_permit_exists {
            custos_contracts::new_id("perm")
        } else {
            permit_id.to_string()
        };
        tx.execute(
            "INSERT INTO grants (id, task_id, capability, resource_pattern, max_risk, expires_at, created_at, grantee, constraints_json)
             VALUES (?1, ?2, 'mcp.call', ?3, 'high', ?4, ?5, 'outbox:dispatch', '{}')",
            params![grant_id, task_id, resource, expires_at.to_rfc3339(), now.to_rfc3339()],
        )
        .map_err(|e| DomainError::Validation(e.to_string()))?;
        tx.execute(
            "INSERT INTO permits (id, grant_id, action_type, resource, allowed_operations, single_use, used, expires_at, created_at, arguments_digest)
             VALUES (?1, ?2, 'mcp.call', ?3, '[]', 1, 0, ?4, ?5, ?6)",
            params![
                pid,
                grant_id,
                resource,
                expires_at.to_rfc3339(),
                now.to_rfc3339(),
                digest,
            ],
        )
        .map_err(|e| DomainError::Validation(e.to_string()))?;
        tx.commit()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(pid)
    }

    pub fn consume_mcp_permit(&self, permit_id: &str, arguments_digest: &str) -> bool {
        let incoming_digest = arguments_digest.trim();
        if incoming_digest.is_empty() {
            return false;
        }
        let Ok(conn) = self.db.lock() else {
            return false;
        };
        let row: Option<(bool, String, String)> = conn
            .query_row(
                "SELECT p.single_use, p.expires_at, p.arguments_digest
                 FROM permits p JOIN grants g ON g.id = p.grant_id
                 WHERE p.id = ?1 AND p.used = 0
                   AND (g.expires_at IS NULL OR julianday(g.expires_at) > julianday('now'))",
                params![permit_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .ok();
        let Some((single_use, expires_raw, stored_digest)) = row else {
            return false;
        };
        let Ok(expires_at) = DateTime::parse_from_rfc3339(expires_raw.trim()) else {
            return false;
        };
        if expires_at.with_timezone(&Utc) <= Utc::now() {
            return false;
        }
        let stored_digest = stored_digest.trim();
        if stored_digest.is_empty() || stored_digest != incoming_digest {
            return false;
        }
        if single_use {
            conn.execute(
                "UPDATE permits SET used = 1 WHERE id = ?1 AND used = 0
                   AND julianday(expires_at) > julianday('now')
                   AND EXISTS (SELECT 1 FROM grants g WHERE g.id = permits.grant_id
                     AND (g.expires_at IS NULL OR julianday(g.expires_at) > julianday('now')))",
                params![permit_id],
            )
            .map(|n| n > 0)
            .unwrap_or(false)
        } else {
            true
        }
    }

    fn row_to_grant(row: &rusqlite::Row<'_>) -> Result<Grant, rusqlite::Error> {
        let id: String = row.get(0)?;
        let task_id: String = row.get(1)?;
        let capability: String = row.get(2)?;
        let expires_raw: Option<String> = row.get(3)?;
        let created_raw: String = row.get(4)?;
        let grantee: String = row.get(5)?;
        let constraints_raw: String = row.get(6)?;

        let granted_at = DateTime::parse_from_rfc3339(&created_raw)
            .map(|dt| dt.with_timezone(&Utc))
            .unwrap_or_else(|_| Utc::now());
        let expires_at = expires_raw
            .as_deref()
            .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
            .map(|dt| dt.with_timezone(&Utc));
        let constraints =
            serde_json::from_str(&constraints_raw).unwrap_or_else(|_| serde_json::json!({}));

        Ok(Grant {
            id,
            task_id,
            grantee,
            capability,
            constraints,
            granted_at,
            expires_at,
        })
    }
}

impl GrantPersistencePort for AuthorityRepository {
    fn save_grant(&self, grant: &Grant) -> Result<(), DomainError> {
        let conn = self.db.lock()?;
        let resource_pattern = grant
            .constraints
            .get("target")
            .and_then(|v| v.as_str())
            .unwrap_or("*");
        let max_risk = grant
            .constraints
            .get("max_risk")
            .and_then(|v| v.as_str())
            .unwrap_or("medium");
        let constraints_json = serde_json::to_string(&grant.constraints)
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let expires_at = grant.expires_at.map(|dt| dt.to_rfc3339());
        let created_at = grant.granted_at.to_rfc3339();

        conn.execute(
            "INSERT INTO grants (
                id, task_id, capability, resource_pattern, max_risk, expires_at, created_at, grantee, constraints_json
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
            ON CONFLICT(id) DO UPDATE SET
                capability = excluded.capability,
                resource_pattern = excluded.resource_pattern,
                max_risk = excluded.max_risk,
                expires_at = excluded.expires_at,
                grantee = excluded.grantee,
                constraints_json = excluded.constraints_json",
            params![
                grant.id,
                grant.task_id,
                grant.capability,
                resource_pattern,
                max_risk,
                expires_at,
                created_at,
                grant.grantee,
                constraints_json,
            ],
        )
        .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(())
    }

    fn list_grants(&self, task_id: Option<&str>) -> Result<Vec<Grant>, DomainError> {
        let conn = self.db.lock()?;
        let mut grants = Vec::new();
        if let Some(tid) = task_id {
            let mut stmt = conn
                .prepare(
                    "SELECT id, task_id, capability, expires_at, created_at, grantee, constraints_json
                     FROM grants WHERE task_id = ?1 ORDER BY created_at DESC",
                )
                .map_err(|e| DomainError::Validation(e.to_string()))?;
            let rows = stmt
                .query_map(params![tid], Self::row_to_grant)
                .map_err(|e| DomainError::Validation(e.to_string()))?;
            for row in rows {
                grants.push(row.map_err(|e| DomainError::Validation(e.to_string()))?);
            }
        } else {
            let mut stmt = conn
                .prepare(
                    "SELECT id, task_id, capability, expires_at, created_at, grantee, constraints_json
                     FROM grants ORDER BY created_at DESC",
                )
                .map_err(|e| DomainError::Validation(e.to_string()))?;
            let rows = stmt
                .query_map([], Self::row_to_grant)
                .map_err(|e| DomainError::Validation(e.to_string()))?;
            for row in rows {
                grants.push(row.map_err(|e| DomainError::Validation(e.to_string()))?);
            }
        }
        Ok(grants)
    }

    fn revoke_grant(&self, id: &str) -> Result<bool, DomainError> {
        let conn = self.db.lock()?;
        let changed = conn
            .execute("DELETE FROM grants WHERE id = ?1", params![id])
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(changed > 0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::SqliteTaskStore;

    #[test]
    fn grant_persistence_round_trips_and_revokes() {
        let store = SqliteTaskStore::new_in_memory().unwrap();
        let conn = store.db.lock().unwrap();
        conn.execute(
            "INSERT INTO tasks (id, title, status, created_at, updated_at) VALUES (?1, ?2, 'pending', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')",
            params!["task-g1", "Test Grant Task"],
        )
        .unwrap();
        drop(conn);

        let grant = Grant::new(
            "task-g1".into(),
            "persona:pr-guardian".into(),
            "outbox.dispatch".into(),
            serde_json::json!({ "target": "mcp://slack/post", "max_risk": "medium", "status": "granted" }),
            None,
        );
        store.authority().save_grant(&grant).unwrap();
        let loaded = store.authority().list_grants(Some("task-g1")).unwrap();
        assert_eq!(loaded.len(), 1);
        assert_eq!(loaded[0].id, grant.id);
        assert_eq!(loaded[0].grantee, "persona:pr-guardian");
        assert!(store.authority().revoke_grant(&grant.id).unwrap());
        assert!(store
            .authority()
            .list_grants(Some("task-g1"))
            .unwrap()
            .is_empty());
    }

    #[test]
    fn consume_mcp_permit_enforces_single_use_and_digest() {
        let store = SqliteTaskStore::new_in_memory().unwrap();
        let conn = store.db.lock().unwrap();
        conn.execute(
            "INSERT INTO tasks (id, title, status, created_at, updated_at) VALUES (?1, ?2, 'pending', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')",
            params!["task-p1", "Test Permit Task"],
        )
        .unwrap();
        drop(conn);

        let grant = Grant::new(
            "task-p1".into(),
            "agent:worker".into(),
            "mcp.call".into(),
            serde_json::json!({ "target": "mcp://fs/write" }),
            None,
        );
        store.authority().save_grant(&grant).unwrap();

        let conn = store.db.lock().unwrap();
        conn.execute(
            "INSERT INTO permits (id, grant_id, action_type, resource, allowed_operations, single_use, used, expires_at, created_at, arguments_digest)
             VALUES ('perm-1', ?1, 'mcp.call', 'mcp://fs/write', '[]', 1, 0, '2099-01-01T00:00:00Z', '2026-01-01T00:00:00Z', 'sha256:p1')",
            params![grant.id],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO permits (id, grant_id, action_type, resource, allowed_operations, single_use, used, expires_at, created_at, arguments_digest)
             VALUES ('perm-expired', ?1, 'mcp.call', 'mcp://fs/write', '[]', 1, 0, '2020-01-01T00:00:00Z', '2020-01-01T00:00:00Z', 'sha256:exp')",
            params![grant.id],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO permits (id, grant_id, action_type, resource, allowed_operations, single_use, used, expires_at, created_at, arguments_digest)
             VALUES ('perm-ro', ?1, 'mcp.call', 'mcp://fs/read', '[]', 0, 0, '2099-01-01T00:00:00Z', '2026-01-01T00:00:00Z', 'sha256:ro')",
            params![grant.id],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO permits (id, grant_id, action_type, resource, allowed_operations, single_use, used, expires_at, created_at, arguments_digest)
             VALUES ('perm-empty-digest', ?1, 'mcp.call', 'mcp://fs/write', '[]', 1, 0, '2099-01-01T00:00:00Z', '2026-01-01T00:00:00Z', '')",
            params![grant.id],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO outbox_entries (id, task_id, action_id, permit_id, argument_digest, status, created_at)
             VALUES ('ob-1', 'task-p1', 'mcp.call', 'perm-ob', 'sha256:abc', 'dispatching', '2026-01-01T00:00:00Z')",
            [],
        )
        .unwrap();
        drop(conn);

        // Fail-closed on empty incoming or stored digest, mismatched digest, and expired TTL.
        assert!(!store.authority().consume_mcp_permit("perm-1", ""));
        assert!(!store
            .authority()
            .consume_mcp_permit("perm-1", "sha256:wrong"));
        assert!(!store
            .authority()
            .consume_mcp_permit("perm-empty-digest", "sha256:any"));
        assert!(!store
            .authority()
            .consume_mcp_permit("perm-expired", "sha256:exp"));

        // Single-use permit succeeds once with exact digest, then fails on replay.
        assert!(store.authority().consume_mcp_permit("perm-1", "sha256:p1"));
        assert!(!store.authority().consume_mcp_permit("perm-1", "sha256:p1"));

        // Session/multi-use permit succeeds repeatedly until expired.
        assert!(store.authority().consume_mcp_permit("perm-ro", "sha256:ro"));
        assert!(store.authority().consume_mcp_permit("perm-ro", "sha256:ro"));

        store
            .db
            .lock()
            .unwrap()
            .execute(
                "UPDATE grants SET expires_at = '2020-01-01T00:00:00Z' WHERE id = ?1",
                params![grant.id],
            )
            .unwrap();
        assert!(!store.authority().consume_mcp_permit("perm-ro", "sha256:ro"));

        // Outbox dispatch mints a real single-use permit row; replay must fail.
        let minted = store
            .authority()
            .mint_outbox_mcp_permit("ob-1", "task-p1", "perm-ob", "mcp://fs/write", "sha256:abc")
            .unwrap();
        assert_eq!(minted, "perm-ob");
        assert!(!store.authority().consume_mcp_permit("perm-ob", ""));
        assert!(!store
            .authority()
            .consume_mcp_permit("perm-ob", "sha256:wrong"));
        assert!(store
            .authority()
            .consume_mcp_permit("perm-ob", "sha256:abc"));
        assert!(!store
            .authority()
            .consume_mcp_permit("perm-ob", "sha256:abc"));
        assert!(store
            .authority()
            .mint_outbox_mcp_permit("ob-1", "task-p1", "perm-ob", "mcp://fs/write", "sha256:abc")
            .is_err());
        assert!(!store
            .authority()
            .consume_mcp_permit("perm-ob", "sha256:abc"));
    }
}
