//! Background Sweepers and Jobs (SADE R8 §6.8)

use custos_storage::SqliteTaskStore;
use std::sync::Arc;

/// Spawns startup credential initialization, the 5-minute OAuth sweeper, and the 60-second uncertain runs reconciler.
pub fn spawn_background_sweepers(
    credentials: Arc<crate::credentials::ProviderCredentials>,
    store: Arc<SqliteTaskStore>,
) {
    let startup_credentials = credentials.clone();
    tokio::spawn(async move {
        if startup_credentials.initialize().await.is_err() {
            tracing::warn!(
                "Provider secure storage needs attention; affected accounts remain blocked"
            );
        }
    });

    // Background OAuth Token Sweeper Job: runs every 5 minutes and refreshes expiring tokens
    let sweeper_credentials = credentials;
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(std::time::Duration::from_secs(300));
        loop {
            interval.tick().await;
            let now_ms = chrono::Utc::now().timestamp_millis();
            // Check tokens expiring within the next 10 minutes (600 seconds)
            let threshold_ms = now_ms + (600 * 1000);
            if let Ok(expiring) = sweeper_credentials
                .list_expiring_oauth_tokens(threshold_ms)
                .await
            {
                for tok in expiring {
                    let settings = match custos_integrations::connectors::oauth::oauth_settings(
                        &tok.service_type,
                    ) {
                        Ok(v) => v,
                        Err(_) => continue,
                    };
                    let manager = custos_integrations::connectors::oauth::OAuthPkceManager::new(
                        &settings.0,
                        &settings.1,
                    );
                    tracing::info!(provider_id = %tok.provider_id, "Sweeper job refreshing expiring OAuth token");
                    if let Ok(refreshed) = manager.refresh_token(&settings.2, &tok).await {
                        match sweeper_credentials.save_refreshed(&tok, &refreshed).await {
                            Ok(()) => {
                                tracing::info!(provider_id = %tok.provider_id, "Sweeper saved refreshed credential")
                            }
                            Err(_) => {
                                tracing::warn!(provider_id = %tok.provider_id, "Sweeper could not save refreshed credential")
                            }
                        }
                    }
                }
            }
        }
    });

    // Background Uncertain Runs Reconciler (Phase 1 / F04): polls uncertain runs every 60s
    let uncertain_store = store.clone();
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(std::time::Duration::from_secs(60));
        loop {
            interval.tick().await;
            if let Ok(uncertain_runs) = uncertain_store.list_uncertain_runs() {
                let now = chrono::Utc::now();
                for mut run in uncertain_runs {
                    let is_expired = (now - run.started_at).num_hours() >= 24;

                    if is_expired {
                        tracing::warn!(run_id = %run.id, "Uncertain run timed out after 24h; marking failed");
                        run.status = custos_contracts::RunStatus::Failed;
                        run.ended_at = Some(now);
                        let _ = uncertain_store.runs().save_run(&mut run);
                    }
                }
            }
        }
    });

    // Background Telemetry Retention Pruner: runs every hour and prunes historical spans/logs older than 30 days
    let pruning_store = store;
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(std::time::Duration::from_secs(3600));
        loop {
            interval.tick().await;
            let now_ms = chrono::Utc::now().timestamp_millis();
            let cutoff_30d_ms = now_ms - (30 * 24 * 3600 * 1000);
            match pruning_store
                .runs()
                .prune_telemetry_before(cutoff_30d_ms, cutoff_30d_ms)
            {
                Ok(pruned) if pruned > 0 => {
                    tracing::info!(
                        pruned,
                        "Pruned historical telemetry records older than 30 days"
                    );
                }
                Ok(_) => {}
                Err(err) => {
                    tracing::warn!(error = %err, "Historical telemetry pruning failed");
                }
            }
        }
    });
}

/// Spawns the unified WorkflowScheduler ticker sharing the coordinator/API scheduler instance.
pub fn spawn_workflow_scheduler_ticker(
    scheduler: Arc<custos_engine::orchestration::WorkflowScheduler>,
    store: Arc<SqliteTaskStore>,
    task_service: Arc<custos_engine::TaskService>,
    workflow: Arc<dyn custos_contracts::WorkflowPort>,
    event_bus: crate::api::contexts::GlobalEventBus,
) {
    tokio::spawn(async move {
        if let Ok(jobs) = store.fleet_automation().list_headless_jobs() {
            for job in jobs {
                if job.status == custos_contracts::HeadlessJobStatus::Cancelled {
                    continue;
                }
                let payload = serde_json::json!({
                    "headless_job_id": job.id,
                    "prompt": job.spec.command_or_script,
                    "workspace_id": job.spec.workspace_id,
                    "target_type": job.spec.target_type,
                });
                match job.trigger {
                    custos_contracts::HeadlessTrigger::Cron { ref schedule } => {
                        let first_run = custos_engine::orchestration::scheduler::next_cron_run(
                            schedule,
                            chrono::Utc::now(),
                        );
                        scheduler
                            .upsert_job(
                                custos_engine::orchestration::scheduler::ScheduledJobId::new(&job.id),
                                job.name.clone(),
                                custos_engine::orchestration::scheduler::JobRecurrence::Cron {
                                    expression: schedule.clone(),
                                },
                                first_run,
                                payload,
                            )
                            .await;
                    }
                    custos_contracts::HeadlessTrigger::Interval { interval_secs } => {
                        let secs = interval_secs.max(10);
                        let first_run =
                            chrono::Utc::now() + chrono::Duration::seconds(secs as i64);
                        scheduler
                            .upsert_job(
                                custos_engine::orchestration::scheduler::ScheduledJobId::new(&job.id),
                                job.name.clone(),
                                custos_engine::orchestration::scheduler::JobRecurrence::Interval {
                                    seconds: secs,
                                },
                                first_run,
                                payload,
                            )
                            .await;
                    }
                    _ => {}
                }
            }
        }

        let mut last_tidy_at = chrono::Utc::now() - chrono::Duration::hours(24);
        let mut interval = tokio::time::interval(std::time::Duration::from_secs(30));
        loop {
            interval.tick().await;
            let now = chrono::Utc::now();
            if !scheduler.check_wake_settled(now.timestamp_millis()) {
                continue;
            }
            if now.signed_duration_since(last_tidy_at).num_hours() >= 24 {
                last_tidy_at = now;
                let policy = custos_contracts::context::memory::ConsolidationPolicy::default();
                if let Ok(report) =
                    crate::application::personas::NightlyTidyUpService::run_nightly_tidy(
                        &store, 30, &policy,
                    )
                    .await
                {
                    if report.pruned_handled_items > 0 || report.archived_duplicate_facts > 0 {
                        tracing::info!(
                            pruned = report.pruned_handled_items,
                            archived = report.archived_duplicate_facts,
                            "NightlyTidyUpService completed sleep-time maintenance"
                        );
                    }
                }
            }
            let due = scheduler.get_due_jobs(now).await;
            for job in due {
                let job_key = job.id.to_string();
                let lane = scheduler.lane_for(&job_key).await;
                let _guard = lane.lock().await;
                let _ = scheduler.mark_running(&job.id).await;

                let mut prompt = job
                    .contract_payload
                    .get("prompt")
                    .and_then(|v| v.as_str())
                    .unwrap_or(&job.name)
                    .to_string();
                let workspace_id = job
                    .contract_payload
                    .get("workspace_id")
                    .and_then(|v| v.as_str())
                    .map(str::to_string);
                let raw_target_type = job
                    .contract_payload
                    .get("target_type")
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let mut is_look_around = raw_target_type.starts_with("look_around:");
                let target_persona_id = raw_target_type
                    .strip_prefix("persona:")
                    .or_else(|| raw_target_type.strip_prefix("look_around:"))
                    .map(str::trim)
                    .filter(|p| !p.is_empty())
                    .map(str::to_string);

                let headless_id = job
                    .contract_payload
                    .get("headless_job_id")
                    .and_then(|v| v.as_str())
                    .map(str::to_string)
                    .unwrap_or_else(|| job_key.clone());
                let title = format!("Scheduled: {}", job.name);
                if let Some(ref pid) = target_persona_id {
                    if let Ok(Some(profile)) =
                        custos_contracts::PersonaRegistryPort::get_persona(store.personas(), pid)
                            .await
                    {
                        if !profile.enabled {
                            let _ = scheduler
                                .mark_finished(&job.id, true, Some("Persona is disabled".into()))
                                .await;
                            continue;
                        }
                        if profile.look_around_job_id.as_deref() == Some(headless_id.as_str()) {
                            is_look_around = true;
                        }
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
                        if is_look_around {
                            prompt.push_str(
                                "\n\n[LookAround Read-Only Patrol]\nReturn ONLY a JSON array of objects `[{\"dedup_key\",\"title\",\"summary\",\"prompt_ask\",\"priority\"}]` for genuinely actionable findings, or reply exactly `[[CUSTOS_QUIET]]` if nothing needs attention.",
                            );
                        }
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
                match task_service.create_task(title).await {
                    Ok(task) => {
                        let actor = if is_look_around {
                            format!("look_around:{headless_id}")
                        } else {
                            format!("automation:{headless_id}")
                        };
                        let mut cmd = custos_contracts::StartRunCommand::new(
                            task.id.clone(),
                            actor,
                        )
                        .with_prompt(prompt);
                        cmd.persona_id = target_persona_id;
                        if let Ok(list) = store.providers().list_providers() {
                            let active = list
                                .iter()
                                .find(|p| matches!(p.status.as_str(), "active" | "configured") && p.default_model.as_deref().is_some_and(|m| !m.trim().is_empty()))
                                .or_else(|| list.iter().find(|p| matches!(p.status.as_str(), "active" | "configured")))
                                .or_else(|| list.first());
                            if let Some(cfg) = active {
                                cmd.model = cfg.default_model.clone().filter(|m| !m.trim().is_empty()).or_else(|| {
                                    Some(match cfg.service_type.as_str() {
                                        "anthropic" => "claude-sonnet-4-5".into(),
                                        "openai" | "codex" => "gpt-4.1".into(),
                                        "gemini" | "google" => "gemini-2.5-flash".into(),
                                        "deepseek" => "deepseek-chat".into(),
                                        _ => "llama3.2".into(),
                                    })
                                });
                                cmd.provider_account_id = Some(cfg.id.clone());
                            }
                        }
                        if let Some(ws_id) = workspace_id {
                            cmd = cmd.with_workspace_id(ws_id);
                        }
                        match workflow.start_run_background(cmd).await {
                            Ok(_) => {
                                let _ = event_bus.send(
                                    crate::api::contexts::DaemonBroadcastEvent::AutomationJobDispatched {
                                        job_id: job_key,
                                        task_id: task.id.clone(),
                                    },
                                );
                                let _ = scheduler.mark_finished(&job.id, true, None).await;
                            }
                            Err(err) => {
                                let _ = scheduler
                                    .mark_finished(&job.id, false, Some(err.to_string()))
                                    .await;
                            }
                        }
                    }
                    Err(err) => {
                        let _ = scheduler
                            .mark_finished(&job.id, false, Some(err.to_string()))
                            .await;
                    }
                }
            }
        }
    });
}

/// Spawns the outbound `custos-cloud` WebSocket tunnel when `CUSTOS_CLOUD_WS_URL` is configured.
pub fn spawn_relay_tunnel_if_configured(api: Arc<crate::api::LocalApiDispatcher>) {
    let Ok(ws_url) = std::env::var("CUSTOS_CLOUD_WS_URL") else {
        return;
    };
    let trimmed = ws_url.trim().to_string();
    if trimmed.is_empty() {
        return;
    }
    tokio::spawn(async move {
        loop {
            if let Err(err) = crate::relay_client::connect_and_serve_relay(&trimmed, api.clone()).await {
                tracing::warn!(error = %err, "Cloud relay tunnel disconnected; retrying in 5s");
            }
            tokio::time::sleep(std::time::Duration::from_secs(5)).await;
        }
    });
}
