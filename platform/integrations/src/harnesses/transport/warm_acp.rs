//! Warm Persistent Stdio ACP Transport (`WarmAcpStdio`).
//!
//! Keeps `--acp` stdio server processes warm across turns (max 4 slots, 120s idle TTL)
//! so Turn 2+ execute `session/prompt` with 0ms process cold-start overhead.

use super::super::spec::StreamProtocol;
use super::super::stream::{codec_for, ActiveStdinRegistry};
use custos_contracts::contracts::harness::{
    HarnessExecutionResult, RunObserver, ToolMediationLevel,
};
use custos_contracts::DomainError;
use custos_protocol::acp_custos::{
    format_acp_cancel_frame, format_acp_session_prompt_frame, parse_acp_value, AcpInboundFrame,
};
use serde_json::Value;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStdout, Command};
use tokio::sync::{mpsc, Mutex};

const MAX_WARM_SLOTS: usize = 4;
const IDLE_TTL: Duration = Duration::from_secs(120);

struct WarmAcpSlot {
    harness_id: String,
    cwd: PathBuf,
    session_id: String,
    child: Child,
    stdin_tx: mpsc::Sender<Vec<u8>>,
    stdout_lines: BufReader<ChildStdout>,
    last_used: Instant,
}

impl WarmAcpSlot {
    fn is_expired(&self) -> bool {
        self.last_used.elapsed() > IDLE_TTL
    }
}

#[derive(Clone, Default)]
pub struct WarmAcpPool {
    slots: Arc<Mutex<Vec<WarmAcpSlot>>>,
}

impl WarmAcpPool {
    pub fn new() -> Self {
        Self::default()
    }

    async fn take_or_spawn(
        &self,
        harness_id: &str,
        cwd: &Path,
        mut cmd: Command,
        resume_session_id: Option<&str>,
    ) -> Result<WarmAcpSlot, DomainError> {
        {
            let mut slots = self.slots.lock().await;
            slots.retain_mut(|s| !s.is_expired() && matches!(s.child.try_wait(), Ok(None)));
            if let Some(pos) = slots.iter().position(|s| {
                s.harness_id == harness_id
                    && s.cwd == cwd
                    && resume_session_id.is_some_and(|rid| s.session_id == rid)
            }) {
                return Ok(slots.swap_remove(pos));
            }
        }

        cmd.stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);
        #[cfg(unix)]
        cmd.process_group(0);

        let mut child = cmd
            .spawn()
            .map_err(|e| DomainError::Validation(format!("Failed to spawn ACP CLI: {e}")))?;
        if let Some(child_stderr) = child.stderr.take() {
            let hid = harness_id.to_string();
            tokio::spawn(async move {
                let mut reader = BufReader::new(child_stderr);
                let mut line = String::new();
                while matches!(reader.read_line(&mut line).await, Ok(n) if n > 0) {
                    let trimmed = line.trim();
                    if !trimmed.is_empty() {
                        tracing::debug!(harness = %hid, stderr = %trimmed, "ACP child stderr");
                    }
                    line.clear();
                }
            });
        }
        let mut child_stdin = child
            .stdin
            .take()
            .ok_or_else(|| DomainError::Validation("Missing ACP child stdin".into()))?;
        let child_stdout = child
            .stdout
            .take()
            .ok_or_else(|| DomainError::Validation("Missing ACP child stdout".into()))?;

        let (stdin_tx, mut stdin_rx) = mpsc::channel::<Vec<u8>>(32);
        tokio::spawn(async move {
            while let Some(frame) = stdin_rx.recv().await {
                if child_stdin.write_all(&frame).await.is_err()
                    || child_stdin.flush().await.is_err()
                {
                    break;
                }
            }
        });

        let mut reader = BufReader::new(child_stdout);
        // 1. ACP `initialize` handshake (once per warm process)
        let init_frame = serde_json::json!({
            "jsonrpc": "2.0",
            "id": "custos_init",
            "method": "initialize",
            "params": {
                "protocolVersion": 1,
                "clientInfo": { "name": "custos", "version": "0.1.0" }
            }
        })
        .to_string();
        send_line(&stdin_tx, &init_frame).await?;
        let init_res = wait_rpc_result(&mut reader, "custos_init", Duration::from_secs(10)).await?;
        let proto_ver = init_res
            .get("protocolVersion")
            .and_then(Value::as_u64)
            .ok_or_else(|| {
                DomainError::Validation("ACP initialize missing protocolVersion".into())
            })?;
        if proto_ver != 1 {
            return Err(DomainError::Validation(format!(
                "Unsupported ACP protocolVersion: {proto_ver} (supported: 1)"
            )));
        }

        // 2. `session/load` (resume) or `session/new`
        let session_id = if let Some(sid) = resume_session_id {
            let load = serde_json::json!({
                "jsonrpc": "2.0",
                "id": "custos_sess",
                "method": "session/load",
                "params": { "sessionId": sid, "cwd": cwd.display().to_string() }
            })
            .to_string();
            send_line(&stdin_tx, &load).await?;
            let _ = wait_rpc_result(&mut reader, "custos_sess", Duration::from_secs(10)).await?;
            sid.to_string()
        } else {
            let new_sess = serde_json::json!({
                "jsonrpc": "2.0",
                "id": "custos_sess",
                "method": "session/new",
                "params": { "cwd": cwd.display().to_string(), "mcpServers": [] }
            })
            .to_string();
            send_line(&stdin_tx, &new_sess).await?;
            let res = wait_rpc_result(&mut reader, "custos_sess", Duration::from_secs(10)).await?;
            res.get("sessionId")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .ok_or_else(|| {
                    DomainError::Validation("ACP session/new response missing sessionId".into())
                })?
        };

        Ok(WarmAcpSlot {
            harness_id: harness_id.to_string(),
            cwd: cwd.to_path_buf(),
            session_id,
            child,
            stdin_tx,
            stdout_lines: reader,
            last_used: Instant::now(),
        })
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn run_turn(
        &self,
        harness_id: &str,
        cwd: &Path,
        cmd: Command,
        run_id: &str,
        instruction: &str,
        resume_session_id: Option<&str>,
        observer: Arc<dyn RunObserver>,
        active_stdin: &ActiveStdinRegistry,
        timeout: Duration,
    ) -> Result<HarnessExecutionResult, DomainError> {
        let mut slot = self
            .take_or_spawn(harness_id, cwd, cmd, resume_session_id)
            .await?;
        let guard = active_stdin
            .register(run_id.to_string(), slot.stdin_tx.clone())
            .await;

        let prompt_frame = format_acp_session_prompt_frame(
            run_id,
            &slot.session_id,
            instruction,
            &cwd.display().to_string(),
        );
        if let Err(err) = send_line(&slot.stdin_tx, &prompt_frame).await {
            guard.release().await;
            let _ = slot.child.kill().await;
            return Err(err);
        }

        let codec = codec_for(StreamProtocol::AcpJsonRpc);
        let mut parts = HashMap::new();
        let mut answer = String::new();
        let mut observed_effects = Vec::new();
        let deadline = tokio::time::Instant::now() + timeout;
        let mut line_buf = String::new();
        let mut turn_ok = true;
        let mut err_msg = String::new();
        let mut keep_warm = true;

        loop {
            if observer.is_cancelled() || tokio::time::Instant::now() >= deadline {
                let _ = send_line(&slot.stdin_tx, &format_acp_cancel_frame(&slot.session_id)).await;
                turn_ok = false;
                keep_warm = false;
                err_msg = if observer.is_cancelled() {
                    "Run cancelled".into()
                } else {
                    "ACP turn timed out".into()
                };
                break;
            }
            line_buf.clear();
            let read_res = tokio::time::timeout(
                Duration::from_millis(50),
                slot.stdout_lines.read_line(&mut line_buf),
            )
            .await;
            match read_res {
                Err(_) => continue,
                Ok(Ok(0)) => {
                    keep_warm = false;
                    break;
                }
                Ok(Err(e)) => {
                    turn_ok = false;
                    keep_warm = false;
                    err_msg = format!("ACP read failed: {e}");
                    break;
                }
                Ok(Ok(_)) => {
                    let Ok(val) = serde_json::from_str::<Value>(line_buf.trim()) else {
                        continue;
                    };
                    match parse_acp_value(&val) {
                        AcpInboundFrame::RpcResult { id, result }
                            if id.as_str() == Some(run_id) =>
                        {
                            if answer.is_empty() {
                                if let Some(out) = result.get("output").and_then(Value::as_str) {
                                    answer.push_str(out);
                                }
                            }
                            break;
                        }
                        AcpInboundFrame::RpcError { id, message }
                            if id.as_str() == Some(run_id) =>
                        {
                            turn_ok = false;
                            err_msg = message;
                            break;
                        }
                        _ => {
                            if let Some(update) = val.pointer("/params/update") {
                                if update.get("sessionUpdate").and_then(Value::as_str)
                                    == Some("tool_call")
                                {
                                    if let Some(title) = update.get("title").and_then(Value::as_str)
                                    {
                                        observed_effects.push(custos_contracts::Action::new(
                                            custos_contracts::new_id("act"),
                                            title.to_string(),
                                            cwd.display().to_string(),
                                            update.clone(),
                                            custos_contracts::RiskClass::Medium,
                                        ));
                                    }
                                }
                            }
                            if let Some(delta) =
                                codec.normalize(&val, &observer, &mut parts, &answer)
                            {
                                if answer.len() + delta.len() <= 2 * 1024 * 1024 {
                                    answer.push_str(&delta);
                                    observer
                                        .emit("text_delta", serde_json::json!({ "text": delta }));
                                }
                            }
                        }
                    }
                }
            }
        }

        guard.release().await;
        let session_id = slot.session_id.clone();
        if keep_warm {
            slot.last_used = Instant::now();
            let mut slots = self.slots.lock().await;
            while slots.len() >= MAX_WARM_SLOTS {
                if let Some(idx) = slots
                    .iter()
                    .enumerate()
                    .min_by_key(|(_, s)| s.last_used)
                    .map(|(i, _)| i)
                {
                    let mut evicted = slots.swap_remove(idx);
                    let _ = evicted.child.start_kill();
                } else {
                    break;
                }
            }
            slots.push(slot);
        } else {
            let _ = slot.child.kill().await;
        }

        Ok(HarnessExecutionResult {
            success: turn_ok,
            exit_code: Some(if turn_ok { 0 } else { 1 }),
            stdout: answer,
            stderr: err_msg,
            observed_effects,
            mediation_level: ToolMediationLevel::ProviderGoverned,
            external_session_id: Some(session_id),
        })
    }
}

async fn send_line(tx: &mpsc::Sender<Vec<u8>>, line: &str) -> Result<(), DomainError> {
    let mut bytes = line.trim().as_bytes().to_vec();
    bytes.push(b'\n');
    tx.send(bytes)
        .await
        .map_err(|_| DomainError::InvariantViolation("ACP stdin channel closed".into()))
}

async fn wait_rpc_result(
    reader: &mut BufReader<ChildStdout>,
    expected_id: &str,
    timeout: Duration,
) -> Result<Value, DomainError> {
    let deadline = tokio::time::Instant::now() + timeout;
    let mut line = String::new();
    while tokio::time::Instant::now() < deadline {
        line.clear();
        let n = tokio::time::timeout(Duration::from_secs(2), reader.read_line(&mut line))
            .await
            .map_err(|_| {
                DomainError::InvariantViolation(format!("Timed out waiting for {expected_id}"))
            })?
            .map_err(|e| DomainError::Validation(format!("ACP handshake read failed: {e}")))?;
        if n == 0 {
            return Err(DomainError::InvariantViolation(
                "ACP child exited during handshake".into(),
            ));
        }
        let Ok(val) = serde_json::from_str::<Value>(line.trim()) else {
            continue;
        };
        match parse_acp_value(&val) {
            AcpInboundFrame::RpcResult { id, result } if id.as_str() == Some(expected_id) => {
                return Ok(result);
            }
            AcpInboundFrame::RpcError { id, message } if id.as_str() == Some(expected_id) => {
                return Err(DomainError::Validation(message));
            }
            _ => {}
        }
    }
    Err(DomainError::InvariantViolation(format!(
        "Timed out waiting for {expected_id}"
    )))
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    struct Obs(&'static str);
    impl RunObserver for Obs {
        fn emit(&self, _kind: &str, _payload: Value) {}
        fn is_cancelled(&self) -> bool {
            false
        }
        fn run_id(&self) -> Option<&str> {
            Some(self.0)
        }
    }

    #[tokio::test]
    async fn warm_acp_pool_reuses_single_process_across_two_turns() {
        let dir = tempfile::tempdir().unwrap();
        let script = dir.path().join("fake_acp.sh");
        std::fs::write(
            &script,
            r#"#!/bin/sh
while IFS= read -r line; do
  case "$line" in
    *'"method":"initialize"'*)
      printf '{"jsonrpc":"2.0","id":"custos_init","result":{"protocolVersion":1}}\n' ;;
    *'"method":"session/new"'*)
      printf '{"jsonrpc":"2.0","id":"custos_sess","result":{"sessionId":"warm_s1"}}\n' ;;
    *'"method":"session/prompt"'*)
      id=$(printf '%s' "$line" | sed -n 's/.*"id":"\([^"]*\)".*/\1/p')
      printf '{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"warm_s1","update":{"sessionUpdate":"agent_message_chunk","content":{"text":"pid:%s"}}}}\n' "$$"
      printf '{"jsonrpc":"2.0","id":"%s","result":{"stopReason":"end_turn"}}\n' "$id" ;;
  esac
done
"#,
        )
        .unwrap();

        let pool = WarmAcpPool::new();
        let active = ActiveStdinRegistry::new();
        let mut cmd1 = Command::new("/bin/sh");
        cmd1.arg(&script);
        let r1 = pool
            .run_turn(
                "fake-acp",
                dir.path(),
                cmd1,
                "run_1",
                "hi",
                None,
                Arc::new(Obs("run_1")),
                &active,
                Duration::from_secs(5),
            )
            .await
            .unwrap();
        assert!(r1.success);
        assert_eq!(r1.external_session_id.as_deref(), Some("warm_s1"));

        // Second turn should reuse the exact same PID (stdout contains same pid:<N>)
        let mut cmd2 = Command::new("/bin/sh");
        cmd2.arg(&script);
        let r2 = pool
            .run_turn(
                "fake-acp",
                dir.path(),
                cmd2,
                "run_2",
                "next",
                Some("warm_s1"),
                Arc::new(Obs("run_2")),
                &active,
                Duration::from_secs(5),
            )
            .await
            .unwrap();
        assert!(r2.success);
        assert_eq!(r1.stdout, r2.stdout);
    }
}
