//! Headless automation job scheduling and execution handlers.

use crate::api::*;

impl LocalApiDispatcher {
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
                    Ok(()) => match serde_json::to_value(&job) {
                        Ok(val) => ApiResponse::success(req.id, val),
                        Err(e) => ApiResponse::error(req.id, e.to_string()),
                    },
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

                let mut run_id: Option<String> = None;
                if let Some(ref workflow) = self.kernel.workflow {
                    let mut cmd = custos_contracts::StartRunCommand::new(
                        task.id.clone(),
                        format!("automation:{}", job.id),
                    )
                    .with_prompt(job.spec.command_or_script.clone());
                    if let Some(ref ws_id) = job.spec.workspace_id {
                        cmd = cmd.with_workspace_id(ws_id.clone());
                    }
                    match workflow.start_run_background(cmd).await {
                        Ok(handle) => run_id = Some(handle.run_id),
                        Err(e) => {
                            tracing::warn!(job_id = %job.id, error = %e, "Failed to start automation background run");
                        }
                    }
                }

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
                    Ok(()) => match serde_json::to_value(&job) {
                        Ok(val) => ApiResponse::success(req.id, val),
                        Err(e) => ApiResponse::error(req.id, e.to_string()),
                    },
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            unknown => ApiResponse::error(req.id, format!("Unknown method: {unknown}")),
        }
    }
}
