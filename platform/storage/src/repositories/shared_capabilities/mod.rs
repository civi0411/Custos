//! Ring 2 Shared Capabilities Repository
//!
//! Persists cross-workbench artifacts (lineage & annotations), versioned notes,
//! interactive notebook cells/kernels, and independent reviewer records in SQLite WAL.

mod annotations;
mod artifacts;
mod notebooks;
mod notes;
mod reviews;

#[cfg(test)]
mod tests;

use crate::connection::DbConnection;
use custos_contracts::DomainError;
use rusqlite::Connection;
use std::sync::{Arc, Mutex, MutexGuard};

/// SQLite-backed persistence repository for Ring 2 Shared Capabilities.
#[derive(Clone)]
pub struct SharedCapabilitiesRepository {
    pub(crate) conn_pool: Option<DbConnection>,
    pub(crate) db: Arc<Mutex<Connection>>,
}

impl SharedCapabilitiesRepository {
    pub fn new(db: DbConnection) -> Self {
        let writer = db.writer_arc();
        Self {
            conn_pool: Some(db),
            db: writer,
        }
    }

    pub fn from_raw(db: Arc<Mutex<Connection>>) -> Self {
        Self {
            conn_pool: None,
            db,
        }
    }

    pub fn raw_db(&self) -> Arc<Mutex<Connection>> {
        self.db.clone()
    }

    /// Applies the Ring 2 schema idempotently for standalone raw connections.
    pub fn ensure_schema(&self) -> Result<(), DomainError> {
        let conn = self.lock_conn()?;
        conn.execute_batch(include_str!(
            "../../../migrations/0045_shared_capabilities.sql"
        ))
        .map_err(|e| DomainError::Validation(e.to_string()))
    }

    pub(crate) fn lock_conn(&self) -> Result<MutexGuard<'_, Connection>, DomainError> {
        self.db
            .lock()
            .map_err(|e| DomainError::Validation(format!("Database writer mutex poisoned: {e}")))
    }

    /// Executes a read-only query on the pooled WAL reader when backed by [`DbConnection`],
    /// avoiding global single-writer lock contention.
    pub(crate) fn with_reader<T>(
        &self,
        f: impl FnOnce(&Connection) -> Result<T, DomainError>,
    ) -> Result<T, DomainError> {
        if let Some(ref pool) = self.conn_pool {
            if !pool.is_memory() {
                if let Ok(reader) = pool.reader() {
                    return f(&reader);
                }
            }
        }
        let conn = self.lock_conn()?;
        f(&conn)
    }
}
