//! Structured execution engine for standardized WorkbenchJobs (`v1.packs.jobs.run`).

use super::*;

/// Single source of truth classifying operational readiness for each of the 24 standardized WorkbenchJobs.
pub(crate) fn classify_job_operational_status(
    job_id: &str,
    has_workflow: bool,
) -> (JobOperationalStatus, Option<String>) {
    match job_id {
        "engineering__repo_explain"
        | "engineering__review"
        | "research__source_qa"
        | "research__dataset_audit"
        | "research__reproduce"
        | "assistant__inbox_triage"
        | "assistant__schedule_proposal"
        | "quant__alpha_discover"
        | "quant__backtest_full"
        | "quant__risk_audit"
        | "quant__execution_plan" => (JobOperationalStatus::Available, None),

        "engineering__migration" => (
            JobOperationalStatus::Planned,
            Some("Multi-phase dependency migration requires external package registry connector".into()),
        ),
        "assistant__mutate_execution" => (
            JobOperationalStatus::Planned,
            Some("Governed outbox execution requires configured SMTP/Calendar live connector".into()),
        ),

        "assistant__reminder_automation"
        | "assistant__personal_qa"
        | "engineering__diagnose"
        | "engineering__bugfix"
        | "engineering__feature"
        | "engineering__refactor"
        | "research__compare"
        | "research__deep_research"
        | "research__experiment_design"
        | "research__result_analysis"
        | "research__research_to_code"
            if has_workflow =>
        {
            (JobOperationalStatus::Available, None)
        }

        "assistant__reminder_automation" => (
            JobOperationalStatus::Planned,
            Some("Recurring reminder daemon automation requires an active daemon workflow engine".into()),
        ),

        _ => (
            JobOperationalStatus::Degraded,
            Some("Provider not configured — configure an API key or OAuth provider in Settings > Providers".into()),
        ),
    }
}

fn canonical_pack_and_workbench(lens: &custos_contracts::WorkbenchLens) -> (&str, &str) {
    match lens {
        custos_contracts::WorkbenchLens::Coding => ("engineering", "coding"),
        custos_contracts::WorkbenchLens::Research => ("research", "research"),
        custos_contracts::WorkbenchLens::Assistant => ("assistant", "assistant"),
        custos_contracts::WorkbenchLens::Quant => ("quant", "quant"),
        custos_contracts::WorkbenchLens::Custom(id) => (id.as_str(), id.as_str()),
    }
}

fn format_job_prompt(job: &custos_contracts::WorkbenchJob, inputs: &serde_json::Value) -> String {
    let inputs_pretty = if inputs.is_null() {
        "{}".to_string()
    } else {
        serde_json::to_string_pretty(inputs).unwrap_or_else(|_| inputs.to_string())
    };
    let artifacts = if job.expected_artifacts.is_empty() {
        "none".to_string()
    } else {
        job.expected_artifacts.join(", ")
    };
    format!(
        "Execute governed Workbench Job `{}` ({}).\n\
         Objective: {}\n\
         Primary Role: {}\n\
         Expected Output Artifacts: {}\n\
         Acceptance Criteria: {}\n\n\
         Structured Inputs:\n```json\n{}\n```\n\n\
         Persist your outputs directly onto the workbench using governed domain tools before concluding.",
        job.job_id,
        job.name,
        job.description,
        job.primary_role,
        artifacts,
        job.acceptance_rubric,
        inputs_pretty
    )
}

impl LocalApiDispatcher {
    pub(crate) async fn execute_workbench_job_run(&self, req: ApiRequest) -> ApiResponse {
        let job_id = match req.params.get("job_id").and_then(|v| v.as_str()) {
            Some(id) if !id.trim().is_empty() => id,
            _ => return ApiResponse::error(req.id, "Missing job_id parameter"),
        };

        let job = match self.workbenches.pack_registry.get_job(job_id) {
            Some(j) => j,
            None => {
                return ApiResponse::error(
                    req.id,
                    format!("Workbench Job '{job_id}' not found"),
                )
            }
        };

        let (pack_id, workbench_id) = canonical_pack_and_workbench(&job.lens);
        if let Err(err_resp) = self.require_pack_enabled(pack_id, &req.id) {
            return err_resp;
        }

        let session_id = req
            .params
            .get("session_id")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let workspace_id = req
            .params
            .get("workspace_id")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let inputs = req
            .params
            .get("inputs")
            .cloned()
            .unwrap_or(serde_json::Value::Null);
        let auto_start = req
            .params
            .get("auto_start")
            .and_then(|v| v.as_bool())
            .unwrap_or(true);

        let resolved_workspace_root = if let Some(ref ws_id) = workspace_id {
            match self.resolve_workspace_for_dispatch(&req.id, ws_id).await {
                Ok(ws) => Some(ws.path),
                Err(err_resp) => return err_resp,
            }
        } else {
            None
        };

        let title = format!("[{}] {}", job.name, job.description);
        let mut metadata = serde_json::json!({
            "source": "packs_job",
            "job_id": job.job_id,
            "pack_id": pack_id,
            "lens": job.lens.as_str(),
            "primary_role": job.primary_role,
            "required_verifiers": job.required_verifiers,
            "recommended_topology": job.recommended_topology,
            "inputs": inputs,
        });

        if let Some(ref sid) = session_id {
            metadata["session_id"] = serde_json::json!(sid);
        }
        if let Some(ref wid) = workspace_id {
            metadata["workspace_id"] = serde_json::json!(wid);
        }

        let cmd = CreateTask {
            title,
            metadata: Some(metadata),
            contract: None,
        };

        let (task, _event) = match self.kernel.task_service.execute_create(cmd).await {
            Ok(created) => created,
            Err(e) => return ApiResponse::error(req.id, e.to_string()),
        };

        let job_prompt = format_job_prompt(&job, &inputs);
        if let Some(ref sid) = session_id {
            let _ = self
                .kernel
                .session_manager
                .append_user_message(
                    &SessionId(sid.clone()),
                    &format!("Prepared workbench job `{}` (Task {})", job.job_id, task.id),
                )
                .await;
        }

        let mut run_id: Option<String> = None;
        let mut final_status = "created";

        if auto_start {
            if let Some(ref workflow) = self.kernel.workflow {
                let mut run_cmd = custos_contracts::StartRunCommand::new(task.id.clone(), "daemon_user")
                    .with_prompt(job_prompt);
                run_cmd.workbench_id = Some(workbench_id.to_string());
                if let Some(ref ws_id) = workspace_id {
                    run_cmd = run_cmd.with_workspace_id(ws_id.clone());
                }
                if let Some(ref ws_root) = resolved_workspace_root {
                    run_cmd = run_cmd.with_workspace_root(ws_root.clone());
                }
                if let Some(ref sid) = session_id {
                    run_cmd = run_cmd.with_session_id(sid.clone());
                }
                if let Some(role) = self.workbenches.pack_registry.get_role(&job.primary_role) {
                    run_cmd.system_prompt = Some(role.system_prompt);
                }
                if let Some(pack) = self.workbenches.pack_registry.get_pack(pack_id) {
                    if let Some(ctx_overlay) = pack
                        .compile_domain_context(workspace_id.as_deref(), &task.id)
                        .await
                    {
                        run_cmd.domain_context_overlay = Some(ctx_overlay);
                    }
                }
                match workflow.start_run_background(run_cmd).await {
                    Ok(handle) => {
                        run_id = Some(handle.run_id.clone());
                        final_status = "running";
                        let _ = self.kernel.event_bus.send(
                            crate::api::contexts::DaemonBroadcastEvent::RunUpdated {
                                run_id: handle.run_id,
                                task_id: task.id.clone(),
                                status: "running".to_string(),
                            },
                        );
                    }
                    Err(e) => {
                        return ApiResponse::error(
                            req.id,
                            format!(
                                "Created workbench job task {} but failed to start agent run: {e}",
                                task.id
                            ),
                        );
                    }
                }
            }
        }

        ApiResponse::success(
            req.id,
            serde_json::json!({
                "task_id": task.id,
                "job_id": job.job_id,
                "run_id": run_id,
                "status": final_status,
                "lens": job.lens,
                "primary_role": job.primary_role,
                "recommended_topology": job.recommended_topology,
            }),
        )
    }
}
