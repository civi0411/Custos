mod candidate_race;
mod model;
mod model_context_window;
mod model_helpers;
mod native;
mod resume;
mod runner;

use super::*;
use custos_contracts::{new_id, RunHandle, StartRunCommand};

/// Fingerprints the context at the adapter boundary without copying prompt text into telemetry.
fn context_dispatch_record(
    destination: &str,
    attempt_id: &str,
    context: &serde_json::Value,
) -> serde_json::Value {
    let payload = context.to_string();
    serde_json::json!({
        "digest": format!("sha256:{}", custos_contracts::digest(payload.as_bytes())),
        "format": "context-dispatch-v1",
        "destination": destination,
        "attempt_id": attempt_id,
        "state": "prepared",
    })
}

impl TaskRuntime {
    pub(super) async fn dispatch_run(
        &self,
        cmd: StartRunCommand,
        background: bool,
    ) -> Result<RunHandle, DomainError> {
        // 3. Negotiate execution mode and record in metadata (Orca mode sequencing parity)
        let has_harness = self.resolve_harness(cmd.harness_id.as_deref()).is_ok();
        let requested_mode = cmd.preferred_mode.as_deref().unwrap_or(
            if has_harness && (cmd.workspace_id.is_some() || cmd.workspace_root.is_some()) {
                "native"
            } else {
                "model"
            },
        );

        let (actual_mode, downgraded, reason) = match requested_mode {
            "native" => {
                if has_harness {
                    ("native", false, None)
                } else if self.model.is_some() {
                    (
                        "model",
                        true,
                        Some("No harness runtime configured, falling back to model"),
                    )
                } else {
                    ("none", true, Some("Neither harness nor model configured"))
                }
            }
            "model" => {
                if self.model.is_some() {
                    ("model", false, None)
                } else if has_harness {
                    (
                        "native",
                        true,
                        Some("No model configured, falling back to harness"),
                    )
                } else {
                    ("none", true, Some("Neither model nor harness configured"))
                }
            }
            other => (other, false, None),
        };

        if background && !matches!(actual_mode, "model" | "native") {
            return Err(DomainError::Validation(
                "No executable provider is configured for this background mode".into(),
            ));
        }

        self.recover_completed_model_chat_turn(&cmd.task_id).await?;

        // 1. Atomic claim via WorkflowDispatcher (Gate A Fencing & double-dispatch prevention)
        let claim = self
            .dispatcher
            .claim_ready_task(&cmd.task_id, cmd.node_id.as_deref(), &cmd.actor, 1)
            .await?;

        let mut provider_account_id = serde_json::Value::Null;
        let mut inferred_workbench_id = cmd.workbench_id.clone();
        // 2. Verify and drive Task lifecycle if KernelPort is available
        if let Some(ref kernel) = self.kernel {
            let task = match kernel.get_task(&cmd.task_id).await {
                Ok(Some(t)) => t,
                Ok(None) => {
                    let _ = self.dispatcher.release_claim(&claim.id).await;
                    return Err(DomainError::NotFound {
                        kind: "Task".into(),
                        id: cmd.task_id.clone(),
                    });
                }
                Err(e) => {
                    let _ = self.dispatcher.release_claim(&claim.id).await;
                    return Err(e);
                }
            };

            provider_account_id = task
                .metadata
                .get("provider_account_id")
                .cloned()
                .unwrap_or(serde_json::Value::Null);
            if inferred_workbench_id.is_none() {
                inferred_workbench_id = task
                    .metadata
                    .get("workbench_id")
                    .or_else(|| task.metadata.get("pack_id"))
                    .or_else(|| task.metadata.get("lens"))
                    .and_then(|v| v.as_str())
                    .map(|s| match s {
                        "engineering" | "code" => "coding".to_string(),
                        "copilot" | "chat" => "assistant".to_string(),
                        other => other.to_string(),
                    });
            }
            if task.status == TaskStatus::Draft {
                if let Err(e) = kernel.transition_task(&task.id, TaskStatus::Queued).await {
                    let _ = self.dispatcher.release_claim(&claim.id).await;
                    return Err(e);
                }
                if let Err(e) = kernel.transition_task(&task.id, TaskStatus::Running).await {
                    let _ = self.dispatcher.release_claim(&claim.id).await;
                    return Err(e);
                }
            } else if task.status == TaskStatus::Queued {
                if let Err(e) = kernel.transition_task(&task.id, TaskStatus::Running).await {
                    let _ = self.dispatcher.release_claim(&claim.id).await;
                    return Err(e);
                }
            } else if task.status.is_terminal() {
                let _ = self.dispatcher.release_claim(&claim.id).await;
                return Err(DomainError::InvalidStateTransition {
                    from: task.status.to_string(),
                    to: "running".into(),
                });
            }
        }

        // 4. Instantiate and activate Run with mode recording
        let mut run = Run::new(cmd.task_id.clone(), 1);
        run.workflow_revision = cmd.workflow_revision.clone();
        run.transition(RunStatus::Active)?;

        run.metadata["provider_account_id"] = provider_account_id;
        run.metadata["background"] = serde_json::json!(background);
        if let Some(ref node_id) = cmd.node_id {
            run.metadata["node_id"] = serde_json::json!(node_id);
        }
        run.metadata["requested_model"] = serde_json::json!(cmd.model);
        run.metadata["reasoning_effort"] = serde_json::json!(cmd.reasoning_effort);
        if let Some(account) = &cmd.provider_account_id {
            run.metadata["provider_account_id"] = serde_json::json!(account);
        }
        run.metadata["session_id"] = serde_json::json!(cmd.session_id);
        run.metadata["turn_id"] =
            serde_json::json!(cmd.turn_id.clone().unwrap_or_else(|| new_id("turn")));
        run.metadata["requested_mode"] = serde_json::json!(requested_mode);
        run.metadata["actual_mode"] = serde_json::json!(actual_mode);
        if downgraded {
            run.metadata["mode_downgraded"] = serde_json::json!(true);
            if let Some(r) = reason {
                run.metadata["downgrade_reason"] = serde_json::json!(r);
            }
        }
        if let Some(ref root) = cmd.workspace_root {
            run.metadata["workspace_root"] = serde_json::json!(root);
        }
        if let Some(ref persona_id) = cmd.persona_id {
            run.metadata["persona_id"] = serde_json::json!(persona_id);
        }
        if let Some(ref room_id) = cmd.room_id {
            run.metadata["room_id"] = serde_json::json!(room_id);
        }
        if let Some(ref root_req) = cmd.root_request_id {
            run.metadata["root_request_id"] = serde_json::json!(root_req);
        }
        if let Some(seq) = cmd.room_seq {
            run.metadata["room_seq"] = serde_json::json!(seq);
        }
        if let Some(ref ws_id) = cmd.workspace_id {
            run.metadata["workspace_id"] = serde_json::json!(ws_id);
        }
        if let Some(ref ws_root) = cmd.workspace_root {
            run.metadata["workspace_root"] = serde_json::json!(ws_root);
        }
        if let Some(ref wb_id) = inferred_workbench_id {
            run.metadata["workbench_id"] = serde_json::json!(wb_id);
        }
        let host_name = std::env::var("HOSTNAME").unwrap_or_else(|_| "localhost".to_string());
        run.metadata["host"] = serde_json::json!(host_name);
        run.metadata["generation"] = serde_json::json!(run.attempt);
        run.metadata["executor_id"] = serde_json::json!(cmd.actor);

        if let Some(ref store) = self.run_store {
            if let Err(e) = store.save_run(&mut run).await {
                if let Err(rel_err) = self.dispatcher.release_claim(&claim.id).await {
                    tracing::error!(claim_id = %claim.id, error = %rel_err, "Failed to release claim after save_run error");
                }
                return Err(e);
            }
        }

        // 5. Instantiate bounded WorkerRun and mark claim dispatched
        let mut wrun = WorkerRun::new(cmd.task_id.clone(), cmd.actor.clone(), 3);
        wrun.run_id = Some(run.id.clone());
        if let Err(e) = wrun.transition(RunStatus::Active) {
            if let Err(rel_err) = self.dispatcher.release_claim(&claim.id).await {
                tracing::error!(claim_id = %claim.id, error = %rel_err, "Failed to release claim after wrun transition error");
            }
            return Err(e);
        }

        if let Some(ref store) = self.run_store {
            if let Err(e) = store.save_worker_run(&mut wrun).await {
                if let Err(rel_err) = self.dispatcher.release_claim(&claim.id).await {
                    tracing::error!(claim_id = %claim.id, error = %rel_err, "Failed to release claim after save_worker_run error");
                }
                return Err(e);
            }
        }

        if let Err(e) = self.dispatcher.mark_dispatched(&claim.id, &wrun.id).await {
            if !matches!(e, DomainError::Conflict(_)) {
                if let Err(rel_err) = self.dispatcher.release_claim(&claim.id).await {
                    tracing::error!(claim_id = %claim.id, error = %rel_err, "Failed to release claim after mark_dispatched error");
                }
            }
            return Err(e);
        }

        // Acquire an isolated worktree lease only when explicitly requested (e.g. T4Worktree).
        let lease = if cmd.isolated_worktree || cmd.workspace_lease_id.is_some() {
            if let Some(ref lm) = self.lease_manager {
                lm.acquire_lease(&cmd.task_id, &wrun.id).ok()
            } else {
                None
            }
        } else {
            None
        };

        if let Some(ref l) = lease {
            run.metadata["lease_id"] = serde_json::json!(l.lease_id());
            run.metadata["lease_path"] = serde_json::json!(l.lease_path().display().to_string());
            if let Some(ref store) = self.run_store {
                store.save_run(&mut run).await?;
            }
        }

        if let Some(ref ws_id) = cmd.workspace_id {
            run.metadata["workspace_id"] = serde_json::json!(ws_id);
        }
        if let Some(ref ws_root) = cmd.workspace_root {
            run.metadata["workspace_root"] = serde_json::json!(ws_root);
        }
        if let Some(ref wb_id) = inferred_workbench_id {
            run.metadata["workbench_id"] = serde_json::json!(wb_id);
        }

        let token = match self.live.register(&run, &cmd) {
            Ok(token) => token,
            Err(error) => {
                if let Some(mut lease) = lease {
                    if let Err(cleanup) = lease.release() {
                        tracing::warn!(run_id=%run.id,error=%cleanup,"Lease cleanup failed after live admission error");
                    }
                }
                self.dispatcher.release_claim(&claim.id).await?;
                run.transition(RunStatus::Failed)?;
                wrun.transition(RunStatus::Failed)?;
                run.metadata["failure_reason"] = serde_json::json!(error.to_string());
                if let Some(store) = &self.run_store {
                    store.save_run(&mut run).await?;
                    store.save_worker_run(&mut wrun).await?;
                }
                return Err(error);
            }
        };
        self.active_runs
            .write()
            .await
            .insert(run.id.clone(), run.clone());
        self.active_workers
            .write()
            .await
            .insert(wrun.id.clone(), wrun.clone());
        let handle = RunHandle {
            run_id: run.id.clone(),
            task_id: run.task_id.clone(),
            status: run.status,
            started_at: run.started_at,
            completed_at: None,
            output: None,
        };
        self.live
            .emit(&run.id, "status", serde_json::json!({"status":"queued"}));
        let actual_mode = actual_mode.to_string();
        let requested_mode = requested_mode.to_string();
        if background {
            let runtime = self.clone();
            let live_run_id = run.id.clone();
            let live_session = cmd.session_id.clone().unwrap_or_default();
            tokio::spawn(async move {
                if let Err(error) = runtime
                    .execute_registered(
                        cmd,
                        run,
                        wrun,
                        claim.id,
                        lease,
                        actual_mode,
                        requested_mode,
                        token,
                        true,
                    )
                    .await
                {
                    tracing::warn!(run_id = %live_run_id, error = %error, "Background run failed");
                    let partial = runtime
                        .live
                        .replay(&live_session, &live_run_id, 0)
                        .ok()
                        .map(|r| r.snapshot.text)
                        .unwrap_or_default();
                    runtime.live.emit(
                        &live_run_id,
                        "result",
                        serde_json::json!({
                            "status": "failed",
                            "text": partial,
                            "error": error.to_string()
                        }),
                    );
                }
            });
            Ok(handle)
        } else {
            self.execute_registered(
                cmd,
                run,
                wrun,
                claim.id,
                lease,
                actual_mode,
                requested_mode,
                token,
                false,
            )
            .await
        }
    }
}

pub fn bound_domain_context_overlay(overlay: &str, max_chars: usize) -> String {
    if overlay.chars().count() <= max_chars {
        return overlay.to_string();
    }
    let is_priority = |s: &str| {
        let t = s.trim_start();
        t.starts_with("[ISOLATED_REVIEW_SUBTHREAD")
            || t.starts_with("[Sovereign Stage Authoring]")
            || t.starts_with("[GROUNDED_INLINE_TOKENS]")
            || t.contains("Guardrail:")
    };
    let (mut priority, mut aux) = (Vec::new(), Vec::new());
    for block in overlay.split("\n\n") {
        if is_priority(block) {
            priority.push(block);
        } else {
            aux.push(block);
        }
    }
    let mut ordered = priority.join("\n\n");
    if !aux.is_empty() {
        if !ordered.is_empty() {
            ordered.push_str("\n\n");
        }
        ordered.push_str(&aux.join("\n\n"));
    }
    let suffix = "\n...[truncated]";
    let keep = max_chars.saturating_sub(suffix.chars().count());
    let mut out: String = ordered.chars().take(keep).collect();
    out.push_str(suffix);
    out
}

#[cfg(test)]
mod overlay_tests {
    use super::bound_domain_context_overlay;

    #[test]
    fn priority_budget_preserves_guardrails_over_8192_chars() {
        let skill = "SKILL ".repeat(2000);
        let guardrail =
            "[ISOLATED_REVIEW_SUBTHREAD id=\"sub_1\"]\nGuardrail: READ-ONLY INVESTIGATION.";
        let combined = format!("{skill}\n\n{guardrail}");
        let bounded = bound_domain_context_overlay(&combined, 8_192);
        assert!(bounded.starts_with("[ISOLATED_REVIEW_SUBTHREAD"));
        assert!(bounded.contains("Guardrail: READ-ONLY INVESTIGATION."));
        assert!(bounded.ends_with("...[truncated]"));
        assert!(bounded.chars().count() <= 8_192);
    }
}
