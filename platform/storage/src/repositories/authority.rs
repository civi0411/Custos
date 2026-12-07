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
}
