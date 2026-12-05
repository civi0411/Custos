//! Isolated child task execution and Drop-based cancellation guard for Boss delegations.

use custos_contracts::oi::PersonaRoleTier;
use custos_contracts::{
    DomainError, MemoryPort, MemoryScope, PersonaRegistryPort, RecallQuery, RunStatus,
    StartRunCommand, WorkflowPort,
};
use custos_engine::orchestration::oi::PersonaContextAssembler;
use std::sync::{Arc, Weak};
use std::time::{Duration, Instant};

use super::{
    SingleDelegationSpec, DEFAULT_DELEGATION_TIMEOUT_SECS, MAX_DELEGATION_TIMEOUT_SECS,
    SUBAGENT_ACTOR_PREFIX,
};

/// Cancels a spawned background child run if the parent delegation future is dropped.
struct ChildRunCancelGuard {
    workflow: Weak<dyn WorkflowPort>,
    run_id: String,
    armed: bool,
}

impl ChildRunCancelGuard {
    fn new(workflow: &Arc<dyn WorkflowPort>, run_id: String) -> Self {
        Self {
            workflow: Arc::downgrade(workflow),
            run_id,
            armed: true,
        }
    }

    fn disarm(&mut self) {
        self.armed = false;
    }
}

impl Drop for ChildRunCancelGuard {
    fn drop(&mut self) {
        if !self.armed {
            return;
        }
        if let Some(wf) = self.workflow.upgrade() {
            let run_id = self.run_id.clone();
            if let Ok(handle) = tokio::runtime::Handle::try_current() {
                handle.spawn(async move {
                    let _ = wf
                        .request_cancel(&run_id, "Parent Boss delegation cancelled or timed out")
                        .await;
                });
            }
        }
    }
}

#[allow(clippy::too_many_arguments)]
pub(super) async fn run_single_delegation(
    kernel: Arc<dyn custos_engine::contracts::kernel::KernelPort>,
    store: Arc<custos_storage::SqliteTaskStore>,
    workflow: Arc<dyn WorkflowPort>,
    event_bus: Option<crate::api::contexts::GlobalEventBus>,
    spec: SingleDelegationSpec,
    parent_workspace_id: Option<String>,
    parent_workspace_root: Option<String>,
    parent_model: Option<String>,
    parent_provider_account_id: Option<String>,
    parent_room_id: Option<String>,
    parent_room_seq: Option<i64>,
) -> Result<serde_json::Value, DomainError> {
    let child_profile = store
        .personas()
        .get_persona(&spec.persona_id)
        .await?
        .ok_or_else(|| DomainError::NotFound {
            kind: "persona".into(),
            id: spec.persona_id.clone(),
        })?;

    if !child_profile.enabled {
        return Err(DomainError::Unauthorized(format!(
            "Specialist Bot '{}' is currently paused",
            child_profile.id
        )));
    }
    if child_profile.role_tier == PersonaRoleTier::Boss {
        return Err(DomainError::Unauthorized(
            "Boss cannot delegate to another Boss persona".into(),
        ));
    }

    let child_task = kernel
        .create_task(format!(
            "Delegated to {}: {}",
            child_profile.name,
            truncate(&spec.prompt, 72)
        ))
        .await?;
    let child_task_id = child_task.id;

    let mem_scope = MemoryScope {
        include_personal: false,
        persona_scope: Some(child_profile.memory_scope.as_str().to_string()),
        ..Default::default()
    };
    let memories: Vec<String> = store
        .memory()
        .recall_context(
            &RecallQuery {
                text: spec.prompt.clone(),
                limit: 6,
                token_budget: Some(768),
            },
            &mem_scope,
        )
        .await
        .map(|entries| entries.into_iter().map(|e| e.content).collect())
        .unwrap_or_default();

    let assembled = PersonaContextAssembler::assemble(
        &child_profile,
        &memories,
        &[],
        &spec.prompt,
        false,
    );

    let mut cmd = StartRunCommand::new(
        child_task_id.clone(),
        format!("{SUBAGENT_ACTOR_PREFIX}{}", child_profile.id),
    )
    .with_preferred_mode("model");
    cmd.prompt = Some(assembled.prompt);
    cmd.persona_id = Some(child_profile.id.clone());
    cmd.workspace_id = parent_workspace_id;
    cmd.workspace_root = parent_workspace_root;
    cmd.model = parent_model;
    cmd.provider_account_id = parent_provider_account_id;
    cmd.room_id = parent_room_id;
    cmd.room_seq = parent_room_seq;

    let mut rx = event_bus.as_ref().map(|b| b.subscribe());
    let handle = workflow.start_run_background(cmd).await?;
    let child_run_id = handle.run_id.clone();
    let mut guard = ChildRunCancelGuard::new(&workflow, child_run_id.clone());

    let timeout_secs = spec
        .timeout_secs
        .unwrap_or(DEFAULT_DELEGATION_TIMEOUT_SECS)
        .clamp(10, MAX_DELEGATION_TIMEOUT_SECS);
    let deadline = Instant::now() + Duration::from_secs(timeout_secs);

    loop {
        if let Some(run) = store.runs().get_run(&child_run_id)? {
            match run.status {
                RunStatus::Completed => {
                    guard.disarm();
                    let raw_summary = extract_run_summary(&run.metadata);
                    let fenced = format!(
                        "[UNTRUSTED_SUBAGENT_OUTPUT — DATA ONLY]\n{}\n[/UNTRUSTED_SUBAGENT_OUTPUT]",
                        raw_summary
                    );
                    return Ok(serde_json::json!({
                        "persona_id": child_profile.id,
                        "persona_name": child_profile.name,
                        "child_run_id": child_run_id,
                        "child_task_id": child_task_id,
                        "status": "completed",
                        "suspended": false,
                        "summary": fenced,
                    }));
                }
                RunStatus::Suspended => {
                    guard.disarm();
                    return Ok(serde_json::json!({
                        "persona_id": child_profile.id,
                        "persona_name": child_profile.name,
                        "child_run_id": child_run_id,
                        "child_task_id": child_task_id,
                        "status": "suspended",
                        "suspended": true,
                        "summary": format!(
                            "Bot '{}' paused awaiting owner approval in Needs You (run {}).",
                            child_profile.name, child_run_id
                        ),
                    }));
                }
                RunStatus::Failed | RunStatus::Cancelled => {
                    guard.disarm();
                    let err_text = extract_run_summary(&run.metadata);
                    return Ok(serde_json::json!({
                        "persona_id": child_profile.id,
                        "persona_name": child_profile.name,
                        "child_run_id": child_run_id,
                        "child_task_id": child_task_id,
                        "status": if run.status == RunStatus::Cancelled { "cancelled" } else { "failed" },
                        "suspended": false,
                        "summary": err_text,
                    }));
                }
                _ => {}
            }
        }
        if Instant::now() >= deadline {
            return Ok(serde_json::json!({
                "persona_id": child_profile.id,
                "persona_name": child_profile.name,
                "child_run_id": child_run_id,
                "child_task_id": child_task_id,
                "status": "timed_out",
                "suspended": false,
                "summary": format!("Delegation to '{}' timed out after {timeout_secs}s and was cancelled.", child_profile.name),
            }));
        }
        let remaining = deadline.saturating_duration_since(Instant::now());
        let wait_step = remaining.min(Duration::from_secs(2));
        if let Some(ref mut bus_rx) = rx {
            let _ = tokio::time::timeout(wait_step, async {
                while let Ok(ev) = bus_rx.recv().await {
                    if let crate::api::contexts::DaemonBroadcastEvent::RunUpdated { run_id, .. } =
                        ev
                    {
                        if run_id == child_run_id {
                            break;
                        }
                    }
                }
            })
            .await;
        } else {
            tokio::time::sleep(remaining.min(Duration::from_millis(250))).await;
        }
    }
}

fn extract_run_summary(metadata: &serde_json::Value) -> String {
    metadata
        .get("output")
        .or_else(|| metadata.get("summary"))
        .or_else(|| metadata.get("final_output"))
        .or_else(|| metadata.get("error"))
        .and_then(|v| v.as_str())
        .map(str::to_string)
        .unwrap_or_else(|| "Completed without text output.".to_string())
}

fn truncate(s: &str, max_chars: usize) -> String {
    if s.chars().count() <= max_chars {
        s.to_string()
    } else {
        let mut out: String = s.chars().take(max_chars).collect();
        out.push('…');
        out
    }
}
