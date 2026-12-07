use crate::harness::spec::StreamProtocol;

use custos_contracts::contracts::harness::{
    HarnessExecutionResult, RunObserver, ToolMediationLevel,
};
use custos_contracts::DomainError;
use serde_json::Value;
use std::{collections::HashMap, process::Stdio, sync::Arc, time::Duration};
use tokio::{
    io::{AsyncRead, AsyncReadExt, AsyncWriteExt},
    process::Command,
    sync::{mpsc, Mutex},
};

/// Thread-safe registry mapping active `run_id`s to their live child `stdin` frame senders.
#[derive(Clone, Default)]
pub struct ActiveStdinRegistry {
    inner: Arc<Mutex<HashMap<String, mpsc::Sender<Vec<u8>>>>>,
}

impl std::ops::Deref for ActiveStdinRegistry {
    type Target = Arc<Mutex<HashMap<String, mpsc::Sender<Vec<u8>>>>>;
    fn deref(&self) -> &Self::Target {
        &self.inner
    }
}

impl ActiveStdinRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    pub async fn register(&self, run_id: String, tx: mpsc::Sender<Vec<u8>>) -> ActiveStdinGuard {
        self.inner.lock().await.insert(run_id.clone(), tx);
        ActiveStdinGuard {
            inner: self.inner.clone(),
            run_id,
            released: false,
        }
    }

    pub async fn sender(&self, run_id: &str) -> Option<mpsc::Sender<Vec<u8>>> {
        self.inner.lock().await.get(run_id).cloned()
    }

    pub async fn send_json_rpc_line(&self, run_id: &str, trimmed_line: &str) -> bool {
        let Some(tx) = self.sender(run_id).await else {
            return false;
        };
        tx.send(format!("{trimmed_line}\n").into_bytes())
            .await
            .is_ok()
    }
}

/// RAII removal guard evicting `run_id` from [`ActiveStdinRegistry`] on process exit or task drop.
pub struct ActiveStdinGuard {
    inner: Arc<Mutex<HashMap<String, mpsc::Sender<Vec<u8>>>>>,
    run_id: String,
    released: bool,
}

impl ActiveStdinGuard {
    pub async fn release(mut self) {
        self.released = true;
        self.inner.lock().await.remove(&self.run_id);
    }
}

impl Drop for ActiveStdinGuard {
    fn drop(&mut self) {
        if self.released {
            return;
        }
        if let Ok(mut map) = self.inner.try_lock() {
            map.remove(&self.run_id);
        } else if let Ok(handle) = tokio::runtime::Handle::try_current() {
            let inner = self.inner.clone();
            let run_id = std::mem::take(&mut self.run_id);
            handle.spawn(async move {
                inner.lock().await.remove(&run_id);
            });
        }
    }
}

async fn read_pipe<R: AsyncRead + Unpin>(
    mut pipe: R,
    tx: mpsc::Sender<(bool, Vec<u8>)>,
    stderr: bool,
) -> std::io::Result<()> {
    loop {
        let mut buf = vec![0; 8192];
        let count = pipe.read(&mut buf).await?;
        if count == 0 {
            break;
        }
        buf.truncate(count);
        if tx.send((stderr, buf)).await.is_err() {
            break;
        }
    }
    Ok(())
}

pub async fn run_observed_process_with_protocol(
    command: Command,
    observer: Arc<dyn RunObserver>,
    protocol: StreamProtocol,
    timeout: Duration,
) -> Result<HarnessExecutionResult, DomainError> {
    run_observed_process_with_stdin(command, observer, protocol, timeout, None).await
}

pub async fn run_observed_process_with_stdin(
    mut command: Command,
    observer: Arc<dyn RunObserver>,
    protocol: StreamProtocol,
    timeout: Duration,
    stdin_rx: Option<mpsc::Receiver<Vec<u8>>>,
) -> Result<HarnessExecutionResult, DomainError> {
    if stdin_rx.is_some() {
        command.stdin(Stdio::piped());
    } else {
        command.stdin(Stdio::null());
    }
    command
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(unix)]
    command.process_group(0);
    let mut child = command
        .spawn()
        .map_err(|e| DomainError::Validation(format!("Failed to spawn native harness: {e}")))?;
    let mut stdin_writer = if let Some(mut rx) = stdin_rx {
        let mut child_stdin = child
            .stdin
            .take()
            .ok_or_else(|| DomainError::Validation("Missing native stdin".into()))?;
        Some(tokio::spawn(async move {
            while let Some(frame) = rx.recv().await {
                if child_stdin.write_all(&frame).await.is_err() {
                    break;
                }
                if child_stdin.flush().await.is_err() {
                    break;
                }
            }
            let _ = child_stdin.shutdown().await;
        }))
    } else {
        None
    };
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| DomainError::Validation("Missing native stdout".into()))?;
    let stderr = child
        .stderr
        .take()
        .ok_or_else(|| DomainError::Validation("Missing native stderr".into()))?;
    let (tx, mut rx) = mpsc::channel(32);
    let out_reader = tokio::spawn(read_pipe(stdout, tx.clone(), false));
    let err_reader = tokio::spawn(read_pipe(stderr, tx, true));
    let mut output = Vec::new();
    let mut errors = Vec::new();
    let mut pending = Vec::new();
    let mut parts = HashMap::new();
    let mut answer = String::new();
    let mut external_session_id: Option<String> = None;
    let deadline = tokio::time::Instant::now() + timeout;
    let mut cancelled = false;
    loop {
        if observer.is_cancelled() || tokio::time::Instant::now() >= deadline {
            cancelled = true;
            break;
        }
        tokio::select! {
            chunk = rx.recv() => {
                let Some((stderr, bytes)) = chunk else { break; };
                let target = if stderr { &mut errors } else { &mut output };
                const MAX_RETAINED_BYTES: usize = 4 * 1024 * 1024;
                if target.len() < MAX_RETAINED_BYTES {
                    let take = bytes.len().min(MAX_RETAINED_BYTES - target.len());
                    target.extend_from_slice(&bytes[..take]);
                }
                if !stderr {
                    if pending.len() + bytes.len() > MAX_RETAINED_BYTES
                        && !bytes.contains(&b'\n')
                    {
                        if protocol == StreamProtocol::PlainText && !pending.is_empty() {
                            let text = String::from_utf8_lossy(&pending);
                            observer.emit("text_delta", serde_json::json!({"text": text}));
                        }
                        pending.clear();
                    }
                    let cap_take = bytes.len().min(MAX_RETAINED_BYTES.saturating_sub(pending.len()));
                    pending.extend_from_slice(&bytes[..cap_take]);
                    while let Some(end) = pending.iter().position(|b| *b == b'\n') {
                        let line: Vec<_> = pending.drain(..=end).collect();
                        if let Ok(value) = serde_json::from_slice::<Value>(&line) {
                            if let Some(sid) = super::extract_session_id(&value, protocol) {
                                external_session_id = Some(sid);
                            }
                            super::normalize(&value, protocol, &observer, &mut parts, &mut answer);
                        } else if protocol == StreamProtocol::PlainText {
                            let text = String::from_utf8_lossy(&line);
                            if !text.is_empty() {
                                observer.emit("text_delta", serde_json::json!({"text": text}));
                            }
                        }
                    }
                    if cap_take < bytes.len() {
                        let rest = &bytes[cap_take..];
                        let tail = match rest.iter().rposition(|b| *b == b'\n') {
                            Some(pos) => &rest[pos + 1..],
                            None => &[][..],
                        };
                        let keep = tail.len().min(MAX_RETAINED_BYTES.saturating_sub(pending.len()));
                        pending.extend_from_slice(&tail[..keep]);
                    }
                }
            },
            _ = tokio::time::sleep(Duration::from_millis(50)) => {
                if observer.is_cancelled() || tokio::time::Instant::now() >= deadline {
                    cancelled = true;
                    break;
                }
            },
        }
    }
    if cancelled {
        if let Some(writer) = stdin_writer.take() {
            writer.abort();
        }
        #[cfg(windows)]
        if let Some(pid) = child.id() {
            let _ = Command::new("taskkill")
                .args(["/PID", &pid.to_string(), "/T", "/F"])
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status()
                .await;
        }
        #[cfg(unix)]
        if let Some(pid) = child.id() {
            // Kill entire process group to prevent orphan zombie CLI processes
            unsafe {
                libc::kill(-(pid as i32), libc::SIGKILL);
            }
        }
        let _ = child.kill().await;
    }
    let status = loop {
        tokio::select! {
            result = child.wait() => break result.map_err(|e| DomainError::Validation(format!("Native wait failed: {e}")))?,
            _ = tokio::time::sleep(Duration::from_millis(50)) => {
                if observer.is_cancelled() || tokio::time::Instant::now() >= deadline {
                    cancelled = true;
                    if let Some(writer) = stdin_writer.take() {
                        writer.abort();
                    }
                    #[cfg(windows)]
                    if let Some(pid) = child.id() {
                        let _ = Command::new("taskkill")
                            .args(["/PID", &pid.to_string(), "/T", "/F"])
                            .stdout(Stdio::null())
                            .stderr(Stdio::null())
                            .status()
                            .await;
                    }
                    #[cfg(unix)]
                    if let Some(pid) = child.id() {
                        unsafe {
                            libc::kill(-(pid as i32), libc::SIGKILL);
                        }
                    }
                    let _ = child.kill().await;
                }
            }
        }
    };
    if let Some(writer) = stdin_writer.take() {
        writer.abort();
    }
    if cancelled {
        out_reader.abort();
        err_reader.abort();
    } else {
        out_reader
            .await
            .map_err(|_| DomainError::Validation("Native stdout reader failed".into()))?
            .map_err(|_| DomainError::Validation("Native stdout capture failed".into()))?;
        err_reader
            .await
            .map_err(|_| DomainError::Validation("Native stderr reader failed".into()))?
            .map_err(|_| DomainError::Validation("Native stderr capture failed".into()))?;
    }
    if cancelled {
        errors.extend_from_slice(if observer.is_cancelled() {
            b"\nRun cancelled"
        } else {
            b"\nNative timeout or output limit exceeded"
        });
    }
    if !pending.is_empty() {
        if let Ok(value) = serde_json::from_slice(&pending) {
            if let Some(sid) = super::extract_session_id(&value, protocol) {
                external_session_id = Some(sid);
            }
            super::normalize(&value, protocol, &observer, &mut parts, &mut answer);
        } else if protocol == StreamProtocol::PlainText {
            let text = String::from_utf8_lossy(&pending);
            if !text.is_empty() {
                observer.emit("text_delta", serde_json::json!({"text": text}));
            }
        }
    }
    Ok(HarnessExecutionResult {
        success: !cancelled && status.success(),
        exit_code: status.code(),
        stdout: if answer.is_empty() {
            String::from_utf8_lossy(&output).into_owned()
        } else {
            answer
        },
        stderr: String::from_utf8_lossy(&errors).into_owned(),
        observed_effects: super::intents::extract_observed_intents(
            &String::from_utf8_lossy(&output),
            "native",
            "native_turn",
        ),
        mediation_level: ToolMediationLevel::ProviderGoverned,
        external_session_id,
    })
}

pub async fn run_observed_process(
    command: Command,
    observer: Arc<dyn RunObserver>,
    harness: &str,
    timeout: Duration,
) -> Result<HarnessExecutionResult, DomainError> {
    let protocol = match harness {
        "claude-code" => StreamProtocol::ClaudeJson,
        "codex" => StreamProtocol::CodexJson,
        "opencode" => StreamProtocol::OpenCodeJson,
        _ => StreamProtocol::PlainText,
    };
    run_observed_process_with_protocol(command, observer, protocol, timeout).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(Default)]
    struct Observer {
        events: std::sync::Mutex<Vec<(String, Value)>>,
        cancel: std::sync::atomic::AtomicBool,
    }
    impl RunObserver for Observer {
        fn emit(&self, kind: &str, value: Value) {
            self.events.lock().unwrap().push((kind.into(), value));
        }
        fn is_cancelled(&self) -> bool {
            self.cancel.load(std::sync::atomic::Ordering::Relaxed)
        }
    }

    #[cfg(windows)]
    #[tokio::test]
    async fn process_drains_both_pipes_and_stop_kills_process() {
        let observer = Arc::new(Observer::default());
        let mut command = Command::new("powershell");
        command.args(["-NoProfile","-Command",r#"[Console]::Out.WriteLine('{"type":"item.completed","item":{"type":"agent_message","id":"a","text":"fixture"}}'); [Console]::Error.WriteLine('stderr fixture')"#]);
        let result =
            run_observed_process(command, observer.clone(), "codex", Duration::from_secs(60))
                .await
                .unwrap();
        assert_eq!(result.stdout, "fixture");
        assert!(result.stderr.contains("stderr fixture"));
        let mut failing = Command::new("powershell");
        failing.args(["-NoProfile","-Command",r#"[Console]::Out.WriteLine('{"type":"item.completed","item":{"type":"agent_message","id":"a","text":"partial fixture"}}'); exit 7"#]);
        let failed =
            run_observed_process(failing, observer.clone(), "codex", Duration::from_secs(10))
                .await
                .unwrap();
        assert!(!failed.success);
        assert_eq!(failed.exit_code, Some(7));
        assert_eq!(failed.stdout, "partial fixture");
        let mut timed = Command::new("powershell");
        timed.args(["-NoProfile", "-Command", "Start-Sleep -Seconds 30"]);
        let timed = tokio::time::timeout(
            Duration::from_secs(5),
            run_observed_process(timed, observer.clone(), "codex", Duration::from_millis(100)),
        )
        .await
        .unwrap()
        .unwrap();
        assert!(!timed.success);
        assert!(timed.stderr.contains("timeout"));
        let mut command = Command::new("powershell");
        command.args([
            "-NoProfile",
            "-Command",
            "while($true) { [Console]::Out.WriteLine('{}'); Start-Sleep -Milliseconds 10 }",
        ]);
        let cancel = observer.clone();
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(200)).await;
            cancel
                .cancel
                .store(true, std::sync::atomic::Ordering::Relaxed);
        });
        let result = tokio::time::timeout(
            Duration::from_secs(5),
            run_observed_process(command, observer, "codex", Duration::from_secs(60)),
        )
        .await
        .unwrap();
        let result = result.unwrap();
        assert!(!result.success);
        assert!(result.stderr.contains("cancelled"));
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn test_unix_cancel_stops_process_and_no_events_after_ack() {
        let observer = Arc::new(Observer::default());
        let mut command = Command::new("sh");
        command.args(["-c", "while true; do echo '{\"type\":\"item.updated\",\"item\":{\"type\":\"agent_message\",\"id\":\"a\",\"text\":\"tick\"}}'; sleep 0.05; done"]);

        let cancel = observer.clone();
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(150)).await;
            cancel
                .cancel
                .store(true, std::sync::atomic::Ordering::Relaxed);
        });

        let result = tokio::time::timeout(
            Duration::from_secs(3),
            run_observed_process(command, observer.clone(), "codex", Duration::from_secs(10)),
        )
        .await
        .unwrap()
        .unwrap();

        assert!(!result.success);
        let count_at_cancel = observer.events.lock().unwrap().len();
        tokio::time::sleep(Duration::from_millis(100)).await;
        let count_after_wait = observer.events.lock().unwrap().len();
        assert_eq!(
            count_at_cancel, count_after_wait,
            "No events must be emitted after cancellation"
        );
    }
}
