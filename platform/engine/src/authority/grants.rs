//! Capability Grants Store & Verification
//!
//! Stores active capability grants endowed upon tasks and agents.

use std::collections::HashMap;
use std::sync::{Arc, RwLock};

use custos_contracts::authority::GrantPersistencePort;
use custos_contracts::{Action, DomainError, Grant, RiskLevel};

#[derive(Default, Clone)]
pub struct GrantStore {
    grants: Arc<RwLock<HashMap<String, Grant>>>,
    persistence: Option<Arc<dyn GrantPersistencePort>>,
}

impl std::fmt::Debug for GrantStore {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let count = self.grants.read().map(|g| g.len()).unwrap_or(0);
        f.debug_struct("GrantStore")
            .field("cached_count", &count)
            .field("persistent", &self.persistence.is_some())
            .finish()
    }
}

impl GrantStore {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn with_persistence(persistence: Arc<dyn GrantPersistencePort>) -> Self {
        let mut initial = HashMap::new();
        match persistence.list_grants(None) {
            Ok(list) => {
                for g in list {
                    if g.is_valid() {
                        initial.insert(g.id.clone(), g);
                    }
                }
            }
            Err(err) => {
                tracing::warn!(error = %err, "Failed to hydrate grants from persistent store");
            }
        }
        Self {
            grants: Arc::new(RwLock::new(initial)),
            persistence: Some(persistence),
        }
    }

    pub fn insert(&self, grant: Grant) {
        if let Err(err) = self.try_insert(grant.clone()) {
            tracing::warn!(grant_id = %grant.id, error = %err, "Failed to persist grant to SQLite");
        }
    }

    /// Persists a grant before making it available to authorization checks.
    pub fn try_insert(&self, grant: Grant) -> Result<(), DomainError> {
        if let Some(persistence) = &self.persistence {
            persistence.save_grant(&grant)?;
        }
        let mut guard = self.grants.write().unwrap_or_else(|e| e.into_inner());
        guard.insert(grant.id.clone(), grant);
        Ok(())
    }

    pub fn get(&self, id: &str) -> Option<Grant> {
        let guard = self.grants.read().unwrap_or_else(|e| e.into_inner());
        guard.get(id).cloned()
    }

    pub fn list(&self, task_id: Option<&str>) -> Vec<Grant> {
        if let Some(ref p) = self.persistence {
            if let Ok(list) = p.list_grants(task_id) {
                return list.into_iter().filter(|g| g.is_valid()).collect();
            }
        }
        let guard = self.grants.read().unwrap_or_else(|e| e.into_inner());
        guard
            .values()
            .filter(|g| g.is_valid() && task_id.is_none_or(|tid| g.task_id == tid))
            .cloned()
            .collect()
    }

    pub fn revoke(&self, id: &str) -> bool {
        match self.try_revoke(id) {
            Ok(removed) => removed,
            Err(error) => {
                tracing::warn!(grant_id = %id, error = %error, "Failed to revoke persistent grant");
                false
            }
        }
    }

    /// Revokes the durable grant before removing its in-memory authorization copy.
    pub fn try_revoke(&self, id: &str) -> Result<bool, DomainError> {
        let removed_db = match &self.persistence {
            Some(persistence) => persistence.revoke_grant(id)?,
            None => false,
        };
        let removed_mem = self
            .grants
            .write()
            .unwrap_or_else(|e| e.into_inner())
            .remove(id)
            .is_some();
        Ok(removed_mem || removed_db)
    }

    /// Capability discovery only; authorization must use `find_grant_for_action`.
    pub fn find_active_grant(&self, task_id: &str, capability: &str) -> Option<Grant> {
        let guard = self.grants.read().unwrap_or_else(|e| e.into_inner());
        guard
            .values()
            .find(|g| g.task_id == task_id && g.capability == capability && g.is_valid())
            .cloned()
    }

    /// Match every constraint before selecting a grant; map order must not change authority.
    pub fn find_grant_for_action(
        &self,
        task_id: &str,
        action: &Action,
        actor: &str,
    ) -> Option<Grant> {
        if task_id.trim().is_empty() || actor.trim().is_empty() {
            return None;
        }
        let guard = self.grants.read().ok()?;
        guard
            .values()
            .find(|grant| {
                grant.task_id == task_id
                    && grant.capability == action.name
                    && (grant.grantee == actor || grant.grantee == "*")
                    && grant.is_valid()
                    && constraints_match(grant, action)
            })
            .cloned()
    }

    /// Finds an active, non-expired standing grant authorizing an external hook tool call (e.g. "Allow 7d").
    pub fn find_matching_tool_grant(&self, tool_name: &str, cwd: Option<&str>) -> Option<Grant> {
        self.find_matching_tool_grant_for_task(None, tool_name, cwd)
    }

    /// Finds an active, non-expired grant authorizing an external hook tool call scoped to `task_id`
    /// (or global/standing grants when `task_id` is `None`).
    pub fn find_matching_tool_grant_for_task(
        &self,
        task_id: Option<&str>,
        tool_name: &str,
        cwd: Option<&str>,
    ) -> Option<Grant> {
        let tool = tool_name.trim();
        if tool.is_empty() {
            return None;
        }
        let prefixed = format!("tool:{tool}");
        let guard = self.grants.read().ok()?;
        guard
            .values()
            .find(|grant| {
                if !grant.is_valid() {
                    return false;
                }
                if let Some(status_val) =
                    grant.constraints.as_object().and_then(|m| m.get("status"))
                {
                    if !matches!(status_val.as_str(), Some("granted" | "approved" | "active")) {
                        return false;
                    }
                }
                let is_standing = matches!(grant.task_id.as_str(), "global" | "*");
                let task_ok = match task_id.map(str::trim).filter(|s| !s.is_empty()) {
                    Some(tid) => grant.task_id == tid || is_standing,
                    None => is_standing,
                };
                if !task_ok {
                    return false;
                }
                let cap_ok = grant.capability == tool
                    || grant.capability == prefixed
                    || grant.capability == "*";
                if !cap_ok {
                    return false;
                }
                if let Some(target_prefix) = grant
                    .constraints
                    .as_object()
                    .and_then(|m| m.get("target"))
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.is_empty() && *s != "*")
                {
                    let Some(c) = cwd else {
                        return false;
                    };
                    if c.contains('\0')
                        || std::path::Path::new(c)
                            .components()
                            .any(|comp| matches!(comp, std::path::Component::ParentDir))
                    {
                        return false;
                    }
                    return std::path::Path::new(c)
                        .starts_with(std::path::Path::new(target_prefix));
                }
                true
            })
            .cloned()
    }
}

fn constraints_match(grant: &Grant, action: &Action) -> bool {
    let Some(constraints) = grant.constraints.as_object() else {
        return false;
    };
    constraints.iter().all(|(key, value)| match key.as_str() {
        "target" => value.as_str().is_some_and(|target| target == action.target),
        "allowed_targets" => value.as_array().is_some_and(|targets| {
            targets.iter().all(|target| target.is_string())
                && targets
                    .iter()
                    .any(|target| target.as_str() == Some(&action.target))
        }),
        "max_risk" => match value.as_str() {
            Some("low") => action.risk_level == RiskLevel::Low,
            Some("medium") => matches!(action.risk_level, RiskLevel::Low | RiskLevel::Medium),
            Some("high") => action.risk_level != RiskLevel::Critical,
            Some("critical") => true,
            _ => false,
        },
        "argument_digest" | "payload_digest" => value
            .as_str()
            .is_some_and(|digest| !digest.is_empty() && digest == action.argument_digest()),
        "status" => matches!(value.as_str(), Some("granted" | "approved")),
        // An unsupported constraint must never be interpreted as unrestricted authority.
        _ => false,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matching_tool_grant_respects_capability_and_cwd_prefix() {
        let store = GrantStore::new();
        let mut grant = Grant::new(
            "global".into(),
            "user".into(),
            "tool:Bash".into(),
            serde_json::json!({ "target": "/repo/app" }),
            Some(chrono::Utc::now() + chrono::Duration::days(7)),
        );
        grant.id = "g1".into();
        store.insert(grant);

        assert!(store
            .find_matching_tool_grant("Bash", Some("/repo/app/src"))
            .is_some());
        assert!(store
            .find_matching_tool_grant("Bash", Some("/repo/app-secrets"))
            .is_none());
        assert!(store
            .find_matching_tool_grant("Bash", Some("/repo/app/../../etc"))
            .is_none());
        assert!(store
            .find_matching_tool_grant("Bash", Some("/other"))
            .is_none());
        assert!(store
            .find_matching_tool_grant("Write", Some("/repo/app"))
            .is_none());
    }

    #[test]
    fn matching_tool_grant_enforces_revocation_and_task_isolation() {
        let store = GrantStore::new();
        let exp = Some(chrono::Utc::now() + chrono::Duration::days(7));

        let mut task_grant = Grant::new(
            "task_01".into(),
            "user".into(),
            "tool:Bash".into(),
            serde_json::json!({ "target": "/repo/app" }),
            exp,
        );
        task_grant.id = "g_task".into();
        store.insert(task_grant);

        // Single-task grant must not authorize unbound or foreign-task hook checks
        assert!(store
            .find_matching_tool_grant("Bash", Some("/repo/app"))
            .is_none());
        assert!(store
            .find_matching_tool_grant_for_task(Some("task_02"), "Bash", Some("/repo/app"))
            .is_none());
        assert!(store
            .find_matching_tool_grant_for_task(Some("task_01"), "Bash", Some("/repo/app"))
            .is_some());

        let mut revoked = Grant::new(
            "global".into(),
            "user".into(),
            "tool:Bash".into(),
            serde_json::json!({ "target": "/repo/app", "status": "revoked" }),
            exp,
        );
        revoked.id = "g_revoked".into();
        store.insert(revoked);

        assert!(store
            .find_matching_tool_grant("Bash", Some("/repo/app"))
            .is_none());
    }
}

#[cfg(test)]
mod persistence_tests {
    use super::GrantStore;
    use custos_contracts::authority::ports::GrantPersistencePort;
    use custos_contracts::{Action, DomainError, Grant, RiskLevel};
    use std::collections::HashMap;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{Arc, Mutex};

    #[derive(Default)]
    struct TestGrantPersistence {
        grants: Mutex<HashMap<String, Grant>>,
        fail_save: AtomicBool,
        fail_revoke: AtomicBool,
    }

    impl GrantPersistencePort for TestGrantPersistence {
        fn save_grant(&self, grant: &Grant) -> Result<(), DomainError> {
            if self.fail_save.load(Ordering::SeqCst) {
                return Err(DomainError::Validation(
                    "injected grant write failure".into(),
                ));
            }
            self.grants
                .lock()
                .unwrap()
                .insert(grant.id.clone(), grant.clone());
            Ok(())
        }

        fn list_grants(&self, task_id: Option<&str>) -> Result<Vec<Grant>, DomainError> {
            Ok(self
                .grants
                .lock()
                .unwrap()
                .values()
                .filter(|grant| task_id.is_none_or(|task_id| grant.task_id == task_id))
                .cloned()
                .collect())
        }

        fn revoke_grant(&self, id: &str) -> Result<bool, DomainError> {
            if self.fail_revoke.load(Ordering::SeqCst) {
                return Err(DomainError::Validation(
                    "injected grant revoke failure".into(),
                ));
            }
            Ok(self.grants.lock().unwrap().remove(id).is_some())
        }
    }

    #[test]
    fn persistence_failures_never_activate_or_report_revoked_grants() {
        let persistence = Arc::new(TestGrantPersistence::default());
        let store = GrantStore::with_persistence(persistence.clone());
        let grant = Grant::new(
            "task-1".into(),
            "agent-1".into(),
            "workspace.write".into(),
            serde_json::json!({ "target": "/repo" }),
            None,
        );
        let action = Action::new(
            "action-1".into(),
            "workspace.write".into(),
            "/repo".into(),
            serde_json::json!({}),
            RiskLevel::Low,
        );

        persistence.fail_save.store(true, Ordering::SeqCst);
        assert!(store.try_insert(grant.clone()).is_err());
        assert!(store
            .find_grant_for_action("task-1", &action, "agent-1")
            .is_none());

        persistence.fail_save.store(false, Ordering::SeqCst);
        store.try_insert(grant.clone()).unwrap();
        persistence.fail_revoke.store(true, Ordering::SeqCst);
        assert!(store.try_revoke(&grant.id).is_err());
        assert!(store
            .find_grant_for_action("task-1", &action, "agent-1")
            .is_some());
    }
}
