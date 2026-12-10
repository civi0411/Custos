//! Sidecar `custos-worker` execution supervisor with zero-idle footprint and TTL reaping.
//!
//! Delegates isolated process-group execution to `custos_integrations::host::packages::run_worker_operation`
//! while tracking active worker lease metadata and reaping idle entries on hibernation or uninstall.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::RwLock;
use std::time::{Duration, Instant};

use custos_protocol::worker::{WorkerObservation, WorkerOperation};

#[derive(Debug, Clone)]
struct WorkerLeaseSlot {
    binary_path: PathBuf,
    last_used: Instant,
    invocations: u64,
}

#[derive(Default)]
pub(crate) struct WorkbenchWorkerSupervisor {
    slots: RwLock<HashMap<String, WorkerLeaseSlot>>,
}

impl WorkbenchWorkerSupervisor {
    pub(crate) fn new() -> Self {
        Self {
            slots: RwLock::new(HashMap::new()),
        }
    }

    /// Resolves the sidecar `custos-worker` binary inside an installed package directory
    /// (`~/.custos/packages/<id>/<version>/bin/custos-worker` or `<dir>/custos-worker`)
    /// or beside the running daemon executable.
    pub(crate) fn resolve_worker_binary(package_dir: Option<&Path>) -> Option<PathBuf> {
        let exe_name = if cfg!(windows) {
            "custos-worker.exe"
        } else {
            "custos-worker"
        };
        if let Some(dir) = package_dir {
            let nested = dir.join("bin").join(exe_name);
            if nested.is_file() {
                return Some(nested);
            }
            let packaged = dir.join(exe_name);
            if packaged.is_file() {
                return Some(packaged);
            }
        }
        if let Ok(current) = std::env::current_exe() {
            if let Some(bin_dir) = current.parent() {
                let sibling = bin_dir.join(exe_name);
                if sibling.is_file() {
                    return Some(sibling);
                }
            }
        }
        None
    }

    /// Resolves the installed package directory for `component_id` from SQLite inventory.
    #[allow(dead_code)]
    pub(crate) fn resolve_installed_package_dir(
        store: &custos_storage::SqliteTaskStore,
        component_id: &str,
    ) -> Option<PathBuf> {
        let items = store.packages().list_inventory().ok()?;
        let item = items.into_iter().find(|i| i.component_id == component_id)?;
        let path_str = item.installed_path?;
        let p = PathBuf::from(path_str);
        if p.is_dir() {
            Some(p)
        } else {
            None
        }
    }

    /// Executes a bounded one-shot operation inside `custos-worker`, reclaiming 100% of worker RSS on exit.
    #[allow(dead_code)]
    pub(crate) async fn invoke(
        &self,
        op: WorkerOperation,
        package_dir: Option<&Path>,
        timeout: Duration,
    ) -> Result<WorkerObservation, String> {
        let binary = Self::resolve_worker_binary(package_dir).ok_or_else(|| {
            format!(
                "No verified 'custos-worker' binary found for component '{}'",
                op.component_id
            )
        })?;

        if let Ok(mut guard) = self.slots.write() {
            let entry = guard
                .entry(op.component_id.clone())
                .or_insert_with(|| WorkerLeaseSlot {
                    binary_path: binary.clone(),
                    last_used: Instant::now(),
                    invocations: 0,
                });
            entry.binary_path = binary.clone();
            entry.last_used = Instant::now();
            entry.invocations = entry.invocations.saturating_add(1);
        }

        custos_integrations::host::packages::run_worker_operation(&binary, &op, timeout).await
    }

    /// Evicts cached worker slot metadata immediately on `packages.disable` or `packages.uninstall`.
    pub(crate) fn evict_component(&self, component_id: &str) -> bool {
        let canonical = match component_id {
            "engineering" => "coding",
            other => other,
        };
        let Ok(mut guard) = self.slots.write() else {
            return false;
        };
        let a = guard.remove(component_id).is_some();
        let b = guard.remove(canonical).is_some();
        a || b
    }

    /// Reaps idle worker slot records older than `ttl`.
    pub(crate) fn reap_idle(&self, ttl: Duration) -> usize {
        let Ok(mut guard) = self.slots.write() else {
            return 0;
        };
        let before = guard.len();
        let now = Instant::now();
        guard.retain(|_, slot| now.duration_since(slot.last_used) < ttl);
        before.saturating_sub(guard.len())
    }
}
