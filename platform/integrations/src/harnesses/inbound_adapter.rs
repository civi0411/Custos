//! Tier 1 Inbound Protocol Agent Adapter (ACP/A2A over WebSocket/Channel).
//!
//! Bridges connected external or standalone Custos agents into [`AgentRuntimePort`]
//! without requiring any Ring 0–2 code changes.

use async_trait::async_trait;
use custos_contracts::contracts::harness::{
    AgentRuntimePort, HarnessExecutionResult, HarnessProfile, RunObserver, ToolMediationLevel,
};
use custos_contracts::{
    new_id, ActionIntent, AgentRegistrationSpec, ContextPack, DomainError, WorkerRun,
};
use custos_protocol::acp_custos::{
    format_acp_cancel_frame, format_acp_session_prompt_frame, parse_acp_value, AcpInboundFrame,
};
use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;
use tokio::sync::{mpsc, oneshot, RwLock};

struct ActiveInboundRun {
    session_id: String,
    observer: Arc<dyn RunObserver>,
    answer: String,
    completion_tx: Option<oneshot::Sender<HarnessExecutionResult>>,
}

/// [`AgentRuntimePort`] implementation backed by a live bidirectional JSON-RPC channel
/// (typically `/ws/agent`).
pub struct InboundProtocolAgentAdapter {
    spec: AgentRegistrationSpec,
    outbound_tx: mpsc::UnboundedSender<String>,
    active_runs: Arc<RwLock<HashMap<String, ActiveInboundRun>>>,
}

impl InboundProtocolAgentAdapter {
    pub fn new(spec: AgentRegistrationSpec, outbound_tx: mpsc::UnboundedSender<String>) -> Self {
        Self {
            spec,
            outbound_tx,
            active_runs: Arc::new(RwLock::new(HashMap::new())),
        }
    }

    pub fn spec(&self) -> &AgentRegistrationSpec {
        &self.spec
    }

    /// Processes a single JSON-RPC 2.0 line received from the remote Tier 1 agent.
    pub async fn handle_inbound_line(&self, line: &str) -> Result<(), DomainError> {
        let val: serde_json::Value = serde_json::from_str(line.trim())
            .map_err(|e| DomainError::Validation(format!("Invalid inbound ACP JSON frame: {e}")))?;
        match parse_acp_value(&val) {
            AcpInboundFrame::RpcResult { id, result } => {
                let run_id = id.as_str().unwrap_or("").to_string();
                let mut guard = self.active_runs.write().await;
                if let Some(mut entry) = guard.remove(&run_id) {
                    let stdout = result
                        .get("output")
                        .and_then(|v| v.as_str())
                        .map(str::to_string)
                        .unwrap_or_else(|| entry.answer.clone());
                    if let Some(tx) = entry.completion_tx.take() {
                        let _ = tx.send(HarnessExecutionResult {
                            success: true,
                            exit_code: Some(0),
                            stdout,
                            stderr: String::new(),
                            external_session_id: Some(entry.session_id),
                            observed_effects: Vec::new(),
                            mediation_level: ToolMediationLevel::CustosMediated,
                        });
                    }
                }
            }
            AcpInboundFrame::RpcError { id, message } => {
                let run_id = id.as_str().unwrap_or("").to_string();
                let mut guard = self.active_runs.write().await;
                if let Some(mut entry) = guard.remove(&run_id) {
                    if let Some(tx) = entry.completion_tx.take() {
                        let _ = tx.send(HarnessExecutionResult {
                            success: false,
                            exit_code: Some(1),
                            stdout: entry.answer,
                            stderr: message,
                            external_session_id: Some(entry.session_id),
                            observed_effects: Vec::new(),
                            mediation_level: ToolMediationLevel::CustosMediated,
                        });
                    }
                }
            }
            _ => {
                let target_run = val
                    .pointer("/params/runId")
                    .or_else(|| val.pointer("/params/sessionId"))
                    .and_then(|v| v.as_str())
                    .map(str::to_string);
                let mut guard = self.active_runs.write().await;
                let entry = if let Some(ref key) = target_run {
                    guard.values_mut().find(|r| &r.session_id == key)
                } else {
                    guard.values_mut().next()
                };
                if let Some(run) = entry {
                    if let Some(delta) = super::stream::acp::normalize_acp(&val, &run.observer) {
                        run.answer.push_str(&delta);
                        run.observer
                            .emit("text_delta", serde_json::json!({ "text": delta }));
                    }
                }
            }
        }
        Ok(())
    }
}

#[async_trait]
impl AgentRuntimePort for InboundProtocolAgentAdapter {
    fn harness_id(&self) -> &str {
        &self.spec.harness_id
    }

    fn profile(&self) -> HarnessProfile {
        let mut profile =
            HarnessProfile::new(&self.spec.harness_id, ToolMediationLevel::CustosMediated);
        profile.supports_steer = self.spec.supports_steer;
        profile.supports_cancel = self.spec.supports_cancel;
        profile
    }

    async fn execute_turn(
        &self,
        _worker_run: &WorkerRun,
        _context_pack: &ContextPack,
    ) -> Result<Vec<ActionIntent>, DomainError> {
        Err(DomainError::Validation(
            "InboundProtocolAgentAdapter executes via run_native_resumable".into(),
        ))
    }

    async fn run_native_resumable(
        &self,
        instruction: &str,
        cwd: &Path,
        resume_session_id: Option<&str>,
        observer: Arc<dyn RunObserver>,
    ) -> Result<HarnessExecutionResult, DomainError> {
        let run_id = observer
            .run_id()
            .map(str::to_string)
            .unwrap_or_else(|| new_id("acp_run"));
        let session_id = resume_session_id
            .map(str::to_string)
            .unwrap_or_else(|| new_id("acp_sess"));
        let (tx, rx) = oneshot::channel();
        {
            let mut guard = self.active_runs.write().await;
            guard.insert(
                run_id.clone(),
                ActiveInboundRun {
                    session_id: session_id.clone(),
                    observer: observer.clone(),
                    answer: String::new(),
                    completion_tx: Some(tx),
                },
            );
        }

        let prompt_frame = format_acp_session_prompt_frame(
            &run_id,
            &session_id,
            instruction,
            &cwd.display().to_string(),
        );
        if self.outbound_tx.send(prompt_frame).is_err() {
            self.active_runs.write().await.remove(&run_id);
            return Err(DomainError::InvariantViolation(format!(
                "Inbound agent '{}' transport disconnected",
                self.spec.harness_id
            )));
        }

        rx.await.map_err(|_| {
            DomainError::InvariantViolation(format!(
                "Inbound agent '{}' closed before completing run '{}'",
                self.spec.harness_id, run_id
            ))
        })
    }

    async fn cancel_run(&self, run_id: &str) -> Result<(), DomainError> {
        let session_id = {
            let guard = self.active_runs.read().await;
            guard
                .get(run_id)
                .map(|r| r.session_id.clone())
                .unwrap_or_else(|| run_id.to_string())
        };
        let frame = format_acp_cancel_frame(&session_id);
        let _ = self.outbound_tx.send(frame);
        Ok(())
    }

    async fn steer_run(&self, run_id: &str, guidance: &str) -> Result<(), DomainError> {
        let frame = super::stream::acp::format_acp_steer_frame(run_id, guidance);
        self.outbound_tx
            .send(frame)
            .map_err(|_| DomainError::InvariantViolation("Inbound agent disconnected".into()))
    }

    async fn send_protocol_response(
        &self,
        _run_id: &str,
        json_rpc_line: &str,
    ) -> Result<bool, DomainError> {
        Ok(self
            .outbound_tx
            .send(json_rpc_line.trim().to_string())
            .is_ok())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TestObs;
    impl RunObserver for TestObs {
        fn emit(&self, _kind: &str, _payload: serde_json::Value) {}
        fn is_cancelled(&self) -> bool {
            false
        }
        fn run_id(&self) -> Option<&str> {
            Some("run_acp_1")
        }
    }

    #[tokio::test]
    async fn inbound_adapter_dispatches_prompt_and_resolves_result() {
        let (tx, mut rx) = mpsc::unbounded_channel();
        let adapter = Arc::new(InboundProtocolAgentAdapter::new(
            AgentRegistrationSpec {
                harness_id: "custos-ext".into(),
                display_name: "Custos External".into(),
                description: "Test ACP agent".into(),
                version: "0.1.0".into(),
                capabilities: vec![],
                supports_steer: true,
                supports_cancel: true,
                supports_artifacts: true,
                supports_claims: true,
            },
            tx,
        ));
        let run_adapter = adapter.clone();
        let handle = tokio::spawn(async move {
            run_adapter
                .run_native_resumable("hello", Path::new("."), None, Arc::new(TestObs))
                .await
        });

        let sent = rx.recv().await.unwrap();
        assert!(sent.contains("\"method\":\"session/prompt\""));
        adapter
            .handle_inbound_line(
                r#"{"jsonrpc":"2.0","method":"session/update","params":{"update":{"sessionUpdate":"agent_message_chunk","content":{"text":"done!"}}}}"#,
            )
            .await
            .unwrap();
        adapter
            .handle_inbound_line(
                r#"{"jsonrpc":"2.0","id":"run_acp_1","result":{"stopReason":"end_turn"}}"#,
            )
            .await
            .unwrap();

        let res = handle.await.unwrap().unwrap();
        assert!(res.success);
        assert_eq!(res.stdout, "done!");
    }
}
