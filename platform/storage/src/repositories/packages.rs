//! Package Repository Implementation
//!
//! Provides durable storage and retrieval of installed package inventory,
//! activation intents, and lifecycle event records.

use crate::connection::DbConnection;
use custos_contracts::DomainError;
use rusqlite::OptionalExtension;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PackageInventoryRow {
    pub component_id: String,
    pub version: String,
    pub channel: String,
    pub state: String,
    pub platform: Option<String>,
    pub artifact_digest: Option<String>,
    pub installed_path: Option<String>,
    pub activation_intent: Option<String>,
    pub enabled_in_profile: Option<String>,
    pub installed_at: Option<String>,
    pub updated_at: String,
}

#[derive(Clone)]
pub struct PackageRepository {
    db: DbConnection,
}

impl PackageRepository {
    pub fn new(db: DbConnection) -> Self {
        Self { db }
    }

    /// Lists all package records in the inventory.
    pub fn list_inventory(&self) -> Result<Vec<PackageInventoryRow>, DomainError> {
        let conn = self.db.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT component_id, version, channel, state, platform, artifact_digest, \
                 installed_path, activation_intent, enabled_in_profile, installed_at, updated_at \
                 FROM package_inventory ORDER BY component_id ASC",
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        let rows = stmt
            .query_map([], |row| {
                Ok(PackageInventoryRow {
                    component_id: row.get(0)?,
                    version: row.get(1)?,
                    channel: row.get(2)?,
                    state: row.get(3)?,
                    platform: row.get(4)?,
                    artifact_digest: row.get(5)?,
                    installed_path: row.get(6)?,
                    activation_intent: row.get(7)?,
                    enabled_in_profile: row.get(8)?,
                    installed_at: row.get(9)?,
                    updated_at: row.get(10)?,
                })
            })
            .map_err(|e| DomainError::Validation(e.to_string()))?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        Ok(rows)
    }

    /// Lists component IDs that are currently active ('builtin' or 'installed').
    pub fn list_enabled_components(&self) -> Result<Vec<String>, DomainError> {
        let conn = self.db.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT DISTINCT component_id FROM package_inventory \
                 WHERE state IN ('builtin', 'installed') \
                   AND (enabled_in_profile IS NULL OR enabled_in_profile != '0') \
                 ORDER BY component_id ASC",
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        let components = stmt
            .query_map([], |row| row.get(0))
            .map_err(|e| DomainError::Validation(e.to_string()))?
            .collect::<Result<Vec<String>, _>>()
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        Ok(components)
    }

    /// Records an activation intent before filesystem mutation begins.
    pub fn record_activation_intent(
        &self,
        component_id: &str,
        version: &str,
        platform: &str,
        command_id: &str,
    ) -> Result<(), DomainError> {
        let mut conn = self.db.lock()?;
        let tx = conn
            .transaction()
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        let intent_json = serde_json::json!({
            "command_id": command_id,
            "requested_at": chrono::Utc::now().to_rfc3339()
        })
        .to_string();

        tx.execute(
            "INSERT INTO package_inventory (component_id, version, platform, state, activation_intent, updated_at) \
             VALUES (?1, ?2, ?3, 'pending_install', ?4, strftime('%Y-%m-%dT%H:%M:%SZ','now')) \
             ON CONFLICT(component_id, version, platform) DO UPDATE SET \
                state = 'pending_install', \
                activation_intent = excluded.activation_intent, \
                updated_at = excluded.updated_at",
            rusqlite::params![component_id, version, platform, intent_json],
        )
        .map_err(|e| DomainError::Validation(e.to_string()))?;

        // Also record to append-only event ledger with command idempotency
        let event_id = format!("ev_{}", custos_contracts::new_id("act"));
        tx.execute(
            "INSERT INTO package_activation_events (id, component_id, version, event_type, command_id, detail_json) \
             VALUES (?1, ?2, ?3, 'pending_install', ?4, ?5)",
            rusqlite::params![event_id, component_id, version, command_id, intent_json],
        )
        .map_err(|e| DomainError::Validation(e.to_string()))?;

        tx.commit()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(())
    }

    /// Commits an installed package upon successful verification and promotion.
    pub fn commit_installed(
        &self,
        component_id: &str,
        version: &str,
        platform: &str,
        artifact_digest: Option<&str>,
        installed_path: &str,
    ) -> Result<(), DomainError> {
        let mut conn = self.db.lock()?;
        let tx = conn
            .transaction()
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        tx.execute(
            "DELETE FROM package_inventory \
             WHERE component_id = ?1 AND state IN ('failed', 'pending_install', 'discovered')",
            rusqlite::params![component_id],
        )
        .map_err(|e| DomainError::Validation(e.to_string()))?;

        tx.execute(
            "INSERT INTO package_inventory (component_id, version, platform, state, artifact_digest, installed_path, installed_at, updated_at) \
             VALUES (?1, ?2, ?3, 'installed', ?4, ?5, strftime('%Y-%m-%dT%H:%M:%SZ','now'), strftime('%Y-%m-%dT%H:%M:%SZ','now')) \
             ON CONFLICT(component_id, version, platform) DO UPDATE SET \
                state = 'installed', \
                artifact_digest = excluded.artifact_digest, \
                installed_path = excluded.installed_path, \
                activation_intent = NULL, \
                installed_at = excluded.installed_at, \
                updated_at = excluded.updated_at",
            rusqlite::params![component_id, version, platform, artifact_digest, installed_path],
        )
        .map_err(|e| DomainError::Validation(e.to_string()))?;

        let event_id = format!("ev_{}", custos_contracts::new_id("act"));
        tx.execute(
            "INSERT INTO package_activation_events (id, component_id, version, event_type, detail_json) \
             VALUES (?1, ?2, ?3, 'installed', ?4)",
            rusqlite::params![event_id, component_id, version, installed_path],
        )
        .map_err(|e| DomainError::Validation(e.to_string()))?;

        tx.commit()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(())
    }

    /// Registers a physically verified local package discovery without overwriting disabled or custom states.
    pub fn register_discovered_candidate(
        &self,
        component_id: &str,
        version: &str,
        platform: &str,
        artifact_digest: &str,
        installed_path: &str,
    ) -> Result<bool, DomainError> {
        let mut conn = self.db.lock()?;
        let tx = conn
            .transaction()
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        let existing_state: Option<String> = tx
            .query_row(
                "SELECT state FROM package_inventory WHERE component_id = ?1 AND version = ?2 AND platform = ?3",
                rusqlite::params![component_id, version, platform],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        if let Some(state) = existing_state {
            if state == "disabled" {
                // Do not override user's explicit disable intent at restart
                return Ok(false);
            }
            tx.execute(
                "UPDATE package_inventory SET artifact_digest = ?1, installed_path = ?2, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') \
                 WHERE component_id = ?3 AND version = ?4 AND platform = ?5",
                rusqlite::params![artifact_digest, installed_path, component_id, version, platform],
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        } else {
            tx.execute(
                "INSERT INTO package_inventory (component_id, version, platform, state, artifact_digest, installed_path, installed_at, updated_at) \
                 VALUES (?1, ?2, ?3, 'discovered', ?4, ?5, strftime('%Y-%m-%dT%H:%M:%SZ','now'), strftime('%Y-%m-%dT%H:%M:%SZ','now'))",
                rusqlite::params![component_id, version, platform, artifact_digest, installed_path],
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;

            let event_id = format!("ev_{}", custos_contracts::new_id("act"));
            tx.execute(
                "INSERT INTO package_activation_events (id, component_id, version, event_type, detail_json) \
                 VALUES (?1, ?2, ?3, 'discovered', ?4)",
                rusqlite::params![event_id, component_id, version, installed_path],
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        }

        tx.commit()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(true)
    }

    /// Marks a package installation as failed.
    pub fn mark_failed(
        &self,
        component_id: &str,
        version: &str,
        platform: &str,
        reason: &str,
    ) -> Result<(), DomainError> {
        let mut conn = self.db.lock()?;
        let tx = conn
            .transaction()
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        tx.execute(
            "UPDATE package_inventory SET \
                state = 'failed', \
                updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') \
             WHERE component_id = ?1 AND version = ?2 AND platform = ?3",
            rusqlite::params![component_id, version, platform],
        )
        .map_err(|e| DomainError::Validation(e.to_string()))?;

        let event_id = format!("ev_{}", custos_contracts::new_id("act"));
        tx.execute(
            "INSERT INTO package_activation_events (id, component_id, version, event_type, detail_json) \
             VALUES (?1, ?2, ?3, 'failed', ?4)",
            rusqlite::params![event_id, component_id, version, reason],
        )
        .map_err(|e| DomainError::Validation(e.to_string()))?;

        tx.commit()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(())
    }

    /// Enables an installed package for the active profile.
    pub fn enable(&self, component_id: &str) -> Result<(), DomainError> {
        let mut conn = self.db.lock()?;
        let tx = conn
            .transaction()
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        let updated = tx
            .execute(
                "UPDATE package_inventory SET \
                    state = CASE WHEN state IN ('disabled', 'discovered') THEN 'installed' ELSE state END, \
                    enabled_in_profile = '1', \
                    updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') \
                 WHERE component_id = ?1",
                rusqlite::params![component_id],
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        if updated == 0 {
            return Err(DomainError::Validation(format!(
                "Package '{component_id}' is not installed"
            )));
        }

        let event_id = format!("ev_{}", custos_contracts::new_id("act"));
        tx.execute(
            "INSERT INTO package_activation_events (id, component_id, version, event_type, detail_json) \
             VALUES (?1, ?2, 'active', 'enabled', ?3)",
            rusqlite::params![event_id, component_id, "profile_enabled"],
        )
        .map_err(|e| DomainError::Validation(e.to_string()))?;

        tx.commit()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(())
    }

    /// Disables an installed package from the active profile.
    pub fn disable(&self, component_id: &str) -> Result<(), DomainError> {
        if component_id == "assistant" || component_id == "copilot" {
            return Err(DomainError::Validation(
                "Built-in 'assistant' core cannot be disabled".into(),
            ));
        }
        let mut conn = self.db.lock()?;
        let tx = conn
            .transaction()
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        tx.execute(
            "UPDATE package_inventory SET \
                state = CASE WHEN state = 'installed' THEN 'disabled' ELSE state END, \
                enabled_in_profile = '0', \
                updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') \
             WHERE component_id = ?1",
            rusqlite::params![component_id],
        )
        .map_err(|e| DomainError::Validation(e.to_string()))?;

        let event_id = format!("ev_{}", custos_contracts::new_id("act"));
        tx.execute(
            "INSERT INTO package_activation_events (id, component_id, version, event_type, detail_json) \
             VALUES (?1, ?2, 'active', 'disabled', ?3)",
            rusqlite::params![event_id, component_id, "profile_disabled"],
        )
        .map_err(|e| DomainError::Validation(e.to_string()))?;

        tx.commit()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(())
    }

    /// Uninstalls a non-builtin package from inventory and returns any recorded installed paths.
    pub fn uninstall(&self, component_id: &str) -> Result<Vec<String>, DomainError> {
        if component_id == "assistant" || component_id == "copilot" {
            return Err(DomainError::Validation(
                "Built-in 'assistant' core cannot be uninstalled".into(),
            ));
        }
        let mut conn = self.db.lock()?;
        let tx = conn
            .transaction()
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        let paths: Vec<String> = {
            let mut stmt = tx
                .prepare(
                    "SELECT installed_path FROM package_inventory \
                     WHERE component_id = ?1 AND installed_path IS NOT NULL AND installed_path != ''",
                )
                .map_err(|e| DomainError::Validation(e.to_string()))?;
            let collected = stmt
                .query_map(rusqlite::params![component_id], |row| {
                    row.get::<_, String>(0)
                })
                .map_err(|e| DomainError::Validation(e.to_string()))?
                .filter_map(|r| r.ok())
                .collect();
            collected
        };

        tx.execute(
            "DELETE FROM package_inventory WHERE component_id = ?1 AND state != 'builtin'",
            rusqlite::params![component_id],
        )
        .map_err(|e| DomainError::Validation(e.to_string()))?;

        let event_id = format!("ev_{}", custos_contracts::new_id("act"));
        tx.execute(
            "INSERT INTO package_activation_events (id, component_id, version, event_type, detail_json) \
             VALUES (?1, ?2, 'removed', 'uninstalled', ?3)",
            rusqlite::params![event_id, component_id, "package_uninstalled"],
        )
        .map_err(|e| DomainError::Validation(e.to_string()))?;

        tx.commit()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(paths)
    }

    /// Returns the most recent explicit lifecycle event for a component, if any.
    pub fn latest_lifecycle_event(
        &self,
        component_id: &str,
    ) -> Result<Option<String>, DomainError> {
        let conn = self.db.lock()?;
        conn.query_row(
            "SELECT event_type FROM package_activation_events \
             WHERE component_id = ?1 \
               AND event_type IN ('installed', 'enabled', 'disabled', 'uninstalled') \
             ORDER BY rowid DESC LIMIT 1",
            rusqlite::params![component_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| DomainError::Validation(e.to_string()))
    }

    /// Returns `true` when this profile already holds real domain data or an isolated SQLite DB
    /// for `workbench_id` (enabling evidence-based auto-recognition without manual activation).
    pub fn has_usage_evidence(&self, workbench_id: &str) -> bool {
        let canonical = match workbench_id {
            "engineering" | "code" => "coding",
            "copilot" => "assistant",
            other => other,
        };
        if canonical == "assistant" {
            return true;
        }
        if self
            .db
            .workbench_db_path(canonical)
            .is_some_and(|p| p.is_file())
        {
            return true;
        }
        let Ok(conn) = self.db.lock() else {
            return false;
        };
        match canonical {
            "coding" => Self::table_has_rows(&conn, "execution_workspaces"),
            "research" => {
                Self::table_has_rows(&conn, "research_sources")
                    || Self::table_has_rows(&conn, "research_claims")
            }
            "quant" => {
                Self::table_has_rows(&conn, "quant_strategies")
                    || Self::table_has_rows(&conn, "quant_order_tickets")
            }
            _ => false,
        }
    }

    fn table_has_rows(conn: &rusqlite::Connection, table: &str) -> bool {
        let exists: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?1",
                [table],
                |r| r.get(0),
            )
            .unwrap_or(0);
        if exists == 0 {
            return false;
        }
        let sql = format!("SELECT EXISTS(SELECT 1 FROM {table} LIMIT 1)");
        conn.query_row(&sql, [], |r| r.get::<_, i64>(0))
            .unwrap_or(0)
            == 1
    }

    /// Seeds the inventory with components from a specific distribution preset.
    pub fn seed_preset(
        &self,
        preset: custos_contracts::packages::DistributionPreset,
    ) -> Result<(), DomainError> {
        let conn = self.db.lock()?;
        for comp in preset.components() {
            let (ver, state) = if *comp == "assistant" {
                ("builtin", "builtin")
            } else {
                ("0.1.0", "installed")
            };
            conn.execute(
                "INSERT OR IGNORE INTO package_inventory \
                 (component_id, version, channel, state, platform, updated_at) \
                 VALUES (?1, ?2, 'stable', ?3, 'any', strftime('%Y-%m-%dT%H:%M:%SZ','now'))",
                rusqlite::params![comp, ver, state],
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        }
        Ok(())
    }
}

#[cfg(test)]
#[path = "packages_tests.rs"]
mod tests;
