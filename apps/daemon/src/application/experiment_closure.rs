//! OpenResearch Experiment Closure RPCs:
//! `v1.experiment.collection.create`, `v1.experiment.tree.get`,
//! `v1.experiment.attempt.reproduce`, `v1.experiment.attempt.abandon`,
//! `v1.experiment.collection.promote`, and `v1.experiment.failed.list`.

use super::*;
use crate::contexts::{DaemonBroadcastEvent, GlobalEventBus};
use custos_contracts::evidence::ExecutionAttempt;
use custos_contracts::ExecState;
use custos_storage::AttemptCollectionRecord;
use std::path::Path;

impl LocalApiDispatcher {
    pub(crate) async fn handle_experiment_closure(&self, req: ApiRequest) -> ApiResponse {
        let Some(store) = self.kernel.sqlite_store.as_ref() else {
            return ApiResponse::error(req.id, "SqliteTaskStore not configured");
        };

        match req.method.as_str() {
            "v1.experiment.collection.create" => {
                let collection_id = req
                    .params
                    .get("collection_id")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_string)
                    .unwrap_or_else(|| custos_contracts::new_id("study"));
                let kind = req
                    .params
                    .get("kind")
                    .and_then(|v| v.as_str())
                    .unwrap_or("ablation")
                    .to_string();
                let workbench_lens = req
                    .params
                    .get("workbench_lens")
                    .and_then(|v| v.as_str())
                    .unwrap_or("research")
                    .to_string();
                let frozen_control_globs: Vec<String> = req
                    .params
                    .get("frozen_control_globs")
                    .and_then(|v| serde_json::from_value(v.clone()).ok())
                    .unwrap_or_default();
                let primary_metric_key = req
                    .params
                    .get("primary_metric_key")
                    .and_then(|v| v.as_str())
                    .map(str::to_string);
                let budget_cap_usd = req.params.get("budget_cap_usd").and_then(|v| v.as_f64());

                let record = AttemptCollectionRecord {
                    attempt_id: collection_id.clone(),
                    kind: kind.clone(),
                    settled: false,
                    last_offset: 0,
                    updated_at: 0,
                    workbench_lens,
                    frozen_control_globs,
                    control_manifest_hash: None,
                    primary_metric_key,
                    budget_cap_usd,
                    winner_attempt_id: None,
                };
                match store.attempt_collections().upsert(&record) {
                    Ok(()) => {
                        emit_experiment_updated(self.event_bus(), &collection_id);
                        ApiResponse::success(req.id, serde_json::json!({ "collection": record }))
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.experiment.tree.get" => {
                let experiment_id = req
                    .params
                    .get("experiment_id")
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let collections = store.attempt_collections().list().unwrap_or_default();
                let collection = if !experiment_id.is_empty() {
                    collections
                        .into_iter()
                        .find(|c| c.attempt_id == experiment_id)
                } else {
                    collections.into_iter().next()
                };
                let all_attempts = match store.experiment_attempts().list_all_attempts() {
                    Ok(a) => a,
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                };
                let nodes: Vec<ExecutionAttempt> = if experiment_id.is_empty() {
                    all_attempts
                } else {
                    all_attempts
                        .into_iter()
                        .filter(|a| a.experiment_id == experiment_id)
                        .collect()
                };
                ApiResponse::success(
                    req.id,
                    serde_json::json!({
                        "collection": collection,
                        "nodes": nodes,
                    }),
                )
            }
            "v1.experiment.attempt.reproduce" => {
                let Some(attempt_id) = req.params.get("attempt_id").and_then(|v| v.as_str()) else {
                    return ApiResponse::error(req.id, "Missing attempt_id parameter");
                };
                let parent = match store.experiment_attempts().get_attempt(attempt_id) {
                    Ok(Some(a)) => a,
                    Ok(None) => return ApiResponse::error(req.id, "Attempt not found"),
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                };
                if parent.source_digest.is_none() || parent.env_receipt.is_none() {
                    return ApiResponse::error(
                        req.id,
                        "Cannot reproduce attempt: missing source_digest or env_receipt (fail-closed)",
                    );
                }
                let mut seal_receipt = None;
                if let Some(ws_root) = req.params.get("workspace_root").and_then(|v| v.as_str()) {
                    let override_globs: Option<Vec<String>> = req
                        .params
                        .get("frozen_control_globs")
                        .and_then(|v| serde_json::from_value(v.clone()).ok());
                    match super::archive_sealer::seal_experiment_inputs(
                        Path::new(ws_root),
                        &override_globs
                            .unwrap_or_else(|| vec!["eval/**".into(), "splits.json".into()]),
                    ) {
                        Ok(receipt) => seal_receipt = Some(receipt),
                        Err(err) => return ApiResponse::error(req.id, err),
                    }
                }
                let mut child = ExecutionAttempt::new(
                    parent.experiment_id.clone(),
                    parent.recipe_id.clone(),
                    parent.backend.clone(),
                    Some(parent.id.clone()),
                );
                child.source_digest = seal_receipt
                    .as_ref()
                    .map(|s| s.source_archive_sha256.clone())
                    .or_else(|| parent.source_digest.clone());
                child.env_receipt = parent.env_receipt.clone();
                if let Err(e) = store.experiment_attempts().save_attempt(&child) {
                    return ApiResponse::error(req.id, e.to_string());
                }
                emit_experiment_updated(self.event_bus(), &child.id);
                ApiResponse::success(
                    req.id,
                    serde_json::json!({
                        "reproduced": true,
                        "status": "sealed_ready",
                        "sealed": true,
                        "seal": seal_receipt,
                        "attempt": child,
                    }),
                )
            }
            "v1.experiment.attempt.abandon" => {
                let Some(attempt_id) = req.params.get("attempt_id").and_then(|v| v.as_str()) else {
                    return ApiResponse::error(req.id, "Missing attempt_id parameter");
                };
                let mut attempt = match store.experiment_attempts().get_attempt(attempt_id) {
                    Ok(Some(a)) => a,
                    Ok(None) => return ApiResponse::error(req.id, "Attempt not found"),
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                };
                if let Some(ref ext_ref) = attempt.external_ref {
                    let resolver = custos_integrations::compute::DefaultExecutionTargetResolver;
                    let work_dir = custos_protocol::profile::custos_home_dir();
                    let pod_id = matches!(
                        attempt.backend,
                        custos_contracts::ComputeBackendKind::RunPod
                            | custos_contracts::ComputeBackendKind::VastAi
                    )
                    .then_some(ext_ref.job_id.as_str());
                    let adapter =
                        custos_contracts::contracts::compute::ExecutionTargetResolver::resolve(
                            &resolver,
                            attempt.backend,
                            &work_dir,
                            Some(ext_ref.account_ref.as_str()),
                            None,
                            None,
                            pod_id,
                            None,
                        );
                    let _ = adapter.stop_job(ext_ref).await;
                }
                attempt.exec_state = ExecState::Abandoned;
                if let Err(e) = store.experiment_attempts().save_attempt(&attempt) {
                    return ApiResponse::error(req.id, e.to_string());
                }
                emit_experiment_updated(self.event_bus(), &attempt.id);
                ApiResponse::success(
                    req.id,
                    serde_json::json!({ "abandoned": true, "attempt": attempt }),
                )
            }
            "v1.experiment.collection.promote" => {
                let Some(collection_id) = req.params.get("collection_id").and_then(|v| v.as_str())
                else {
                    return ApiResponse::error(req.id, "Missing collection_id parameter");
                };
                let Some(winner_id) = req.params.get("winner_attempt_id").and_then(|v| v.as_str())
                else {
                    return ApiResponse::error(req.id, "Missing winner_attempt_id parameter");
                };
                let kind = req
                    .params
                    .get("kind")
                    .and_then(|v| v.as_str())
                    .unwrap_or("ablation");
                match store
                    .attempt_collections()
                    .set_winner(collection_id, kind, winner_id)
                {
                    Ok(true) => {
                        emit_experiment_updated(self.event_bus(), collection_id);
                        ApiResponse::success(
                            req.id,
                            serde_json::json!({ "promoted": true, "winner_attempt_id": winner_id }),
                        )
                    }
                    Ok(false) => {
                        let rec = custos_storage::AttemptCollectionRecord {
                            attempt_id: collection_id.to_string(),
                            kind: kind.to_string(),
                            settled: false,
                            last_offset: 0,
                            updated_at: chrono::Utc::now().timestamp(),
                            workbench_lens: "research".into(),
                            frozen_control_globs: vec!["eval/**".into(), "splits.json".into()],
                            control_manifest_hash: None,
                            primary_metric_key: None,
                            budget_cap_usd: None,
                            winner_attempt_id: Some(winner_id.to_string()),
                        };
                        if let Err(e) = store.attempt_collections().upsert(&rec) {
                            return ApiResponse::error(req.id, e.to_string());
                        }
                        emit_experiment_updated(self.event_bus(), collection_id);
                        ApiResponse::success(
                            req.id,
                            serde_json::json!({ "promoted": true, "winner_attempt_id": winner_id }),
                        )
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.experiment.failed.list" => {
                let experiment_id = req.params.get("experiment_id").and_then(|v| v.as_str());
                let attempts = match store.experiment_attempts().list_all_attempts() {
                    Ok(a) => a,
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                };
                let failed: Vec<ExecutionAttempt> = attempts
                    .into_iter()
                    .filter(|a| matches!(a.exec_state, ExecState::Failed | ExecState::Abandoned))
                    .filter(|a| experiment_id.is_none_or(|eid| a.experiment_id == eid))
                    .collect();
                ApiResponse::success(req.id, serde_json::json!({ "failed_attempts": failed }))
            }
            unknown => ApiResponse::error(req.id, format!("Unknown method: {unknown}")),
        }
    }
}

fn emit_experiment_updated(bus: &GlobalEventBus, actor: &str) {
    let _ = bus.send(DaemonBroadcastEvent::DomainDataUpdated {
        workbench_id: "research".into(),
        topic: "experiment_updated".into(),
        workspace_id: None,
        task_id: None,
        actor: Some(actor.to_string()),
    });
}
