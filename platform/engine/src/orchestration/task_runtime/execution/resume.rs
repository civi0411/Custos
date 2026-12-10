use super::super::*;

impl TaskRuntime {
    pub(crate) async fn continue_resumed_run(&self, run_id: &str, task_id: &str) {
        let mut run = match self.active_runs.read().await.get(run_id).cloned() {
            Some(r) => r,
            None => {
                if let Some(ref store) = self.run_store {
                    match store.get_run(run_id).await {
                        Ok(Some(r)) => r,
                        _ => return,
                    }
                } else {
                    return;
                }
            }
        };

        let attempt_id = run
            .metadata
            .get("pending_approval_attempt_id")
            .and_then(|v| v.as_str())
            .map(str::to_string);

        let mut outbox_receipt = None;
        if let (Some(ref outbox), Some(ref att_id)) = (&self.outbox, &attempt_id) {
            if let Ok(Some(entry)) = outbox.get(att_id).await {
                if let Some(r) = entry.receipt {
                    outbox_receipt = Some(r);
                } else {
                    // F11 fix: Do not synthesize a fake Success receipt!
                    // If an action is Approved, Dispatching, or Uncertain but has no real receipt,
                    // we must not transition the Run to Completed or Task to Succeeded.
                    run.metadata["outbox_status"] =
                        serde_json::to_value(entry.status).unwrap_or_default();
                    run.metadata["completion_reason"] =
                        serde_json::json!("awaiting_execution_receipt");
                    if let Some(ref store) = self.run_store {
                        let _ = store.save_run(&mut run).await;
                    }
                    self.live.emit(
                        run_id,
                        "status",
                        serde_json::json!({
                            "status": "awaiting_receipt",
                            "outbox_status": format!("{:?}", entry.status),
                        }),
                    );
                    return;
                }
            }
        }

        if let Some(receipt) = outbox_receipt {
            run.metadata["approved_action_receipt"] =
                serde_json::to_value(&receipt).unwrap_or_default();
            run.metadata["completion_reason"] = serde_json::json!("approval_resumed_and_executed");
            if run.status == RunStatus::Suspended {
                let _ = run.transition(RunStatus::Active);
                if let Some(ref store) = self.run_store {
                    if let Err(e) = store.save_run(&mut run).await {
                        tracing::error!(run_id = %run.id, error = %e, "Failed to reactivate suspended run before completion");
                        return;
                    }
                }
            }
            if let Err(e) = run.transition(RunStatus::Completed) {
                tracing::error!(run_id = %run.id, error = %e, "Invalid run transition on approval resume");
                return;
            }
            if let Some(ref store) = self.run_store {
                // Receipt persistence failure must not emit completed
                if let Err(e) = store.save_run(&mut run).await {
                    tracing::error!(run_id = %run.id, error = %e, "Failed to persist completed run");
                    return;
                }
                if let Ok(workers) = store.list_worker_runs_for_run(run_id).await {
                    for mut wrun in workers
                        .into_iter()
                        .filter(|w| matches!(w.status, RunStatus::Active | RunStatus::Suspended))
                    {
                        if wrun.status == RunStatus::Suspended {
                            let _ = wrun.transition(RunStatus::Active);
                            let _ = store.save_worker_run(&mut wrun).await;
                        }
                        let _ = wrun.transition(RunStatus::Completed);
                        let _ = store.save_worker_run(&mut wrun).await;
                        self.active_workers.write().await.remove(&wrun.id);
                    }
                }
            }
            let node_id = run.metadata.get("node_id").and_then(|v| v.as_str());
            if let Some(claim) = self.dispatcher.get_active_claim(task_id, node_id).await {
                let _ = self.dispatcher.release_claim(&claim.id).await;
            }
            if let Some(ref kernel) = self.kernel {
                let _ = kernel.transition_task(task_id, TaskStatus::Succeeded).await;
            }
            self.active_runs.write().await.remove(run_id);
            let out_text = run
                .metadata
                .get("output")
                .and_then(|v| v.as_str())
                .unwrap_or("Action approved and completed successfully");
            let actor = run
                .metadata
                .get("actor")
                .or_else(|| run.metadata.get("executor_id"))
                .and_then(|v| v.as_str())
                .unwrap_or("system")
                .to_string();
            let now_ms = chrono::Utc::now().timestamp_millis();
            let wb_id = run
                .metadata
                .get("workbench_id")
                .and_then(|v| v.as_str())
                .map(str::to_string);
            self.supervision.notify_run_status(
                run_id,
                wb_id.as_deref(),
                &actor,
                custos_contracts::supervision::SupervisionRunStatus::Success,
                run.started_at.timestamp_millis(),
                Some(now_ms),
            );
            if let Some(ref hook) = self.completion_hook {
                let persona_id = run
                    .metadata
                    .get("persona_id")
                    .and_then(|v| v.as_str())
                    .map(str::to_string);
                let room_id = run
                    .metadata
                    .get("room_id")
                    .and_then(|v| v.as_str())
                    .map(str::to_string);
                let root_request_id = run
                    .metadata
                    .get("root_request_id")
                    .and_then(|v| v.as_str())
                    .map(str::to_string);
                hook.on_run_finished(custos_contracts::RunCompletionOutcome {
                    run_id: run_id.to_string(),
                    task_id: task_id.to_string(),
                    actor,
                    status: RunStatus::Completed,
                    succeeded: true,
                    summary: out_text.to_string(),
                    persona_id,
                    room_id,
                    root_request_id,
                })
                .await;
            }
            self.live.emit(
                run_id,
                "result",
                serde_json::json!({
                    "status": "completed",
                    "text": out_text,
                    "receipt": receipt,
                }),
            );
            self.live.emit(
                run_id,
                "status",
                serde_json::json!({ "status": "completed" }),
            );
        }
    }
}
