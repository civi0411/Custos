use super::DaemonGovernedToolExecutor;
use custos_contracts::{DomainError, PersonaTriagePort};

pub(super) fn risk_rank(r: custos_contracts::RiskLevel) -> u8 {
    match r {
        custos_contracts::RiskLevel::Low => 1,
        custos_contracts::RiskLevel::Medium => 2,
        custos_contracts::RiskLevel::High => 3,
        custos_contracts::RiskLevel::Critical => 4,
    }
}

pub(crate) fn redact_sensitive_json(val: &serde_json::Value) -> serde_json::Value {
    match val {
        serde_json::Value::Object(map) => {
            let mut out = serde_json::Map::with_capacity(map.len());
            for (k, v) in map {
                let lower = k.to_ascii_lowercase();
                if lower.contains("token")
                    || lower.contains("secret")
                    || lower.contains("password")
                    || lower.contains("api_key")
                    || lower.contains("credential")
                    || lower.contains("authorization")
                {
                    out.insert(k.clone(), serde_json::json!("[REDACTED]"));
                } else {
                    out.insert(k.clone(), redact_sensitive_json(v));
                }
            }
            serde_json::Value::Object(out)
        }
        serde_json::Value::Array(arr) => {
            serde_json::Value::Array(arr.iter().map(redact_sensitive_json).collect())
        }
        other => other.clone(),
    }
}

impl DaemonGovernedToolExecutor {
    pub(crate) async fn settle_attempt(
        &self,
        attempt_id: &str,
        receipt_res: Result<custos_contracts::ExecutionReceipt, DomainError>,
    ) -> Result<custos_engine::agent::runtime_port::ToolResult, DomainError> {
        match receipt_res {
            Ok(receipt) => {
                let status = custos_contracts::EffectStatus::from(receipt.status);
                self.outbox
                    .update_effect_status(attempt_id, status, Some(&receipt))?;
                if let Err(settle_err) =
                    custos_engine::contracts::storage::OutboxPort::mark_receipted(
                        &self.outbox,
                        attempt_id,
                        receipt.clone(),
                    )
                    .await
                {
                    let _ = self.outbox.update_effect_status(
                        attempt_id,
                        custos_contracts::EffectStatus::Uncertain,
                        Some(&receipt),
                    );
                    let _ = custos_engine::contracts::storage::OutboxPort::mark_uncertain(
                        &self.outbox,
                        attempt_id,
                    )
                    .await;
                    return Err(DomainError::Validation(format!(
                        "Outbox settlement failed: {settle_err}"
                    )));
                }
                if receipt.status == custos_contracts::ReceiptStatus::Success {
                    Ok(custos_engine::agent::runtime_port::ToolResult::Success(
                        receipt
                            .output_data
                            .unwrap_or(serde_json::json!({ "success": true })),
                    ))
                } else {
                    Ok(custos_engine::agent::runtime_port::ToolResult::Error(
                        receipt
                            .error_message
                            .unwrap_or_else(|| "Execution failed".into()),
                    ))
                }
            }
            Err(err) => {
                let _ = self.outbox.update_effect_status(
                    attempt_id,
                    custos_contracts::EffectStatus::Uncertain,
                    None,
                );
                let _ = custos_engine::contracts::storage::OutboxPort::mark_uncertain(
                    &self.outbox,
                    attempt_id,
                )
                .await;
                Err(err)
            }
        }
    }

    pub(crate) fn build_receipt(
        permit_id: &str,
        action_id: &str,
        status: custos_contracts::ReceiptStatus,
        val: serde_json::Value,
        error_message: Option<String>,
    ) -> custos_contracts::ExecutionReceipt {
        custos_contracts::ExecutionReceipt {
            receipt_id: custos_contracts::new_id("rcpt"),
            permit_id: permit_id.to_string(),
            action_id: action_id.to_string(),
            status,
            output_digest: format!(
                "sha256:{}",
                custos_contracts::digest(val.to_string().as_bytes())
            ),
            output_data: Some(val),
            error_message,
            duration_ms: None,
            executed_at: chrono::Utc::now(),
            assurance: custos_contracts::Assurance::CustosMediated,
        }
    }

    pub(crate) async fn enqueue_pending_approval(
        &self,
        ctx: &custos_engine::agent::runtime_port::InvocationContext,
        action_id: &str,
        action_intent: &custos_contracts::ActionIntent,
        params: &serde_json::Value,
        reason: String,
    ) -> Result<custos_engine::agent::runtime_port::ToolResult, DomainError> {
        let attempt_id = custos_contracts::new_id("att");
        let payload_str = params.to_string();
        let entry = custos_engine::contracts::storage::OutboxEntry {
            id: attempt_id.clone(),
            task_id: ctx.task_id.clone(),
            action_id: action_id.to_string(),
            permit_id: String::new(),
            argument_digest: format!(
                "sha256:{}",
                custos_contracts::digest(payload_str.as_bytes())
            ),
            idempotency_key: Some(format!("{}:{}", ctx.task_id, action_id)),
            status: custos_engine::contracts::storage::OutboxStatus::Pending,
            created_at: chrono::Utc::now(),
            receipt: None,
            recipient: Some(format!("sandbox://{}", action_intent.name)),
            payload_json: Some(payload_str.clone()),
            error_message: Some(reason.clone()),
        };
        custos_engine::contracts::storage::OutboxPort::enqueue(&self.outbox, entry).await?;
        if let Some(ref bus) = self.event_bus {
            let _ = bus.send(crate::api::contexts::DaemonBroadcastEvent::OutboxUpdated {
                id: attempt_id.clone(),
                status: "pending".into(),
            });
        }
        if let Some(persona_id) = ctx
            .actor
            .strip_prefix("persona:")
            .or_else(|| ctx.actor.strip_prefix("persona_sub:"))
        {
            if let Some(ref store) = self.sqlite_store {
                let now = chrono::Utc::now().to_rfc3339();
                let params_preview: String = payload_str.chars().take(480).collect();
                let diff_preview = params
                    .get("diff")
                    .or_else(|| params.get("new_str"))
                    .or_else(|| params.get("command"))
                    .and_then(|v| v.as_str())
                    .map(|s| s.chars().take(480).collect::<String>());
                let risk_label = format!("{:?}", action_intent.risk_level).to_lowercase();
                let item = custos_contracts::oi::PersonaItem {
                    id: custos_contracts::new_id("pitem"),
                    persona_id: persona_id.to_string(),
                    bucket: custos_contracts::oi::PersonaItemBucket::NeedsYou,
                    kind: custos_contracts::oi::PersonaItemKind::PermitApproval,
                    title: format!("Approve '{}' for {}", action_intent.name, persona_id),
                    summary: reason,
                    ask_questions: Vec::new(),
                    source_ref: Some(custos_contracts::oi::PersonaItemSource {
                        source_kind: "outbox_entry".into(),
                        source_id: attempt_id.clone(),
                    }),
                    task_id: Some(ctx.task_id.clone()),
                    run_id: Some(ctx.run_id.clone()),
                    priority: 100,
                    payload_json: serde_json::json!({
                        "attempt_id": attempt_id,
                        "action": action_intent.name,
                        "target": action_intent.target,
                        "risk_level": risk_label,
                        "params_preview": params_preview,
                        "diff_preview": diff_preview,
                    }),
                    created_at: now.clone(),
                    updated_at: now,
                    resolved_at: None,
                };
                let _ = store.personas().upsert_item(&item).await;
                if let Some(ref bus) = self.event_bus {
                    let _ = bus.send(
                        crate::api::contexts::DaemonBroadcastEvent::PersonaItemUpdated {
                            persona_id: persona_id.to_string(),
                            item_id: item.id,
                            bucket: "needs_you".into(),
                        },
                    );
                }
            }
        }
        Ok(custos_engine::agent::runtime_port::ToolResult::PendingApproval { attempt_id })
    }

    pub(crate) async fn enqueue_ask_user_question(
        &self,
        ctx: &custos_engine::agent::runtime_port::InvocationContext,
        params: &serde_json::Value,
    ) -> Result<custos_engine::agent::runtime_port::ToolResult, DomainError> {
        let questions_val = params
            .get("questions")
            .cloned()
            .ok_or_else(|| DomainError::Validation("ask_user requires 'questions' array".into()))?;
        let questions: Vec<custos_contracts::oi::PersonaAskQuestion> =
            serde_json::from_value(questions_val)
                .map_err(|e| DomainError::Validation(format!("Invalid ask_user questions: {e}")))?;
        if questions.is_empty() {
            return Err(DomainError::Validation(
                "ask_user requires at least one question".into(),
            ));
        }
        let attempt_id = custos_contracts::new_id("ask");
        let title = params
            .get("title")
            .and_then(|v| v.as_str())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or("Input needed before continuing")
            .to_string();
        let summary = params
            .get("summary")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();

        if let Some(persona_id) = ctx
            .actor
            .strip_prefix("persona:")
            .or_else(|| ctx.actor.strip_prefix("persona_sub:"))
        {
            if let Some(ref store) = self.sqlite_store {
                let run_meta = store
                    .runs()
                    .get_run(&ctx.run_id)
                    .ok()
                    .flatten()
                    .map(|r| r.metadata)
                    .unwrap_or(serde_json::Value::Null);
                let now = chrono::Utc::now().to_rfc3339();
                let item = custos_contracts::oi::PersonaItem {
                    id: custos_contracts::new_id("pitem"),
                    persona_id: persona_id.to_string(),
                    bucket: custos_contracts::oi::PersonaItemBucket::NeedsYou,
                    kind: custos_contracts::oi::PersonaItemKind::PermitApproval,
                    title,
                    summary,
                    ask_questions: questions,
                    source_ref: Some(custos_contracts::oi::PersonaItemSource {
                        source_kind: "ask_user".into(),
                        source_id: attempt_id.clone(),
                    }),
                    task_id: Some(ctx.task_id.clone()),
                    run_id: Some(ctx.run_id.clone()),
                    priority: 100,
                    payload_json: serde_json::json!({
                        "action": "ask_user",
                        "room_id": run_meta.get("room_id"),
                        "workspace_id": run_meta.get("workspace_id"),
                    }),
                    created_at: now.clone(),
                    updated_at: now,
                    resolved_at: None,
                };
                let _ = store.personas().upsert_item(&item).await;
                if let Some(ref bus) = self.event_bus {
                    let _ = bus.send(
                        crate::api::contexts::DaemonBroadcastEvent::PersonaItemUpdated {
                            persona_id: persona_id.to_string(),
                            item_id: item.id,
                            bucket: "needs_you".into(),
                        },
                    );
                }
            }
        }
        Ok(custos_engine::agent::runtime_port::ToolResult::PendingApproval { attempt_id })
    }
}

#[async_trait::async_trait]
impl custos_engine::contracts::ToolGate for DaemonGovernedToolExecutor {
    async fn dispatch(
        &self,
        action: &custos_contracts::Action,
    ) -> Result<custos_engine::contracts::ExecutionResult, DomainError> {
        self.dispatch_for_task("task_default", action, "daemon_governed_gate")
            .await
    }

    async fn dispatch_for_task(
        &self,
        task_id: &str,
        action: &custos_contracts::Action,
        actor: &str,
    ) -> Result<custos_engine::contracts::ExecutionResult, DomainError> {
        use custos_engine::agent::runtime_port::{
            GovernedToolExecutor, InvocationContext, ToolResult,
        };
        let ctx = InvocationContext {
            task_id: task_id.to_string(),
            run_id: custos_contracts::new_id("run"),
            actor: actor.to_string(),
            scope: None,
        };
        self.authorize(&ctx, &action.name, &action.parameters)
            .await?;
        let res = self.execute(&ctx, &action.name, &action.parameters).await?;
        match res {
            ToolResult::Success(val) => Ok(custos_engine::contracts::ExecutionResult {
                success: true,
                output: val,
                permit_id: None,
                evidence: None,
                receipt: None,
            }),
            ToolResult::PendingApproval { attempt_id } => {
                Ok(custos_engine::contracts::ExecutionResult {
                    success: false,
                    output: serde_json::json!({ "pending_approval": attempt_id }),
                    permit_id: None,
                    evidence: None,
                    receipt: None,
                })
            }
            ToolResult::Error(err) => Ok(custos_engine::contracts::ExecutionResult {
                success: false,
                output: serde_json::json!({ "error": err }),
                permit_id: None,
                evidence: None,
                receipt: None,
            }),
        }
    }
}

#[async_trait::async_trait]
impl custos_integrations::mcp::McpToolGate for DaemonGovernedToolExecutor {
    async fn authorize(
        &self,
        namespaced_tool: &str,
        arguments_digest: &str,
        ctx: &custos_integrations::mcp::ToolCallContext,
    ) -> Result<(), DomainError> {
        let explicit_permit = ctx
            .permit_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());
        let is_dangerous =
            custos_integrations::mcp::security::is_dangerous_tool_pattern(namespaced_tool);
        if is_dangerous && explicit_permit.is_none() {
            return Err(DomainError::Unauthorized(format!(
                "Tool '{namespaced_tool}' requires explicit permit"
            )));
        }
        if let Some(permit_id) = explicit_permit {
            let verified = self
                .sqlite_store
                .as_ref()
                .map(|store| {
                    store
                        .authority()
                        .consume_mcp_permit(permit_id, arguments_digest)
                })
                .unwrap_or(false);
            if !verified {
                return Err(DomainError::Unauthorized(format!(
                    "Permit '{permit_id}' for '{namespaced_tool}' is invalid, digest-mismatched, or already consumed"
                )));
            }
        }
        Ok(())
    }
}
