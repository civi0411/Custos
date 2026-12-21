use rusqlite::Connection;
use std::ops::Deref;
use std::sync::{Arc, Condvar, Mutex};

pub const DEFAULT_POOL_MAX_SIZE: usize = 6;

pub struct ReaderPool {
    pub(crate) uri: String,
    pub(crate) is_memory: bool,
    pub(crate) state: Mutex<ReaderPoolState>,
    pub(crate) available: Condvar,
    pub(crate) max_size: usize,
}

pub(crate) struct ReaderPoolState {
    pub(crate) idle: Vec<Connection>,
    pub(crate) total: usize,
}

impl ReaderPool {
    pub fn new(uri: String, is_memory: bool, max_size: usize) -> Self {
        Self {
            uri,
            is_memory,
            state: Mutex::new(ReaderPoolState {
                idle: Vec::new(),
                total: 0,
            }),
            available: Condvar::new(),
            max_size: max_size.max(1),
        }
    }
}

pub struct PooledReader {
    pub(crate) conn: Option<Connection>,
    pub(crate) pool: Arc<ReaderPool>,
}

impl Deref for PooledReader {
    type Target = Connection;

    fn deref(&self) -> &Self::Target {
        self.conn
            .as_ref()
            .expect("Connection available in PooledReader")
    }
}

impl Drop for PooledReader {
    fn drop(&mut self) {
        if let Some(conn) = self.conn.take() {
            if let Ok(mut state) = self.pool.state.lock() {
                state.idle.push(conn);
                self.pool.available.notify_one();
            }
        }
    }
}
