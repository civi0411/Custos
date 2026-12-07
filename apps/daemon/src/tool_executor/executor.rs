use super::boss_delegation::boss_and_read_tool_schemas;
use super::copilot_tools::native_copilot_tool_schemas;
use super::gate::redact_sensitive_json;
use super::parsing::{parse_tool_invocation, parse_tool_with_registry};
use custos_contracts::{DomainError, PersonaRegistryPort};
use custos_integrations::sandbox::SovereignDeveloperAdapter;
use std::path::PathBuf;
use std::sync::{Arc, OnceLock, Weak};

/// Concrete tool executor for GovernedAgentRuntime & TaskRuntime wiring
/// SovereignDeveloperAdapter, McpFederationHub, DomainPackRegistry, and WorkspaceCoordinator.
pub struct DaemonGovernedToolExecutor {
    developer_adapter: Arc<SovereignDeveloperAdapter>,
    pub(crate) kernel: Arc<dyn custos_engine::contracts::kernel::KernelPort>,
    pub(crate) outbox: custos_storage::repositories::outbox::OutboxRepository,
    pub(crate) mcp_hub: Option<Arc<custos_integrations::mcp::McpFederationHub>>,
    pack_registry: Option<Arc<custos_engine::DomainPackRegistry>>,
    supervision: Option<Arc<dyn custos_engine::contracts::supervision::SupervisionTraceSink>>,
    pub(crate) sqlite_store: Option<Arc<custos_storage::SqliteTaskStore>>,
    pub(crate) event_bus: Option<crate::api::contexts::GlobalEventBus>,
    pub(crate) workspace_coordinator: Option<Arc<custos_engine::workspace::WorkspaceCoordinator>>,
    pub(crate) workflow: OnceLock<Weak<dyn custos_contracts::WorkflowPort>>,
}

fn risk_rank(r: custos_contracts::RiskLevel) -> u8 {
    match r {
        custos_contracts::RiskLevel::Low => 1,
        custos_contracts::RiskLevel::Medium => 2,
        custos_contracts::RiskLevel::High => 3,
        custos_contracts::RiskLevel::Critical => 4,
    }
}

impl DaemonGovernedToolExecutor {
    pub fn new(
        developer_adapter: Arc<SovereignDeveloperAdapter>,
        kernel: Arc<dyn custos_engine::contracts::kernel::KernelPort>,
        outbox: custos_storage::repositories::outbox::OutboxRepository,
    ) -> Self {
        Self {
            developer_adapter,
            kernel,
            outbox,
            mcp_hub: None,
            pack_registry: None,
            supervision: None,
            sqlite_store: None,
            event_bus: None,
            workspace_coordinator: None,
            workflow: OnceLock::new(),
        }
    }

    pub fn attach_workflow(&self, wf: &Arc<dyn custos_contracts::WorkflowPort>) {
        let _ = self.workflow.set(Arc::downgrade(wf));
    }

    pub fn with_mcp_hub(mut self, hub: Arc<custos_integrations::mcp::McpFederationHub>) -> Self {
        self.mcp_hub = Some(hub);
        self
    }

    pub fn with_pack_registry(mut self, registry: Arc<custos_engine::DomainPackRegistry>) -> Self {
        self.pack_registry = Some(registry);
        self
    }

    pub fn with_supervision(
        mut self,
        sink: Arc<dyn custos_engine::contracts::supervision::SupervisionTraceSink>,
    ) -> Self {
        self.supervision = Some(sink);
        self
    }

    pub fn with_sqlite_store(mut self, store: Arc<custos_storage::SqliteTaskStore>) -> Self {
        self.sqlite_store = Some(store);
        self
    }

    pub fn with_event_bus(mut self, bus: crate::api::contexts::GlobalEventBus) -> Self {
        self.event_bus = Some(bus);
        self
    }

    pub fn with_workspace_coordinator(
        mut self,
        coord: Arc<custos_engine::workspace::WorkspaceCoordinator>,
    ) -> Self {
        self.workspace_coordinator = Some(coord);
        self
    }

    pub fn parse_tool_invocation(
        name: &str,
        params: &serde_json::Value,
    ) -> Result<(String, custos_contracts::RiskLevel, String), DomainError> {
        parse_tool_invocation(name, params)
    }

    pub fn parse_tool_with_registry(
        name: &str,
        params: &serde_json::Value,
        registry: Option<&custos_engine::DomainPackRegistry>,
    ) -> Result<(String, custos_contracts::RiskLevel, String), DomainError> {
        parse_tool_with_registry(name, params, registry)
    }

    async fn resolve_run_developer_adapter(
        &self,
        ctx: &custos_engine::agent::runtime_port::InvocationContext,
    ) -> Result<Arc<SovereignDeveloperAdapter>, DomainError> {
        let Some(ref store) = self.sqlite_store else {
            return Ok(self.developer_adapter.clone());
        };
        let Some(run) = store.runs().get_run(&ctx.run_id)? else {
            return Ok(self.developer_adapter.clone());
        };
        if let Some(lease_path) = run
            .metadata
            .get("lease_path")
            .and_then(|v| v.as_str())
            .filter(|s| !s.trim().is_empty())
        {
            return Ok(Arc::new(SovereignDeveloperAdapter::new(PathBuf::from(
                lease_path,
            ))));
        }
        if let Some(ws_root) = run
            .metadata
            .get("workspace_root")
            .and_then(|v| v.as_str())
            .filter(|s| !s.trim().is_empty())
        {
            return Ok(Arc::new(SovereignDeveloperAdapter::new(PathBuf::from(
                ws_root,
            ))));
        }
        if let (Some(ws_id_str), Some(ref coord)) = (
            run.metadata
                .get("workspace_id")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty()),
            &self.workspace_coordinator,
        ) {
            let ws_id = custos_contracts::WorkspaceId::new(ws_id_str);
            let ws = coord.get_workspace(&ws_id).await?.ok_or_else(|| {
                DomainError::Validation(format!("Workspace '{ws_id_str}' no longer exists"))
            })?;
            return Ok(Arc::new(SovereignDeveloperAdapter::new(PathBuf::from(
                ws.path,
            ))));
        }
        // Fail closed for live runs with no bound workspace rather than mutating daemon boot CWD.
        Err(DomainError::Unauthorized(
            "Developer filesystem/shell tools require an active workspace_id or worktree lease"
                .into(),
        ))
    }
}

#[async_trait::async_trait]
impl custos_engine::agent::runtime_port::GovernedToolExecutor for DaemonGovernedToolExecutor {
    async fn authorize(
        &self,
        ctx: &custos_engine::agent::runtime_port::InvocationContext,
        raw_name: &str,
        raw_params: &serde_json::Value,
    ) -> Result<(), DomainError> {
        let (name, params) =
            super::mcp_tool_search::unwrap_mcp_call_tool(raw_name, raw_params)?;
        let (action_name, risk_level, _target) =
            Self::parse_tool_with_registry(name, params, self.pack_registry.as_deref())?;

        if risk_level == custos_contracts::RiskLevel::Critical {
            return Err(DomainError::Unauthorized(format!(
                "Tool '{name}' is forbidden by kernel policy (critical risk)"
            )));
        }
        self.authorize_boss_race_if_needed(&ctx.actor, action_name.as_str()).await?;

        // Mechanical read-only enforcement for proactive LookAround patrol runs (L3 Consultant).
        if ctx.actor.starts_with("look_around:") {
            let (cap, effective_look_risk) = match action_name.as_str() {
                "read_file" | "list_dir" | "grep_search" => {
                    ("fs_read".to_string(), risk_level)
                }
                "list_notes" | "recall_memory" | "list_team_bots" | "list_workspaces"
                | "mcp_search_tools" => ("read_only".to_string(), risk_level),
                other
                    if other.contains("__")
                        && !super::mcp_tool_search::is_mcp_mutation_tool(other) =>
                {
                    ("read_only".to_string(), custos_contracts::RiskLevel::Low)
                }
                other => (other.to_string(), risk_level),
            };
            custos_engine::orchestration::oi::LookAroundSandboxPolicy::enforce_read_only(
                &[cap],
                effective_look_risk,
            )?;
        }

        // Enforce persona acts_for autonomous risk ceiling when a persona executes tools.
        if let Some(persona_id) = ctx
            .actor
            .strip_prefix("persona:")
            .or_else(|| ctx.actor.strip_prefix("persona_sub:"))
        {
            if let Some(ref store) = self.sqlite_store {
                if let Ok(Some(profile)) = store.personas().get_persona(persona_id).await {
                    if !profile.enabled {
                        return Err(DomainError::Unauthorized(format!(
                            "Persona '{persona_id}' is disabled"
                        )));
                    }
                    let floor = match profile.autonomy_level {
                        custos_contracts::oi::AutonomyLevel::L2Collaborator => custos_contracts::RiskLevel::High,
                        custos_contracts::oi::AutonomyLevel::L3Consultant => custos_contracts::RiskLevel::Medium,
                        custos_contracts::oi::AutonomyLevel::L4Approver => custos_contracts::RiskLevel::Low,
                    };
                    let effective_max_risk = if risk_rank(profile.acts_for.max_autonomous_risk) < risk_rank(floor) {
                        floor
                    } else {
                        profile.acts_for.max_autonomous_risk
                    };
                    if risk_rank(risk_level) > risk_rank(effective_max_risk) {
                        return Err(DomainError::Conflict(format!(
                            "Tool '{name}' ({risk_level:?}) exceeds persona '{}' autonomous risk ceiling ({effective_max_risk:?})",
                            profile.name
                        )));
                    }
                    if profile.acts_for.require_biometric_for_mutations
                        && profile.autonomy_level == custos_contracts::oi::AutonomyLevel::L4Approver
                        && risk_rank(risk_level) >= risk_rank(custos_contracts::RiskLevel::Medium)
                    {
                        return Err(DomainError::Conflict(format!(
                            "Tool '{name}' ({risk_level:?}) requires owner approval under persona '{}' mutation policy",
                            profile.name
                        )));
                    }
                    if !profile.acts_for.allowed_capabilities.is_empty() {
                        let required_cap = match action_name.as_str() {
                            "read_file" | "list_dir" | "grep_search" => Some("fs_read"),
                            "write_file" | "edit_file" => Some("fs_write"),
                            "bash" => Some("shell"),
                            _ => None,
                        };
                        if let Some(cap) = required_cap {
                            let allowed = profile.acts_for.allowed_capabilities.iter().any(|c| {
                                c == cap
                                    || c == "*"
                                    || (cap == "shell" && c == "shell_exec")
                            });
                            if !allowed {
                                return Err(DomainError::Conflict(format!(
                                    "Tool '{name}' requires capability '{cap}' which is not granted autonomously to persona '{}'",
                                    profile.name
                                )));
                            }
                        }
                    }
                }
            }
        }

        if name.starts_with("dangerous_")
            || (name.contains("__")
                && custos_integrations::mcp::security::is_dangerous_tool_pattern(name))
        {
            let grant = self
                .kernel
                .find_active_grant(&ctx.task_id, &action_name)
                .await?;
            if grant.is_none() {
                return Err(DomainError::Unauthorized(format!(
                    "Tool '{name}' requires explicit capability grant"
                )));
            }
        }
        Ok(())
    }

    async fn execute(
        &self,
        ctx: &custos_engine::agent::runtime_port::InvocationContext,
        name: &str,
        params: &serde_json::Value,
    ) -> Result<custos_engine::agent::runtime_port::ToolResult, DomainError> {
        let started_ms = chrono::Utc::now().timestamp_millis();
        let span_id = custos_contracts::new_id("step");
        let res = self.execute_inner(ctx, name, params).await;
        if let Some(ref sink) = self.supervision {
            let ended_ms = chrono::Utc::now().timestamp_millis();
            let status = match &res {
                Ok(custos_engine::agent::runtime_port::ToolResult::Error(_)) | Err(_) => {
                    custos_contracts::supervision::StepSpanStatus::Error
                }
                Ok(_) => custos_contracts::supervision::StepSpanStatus::Success,
            };
            sink.record_span(custos_contracts::supervision::RunStepSpan {
                id: span_id.clone(),
                run_id: ctx.run_id.clone(),
                worker_run_id: Some(ctx.task_id.clone()),
                parent_id: None,
                kind: custos_contracts::supervision::StepSpanKind::Tool,
                name: name.to_string(),
                status,
                started_at_ms: started_ms,
                ended_at_ms: Some(ended_ms),
                duration_ms: Some(ended_ms.saturating_sub(started_ms)),
                metadata: serde_json::json!({
                    "actor": ctx.actor,
                    "params": redact_sensitive_json(params)
                }),
            });
            let err_msg = match &res {
                Ok(custos_engine::agent::runtime_port::ToolResult::Error(msg)) => Some(msg.clone()),
                Err(e) => Some(e.to_string()),
                _ => None,
            };
            if let Some(msg) = err_msg {
                let (_, sig) = custos_contracts::supervision::compute_error_signature(
                    "ToolExecutionError",
                    &msg,
                );
                sink.record_error(custos_contracts::supervision::StepError {
                    id: custos_contracts::new_id("serr"),
                    run_id: ctx.run_id.clone(),
                    worker_run_id: Some(ctx.task_id.clone()),
                    span_id: Some(span_id),
                    error_type: "ToolExecutionError".into(),
                    message: msg,
                    stack: None,
                    agent: ctx.actor.clone(),
                    signature_hash: sig,
                    timestamp_ms: ended_ms,
                });
            }
        }
        res
    }

    async fn dynamic_tools(&self) -> Vec<serde_json::Value> {
        let mut out = self.base_non_mcp_tools();
        out.extend(self.list_mcp_declarations_for_actor("").await);
        out
    }

    async fn dynamic_tools_for_actor(&self, actor: &str) -> Vec<serde_json::Value> {
        let mut tools = self.filter_tools_for_actor(actor, self.base_non_mcp_tools()).await;
        tools.extend(self.list_mcp_declarations_for_actor(actor).await);
        tools
    }
}

impl DaemonGovernedToolExecutor {
    fn base_non_mcp_tools(&self) -> Vec<serde_json::Value> {
        let mut out = Vec::new();
        if self.sqlite_store.is_some() {
            out.extend(native_copilot_tool_schemas());
            out.extend(boss_and_read_tool_schemas());
        }
        if let Some(ref registry) = self.pack_registry {
            out.extend(registry.list_all_tools().into_iter().filter(|tool| {
                let name = tool
                    .get("function")
                    .and_then(|f| f.get("name"))
                    .and_then(|n| n.as_str())
                    .unwrap_or("");
                !matches!(name, "search_literature" | "schedule_task")
            }));
        }
        out
    }

    async fn execute_inner(
        &self,
        ctx: &custos_engine::agent::runtime_port::InvocationContext,
        raw_name: &str,
        raw_params: &serde_json::Value,
    ) -> Result<custos_engine::agent::runtime_port::ToolResult, DomainError> {
        let (name, params) =
            super::mcp_tool_search::unwrap_mcp_call_tool(raw_name, raw_params)?;
        let (action_name, risk_level, target) =
            Self::parse_tool_with_registry(name, params, self.pack_registry.as_deref())?;

        let action_id = custos_contracts::new_id("act");
        let mut action_intent = custos_contracts::ActionIntent::new(
            action_id.clone(),
            action_name.to_string(),
            target,
            params.clone(),
            risk_level,
        )
        .with_task_id(ctx.task_id.clone());
        action_intent.assurance = custos_contracts::Assurance::CustosMediated;

        // 0. Mandatory policy & sandbox authorization gate (never bypassable by direct execute()).
        match custos_engine::agent::runtime_port::GovernedToolExecutor::authorize(
            self, ctx, name, params,
        )
        .await
        {
            Ok(()) => {}
            Err(DomainError::Conflict(reason)) => {
                return self
                    .enqueue_pending_approval(ctx, &action_id, &action_intent, params, reason)
                    .await;
            }
            Err(e) => return Err(e),
        }

        if name == "ask_user" {
            return self.enqueue_ask_user_question(ctx, params).await;
        }

        // 1. Authorize action and obtain permit via Kernel
        let permit = match self
            .kernel
            .request_permit(&ctx.task_id, &action_intent, &ctx.actor)
            .await
        {
            Ok(p) => p,
            Err(DomainError::Conflict(reason)) => {
                return self
                    .enqueue_pending_approval(ctx, &action_id, &action_intent, params, reason)
                    .await;
            }
            Err(e) => return Err(e),
        };

        // 2. Consume permit atomically (INV-04)
        let permit = self.kernel.consume_permit(&permit.id, &action_intent).await?;

        // 3. Durable ledger admission: MUST succeed before dispatching side-effect
        let attempt_id = custos_contracts::new_id("att");
        let idempotency_key = action_intent
            .idempotency_key
            .clone()
            .unwrap_or_else(|| format!("{}:{}", ctx.task_id, action_id));
        let attempt = custos_contracts::EffectAttempt {
            id: attempt_id.clone(),
            node_attempt_id: ctx.run_id.clone(),
            permit_id: permit.id.clone(),
            idempotency_key: idempotency_key.clone(),
            status: custos_contracts::EffectStatus::InFlight,
            started_at: chrono::Utc::now(),
            ended_at: None,
            receipt: None,
        };
        self.outbox.record_effect(&attempt)?;

        let outbox_entry = custos_engine::contracts::storage::OutboxEntry {
            id: attempt_id.clone(),
            task_id: ctx.task_id.clone(),
            action_id: action_id.clone(),
            permit_id: permit.id.clone(),
            argument_digest: action_intent.argument_digest(),
            idempotency_key: Some(idempotency_key),
            status: custos_engine::contracts::storage::OutboxStatus::Dispatching,
            created_at: chrono::Utc::now(),
            receipt: None,
            recipient: None,
            payload_json: Some(params.to_string()),
            error_message: None,
        };
        custos_engine::contracts::storage::OutboxPort::enqueue(&self.outbox, outbox_entry).await?;

        // 4. Unified dispatch + settlement across all 4 tool classes
        let is_boss_tool = matches!(
            name,
            "list_workspaces" | "spawn_worker" | "spawn_candidate_race" | "manage_work_item"
                | "propose_specialist_bot" | "list_team_bots" | "delegate_to_bot" | "run_verifier"
        );
        let is_native_copilot = matches!(
            name,
            "save_note" | "list_notes" | "save_draft" | "queue_outbox"
                | "propose_memory" | "recall_memory" | "present_ui"
                | "publish_artifact" | "publish_blackboard_artifact"
        );
        let receipt_res = if name == "mcp_search_tools" {
            self.execute_mcp_search_tools(&ctx.actor, params)
                .await
                .map(|val| {
                    Self::build_receipt(
                        &permit.id,
                        &action_intent.id,
                        custos_contracts::ReceiptStatus::Success,
                        val,
                        None,
                    )
                })
        } else if is_boss_tool || is_native_copilot {
            let val_res = if is_boss_tool {
                self.execute_boss_or_verifier_tool(ctx, name, params).await
            } else {
                self.execute_native_copilot_tool(ctx, name, params).await
            };
            val_res.map(|val| {
                Self::build_receipt(
                    &permit.id,
                    &action_intent.id,
                    custos_contracts::ReceiptStatus::Success,
                    val,
                    None,
                )
            })
        } else if name.contains("__") {
            let hub = self.mcp_hub.as_ref().ok_or_else(|| {
                DomainError::Validation(
                    "MCP federation hub is not configured on this tool executor".into(),
                )
            })?;
            let tool_ctx = custos_integrations::mcp::ToolCallContext::new(
                ctx.scope.as_deref().unwrap_or(&permit.id),
                &ctx.run_id,
            )
            .with_sade_scope(&ctx.task_id, &ctx.run_id, Some(permit.id.clone()));
            hub.dispatch_call(name, Some(params.clone()), &tool_ctx)
                .await
                .map(|res| {
                    let is_error = res.is_error.unwrap_or(false);
                    let val = serde_json::to_value(&res)
                        .unwrap_or_else(|_| serde_json::json!({"success": !is_error}));
                    Self::build_receipt(
                        &permit.id,
                        &action_intent.id,
                        if is_error {
                            custos_contracts::ReceiptStatus::Failure
                        } else {
                            custos_contracts::ReceiptStatus::Success
                        },
                        val,
                        is_error.then(|| format!("{:?}", res.content)),
                    )
                })
        } else if !matches!(
            name,
            "read_file" | "write_file" | "edit_file" | "list_dir" | "grep_search" | "bash" | "patch_preview"
        ) && self
            .pack_registry
            .as_ref()
            .and_then(|r| r.find_pack_for_tool(name))
            .is_some()
        {
            let pack = self
                .pack_registry
                .as_ref()
                .and_then(|r| r.find_pack_for_tool(name))
                .ok_or_else(|| DomainError::Validation(format!("Pack not found for '{name}'")))?;
            let mut effective_params = params.clone();
            if let Some(obj) = effective_params.as_object_mut() {
                if !obj.contains_key("task_id") && !ctx.task_id.is_empty() {
                    obj.insert("task_id".to_string(), serde_json::json!(ctx.task_id));
                }
            }
            pack.execute_tool(name, &effective_params).await.map(|val| {
                Self::build_receipt(
                    &permit.id,
                    &action_intent.id,
                    custos_contracts::ReceiptStatus::Success,
                    val,
                    None,
                )
            })
        } else {
            let adapter = self.resolve_run_developer_adapter(ctx).await?;
            custos_engine::contracts::sandbox::SandboxPort::execute(
                adapter.as_ref(),
                &action_intent,
                &permit,
            )
            .await
        };

        self.settle_attempt(&attempt_id, receipt_res).await
    }
}
