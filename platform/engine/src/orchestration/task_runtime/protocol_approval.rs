use super::*;
use custos_contracts::contracts::harness::RunObserver;

#[derive(Debug, Clone)]
pub struct PendingProtocolApproval {
    pub run_id: String,
    pub harness_id: String,
    pub rpc_id: serde_json::Value,
    pub allow_option_id: Option<String>,
    pub reject_option_id: Option<String>,
}

pub(super) struct ProtocolApprovalObserver {
    pub(super) inner: Arc<dyn RunObserver>,
    pub(super) run_id: String,
    pub(super) harness_id: String,
    pub(super) pending: Arc<std::sync::RwLock<HashMap<String, PendingProtocolApproval>>>,
    pub(super) emitted_artifacts: Arc<std::sync::Mutex<Vec<serde_json::Value>>>,
    pub(super) submitted_claims: Arc<std::sync::Mutex<Vec<serde_json::Value>>>,
}

impl RunObserver for ProtocolApprovalObserver {
    fn emit(&self, kind: &str, payload: serde_json::Value) {
        match kind {
            "approval_request" => {
                if let (Some(req_id), Some(rpc_id)) = (
                    payload.get("request_id").and_then(|v| v.as_str()),
                    payload.get("rpc_id").filter(|v| !v.is_null()),
                ) {
                    let (allow_opt, reject_opt) =
                        extract_acp_permission_options(payload.get("options"));
                    if let Ok(mut guard) = self.pending.write() {
                        guard.insert(
                            req_id.to_string(),
                            PendingProtocolApproval {
                                run_id: self.run_id.clone(),
                                harness_id: self.harness_id.clone(),
                                rpc_id: rpc_id.clone(),
                                allow_option_id: allow_opt,
                                reject_option_id: reject_opt,
                            },
                        );
                    }
                }
            }
            "artifact_emitted" => {
                if let Ok(mut guard) = self.emitted_artifacts.lock() {
                    guard.push(payload.clone());
                }
            }
            "claim_submitted" => {
                if let Ok(mut guard) = self.submitted_claims.lock() {
                    guard.push(payload.clone());
                }
            }
            _ => {}
        }
        self.inner.emit(kind, payload);
    }

    fn is_cancelled(&self) -> bool {
        self.inner.is_cancelled()
    }

    fn run_id(&self) -> Option<&str> {
        self.inner.run_id()
    }
}

fn extract_acp_permission_options(
    options: Option<&serde_json::Value>,
) -> (Option<String>, Option<String>) {
    let mut allow_opt = None;
    let mut reject_opt = None;
    if let Some(arr) = options.and_then(|v| v.as_array()) {
        for opt in arr {
            let opt_id = opt
                .get("optionId")
                .or_else(|| opt.get("id"))
                .and_then(|v| v.as_str());
            let kind = opt.get("kind").and_then(|v| v.as_str()).unwrap_or("");
            if let Some(id) = opt_id {
                if allow_opt.is_none() && (kind.starts_with("allow") || kind.is_empty()) {
                    allow_opt = Some(id.to_string());
                } else if reject_opt.is_none() && kind.starts_with("reject") {
                    reject_opt = Some(id.to_string());
                }
            }
        }
    }
    (allow_opt, reject_opt)
}

impl TaskRuntime {
    pub async fn forward_protocol_response(
        &self,
        run_id: &str,
        json_rpc_line: &str,
    ) -> Result<bool, DomainError> {
        let harness_id = {
            let runs = self.active_runs.read().await;
            runs.get(run_id)
                .and_then(|r| r.metadata.get("harness_id"))
                .and_then(|v| v.as_str())
                .map(str::to_string)
        };
        if let Ok(harness) = self.resolve_harness(harness_id.as_deref()) {
            if harness
                .send_protocol_response(run_id, json_rpc_line)
                .await?
            {
                return Ok(true);
            }
        }
        for harness in self.harnesses.values() {
            if harness
                .send_protocol_response(run_id, json_rpc_line)
                .await?
            {
                return Ok(true);
            }
        }
        Ok(false)
    }

    pub async fn resolve_protocol_approval(
        &self,
        request_id: &str,
        allow: bool,
    ) -> Result<bool, DomainError> {
        let pending = self
            .pending_protocol_approvals
            .write()
            .ok()
            .and_then(|mut guard| guard.remove(request_id));
        let Some(entry) = pending else {
            return Ok(false);
        };
        let selected = if allow {
            entry.allow_option_id.or_else(|| Some("allow_once".into()))
        } else {
            entry.reject_option_id
        };
        let result = match selected {
            Some(option_id) => serde_json::json!({
                "outcome": { "outcome": "selected", "optionId": option_id }
            }),
            None => serde_json::json!({ "outcome": { "outcome": "cancelled" } }),
        };
        let frame = serde_json::json!({
            "jsonrpc": "2.0",
            "id": entry.rpc_id,
            "result": result,
        })
        .to_string();
        let harness = self.resolve_harness(Some(&entry.harness_id))?;
        harness.send_protocol_response(&entry.run_id, &frame).await
    }
}
