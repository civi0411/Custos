//! compute application use cases over the shared daemon context.

use super::*;
use std::sync::Arc;

struct LoadedAttempt<'a> {
    store: &'a Arc<custos_storage::SqliteTaskStore>,
    attempt: ExecutionAttempt,
    ext_ref: custos_contracts::evidence::ExternalJobRef,
    adapter: Arc<dyn ExecutionTargetPort>,
}

fn persist_attempt_or_error(
    req_id: &str,
    store: &custos_storage::SqliteTaskStore,
    attempt: &ExecutionAttempt,
) -> Result<(), ApiResponse> {
    if let Err(err) = store.experiment_attempts().save_attempt(attempt) {
        tracing::error!(
            attempt_id = %attempt.id,
            exec_state = ?attempt.exec_state,
            resource_state = ?attempt.resource_state,
            error = %err,
            "Failed to persist execution attempt state"
        );
        return Err(ApiResponse::error(
            req_id.to_string(),
            format!("Failed to persist execution attempt {}: {err}", attempt.id),
        ));
    }
    Ok(())
}

fn persist_attempt_fallback(store: &custos_storage::SqliteTaskStore, attempt: &ExecutionAttempt) {
    if let Err(err) = store.experiment_attempts().save_attempt(attempt) {
        tracing::error!(
            attempt_id = %attempt.id,
            exec_state = ?attempt.exec_state,
            resource_state = ?attempt.resource_state,
            error = %err,
            "Failed to persist fallback execution attempt state"
        );
    }
}

fn apply_exec_logged(attempt: &mut ExecutionAttempt, event: ExecEvent) {
    if let Err(err) = attempt.apply(event) {
        tracing::debug!(
            attempt_id = %attempt.id,
            exec_state = ?attempt.exec_state,
            error = %err,
            "Skipped non-applicable exec state transition"
        );
    }
}

fn apply_resource_logged(attempt: &mut ExecutionAttempt, event: ResourceEvent) {
    if let Err(err) = attempt.apply_resource(event) {
        tracing::debug!(
            attempt_id = %attempt.id,
            resource_state = ?attempt.resource_state,
            error = %err,
            "Skipped non-applicable resource state transition"
        );
    }
}

impl LocalApiDispatcher {
    fn sync_attempt_to_research_ledger(
        &self,
        attempt: &ExecutionAttempt,
        exit_code: Option<i32>,
        artifacts: Vec<custos_contracts::ExecutionArtifact>,
    ) {
        #[cfg(feature = "custos-workbench-research")]
        if let Some(repo) = self.research_repo() {
            if !matches!(repo.get_recipe(&attempt.recipe_id), Ok(Some(_))) {
                return;
            }
            let status = match attempt.exec_state {
                ExecState::Planned
                | ExecState::Preflighted
                | ExecState::Submitting
                | ExecState::Submitted => custos_contracts::ExecutionRecordStatus::Pending,
                ExecState::Running | ExecState::Uncertain | ExecState::Stopping => {
                    custos_contracts::ExecutionRecordStatus::Running
                }
                ExecState::Completed | ExecState::Collected => {
                    custos_contracts::ExecutionRecordStatus::Completed
                }
                ExecState::Failed => custos_contracts::ExecutionRecordStatus::Failed,
                ExecState::Stopped | ExecState::Abandoned => {
                    custos_contracts::ExecutionRecordStatus::Cancelled
                }
            };
            let now = chrono::Utc::now();
            let ended_at = matches!(
                status,
                custos_contracts::ExecutionRecordStatus::Completed
                    | custos_contracts::ExecutionRecordStatus::Failed
                    | custos_contracts::ExecutionRecordStatus::Cancelled
            )
            .then_some(now);
            let record = custos_contracts::ExecutionRecord {
                id: attempt.id.clone(),
                recipe_id: attempt.recipe_id.clone(),
                session_id: None,
                status,
                exit_code,
                stdout_cas_uri: None,
                stderr_cas_uri: None,
                started_at: now,
                ended_at,
                artifacts,
                checkpoint: None,
                resume_from_attempt_id: None,
                resumed_from_checkpoint_id: attempt.parent_checkpoint_id.clone(),
                backend: Some(attempt.backend),
                output_namespace: Some(attempt.output_prefix.clone()),
                latest_observed_step: None,
                latest_local_checkpoint_step: None,
                latest_protected_checkpoint_step: None,
                last_protected_at: None,
            };
            if let Err(err) = repo.save_execution_record(&record) {
                tracing::debug!(
                    attempt_id = %attempt.id,
                    error = %err,
                    "Skipped research_execution_records dual-write sync"
                );
            }
        }
        #[cfg(not(feature = "custos-workbench-research"))]
        let _ = (attempt, exit_code, artifacts);
    }
    fn resolve_attempt_adapter(
        &self,
        attempt: &ExecutionAttempt,
        ext_ref: &custos_contracts::evidence::ExternalJobRef,
        params: &serde_json::Value,
    ) -> Arc<dyn ExecutionTargetPort> {
        let work_dir = custos_protocol::profile::custos_home_dir();
        let ssh_host = params
            .get("ssh_host")
            .and_then(|v| v.as_str())
            .or(Some(ext_ref.account_ref.as_str()));
        let ssh_port = params
            .get("ssh_port")
            .and_then(|v| v.as_u64())
            .and_then(|p| u16::try_from(p).ok());
        let ssh_user = params.get("ssh_user").and_then(|v| v.as_str());
        let pod_id = params.get("pod_id").and_then(|v| v.as_str()).or_else(|| {
            matches!(
                attempt.backend,
                ComputeBackendKind::RunPod | ComputeBackendKind::VastAi
            )
            .then_some(ext_ref.job_id.as_str())
        });
        let cloud_api_key = params.get("cloud_api_key").and_then(|v| v.as_str());
        self.resolve_target_adapter(
            attempt.backend,
            &work_dir,
            ssh_host,
            ssh_port,
            ssh_user,
            pod_id,
            cloud_api_key,
        )
    }

    fn load_attempt_with_adapter(
        &self,
        req: &ApiRequest,
    ) -> Result<LoadedAttempt<'_>, ApiResponse> {
        let attempt_id = match req.params.get("attempt_id").and_then(|v| v.as_str()) {
            Some(id) if !id.trim().is_empty() => id,
            _ => {
                return Err(ApiResponse::error(
                    req.id.clone(),
                    "Missing attempt_id parameter",
                ))
            }
        };
        let store =
            self.kernel.sqlite_store.as_ref().ok_or_else(|| {
                ApiResponse::error(req.id.clone(), "SqliteTaskStore not configured")
            })?;
        let attempt = match store.experiment_attempts().get_attempt(attempt_id) {
            Ok(Some(a)) => a,
            Ok(None) => {
                return Err(ApiResponse::error(
                    req.id.clone(),
                    format!("Attempt {attempt_id} not found"),
                ))
            }
            Err(e) => return Err(ApiResponse::error(req.id.clone(), e.to_string())),
        };
        let ext_ref = attempt.external_ref.clone().ok_or_else(|| {
            ApiResponse::error(
                req.id.clone(),
                "Attempt does not have an external job reference",
            )
        })?;
        let adapter = self.resolve_attempt_adapter(&attempt, &ext_ref, &req.params);
        Ok(LoadedAttempt {
            store,
            attempt,
            ext_ref,
            adapter,
        })
    }

    pub(crate) async fn handle_compute(&self, req: ApiRequest) -> ApiResponse {
        match req.method.as_str() {
            METHOD_COMPUTE_TARGETS_LIST => {
                let targets = serde_json::json!([
                    {
                        "backend": "local",
                        "name": "Local Unsloth Driver",
                        "description": "Zero-egress local QLoRA/DPO fine-tuning via external unsloth CLI with GGUF Q4_K_M export.",
                        "supports_interactive": false,
                        "decoupled_release": false
                    },
                    {
                        "backend": "colab",
                        "name": "Google Colab",
                        "description": "Hosted Colab runtime via google-colab-cli. Decoupled stop vs release prevents burning compute units.",
                        "supports_interactive": true,
                        "decoupled_release": true
                    },
                    {
                        "backend": "kaggle",
                        "name": "Kaggle Kernels",
                        "description": "Batch Kaggle GPU kernels (30h/week free T4/P100) with pinned versions, log streaming & auto-teardown.",
                        "supports_interactive": false,
                        "decoupled_release": false
                    },
                    {
                        "backend": "runpod",
                        "name": "Rented GPU (RunPod)",
                        "description": "On-demand cloud GPU with nvidia-smi preflight, PID group tracking & automatic pod destruction.",
                        "supports_interactive": true,
                        "decoupled_release": true
                    },
                    {
                        "backend": "vast_ai",
                        "name": "Rented GPU (Vast.ai)",
                        "description": "Vast.ai GPU instance with hardware verification and automated CLI instance teardown.",
                        "supports_interactive": true,
                        "decoupled_release": true
                    },
                    {
                        "backend": "dedicated_ssh",
                        "name": "Dedicated SSH GPU",
                        "description": "Custom remote SSH GPU server with hardware probing, PID supervision & checkpoint triggers.",
                        "supports_interactive": true,
                        "decoupled_release": true
                    }
                ]);
                ApiResponse::success(req.id, targets)
            }
            METHOD_EXPERIMENT_PREFLIGHT => {
                let backend_str = req
                    .params
                    .get("backend")
                    .and_then(|v| v.as_str())
                    .unwrap_or("colab");
                let recipe_id = req
                    .params
                    .get("recipe_id")
                    .and_then(|v| v.as_str())
                    .unwrap_or("default");
                let work_dir = custos_protocol::profile::custos_home_dir();
                let backend_kind = match backend_str {
                    "colab" => ComputeBackendKind::Colab,
                    "kaggle" => ComputeBackendKind::Kaggle,
                    "runpod" => ComputeBackendKind::RunPod,
                    "vast_ai" => ComputeBackendKind::VastAi,
                    "dedicated_ssh" | "ssh" => ComputeBackendKind::DedicatedSsh,
                    _ => ComputeBackendKind::Local,
                };
                let ssh_host = req.params.get("ssh_host").and_then(|v| v.as_str());
                let ssh_port = req
                    .params
                    .get("ssh_port")
                    .and_then(|v| v.as_u64())
                    .map(|p| p as u16);
                let ssh_user = req.params.get("ssh_user").and_then(|v| v.as_str());
                let pod_id = req.params.get("pod_id").and_then(|v| v.as_str());
                let cloud_api_key = req.params.get("cloud_api_key").and_then(|v| v.as_str());

                let adapter = self.resolve_target_adapter(
                    backend_kind,
                    &work_dir,
                    ssh_host,
                    ssh_port,
                    ssh_user,
                    pod_id,
                    cloud_api_key,
                );

                match adapter.preflight(recipe_id).await {
                    Ok(report) => match serde_json::to_value(&report) {
                        Ok(val) => ApiResponse::success(req.id, val),
                        Err(e) => ApiResponse::error(req.id, e.to_string()),
                    },
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_EXPERIMENT_SUBMIT => {
                let experiment_id = match req.params.get("experiment_id").and_then(|v| v.as_str()) {
                    Some(id) if !id.trim().is_empty() => id,
                    _ => return ApiResponse::error(req.id, "Missing experiment_id parameter"),
                };
                let recipe_id = match req.params.get("recipe_id").and_then(|v| v.as_str()) {
                    Some(id) if !id.trim().is_empty() => id,
                    _ => return ApiResponse::error(req.id, "Missing recipe_id parameter"),
                };
                let backend_str = req
                    .params
                    .get("backend")
                    .and_then(|v| v.as_str())
                    .unwrap_or("colab");
                let backend_kind = match backend_str {
                    "colab" => ComputeBackendKind::Colab,
                    "kaggle" => ComputeBackendKind::Kaggle,
                    "runpod" => ComputeBackendKind::RunPod,
                    "vast_ai" => ComputeBackendKind::VastAi,
                    "dedicated_ssh" | "ssh" => ComputeBackendKind::DedicatedSsh,
                    _ => ComputeBackendKind::Local,
                };
                let parent_checkpoint_id = req
                    .params
                    .get("parent_checkpoint_id")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());
                let ssh_host = req.params.get("ssh_host").and_then(|v| v.as_str());
                let ssh_port = req
                    .params
                    .get("ssh_port")
                    .and_then(|v| v.as_u64())
                    .map(|p| p as u16);
                let ssh_user = req.params.get("ssh_user").and_then(|v| v.as_str());
                let pod_id = req.params.get("pod_id").and_then(|v| v.as_str());
                let cloud_api_key = req.params.get("cloud_api_key").and_then(|v| v.as_str());

                let mut attempt = ExecutionAttempt::new(
                    experiment_id,
                    recipe_id,
                    backend_kind,
                    parent_checkpoint_id,
                );
                if let Some(ws_root) = req.params.get("workspace_root").and_then(|v| v.as_str()) {
                    let override_globs: Option<Vec<String>> = req
                        .params
                        .get("frozen_control_globs")
                        .and_then(|v| serde_json::from_value(v.clone()).ok());
                    match crate::application::archive_sealer::seal_for_experiment(
                        self.kernel.sqlite_store.as_deref(),
                        experiment_id,
                        std::path::Path::new(ws_root),
                        override_globs,
                    ) {
                        Ok(receipt) => attempt.source_digest = Some(receipt.source_archive_sha256),
                        Err(err) => return ApiResponse::error(req.id, err),
                    }
                }
                let work_dir = custos_protocol::profile::custos_home_dir();
                if backend_kind == ComputeBackendKind::Local {
                    let (source_digest, env_receipt) =
                        custos_integrations::compute::capture_local_provenance(&work_dir);
                    attempt.source_digest = source_digest;
                    attempt.env_receipt = env_receipt;
                }

                let adapter = self.resolve_target_adapter(
                    backend_kind,
                    &work_dir,
                    ssh_host,
                    ssh_port,
                    ssh_user,
                    pod_id,
                    cloud_api_key,
                );

                let idempotency_key = format!("submit_{}", attempt.id);
                match adapter.submit(&attempt, &idempotency_key).await {
                    Ok(external_ref) => {
                        apply_exec_logged(&mut attempt, ExecEvent::PreflightOk);
                        apply_exec_logged(&mut attempt, ExecEvent::SubmitStarted);
                        apply_exec_logged(
                            &mut attempt,
                            ExecEvent::SubmitAcked(external_ref.clone()),
                        );

                        if let Some(ref store) = self.kernel.sqlite_store {
                            if let Err(err_resp) =
                                persist_attempt_or_error(&req.id, store, &attempt)
                            {
                                return err_resp;
                            }
                        }
                        self.sync_attempt_to_research_ledger(&attempt, None, Vec::new());

                        ApiResponse::success(
                            req.id,
                            serde_json::json!({
                                "attempt": attempt,
                                "external_ref": external_ref,
                            }),
                        )
                    }
                    Err(e) => {
                        apply_exec_logged(&mut attempt, ExecEvent::SubmitRejected);
                        if let Some(ref store) = self.kernel.sqlite_store {
                            persist_attempt_fallback(store, &attempt);
                        }
                        ApiResponse::error(
                            req.id,
                            format!("Submission to {} failed: {}", backend_str, e),
                        )
                    }
                }
            }
            "v1.experiment.list" => {
                let store = match self.kernel.sqlite_store.as_ref() {
                    Some(store) => store,
                    None => return ApiResponse::error(req.id, "SqliteTaskStore not configured"),
                };
                match store.experiment_attempts().list_all_attempts() {
                    Ok(attempts) => match serde_json::to_value(attempts) {
                        Ok(attempts) => ApiResponse::success(
                            req.id,
                            serde_json::json!({ "attempts": attempts }),
                        ),
                        Err(error) => ApiResponse::error(req.id, error.to_string()),
                    },
                    Err(error) => ApiResponse::error(req.id, error.to_string()),
                }
            }
            METHOD_EXPERIMENT_OBSERVE => {
                if req
                    .params
                    .get("attempt_id")
                    .and_then(|v| v.as_str())
                    .is_none_or(|id| id.trim().is_empty())
                {
                    return ApiResponse::success(req.id, serde_json::json!({ "attempts": [] }));
                }
                let LoadedAttempt {
                    store,
                    mut attempt,
                    ext_ref,
                    adapter,
                } = match self.load_attempt_with_adapter(&req) {
                    Ok(loaded) => loaded,
                    Err(err_resp) => return err_resp,
                };

                let _ = ext_ref;
                match custos_engine::resources::compute::observe_attempt_with_target(
                    adapter.as_ref(),
                    &mut attempt,
                )
                .await
                {
                    Ok(obs) => {
                        if let Err(err_resp) = persist_attempt_or_error(&req.id, store, &attempt) {
                            return err_resp;
                        }
                        self.sync_attempt_to_research_ledger(&attempt, obs.exit_code, Vec::new());
                        ApiResponse::success(
                            req.id,
                            serde_json::json!({
                                "attempt": attempt,
                                "observation": obs,
                            }),
                        )
                    }
                    Err(e) => {
                        persist_attempt_fallback(store, &attempt);
                        ApiResponse::error(req.id, format!("Failed to observe {}: {e}", attempt.id))
                    }
                }
            }
            METHOD_EXPERIMENT_STOP => {
                let LoadedAttempt {
                    store,
                    mut attempt,
                    ext_ref,
                    adapter,
                } = match self.load_attempt_with_adapter(&req) {
                    Ok(loaded) => loaded,
                    Err(err_resp) => return err_resp,
                };

                if let Err(e) = adapter.stop_job(&ext_ref).await {
                    apply_exec_logged(&mut attempt, ExecEvent::StopRequested);
                    persist_attempt_fallback(store, &attempt);
                    return ApiResponse::error(req.id, format!("Failed to stop remote job: {e}"));
                }
                apply_exec_logged(&mut attempt, ExecEvent::StopRequested);
                apply_exec_logged(&mut attempt, ExecEvent::StopConfirmed);
                if let Err(err_resp) = persist_attempt_or_error(&req.id, store, &attempt) {
                    return err_resp;
                }
                self.sync_attempt_to_research_ledger(&attempt, None, Vec::new());

                ApiResponse::success(
                    req.id,
                    serde_json::json!({ "stopped": true, "attempt": attempt }),
                )
            }
            METHOD_EXPERIMENT_RELEASE => {
                let LoadedAttempt {
                    store,
                    mut attempt,
                    ext_ref,
                    adapter,
                } = match self.load_attempt_with_adapter(&req) {
                    Ok(loaded) => loaded,
                    Err(err_resp) => return err_resp,
                };

                if let Err(e) = adapter.release_compute(&ext_ref).await {
                    apply_resource_logged(&mut attempt, ResourceEvent::ReleaseRequested);
                    persist_attempt_fallback(store, &attempt);
                    return ApiResponse::error(req.id, format!("Failed to release compute: {e}"));
                }
                apply_resource_logged(&mut attempt, ResourceEvent::ReleaseRequested);
                apply_resource_logged(&mut attempt, ResourceEvent::ReleaseConfirmed);
                if let Err(err_resp) = persist_attempt_or_error(&req.id, store, &attempt) {
                    return err_resp;
                }

                ApiResponse::success(
                    req.id,
                    serde_json::json!({ "released": true, "attempt": attempt }),
                )
            }
            METHOD_EXPERIMENT_COLLECT => {
                let LoadedAttempt {
                    store,
                    mut attempt,
                    ext_ref,
                    adapter,
                } = match self.load_attempt_with_adapter(&req) {
                    Ok(loaded) => loaded,
                    Err(err_resp) => return err_resp,
                };

                match adapter.collect_artifacts(&ext_ref).await {
                    Ok(artifacts) => {
                        apply_exec_logged(&mut attempt, ExecEvent::Collected);
                        if let Err(err_resp) = persist_attempt_or_error(&req.id, store, &attempt) {
                            return err_resp;
                        }
                        self.sync_attempt_to_research_ledger(&attempt, None, artifacts.clone());
                        ApiResponse::success(
                            req.id,
                            serde_json::json!({ "artifacts": artifacts, "attempt": attempt }),
                        )
                    }
                    Err(e) => {
                        ApiResponse::error(req.id, format!("Failed to collect artifacts: {e}"))
                    }
                }
            }
            "v1.experiment.flag.settle" => {
                let Some(flag_id) = req.params.get("flag_id").and_then(|v| v.as_str()) else {
                    return ApiResponse::error(req.id, "Missing flag_id parameter");
                };
                let Some(decision) = req.params.get("decision").and_then(|v| v.as_str()) else {
                    return ApiResponse::error(req.id, "Missing decision parameter");
                };
                let Some(store) = self.kernel.sqlite_store.as_ref() else {
                    return ApiResponse::error(req.id, "SqliteTaskStore not configured");
                };
                match store
                    .experiment_attempts()
                    .settle_attention_flag(flag_id, decision)
                {
                    Ok(updated) => ApiResponse::success(
                        req.id,
                        serde_json::json!({ "settled": updated, "flag_id": flag_id, "decision": decision }),
                    ),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.experiment.collection.create"
            | "v1.experiment.tree.get"
            | "v1.experiment.attempt.reproduce"
            | "v1.experiment.attempt.abandon"
            | "v1.experiment.collection.promote"
            | "v1.experiment.failed.list" => self.handle_experiment_closure(req).await,
            unknown => ApiResponse::error(req.id, format!("Unknown method: {unknown}")),
        }
    }
}
