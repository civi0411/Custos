//! Shared advisory write lock across all daemon workspace mutation paths
//! (`developer` tools, `session_rewind`, `review_subthread_apply`, and file-save RPCs).

use custos_contracts::DomainError;
use fs2::FileExt;
use std::collections::HashMap;
use std::fs::{File, OpenOptions};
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
    _file_lock: File,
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
    fn new() -> Self {
        Self {
            slots: Mutex::new(HashMap::new()),
        }
    }

    pub(crate) fn global() -> &'static Self {
        static INSTANCE: OnceLock<WorkspaceWriteCoordinator> = OnceLock::new();
        INSTANCE.get_or_init(Self::new)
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

    pub(crate) async fn lock_exclusive(
        &self,
        root: &Path,
        owner: &str,
    ) -> Result<WorkspaceWriteGuard, DomainError> {
        let slot = self.slot_for(root);
        let guard = slot.mutex.clone().lock_owned().await;
        let lock_path = lock_path(root);
        let file_lock = tokio::task::spawn_blocking(move || acquire_file_lock(&lock_path, true))
            .await
            .map_err(|error| {
                DomainError::Validation(format!("Workspace lock worker failed: {error}"))
            })??;
        if let Ok(mut current) = slot.owner.lock() {
            *current = owner.to_string();
        }
        Ok(WorkspaceWriteGuard {
            _guard: guard,
            _file_lock: file_lock,
            slot,
        })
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
        let file_lock = acquire_file_lock(&lock_path(root), false).map_err(|error| {
            DomainError::Conflict(format!(
                "WorkspaceBusy: another process owns this workspace: {error}"
            ))
        })?;
        if let Ok(mut current) = slot.owner.lock() {
            *current = owner.to_string();
        }
        Ok(WorkspaceWriteGuard {
            _guard: guard,
            _file_lock: file_lock,
            slot,
        })
    }
}

fn lock_path(root: &Path) -> PathBuf {
    let canonical = std::fs::canonicalize(root).unwrap_or_else(|_| root.to_path_buf());
    let digest = custos_contracts::digest(canonical.as_os_str().to_string_lossy().as_bytes());
    std::env::temp_dir()
        .join("custos-workspace-locks")
        .join(format!("{}.lock", digest.trim_start_matches("sha256:")))
}

fn acquire_file_lock(path: &Path, blocking: bool) -> Result<File, DomainError> {
    let parent = path.parent().ok_or_else(|| {
        DomainError::Validation("Workspace lock path has no parent directory".into())
    })?;
    std::fs::create_dir_all(parent).map_err(|error| {
        DomainError::Validation(format!(
            "Failed to create workspace lock directory: {error}"
        ))
    })?;
    let file = OpenOptions::new()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(path)
        .map_err(|error| {
            DomainError::Validation(format!("Failed to open workspace lock: {error}"))
        })?;
    let result = if blocking {
        file.lock_exclusive()
    } else {
        file.try_lock_exclusive()
    };
    result.map_err(|error| DomainError::Conflict(format!("WorkspaceBusy: {error}")))?;
    Ok(file)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn try_lock_rejects_concurrent_writer_with_workspace_busy() {
        let dir = tempfile::tempdir().unwrap();
        let coord = WorkspaceWriteCoordinator::global();
        let _held = coord
            .lock_exclusive(dir.path(), "bash_turn_1")
            .await
            .unwrap();
        let err = match coord.try_lock_exclusive(dir.path(), "review_subthread_apply") {
            Ok(_) => panic!("expected WorkspaceBusy conflict"),
            Err(e) => e,
        };
        assert!(err.to_string().contains("WorkspaceBusy"));
        assert!(err.to_string().contains("bash_turn_1"));
    }

    #[tokio::test]
    async fn independent_coordinators_share_the_os_workspace_lock() {
        let dir = tempfile::tempdir().unwrap();
        let first = WorkspaceWriteCoordinator::new();
        let second = WorkspaceWriteCoordinator::new();
        let _held = first
            .lock_exclusive(dir.path(), "writer_one")
            .await
            .unwrap();

        let error = match second.try_lock_exclusive(dir.path(), "writer_two") {
            Ok(_) => panic!("independent coordinator bypassed the OS workspace lock"),
            Err(error) => error,
        };

        assert!(error.to_string().contains("WorkspaceBusy"));
    }
}
