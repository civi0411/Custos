//! Background Sweepers and Scheduler Jobs (SADE R8 §6.8)

use custos_storage::SqliteTaskStore;
use std::sync::Arc;
use std::time::Duration;

/// Spawns startup credential initialization, the 5-minute OAuth sweeper, the 60-second uncertain runs
/// reconciler, and the hourly storage/CAS/scratch/worktree reaper.
pub fn spawn_background_sweepers(
    credentials: Arc<crate::credentials::ProviderCredentials>,
    store: Arc<SqliteTaskStore>,
) {
    // Background OAuth Token Sweeper Job: runs every 5 minutes and refreshes expiring tokens
    let sweeper_credentials = credentials;
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(300));
        interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        interval.tick().await;
        loop {
            interval.tick().await;
            let now_ms = chrono::Utc::now().timestamp_millis();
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

    // Background Uncertain Runs Reconciler (Phase 1 / F04): polls uncertain runs every 60s via spawn_blocking
    let uncertain_store = store.clone();
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(60));
        loop {
            interval.tick().await;
            let st = uncertain_store.clone();
            let _ = tokio::task::spawn_blocking(move || {
                if let Ok(uncertain_runs) = st.list_uncertain_runs() {
                    let now = chrono::Utc::now();
                    for mut run in uncertain_runs {
                        if (now - run.started_at).num_hours() >= 24 {
                            tracing::warn!(run_id = %run.id, "Uncertain run timed out after 24h; marking failed");
                            run.status = custos_contracts::RunStatus::Failed;
                            run.ended_at = Some(now);
                            let _ = st.runs().save_run(&mut run);
                        }
                    }
                }
            })
            .await;
        }
    });

    // Startup Zombie Task & Working PersonaItem Reconciler
    let startup_reconcile_store = store.clone();
    tokio::spawn(async move {
        if let Ok(Ok(reconciled)) = tokio::task::spawn_blocking(move || {
            startup_reconcile_store
                .maintenance()
                .reconcile_zombie_tasks()
        })
        .await
        {
            if reconciled > 0 {
                tracing::info!(
                    reconciled,
                    "Reconciled stale running tasks and working items on startup"
                );
            }
        }
    });

    // Background Storage, CAS Quota, Scratch & Clean Worktree Reaper: runs every hour (skips t=0 boot contention)
    let pruning_store = store.clone();
    super::experiment_supervisor::spawn_experiment_attempt_supervisor(store);
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(3600));
        interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        interval.tick().await;
        loop {
            interval.tick().await;
            let st = pruning_store.clone();
            let opts = custos_storage::StoragePruneOptions {
                prune_expired_commands: true,
                prune_outbox_messages: true,
                prune_terminal_tasks_older_than_days: None,
                prune_sessions_older_than_days: None,
                prune_telemetry_older_than_days: Some(30),
                vacuum: false,
            };
            match tokio::task::spawn_blocking(move || st.maintenance().prune_storage(&opts)).await {
                Ok(Ok(rep))
                    if rep.commands_deleted > 0
                        || rep.outbox_messages_deleted > 0
                        || rep.telemetry_deleted > 0 =>
                {
                    tracing::info!(
                        commands = rep.commands_deleted,
                        outbox = rep.outbox_messages_deleted,
                        telemetry = rep.telemetry_deleted,
                        "Pruned stale command_ledger, outbox_messages, and historical telemetry"
                    );
                }
                Ok(Ok(_)) => {}
                Ok(Err(err)) => tracing::warn!(error = %err, "Background storage pruning failed"),
                Err(err) => tracing::warn!(error = %err, "Background storage pruning join error"),
            }

            let home_dir = custos_protocol::profile::custos_home_dir();
            let reap = super::reaper::reap_stale_runtime_storage(&pruning_store, &home_dir).await;
            if reap.scratch_entries_removed > 0
                || reap.worktrees_reaped > 0
                || reap.cas_bytes_reclaimed > 0
            {
                tracing::info!(
                    scratch_removed = reap.scratch_entries_removed,
                    worktrees_reaped = reap.worktrees_reaped,
                    dirty_skipped = reap.dirty_worktrees_skipped,
                    cas_reclaimed_bytes = reap.cas_bytes_reclaimed,
                    "Completed runtime storage, scratch, CAS, and clean worktree reaping"
                );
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
        let init_store = store.clone();
        let initial_jobs = tokio::task::spawn_blocking(move || {
            init_store
                .fleet_automation()
                .list_headless_jobs()
                .unwrap_or_default()
        })
        .await
        .unwrap_or_default();

        for job in initial_jobs {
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
                    let first_run = chrono::Utc::now() + chrono::Duration::seconds(secs as i64);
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

        let mut last_tidy_at = chrono::Utc::now() - chrono::Duration::hours(24);
        let mut interval = tokio::time::interval(Duration::from_secs(30));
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
                let mut loaded_profile: Option<custos_contracts::oi::AgentPersonaProfile> = None;
                let mut system_prompt: Option<String> = None;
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
                        let (sys, dyn_prompt, _) =
                            crate::application::personas::model_routing::assemble_split_persona_prompt(
                                &profile,
                                &memory_lines,
                                &[],
                                &prompt,
                                true,
                            );
                        system_prompt = Some(sys);
                        prompt = dyn_prompt;
                        loaded_profile = Some(profile);
                    }
                }
                match task_service.create_task(title).await {
                    Ok(task) => {
                        let actor = if is_look_around {
                            format!("look_around:{headless_id}")
                        } else {
                            format!("automation:{headless_id}")
                        };
                        let mut cmd =
                            custos_contracts::StartRunCommand::new(task.id.clone(), actor.clone())
                                .with_prompt(prompt)
                                .with_preferred_mode("model");
                        cmd.system_prompt = system_prompt;
                        cmd.persona_id = target_persona_id;
                        cmd.allocated_budget_tokens = Some(
                            crate::application::personas::model_routing::default_persona_budget_tokens(
                                loaded_profile.as_ref(),
                                &actor,
                            ),
                        );
                        let (def_m, def_a) = crate::application::personas::model_routing::resolve_verified_default_model_and_account(store.providers());
                        cmd.model = loaded_profile
                            .as_ref()
                            .and_then(|p| p.preferred_model.clone())
                            .filter(|s| !s.trim().is_empty())
                            .or(def_m);
                        cmd.provider_account_id = loaded_profile
                            .as_ref()
                            .and_then(|p| p.preferred_account_id.clone())
                            .filter(|s| !s.trim().is_empty())
                            .or(def_a);
                        cmd.reasoning_effort = if is_look_around {
                            Some("low".into())
                        } else {
                            loaded_profile
                                .as_ref()
                                .and_then(|p| p.preferred_effort.clone())
                        };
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
            if let Err(err) =
                crate::relay_client::connect_and_serve_relay(&trimmed, api.clone()).await
            {
                tracing::warn!(error = %err, "Cloud relay tunnel disconnected; retrying in 5s");
            }
            tokio::time::sleep(Duration::from_secs(5)).await;
        }
    });
}
