//! Terminal Coordinator
//!
//! Orchestrates bounded PTY streams scoped to ExecutionWorkspaces:
//! - Implements `custos_contracts::contracts::terminal::TerminalPort`
//! - Validates workspace scoping and working directory bounds
//! - Retains bounded output history per session for reliable reconnection
//! - Handles dynamic resizing, stdin writes, and clean termination

use super::buffer::BoundedTerminalBuffer;
use super::osc_scanner::{
    Osc7501Event, Osc7501StatefulScanner, Osc7501Status, OSC_7501_PROBE_REPLY,
};
use async_trait::async_trait;
use custos_contracts::contracts::terminal::{
    TerminalDriverPort, TerminalOutputConsumer, TerminalPort, TerminalProcessHandle,
};
use custos_contracts::{
    DomainError, TerminalOutputChunk, TerminalSession, TerminalSessionId, TerminalSessionStatus,
};
use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::RwLock;
use tracing::info;

/// Internal state of a live or retained terminal session.
struct TerminalSessionInstance {
    session: Arc<RwLock<TerminalSession>>,
    pty: Arc<RwLock<Option<Box<dyn TerminalProcessHandle>>>>,
    buffer: Arc<std::sync::Mutex<BoundedTerminalBuffer>>,
    osc_status: Arc<std::sync::Mutex<Option<Osc7501Status>>>,
    last_activity_at: Arc<std::sync::Mutex<Instant>>,
    exited_at: Arc<std::sync::Mutex<Option<Instant>>>,
}

struct SessionConsumer {
    session: Arc<RwLock<TerminalSession>>,
    buffer: Arc<std::sync::Mutex<BoundedTerminalBuffer>>,
    scanner: Arc<std::sync::Mutex<Osc7501StatefulScanner>>,
    osc_status: Arc<std::sync::Mutex<Option<Osc7501Status>>>,
    last_activity_at: Arc<std::sync::Mutex<Instant>>,
    exited_at: Arc<std::sync::Mutex<Option<Instant>>>,
    pty: Arc<RwLock<Option<Box<dyn TerminalProcessHandle>>>>,
    session_id: String,
    runtime_handle: Option<tokio::runtime::Handle>,
}

impl SessionConsumer {
    fn write_probe_reply(&self) {
        if let Ok(guard) = self.pty.try_read() {
            if let Some(pty) = guard.as_ref() {
                let _ = pty.write_all(OSC_7501_PROBE_REPLY);
                return;
            }
        }
        if let Some(ref rt) = self.runtime_handle {
            let pty = self.pty.clone();
            rt.spawn(async move {
                if let Some(handle) = pty.read().await.as_ref() {
                    let _ = handle.write_all(OSC_7501_PROBE_REPLY);
                }
            });
        }
    }
}

impl TerminalOutputConsumer for SessionConsumer {
    fn on_output(&self, chunk: &[u8]) {
        if let Ok(mut ts) = self.last_activity_at.lock() {
            *ts = Instant::now();
        }
        if let Ok(mut buf) = self.buffer.lock() {
            buf.push(chunk);
        }
        let mut saw_probe = false;
        if let Ok(mut scanner) = self.scanner.lock() {
            let events = scanner.scan_chunk(chunk);
            if !events.is_empty() {
                if let Ok(mut status) = self.osc_status.lock() {
                    *status = scanner.current_status.clone();
                }
            }
            for ev in events {
                if matches!(ev, Osc7501Event::Probe) {
                    saw_probe = true;
                }
                tracing::debug!(session_id = %self.session_id, ?ev, "OSC 7501 terminal event");
            }
        }
        if saw_probe {
            self.write_probe_reply();
        }
    }

    fn on_exit(&self, exit_code: Option<i32>) {
        if let Ok(mut ex) = self.exited_at.lock() {
            *ex = Some(Instant::now());
        }
        if let Ok(mut buf) = self.buffer.lock() {
            buf.mark_eof();
        }
        if let Ok(mut status) = self.osc_status.lock() {
            *status = None;
        }
        let session = self.session.clone();
        let pty = self.pty.clone();
        let sid = self.session_id.clone();
        if let Some(ref rt) = self.runtime_handle {
            rt.spawn(async move {
                info!(session_id = %sid, ?exit_code, "Terminal process exited");

                {
                    let mut sess = session.write().await;
                    if matches!(sess.status, TerminalSessionStatus::Active) {
                        sess.status = TerminalSessionStatus::Exited { exit_code };
                    }
                    sess.closed_at = Some(chrono::Utc::now().timestamp());
                    sess.agent_status = None;
                }

                {
                    let mut pty_guard = pty.write().await;
                    pty_guard.take();
                }
            });
        }
    }
}

/// Thread-safe coordinator for execution-scoped terminal sessions.
#[derive(Clone)]
pub struct TerminalCoordinator {
    driver: Arc<dyn TerminalDriverPort>,
    sessions: Arc<RwLock<HashMap<TerminalSessionId, Arc<TerminalSessionInstance>>>>,
    max_buffer_bytes: usize,
}

impl TerminalCoordinator {
    pub fn new(driver: Arc<dyn TerminalDriverPort>) -> Self {
        Self {
            driver,
            sessions: Arc::new(RwLock::new(HashMap::new())),
            max_buffer_bytes: 512 * 1024, // 512 KB scrollback retention
        }
    }

    pub fn with_max_buffer_bytes(mut self, bytes: usize) -> Self {
        self.max_buffer_bytes = bytes;
        self
    }

    pub async fn osc_status(&self, session_id: &str) -> Option<Osc7501Status> {
        let instance = self.sessions.read().await.get(session_id).cloned()?;
        instance.osc_status.lock().ok().and_then(|g| g.clone())
    }

    /// Evicts exited (`EOF` / terminated) sessions older than `min(max_idle, 60s)` and terminates
    /// orphaned idle sessions (`> max_idle`, or `> max_idle * 6` for interactive `$SHELL`).
    pub fn reap_exited_and_idle(&self, max_idle: Duration) -> usize {
        let Ok(mut sessions) = self.sessions.try_write() else {
            return 0;
        };
        let exited_ttl = max_idle.min(Duration::from_secs(60));
        let mut to_reap = Vec::new();
        for (id, inst) in sessions.iter() {
            let is_eof = inst.buffer.lock().map(|b| b.is_eof()).unwrap_or(false);
            let exited_age = inst
                .exited_at
                .lock()
                .ok()
                .and_then(|g| *g)
                .map(|t| t.elapsed());
            let idle_age = inst
                .last_activity_at
                .lock()
                .ok()
                .map(|t| t.elapsed())
                .unwrap_or_default();
            let meta = inst
                .session
                .try_read()
                .ok()
                .map(|s| (s.status.clone(), s.command.clone()));
            let pty_exited = inst
                .pty
                .try_read()
                .ok()
                .and_then(|g| g.as_ref().map(|p| p.has_exited()))
                .unwrap_or(false);
            let is_exited = is_eof
                || exited_age.is_some()
                || pty_exited
                || meta
                    .as_ref()
                    .is_some_and(|(st, _)| !matches!(st, TerminalSessionStatus::Active));
            if is_exited {
                if exited_age.unwrap_or(idle_age) >= exited_ttl {
                    to_reap.push((id.clone(), false));
                }
            } else {
                let limit = if meta.as_ref().is_some_and(|(_, cmd)| cmd == "$SHELL") {
                    max_idle.saturating_mul(6)
                } else {
                    max_idle
                };
                if idle_age > limit {
                    to_reap.push((id.clone(), true));
                }
            }
        }
        for (id, kill_live) in &to_reap {
            if let Some(inst) = sessions.remove(id) {
                if *kill_live {
                    if let Ok(mut pty_guard) = inst.pty.try_write() {
                        if let Some(pty) = pty_guard.take() {
                            let _ = pty.terminate();
                            if !pty.has_exited() {
                                let _ = pty.force_terminate();
                            }
                        }
                    }
                }
            }
        }
        to_reap.len()
    }
}

#[async_trait]
impl TerminalPort for TerminalCoordinator {
    async fn spawn(
        &self,
        workspace_id: &str,
        working_dir: &Path,
        command: Option<&str>,
        cols: u16,
        rows: u16,
    ) -> Result<TerminalSession, DomainError> {
        if workspace_id.trim().is_empty() {
            return Err(DomainError::Validation(
                "workspace_id cannot be empty for terminal spawn".into(),
            ));
        }

        if !working_dir.exists() {
            return Err(DomainError::NotFound {
                kind: "working_directory".into(),
                id: working_dir.display().to_string(),
            });
        }

        let canonical_dir = working_dir.canonicalize().map_err(|e| {
            DomainError::Validation(format!(
                "failed to resolve working directory {}: {e}",
                working_dir.display()
            ))
        })?;

        // Bound retained history across all tabs, including terminals whose processes exited.
        let mut sessions = self.sessions.write().await;
        if sessions.len() >= 128 {
            let mut oldest: Option<(String, i64)> = None;
            for (id, instance) in sessions.iter() {
                let session = instance.session.read().await;
                let is_eof = instance.buffer.lock().map(|b| b.is_eof()).unwrap_or(false);
                if !matches!(session.status, TerminalSessionStatus::Active)
                    && is_eof
                    && oldest
                        .as_ref()
                        .is_none_or(|(_, created)| session.created_at < *created)
                {
                    oldest = Some((id.clone(), session.created_at));
                }
            }
            if let Some((id, _)) = oldest {
                sessions.remove(&id);
            } else {
                return Err(DomainError::Conflict(
                    "Terminal limit reached. Stop an unused terminal before starting another."
                        .into(),
                ));
            }
        }

        let session_id = format!("term_{}", uuid::Uuid::new_v4().simple());
        let command_str = command
            .filter(|c| !c.trim().is_empty())
            .unwrap_or("$SHELL")
            .to_string();

        let initial_session = TerminalSession {
            id: session_id.clone(),
            workspace_id: workspace_id.to_string(),
            working_dir: canonical_dir.display().to_string(),
            command: command_str,
            cols: cols.max(10),
            rows: rows.max(5),
            status: TerminalSessionStatus::Active,
            created_at: chrono::Utc::now().timestamp(),
            closed_at: None,
            agent_status: None,
        };

        let session_arc = Arc::new(RwLock::new(initial_session.clone()));
        let pty_arc = Arc::new(RwLock::new(None));
        let buffer_arc = Arc::new(std::sync::Mutex::new(BoundedTerminalBuffer::new(
            self.max_buffer_bytes,
        )));

        let osc_status_arc = Arc::new(std::sync::Mutex::new(None));
        let last_activity_arc = Arc::new(std::sync::Mutex::new(Instant::now()));
        let exited_at_arc = Arc::new(std::sync::Mutex::new(None));

        let consumer = Arc::new(SessionConsumer {
            session: session_arc.clone(),
            buffer: buffer_arc.clone(),
            scanner: Arc::new(std::sync::Mutex::new(Osc7501StatefulScanner::new())),
            osc_status: osc_status_arc.clone(),
            last_activity_at: last_activity_arc.clone(),
            exited_at: exited_at_arc.clone(),
            pty: pty_arc.clone(),
            session_id: session_id.clone(),
            runtime_handle: tokio::runtime::Handle::try_current().ok(),
        });

        let pty_handle = self
            .driver
            .spawn_pty(
                &canonical_dir,
                command,
                initial_session.cols,
                initial_session.rows,
                consumer,
            )
            .await
            .map_err(|e| DomainError::Validation(format!("failed to spawn PTY process: {e}")))?;

        *pty_arc.write().await = Some(pty_handle);

        let instance = Arc::new(TerminalSessionInstance {
            session: session_arc,
            pty: pty_arc,
            buffer: buffer_arc,
            osc_status: osc_status_arc,
            last_activity_at: last_activity_arc,
            exited_at: exited_at_arc,
        });

        // Register session
        sessions.insert(session_id.clone(), instance);
        drop(sessions);

        Ok(initial_session)
    }

    async fn write(&self, session_id: &str, data: &[u8]) -> Result<usize, DomainError> {
        let instance = {
            let lock = self.sessions.read().await;
            lock.get(session_id)
                .cloned()
                .ok_or_else(|| DomainError::NotFound {
                    kind: "terminal_session".into(),
                    id: session_id.to_string(),
                })?
        };

        if let Ok(mut ts) = instance.last_activity_at.lock() {
            *ts = Instant::now();
        }
        let pty_guard = instance.pty.read().await;
        if let Some(pty) = pty_guard.as_ref() {
            pty.write_all(data).map_err(|e| {
                DomainError::Validation(format!("failed to write to terminal stdin: {e}"))
            })
        } else {
            Err(DomainError::Conflict(format!(
                "terminal session {session_id} is no longer active"
            )))
        }
    }

    async fn resize(&self, session_id: &str, cols: u16, rows: u16) -> Result<(), DomainError> {
        let instance = {
            let lock = self.sessions.read().await;
            lock.get(session_id)
                .cloned()
                .ok_or_else(|| DomainError::NotFound {
                    kind: "terminal_session".into(),
                    id: session_id.to_string(),
                })?
        };

        {
            let mut sess = instance.session.write().await;
            sess.cols = cols;
            sess.rows = rows;
        }

        if let Ok(mut ts) = instance.last_activity_at.lock() {
            *ts = Instant::now();
        }
        let pty_guard = instance.pty.read().await;
        if let Some(pty) = pty_guard.as_ref() {
            pty.resize(cols, rows)
                .map_err(|e| DomainError::Validation(format!("failed to resize terminal: {e}")))?;
        }
        Ok(())
    }

    async fn read_output(
        &self,
        session_id: &str,
        from_seq: u64,
        max_bytes: usize,
    ) -> Result<TerminalOutputChunk, DomainError> {
        let instance = {
            let lock = self.sessions.read().await;
            lock.get(session_id)
                .cloned()
                .ok_or_else(|| DomainError::NotFound {
                    kind: "terminal_session".into(),
                    id: session_id.to_string(),
                })?
        };

        let mut chunk = {
            let buf = instance.buffer.lock().map_err(|_| {
                DomainError::Validation("Failed to acquire terminal buffer lock".into())
            })?;
            buf.read_from(session_id, from_seq, max_bytes)
        };
        chunk.agent_status = instance.osc_status.lock().ok().and_then(|g| {
            g.as_ref()
                .and_then(Osc7501Status::as_wire_str)
                .map(str::to_string)
        });
        Ok(chunk)
    }

    async fn terminate(&self, session_id: &str) -> Result<(), DomainError> {
        let instance = {
            let lock = self.sessions.read().await;
            lock.get(session_id)
                .cloned()
                .ok_or_else(|| DomainError::NotFound {
                    kind: "terminal_session".into(),
                    id: session_id.to_string(),
                })?
        };

        {
            let mut pty_guard = instance.pty.write().await;
            if let Some(pty) = pty_guard.as_ref() {
                pty.terminate().map_err(|error| {
                    DomainError::Validation(format!("failed to terminate terminal: {error}"))
                })?;
                for _ in 0..50 {
                    if pty.has_exited() {
                        break;
                    }
                    tokio::time::sleep(std::time::Duration::from_millis(20)).await;
                }
                if !pty.has_exited() {
                    pty.force_terminate().map_err(|error| {
                        DomainError::Validation(format!("failed to stop terminal process: {error}"))
                    })?;
                    for _ in 0..50 {
                        if pty.has_exited() {
                            break;
                        }
                        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
                    }
                }
                if !pty.has_exited() {
                    return Err(DomainError::Conflict(
                        "Terminal stop requested but process exit could not be confirmed".into(),
                    ));
                }
            }
            pty_guard.take();
        }

        if let Ok(mut ex) = instance.exited_at.lock() {
            *ex = Some(Instant::now());
        }
        {
            let mut sess = instance.session.write().await;
            sess.status = TerminalSessionStatus::Terminated;
            sess.closed_at = Some(chrono::Utc::now().timestamp());
        }

        Ok(())
    }

    async fn list_sessions(
        &self,
        workspace_id: Option<&str>,
    ) -> Result<Vec<TerminalSession>, DomainError> {
        let lock = self.sessions.read().await;
        let mut result = Vec::new();

        for inst in lock.values() {
            let mut sess = inst.session.read().await.clone();
            sess.agent_status = inst.osc_status.lock().ok().and_then(|g| {
                g.as_ref()
                    .and_then(Osc7501Status::as_wire_str)
                    .map(str::to_string)
            });
            if let Some(wid) = workspace_id {
                if sess.workspace_id == wid {
                    result.push(sess);
                }
            } else {
                result.push(sess);
            }
        }

        // Sort latest first
        result.sort_by_key(|a| std::cmp::Reverse(a.created_at));
        Ok(result)
    }

    async fn get_session(&self, session_id: &str) -> Result<TerminalSession, DomainError> {
        let inst = {
            let lock = self.sessions.read().await;
            lock.get(session_id)
                .cloned()
                .ok_or_else(|| DomainError::NotFound {
                    kind: "terminal_session".into(),
                    id: session_id.to_string(),
                })?
        };

        let mut sess = inst.session.read().await.clone();
        sess.agent_status = inst.osc_status.lock().ok().and_then(|g| {
            g.as_ref()
                .and_then(Osc7501Status::as_wire_str)
                .map(str::to_string)
        });
        Ok(sess)
    }
}

#[cfg(test)]
#[path = "coordinator_tests.rs"]
mod tests;
