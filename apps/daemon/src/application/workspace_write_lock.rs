//! Shared advisory write lock across all daemon workspace mutation paths
//! (`developer` tools, `session_rewind`, `review_subthread_apply`, and file-save RPCs).

use custos_contracts::DomainError;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};

struct WorkspaceLockSlot {
    mutex: Arc<tokio::sync::Mutex<()>>,
    owner: Mutex<String>,
}

pub(crate) struct WorkspaceWriteCoordinator {
    slots: Mutex<HashMap<PathBuf, Arc<WorkspaceLockSlot>>>,
}

pub(crate) struct WorkspaceWriteGuard {
    _guard: tokio::sync::OwnedMutexGuard<()>,
    slot: Arc<WorkspaceLockSlot>,
}

impl Drop for WorkspaceWriteGuard {
    fn drop(&mut self) {
        if let Ok(mut owner) = self.slot.owner.lock() {
            owner.clear();
        }
    }
}

impl WorkspaceWriteCoordinator {
    pub(crate) fn global() -> &'static Self {
        static INSTANCE: OnceLock<WorkspaceWriteCoordinator> = OnceLock::new();
        INSTANCE.get_or_init(|| Self {
            slots: Mutex::new(HashMap::new()),
        })
    }

    fn slot_for(&self, root: &Path) -> Arc<WorkspaceLockSlot> {
        let key = std::fs::canonicalize(root).unwrap_or_else(|_| root.to_path_buf());
        let mut map = self.slots.lock().unwrap_or_else(|e| e.into_inner());
        map.entry(key)
            .or_insert_with(|| {
                Arc::new(WorkspaceLockSlot {
                    mutex: Arc::new(tokio::sync::Mutex::new(())),
                    owner: Mutex::new(String::new()),
                })
            })
            .clone()
    }

    pub(crate) async fn lock_exclusive(&self, root: &Path, owner: &str) -> WorkspaceWriteGuard {
        let slot = self.slot_for(root);
        let guard = slot.mutex.clone().lock_owned().await;
        if let Ok(mut current) = slot.owner.lock() {
            *current = owner.to_string();
        }
        WorkspaceWriteGuard {
            _guard: guard,
            slot,
        }
    }

    pub(crate) fn try_lock_exclusive(
        &self,
        root: &Path,
        owner: &str,
    ) -> Result<WorkspaceWriteGuard, DomainError> {
        let slot = self.slot_for(root);
        let guard = slot.mutex.clone().try_lock_owned().map_err(|_| {
            let active_owner = slot
                .owner
                .lock()
                .ok()
                .filter(|s| !s.is_empty())
                .map(|s| s.clone())
                .unwrap_or_else(|| "active_writer".to_string());
            DomainError::Conflict(format!("WorkspaceBusy: locked by {active_owner}"))
        })?;
        if let Ok(mut current) = slot.owner.lock() {
            *current = owner.to_string();
        }
        Ok(WorkspaceWriteGuard {
            _guard: guard,
            slot,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn try_lock_rejects_concurrent_writer_with_workspace_busy() {
        let dir = tempfile::tempdir().unwrap();
        let coord = WorkspaceWriteCoordinator::global();
        let _held = coord.lock_exclusive(dir.path(), "bash_turn_1").await;
        let err = match coord.try_lock_exclusive(dir.path(), "review_subthread_apply") {
            Ok(_) => panic!("expected WorkspaceBusy conflict"),
            Err(e) => e,
        };
        assert!(err.to_string().contains("WorkspaceBusy"));
        assert!(err.to_string().contains("bash_turn_1"));
    }
}
