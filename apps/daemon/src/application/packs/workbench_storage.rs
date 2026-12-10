//! Thin composition wrappers delegating isolated workbench SQLite lifecycle to `custos_storage::DbConnection`.

use custos_contracts::DomainError;
use custos_storage::{SqliteTaskStore, WorkbenchStorageBreakdown};

pub(crate) fn workbench_storage_breakdown(
    store: &SqliteTaskStore,
    workbench_id: &str,
) -> WorkbenchStorageBreakdown {
    store.db().workbench_storage_breakdown(workbench_id)
}

#[allow(dead_code)]
pub(crate) fn workbench_sqlite_bytes(store: &SqliteTaskStore, workbench_id: &str) -> u64 {
    store.db().workbench_sqlite_bytes(workbench_id)
}

pub(crate) fn purge_workbench_sqlite(
    store: &SqliteTaskStore,
    workbench_id: &str,
) -> Result<u64, DomainError> {
    let reclaimed = store.db().purge_workbench_sqlite(workbench_id)?;
    tracing::info!(
        workbench_id,
        reclaimed_bytes = reclaimed,
        "Purged isolated workbench SQLite files"
    );
    Ok(reclaimed)
}
