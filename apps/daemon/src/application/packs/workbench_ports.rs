//! Hexagonal Domain Port Adapters injected lazily into `DomainPackRegistry` at Ring 4.

use super::*;
use custos_contracts::DomainError;
use std::sync::Arc;

#[cfg(feature = "custos-workbench-assistant")]
struct DaemonAssistantDomainAdapter {
    store: Arc<custos_storage::SqliteTaskStore>,
    scheduler: Arc<custos_engine::orchestration::WorkflowScheduler>,
}

#[cfg(feature = "custos-workbench-assistant")]
#[async_trait::async_trait]
impl custos_workbench_assistant::AssistantDomainPort for DaemonAssistantDomainAdapter {
    async fn summarize_context(
        &self,
        _workspace_id: Option<&str>,
        task_id: &str,
    ) -> Result<custos_workbench_assistant::AssistantContextSummary, DomainError> {
        use custos_engine::contracts::storage::OutboxPort;
        let drafts = custos_workbench_assistant::AssistantRepository::try_from_raw(
            self.store.db().writer_arc(),
        )?
        .list_drafts_sync(None, (!task_id.is_empty()).then_some(task_id))?;
        let pending_outbox = self
            .store
            .outbox()
            .list_by_status(custos_engine::contracts::storage::OutboxStatus::Pending)
            .await
            .map(|items| items.len())
            .unwrap_or(0);
        let automations = self
            .store
            .fleet_automation()
            .list_headless_jobs()
            .map(|jobs| {
                jobs.into_iter()
                    .filter(|j| j.status != HeadlessJobStatus::Cancelled)
                    .count()
            })
            .unwrap_or(0);
        // Resolve session_id for the task (notes are indexed by session_id, never task_id).
        let recent_note_titles = if !task_id.trim().is_empty() {
            let resolved_session = self
                .store
                .runs()
                .list_runs_for_task(task_id)
                .ok()
                .and_then(|runs| {
                    runs.into_iter().rev().find_map(|r| {
                        r.metadata
                            .get("session_id")
                            .and_then(|v| v.as_str())
                            .map(str::trim)
                            .filter(|s| !s.is_empty())
                            .map(str::to_string)
                    })
                })
                .or_else(|| {
                    self.store
                        .tasks()
                        .get_task(task_id)
                        .ok()
                        .flatten()
                        .and_then(|t| {
                            t.metadata
                                .get("session_id")
                                .and_then(|v| v.as_str())
                                .map(str::trim)
                                .filter(|s| !s.is_empty())
                                .map(str::to_string)
                        })
                });
            match resolved_session {
                Some(sid) => self
                    .store
                    .shared_capabilities()
                    .list_notes(Some(&sid))
                    .map(|notes| notes.into_iter().take(3).map(|n| n.title).collect())
                    .unwrap_or_default(),
                None => Vec::new(),
            }
        } else {
            Vec::new()
        };
        Ok(custos_workbench_assistant::AssistantContextSummary {
            drafts_count: drafts.len(),
            pending_outbox_count: pending_outbox,
            automations_count: automations,
            recent_note_titles,
        })
    }

    async fn list_automation_jobs(&self) -> Result<serde_json::Value, DomainError> {
        let jobs = self.store.fleet_automation().list_headless_jobs()?;
        serde_json::to_value(jobs).map_err(|e| DomainError::Validation(e.to_string()))
    }

    async fn schedule_automation_job(
        &self,
        params: &serde_json::Value,
    ) -> Result<serde_json::Value, DomainError> {
        let fleet = self.store.fleet_automation();
        let existing_id = params
            .get("job_id")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty());

        let job = if let Some(jid) = existing_id {
            let mut job = fleet
                .get_headless_job(jid)?
                .ok_or_else(|| DomainError::NotFound {
                    kind: "headless_automation_job".into(),
                    id: jid.to_string(),
                })?;
            if let Some(name) = params
                .get("name")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
            {
                job.name = name.to_string();
            }
            if let Some(prompt) = params
                .get("prompt")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
            {
                job.spec.command_or_script = prompt.to_string();
            }
            if let Some(status_str) = params.get("status").and_then(|v| v.as_str()) {
                job.status = match status_str {
                    "paused" | "cancelled" => HeadlessJobStatus::Cancelled,
                    _ => HeadlessJobStatus::Pending,
                };
            }
            job
        } else {
            let name = params
                .get("name")
                .or_else(|| params.get("title"))
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
                .ok_or_else(|| DomainError::Validation("Missing automation 'name'".into()))?;
            let prompt = params
                .get("prompt")
                .or_else(|| params.get("title"))
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
                .ok_or_else(|| DomainError::Validation("Missing automation 'prompt'".into()))?;
            let trigger = if let Some(cron) = params
                .get("cron")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
            {
                custos_contracts::HeadlessTrigger::Cron {
                    schedule: cron.to_string(),
                }
            } else {
                let secs = params
                    .get("interval_secs")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(3600)
                    .max(60);
                custos_contracts::HeadlessTrigger::Interval {
                    interval_secs: secs,
                }
            };
            let spec = custos_contracts::HeadlessTaskSpec {
                workspace_id: params
                    .get("workspace_id")
                    .and_then(|v| v.as_str())
                    .map(str::to_string),
                target_type: "local_process".to_string(),
                command_or_script: prompt.to_string(),
                timeout_secs: 300,
                env: std::collections::HashMap::new(),
                required_evidence: Vec::new(),
            };
            HeadlessAutomationJob::new(name, spec, trigger)?
        };

        fleet.save_headless_job(&job)?;
        let sched_id = custos_engine::orchestration::scheduler::ScheduledJobId::new(&job.id);
        if job.status == HeadlessJobStatus::Cancelled {
            let _ = self.scheduler.cancel(&sched_id).await;
        } else if let custos_contracts::HeadlessTrigger::Interval { interval_secs } = job.trigger {
            let secs = interval_secs.max(60);
            self.scheduler
                .upsert_job(
                    sched_id,
                    job.name.clone(),
                    custos_engine::orchestration::scheduler::JobRecurrence::Interval {
                        seconds: secs,
                    },
                    chrono::Utc::now() + chrono::Duration::seconds(secs as i64),
                    serde_json::json!({
                        "headless_job_id": job.id,
                        "prompt": job.spec.command_or_script,
                        "workspace_id": job.spec.workspace_id,
                        "target_type": job.spec.target_type,
                    }),
                )
                .await;
        } else if let custos_contracts::HeadlessTrigger::Cron { ref schedule } = job.trigger {
            let first = custos_engine::orchestration::scheduler::next_cron_run(
                schedule,
                chrono::Utc::now(),
            );
            self.scheduler
                .upsert_job(
                    sched_id,
                    job.name.clone(),
                    custos_engine::orchestration::scheduler::JobRecurrence::Cron {
                        expression: schedule.clone(),
                    },
                    first,
                    serde_json::json!({
                        "headless_job_id": job.id,
                        "prompt": job.spec.command_or_script,
                        "workspace_id": job.spec.workspace_id,
                        "target_type": job.spec.target_type,
                    }),
                )
                .await;
        }
        Ok(serde_json::json!({ "saved": true, "job": job }))
    }
}

#[cfg(feature = "custos-workbench-coding")]
struct DaemonCodingInsightAdapter {
    workspace: Option<Arc<WorkspaceCoordinator>>,
    files: Arc<dyn WorkspaceFilesPort>,
    store: Arc<custos_storage::SqliteTaskStore>,
}

#[cfg(feature = "custos-workbench-coding")]
impl DaemonCodingInsightAdapter {
    async fn rank_internal(
        &self,
        workspace_id: Option<&str>,
        focus_query: &str,
        top_k: usize,
    ) -> Result<(Option<String>, usize, Vec<serde_json::Value>), DomainError> {
        let Some(ref coord) = self.workspace else {
            return Ok((None, 0, Vec::new()));
        };
        // Fail closed when workspace_id is missing instead of guessing the first ready repo.
        let Some(wid) = workspace_id.filter(|s| !s.trim().is_empty()) else {
            return Ok((None, 0, Vec::new()));
        };
        let ws = coord
            .get_workspace(&custos_contracts::WorkspaceId(wid.to_string()))
            .await?;
        let Some(ws) = ws else {
            return Ok((None, 0, Vec::new()));
        };

        let data_root = self
            .store
            .db()
            .database_path()
            .and_then(|p| p.parent().map(|d| d.to_path_buf()))
            .unwrap_or_else(|| custos_protocol::profile::custos_home_dir().join("data"));
        let ds_store = custos_storage::WorkbenchDatasetStore::new(
            data_root,
            "coding",
            custos_contracts::pipeline::DataModality::Code,
        )?;
        let pod = custos_workbench_coding::CodingSymbolPod::open(
            ds_store.pod_dir().to_path_buf(),
            512 * 1024 * 1024,
        );
        let outcome = pod
            .index_and_rank_workspace(self.files.as_ref(), &ws, focus_query, top_k)
            .await?;
        let ranked = outcome
            .ranked
            .into_iter()
            .map(|(path, score, symbols)| {
                serde_json::json!({
                    "path": path,
                    "score": score,
                    "symbols": symbols,
                })
            })
            .collect();
        Ok((Some(ws.name), outcome.total_indexed_blobs, ranked))
    }
}

#[cfg(feature = "custos-workbench-coding")]
#[async_trait::async_trait]
impl custos_workbench_coding::CodingInsightPort for DaemonCodingInsightAdapter {
    async fn summarize_workspace(
        &self,
        workspace_id: Option<&str>,
        _task_id: &str,
    ) -> Result<custos_workbench_coding::CodingContextSummary, DomainError> {
        let (ws_name, indexed_blobs, ranked) = self
            .rank_internal(workspace_id, "", 5)
            .await
            .unwrap_or((None, 0, Vec::new()));
        let top_symbols = ranked
            .into_iter()
            .filter_map(|v| v.get("path").and_then(|p| p.as_str()).map(String::from))
            .collect();
        Ok(custos_workbench_coding::CodingContextSummary {
            workspace_name: ws_name,
            indexed_blobs,
            top_symbols,
        })
    }

    async fn rank_symbols(
        &self,
        workspace_id: Option<&str>,
        focus_query: &str,
        top_k: usize,
    ) -> Result<serde_json::Value, DomainError> {
        let (ws_name, indexed_blobs, ranked) =
            self.rank_internal(workspace_id, focus_query, top_k).await?;
        Ok(serde_json::json!({
            "workspace": ws_name,
            "indexed_blobs": indexed_blobs,
            "ranked_files": ranked,
        }))
    }
}

impl LocalApiDispatcher {
    pub(crate) fn wire_pack_ports_for(&self, component_id: &str) {
        let Some(store) = self.kernel.sqlite_store.as_ref() else {
            return;
        };
        match component_id {
            #[cfg(feature = "custos-workbench-assistant")]
            "assistant" | "copilot" if self.workbenches.pack_registry.has_pack("assistant") => {
                let adapter = Arc::new(DaemonAssistantDomainAdapter {
                    store: Arc::clone(store),
                    scheduler: Arc::clone(&self.kernel.scheduler),
                });
                self.workbenches.pack_registry.register(Arc::new(
                    custos_workbench_assistant::AssistantPack::with_ports(
                        Some(Arc::new(self.kernel.grants.clone())),
                        adapter,
                    ),
                ));
            }
            #[cfg(feature = "custos-workbench-coding")]
            "coding" | "engineering" if self.workbenches.pack_registry.has_pack("coding") => {
                let adapter = Arc::new(DaemonCodingInsightAdapter {
                    workspace: self.env.workspace.clone(),
                    files: Arc::clone(&self.env.files),
                    store: Arc::clone(store),
                });
                self.workbenches.pack_registry.register(Arc::new(
                    custos_workbench_coding::EngineeringPack::with_insight_port(adapter),
                ));
            }
            #[cfg(feature = "custos-workbench-quant")]
            "quant" if self.workbenches.pack_registry.has_pack("quant") => {
                if let Some(repo) = self.quant_port() {
                    let feed = self.public_market_feed_port();
                    self.workbenches.pack_registry.register(Arc::new(
                        custos_workbench_quant::QuantPack::with_ports(repo, feed),
                    ));
                }
            }
            #[cfg(feature = "custos-workbench-research")]
            "research" if self.workbenches.pack_registry.has_pack("research") => {
                if let Some(repo) = self.research_repo() {
                    let lookup = self.literature_lookup_port();
                    self.workbenches.pack_registry.register(Arc::new(
                        custos_workbench_research::ResearchPack::with_ports(repo, lookup),
                    ));
                }
            }
            _ => {}
        }
    }
}
