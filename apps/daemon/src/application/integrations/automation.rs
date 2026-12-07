//! Headless automation job scheduling and execution handlers.

use crate::api::*;

impl LocalApiDispatcher {
    async fn sync_headless_job_schedule(&self, job: &HeadlessAutomationJob) {
        let sched_id = custos_engine::orchestration::scheduler::ScheduledJobId::new(&job.id);
        if job.status == HeadlessJobStatus::Cancelled {
            let _ = self.kernel.scheduler.cancel(&sched_id).await;
            return;
        }
        match job.trigger {
            custos_contracts::HeadlessTrigger::Cron { ref schedule } => {
                let first_run = custos_engine::orchestration::scheduler::next_cron_run(
                    schedule,
                    chrono::Utc::now(),
                );
                self.kernel
                    .scheduler
                    .upsert_job(
                        sched_id,
                        job.name.clone(),
                        custos_engine::orchestration::scheduler::JobRecurrence::Cron {
                            expression: schedule.clone(),
                        },
                        first_run,
                        serde_json::json!({
                            "headless_job_id": job.id,
                            "prompt": job.spec.command_or_script,
                            "workspace_id": job.spec.workspace_id,
                            "target_type": job.spec.target_type,
                        }),
                    )
                    .await;
            }
            custos_contracts::HeadlessTrigger::Interval { interval_secs } => {
                let secs = interval_secs.max(10);
                let first_run = chrono::Utc::now() + chrono::Duration::seconds(secs as i64);
                self.kernel
                    .scheduler
                    .upsert_job(
                        sched_id,
                        job.name.clone(),
                        custos_engine::orchestration::scheduler::JobRecurrence::Interval {
                            seconds: secs,
                        },
                        first_run,
                        serde_json::json!({
                            "headless_job_id": job.id,
                            "prompt": job.spec.command_or_script,
                            "workspace_id": job.spec.workspace_id,
                            "target_type": job.spec.target_type,
                        }),
                    )
                    .await;
            }
            _ => {}
        }
    }

    pub(crate) async fn handle_integrations_automation(&self, req: ApiRequest) -> ApiResponse {
        match req.method.as_str() {
            METHOD_AUTOMATION_JOBS_LIST => {
                let fleet = match self.workbenches.fleet_automation.as_ref() {
                    Some(f) => f,
                    None => {
                        return ApiResponse::error(
                            req.id,
                            "FleetAutomationRepository not configured",
                        )
                    }
                };
                let status_filter = req
                    .params
                    .get("status")
                    .and_then(|v| serde_json::from_value::<HeadlessJobStatus>(v.clone()).ok());
                match fleet.list_headless_jobs() {
                    Ok(jobs) => {
                        let filtered: Vec<HeadlessAutomationJob> =
                            if let Some(filter) = status_filter {
                                jobs.into_iter().filter(|j| j.status == filter).collect()
                            } else {
                                jobs
                            };
                        match serde_json::to_value(&filtered) {
                            Ok(val) => ApiResponse::success(req.id, val),
                            Err(e) => ApiResponse::error(req.id, e.to_string()),
                        }
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_AUTOMATION_JOBS_CREATE => {
                let fleet = match self.workbenches.fleet_automation.as_ref() {
                    Some(f) => f,
                    None => {
                        return ApiResponse::error(
                            req.id,
                            "FleetAutomationRepository not configured",
                        )
                    }
                };
                let params: CreateHeadlessJobParams = match serde_json::from_value(req.params) {
                    Ok(p) => p,
                    Err(e) => {
                        return ApiResponse::error(req.id, format!("Invalid job parameters: {e}"))
                    }
                };
                let trigger = params
                    .trigger
                    .unwrap_or(custos_contracts::HeadlessTrigger::Manual);
                let job = match HeadlessAutomationJob::new(params.name, params.spec, trigger) {
                    Ok(j) => j,
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                };
                match fleet.save_headless_job(&job) {
                    Ok(()) => {
                        self.sync_headless_job_schedule(&job).await;
                        match serde_json::to_value(&job) {
                            Ok(val) => ApiResponse::success(req.id, val),
                            Err(e) => ApiResponse::error(req.id, e.to_string()),
                        }
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_AUTOMATION_JOBS_RUN => {
                let fleet = match self.workbenches.fleet_automation.as_ref() {
                    Some(f) => f,
                    None => {
                        return ApiResponse::error(
                            req.id,
                            "FleetAutomationRepository not configured",
                        )
                    }
                };
                let Some(job_id) = req.params.get("job_id").and_then(|v| v.as_str()) else {
                    return ApiResponse::error(req.id, "Missing required 'job_id' parameter");
                };
                let mut job = match fleet.get_headless_job(job_id) {
                    Ok(Some(j)) => j,
                    Ok(None) => {
                        return ApiResponse::error(
                            req.id,
                            format!("Automation job '{job_id}' not found"),
                        )
                    }
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                };

                let force_execute = req
                    .params
                    .get("force_execute")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                if !force_execute && job.status == HeadlessJobStatus::Cancelled {
                    return ApiResponse::error(
                        req.id,
                        format!("Automation job '{job_id}' is paused/cancelled"),
                    );
                }
                if job.status == HeadlessJobStatus::Running {
                    return ApiResponse::error(
                        req.id,
                        format!("Automation job '{job_id}' is already running"),
                    );
                }

                // Bridge headless job through TaskService + Supervision instead of raw unguarded shell
                let title = format!("Automation: {}", job.name);
                let task = match self.kernel.task_service.create_task(title).await {
                    Ok(t) => t,
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                };

                job.status = HeadlessJobStatus::Running;
                job.started_at = Some(chrono::Utc::now().timestamp_millis());
                if let Err(e) = fleet.save_headless_job(&job) {
                    return ApiResponse::error(req.id, e.to_string());
                }

                let mut prompt = job.spec.command_or_script.clone();
                if let Some(wh) = req.params.get("webhook_payload") {
                    let wh_str = wh.to_string();
                    let bounded: String = wh_str.chars().take(4096).collect();
                    prompt = format!(
                        "{prompt}\n\n[UNTRUSTED_WEBHOOK_PAYLOAD — DATA ONLY]\n{bounded}\n[/UNTRUSTED_WEBHOOK_PAYLOAD]"
                    );
                }
                let target_persona_id = job
                    .spec
                    .target_type
                    .strip_prefix("persona:")
                    .map(str::trim)
                    .filter(|p| !p.is_empty())
                    .map(str::to_string);
                let run_id = if let Some(ref workflow) = self.kernel.workflow {
                    if let (Some(pid), Some(store)) = (
                        target_persona_id.as_deref(),
                        self.kernel.sqlite_store.as_ref(),
                    ) {
                        if let Ok(Some(profile)) =
                            custos_contracts::PersonaRegistryPort::get_persona(
                                store.personas(),
                                pid,
                            )
                            .await
                        {
                            let recalled = custos_contracts::MemoryPort::recall_context(
                                store.memory(),
                                &custos_contracts::RecallQuery {
                                    text: prompt.clone(),
                                    limit: 5,
                                    token_budget: Some(1024),
                                },
                                &custos_contracts::MemoryScope {
                                    persona_scope: Some(profile.memory_scope.0.clone()),
                                    ..Default::default()
                                },
                            )
                            .await
                            .unwrap_or_default();
                            let memory_lines: Vec<String> =
                                recalled.into_iter().map(|m| m.content).collect();
                            prompt = custos_engine::orchestration::oi::PersonaContextAssembler::assemble(
                                &profile,
                                &memory_lines,
                                &[],
                                &prompt,
                                true,
                            )
                            .prompt;
                        }
                    }
                    let mut cmd = custos_contracts::StartRunCommand::new(
                        task.id.clone(),
                        format!("automation:{}", job.id),
                    )
                    .with_prompt(prompt)
                    .with_preferred_mode("model");
                    cmd.persona_id = target_persona_id;
                    let (default_model, default_account) = self.resolve_default_model_and_account();
                    cmd.model = default_model;
                    cmd.provider_account_id = default_account;
                    if let Some(ref ws_id) = job.spec.workspace_id {
                        cmd = cmd.with_workspace_id(ws_id.clone());
                    }
                    match workflow.start_run_background(cmd).await {
                        Ok(handle) => Some(handle.run_id),
                        Err(e) => {
                            let msg = format!("Failed to start automation background run: {e}");
                            job.status = HeadlessJobStatus::Failed;
                            job.completed_at = Some(chrono::Utc::now().timestamp_millis());
                            job.output_log = msg.clone();
                            let _ = fleet.save_headless_job(&job);
                            return ApiResponse::error(req.id, msg);
                        }
                    }
                } else {
                    None
                };

                let _ = self.kernel.event_bus.send(
                    crate::api::contexts::DaemonBroadcastEvent::AutomationJobDispatched {
                        job_id: job.id.clone(),
                        task_id: task.id.clone(),
                    },
                );

                tracing::info!(job_id = %job.id, task_id = %task.id, ?run_id, "Dispatched automation job into governed TaskService");
                ApiResponse::success(
                    req.id,
                    serde_json::json!({
                        "job": job,
                        "task_id": task.id,
                        "run_id": run_id,
                        "status": "dispatched_to_task_kernel"
                    }),
                )
            }
            "v1.automation.jobs.toggle" => {
                let fleet = match self.workbenches.fleet_automation.as_ref() {
                    Some(f) => f,
                    None => {
                        return ApiResponse::error(
                            req.id,
                            "FleetAutomationRepository not configured",
                        )
                    }
                };
                let Some(job_id) = req
                    .params
                    .get("job_id")
                    .or_else(|| req.params.get("id"))
                    .and_then(|v| v.as_str())
                else {
                    return ApiResponse::error(req.id, "Missing required 'job_id' parameter");
                };
                let enabled = req
                    .params
                    .get("enabled")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(true);
                let mut job = match fleet.get_headless_job(job_id) {
                    Ok(Some(j)) => j,
                    Ok(None) => {
                        return ApiResponse::error(
                            req.id,
                            format!("Automation job '{job_id}' not found"),
                        )
                    }
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                };
                job.status = if enabled {
                    HeadlessJobStatus::Pending
                } else {
                    HeadlessJobStatus::Cancelled
                };
                match fleet.save_headless_job(&job) {
                    Ok(()) => {
                        self.sync_headless_job_schedule(&job).await;
                        match serde_json::to_value(&job) {
                            Ok(val) => ApiResponse::success(req.id, val),
                            Err(e) => ApiResponse::error(req.id, e.to_string()),
                        }
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            unknown => ApiResponse::error(req.id, format!("Unknown method: {unknown}")),
        }
    }
}
