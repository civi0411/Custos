//! Coordinators, TaskRuntime, and LocalApiDispatcher Bootstrap (SADE R8 §6.8)

use std::path::Path;
use std::sync::Arc;

use custos_contracts::DomainError;
use custos_contracts::ModelPort;
use custos_engine::bridge::BridgeService;
use custos_engine::compute::WorkloadAdmissionCoordinator;
use custos_engine::contracts::kernel::TrustedKernel;
use custos_engine::session::SessionManager;
use custos_engine::workflow::TaskRuntime;
use custos_engine::workspace::{WorkspaceCoordinator, WorkspaceLeaseManager};
use custos_engine::DomainPackRegistry;
use custos_engine::TaskService;
use custos_engine::{PythonKernelCoordinator, TerminalCoordinator};
use custos_integrations::mcp::McpFederationHub;
use custos_integrations::routing::availability::ModelAvailability;
use custos_integrations::sandbox::SovereignDeveloperAdapter;
use custos_integrations::terminal::NativePtyDriver;
use custos_integrations::workspace::LocalWorkspaceFilesAdapter;
use custos_integrations::workspace::LocalWorkspaceProvider;
use custos_storage::SqliteTaskStore;

use crate::api::{LocalApiDependencies, LocalApiDispatcher};
use crate::credentials::ProviderCredentials;
use crate::oauth_callback_server::OAuthCallbackServer;
use custos_integrations::harness::HarnessRegistry;

static MODEL_PROFILE_STORE: std::sync::OnceLock<Arc<SqliteTaskStore>> = std::sync::OnceLock::new();

fn resolve_saved_model_settings(
    model_id: &str,
) -> custos_integrations::local::local_inference::config_resolver::ModelSettingsResolverResult {
    let Some(store) = MODEL_PROFILE_STORE.get() else {
        return Ok(None);
    };
    let clean_id = model_id.strip_prefix("native:").unwrap_or(model_id);
    let profile = match store.providers().get_local_model_load_profile(clean_id) {
        Ok(Some(p)) => Some(p),
        _ => {
            if let Ok(cached) = store.providers().list_cached_models(None) {
                if let Some(m) = cached
                    .into_iter()
                    .find(|m| m.file_path == clean_id || m.file_name == clean_id)
                {
                    store
                        .providers()
                        .get_local_model_load_profile(&m.file_path)
                        .ok()
                        .flatten()
                } else {
                    None
                }
            } else {
                None
            }
        }
    };
    let Some(p) = profile else {
        return Ok(None);
    };
    let mut settings = custos_integrations::local::local_inference::model::ModelSettings::default();
    if p.context_size > 0 {
        settings.context_size = Some(p.context_size.min(u32::MAX as u64) as u32);
    }
    settings.n_gpu_layers = match p.gpu_mode.as_str() {
        "off" => Some(0),
        "manual" => p.gpu_layers,
        "max" => Some(u32::MAX),
        _ => None,
    };
    settings.n_batch = p.eval_batch_size;
    settings.n_threads = p.cpu_threads.map(|v| v.min(i32::MAX as u32) as i32);
    settings.flash_attention = p.flash_attention;
    settings.use_mmap = p.mmap;
    settings.use_mlock = p.mlock;
    Ok(Some(settings))
}

fn detect_admission_devices() -> Vec<custos_contracts::ComputeDeviceRef> {
    let mut devices = vec![custos_contracts::ComputeDeviceRef::cpu()];
    #[cfg(target_os = "macos")]
    {
        let hw = custos_integrations::local::local_inference::metal_probe::probe_local_hardware();
        let mps_mb = (hw.metal_vram_limit_bytes / (1024 * 1024)).max(512);
        devices.push(custos_contracts::ComputeDeviceRef::apple_mps(mps_mb));
    }
    #[cfg(not(target_os = "macos"))]
    {
        let snapshot =
            custos_integrations::host::telemetry::collect_system_telemetry_with_options(false);
        for (idx, dev) in snapshot.resources.gpus.devices.into_iter().enumerate() {
            let mem_mb = dev.device_memory_total_mb.unwrap_or(8192).max(512);
            devices.push(custos_contracts::ComputeDeviceRef::cuda(
                idx as u32,
                dev.name,
                mem_mb,
                if dev.device_uuid.is_empty() {
                    None
                } else {
                    Some(dev.device_uuid)
                },
            ));
        }
    }
    devices
}

pub struct CoordinatorServices {
    pub workflow: Arc<TaskRuntime>,
    pub harnesses: Arc<HarnessRegistry>,
    pub lease_manager: Arc<WorkspaceLeaseManager>,
    pub workspace_coordinator: Arc<WorkspaceCoordinator>,
    pub environment_coordinator: Arc<custos_engine::environment::EnvironmentCoordinator>,
    pub terminal_coordinator: Arc<TerminalCoordinator>,
    pub python_coordinator: Option<Arc<PythonKernelCoordinator>>,
    pub admission_coordinator: Arc<WorkloadAdmissionCoordinator>,
    pub local_api: Arc<LocalApiDispatcher>,
}

#[allow(clippy::too_many_arguments)]
pub fn init_coordinators_and_api(
    store: Arc<SqliteTaskStore>,
    credentials: Arc<ProviderCredentials>,
    kernel: Arc<TrustedKernel>,
    model: Arc<dyn ModelPort>,
    sandbox: Arc<SovereignDeveloperAdapter>,
    task_service: Arc<TaskService>,
    session_manager: Arc<SessionManager>,
    bridge_service: Arc<BridgeService>,
    harnesses: Arc<HarnessRegistry>,
    pack_registry: Arc<DomainPackRegistry>,
    mcp_hub: Arc<McpFederationHub>,
    workspace_root: &Path,
    availability: ModelAvailability,
    live_runs: custos_engine::workflow::live::LiveRuns,
    supervision: Arc<custos_engine::workflow::SupervisionCoordinator>,
) -> Result<CoordinatorServices, DomainError> {
    let lease_manager = Arc::new(WorkspaceLeaseManager::with_git_port(
        workspace_root.to_path_buf(),
        Arc::new(custos_integrations::filesystem::workspace::LocalRepositoryGitAdapter::new()),
    ));
    let workspace_provider = Arc::new(LocalWorkspaceProvider::new());
    let workspace_coordinator =
        Arc::new(WorkspaceCoordinator::new(store.clone(), workspace_provider));

    let _ = MODEL_PROFILE_STORE.set(store.clone());
    custos_integrations::local::local_inference::config_resolver::set_model_settings_resolver(
        resolve_saved_model_settings,
    );

    let admission_coordinator = Arc::new(WorkloadAdmissionCoordinator::with_custom_devices(
        detect_admission_devices(),
    ));
    let local_inference =
        custos_integrations::local::InferenceRuntime::with_admission(admission_coordinator.clone())
            .ok();

    let (event_bus, _) = tokio::sync::broadcast::channel(256);
    let completion_hook = Arc::new(crate::application::personas::DaemonRunCompletionHook::new(
        store.clone(),
        event_bus.clone(),
    ));

    let cas_store = Arc::new(custos_storage::FsArtifactStore::new(
        custos_protocol::profile::custos_home_dir().join("artifacts"),
    ));

    let kernel_grants = kernel.authority().grants.clone();
    let model_tool_executor = Arc::new(
        crate::tool_executor::DaemonGovernedToolExecutor::new(
            sandbox.clone(),
            kernel.clone(),
            store.outbox().clone(),
        )
        .with_mcp_hub(mcp_hub.clone())
        .with_pack_registry(pack_registry.clone())
        .with_supervision(supervision.clone())
        .with_sqlite_store(store.clone())
        .with_event_bus(event_bus.clone())
        .with_workspace_coordinator(workspace_coordinator.clone())
        .with_cas(cas_store.clone()),
    );
    mcp_hub.set_gate_sync(model_tool_executor.clone());

    let default_tools = custos_engine::compile_governed_tools(
        custos_contracts::WorkbenchLens::Assistant,
        &pack_registry,
    );
    let governed = Arc::new(
        custos_engine::agent::runtime_port::GovernedAgentRuntime::new(
            model.clone(),
            "Custos Governed Agent Runtime",
            default_tools,
        )
        .with_pack_registry(pack_registry.clone())
        .with_memory_port(Arc::new(store.memory().clone()))
        .with_tool_executor(model_tool_executor.clone()),
    );
    let supervised_governed: Arc<dyn custos_engine::contracts::harness::AgentRuntimePort> =
        Arc::new(custos_engine::agent::SupervisedAgentRunner::new(
            governed,
            supervision.clone(),
        ));
    let mut updated_harnesses = (*harnesses).clone();
    if updated_harnesses.get("governed-agent-runtime").is_some() {
        updated_harnesses.replace_runtime("governed-agent-runtime", supervised_governed);
    } else {
        updated_harnesses.register(
            supervised_governed,
            "Governed Agent Runtime",
            "Custos kernel-mediated autonomous agent runtime with ExecutionPermits.",
            "internal",
        );
    }
    let harnesses = Arc::new(updated_harnesses);
    let default_harness_id = harnesses.default_harness_id().map(str::to_string);
    let harness_runtimes = harnesses.runtimes();

    let files_coordinator = Arc::new(LocalWorkspaceFilesAdapter::new());
    let live_runs_for_reaper = live_runs.clone();

    let workflow = Arc::new(
        TaskRuntime::new()
            .with_live_runs(live_runs)
            .with_cas(cas_store.clone())
            .with_files_port(files_coordinator.clone())
            .with_kernel(kernel.clone())
            .with_model(model.clone())
            .with_harnesses(harness_runtimes, default_harness_id.as_deref())
            .with_sandbox(sandbox.clone())
            .with_command_runner(Arc::new(
                custos_integrations::operations::LocalCommandRunner,
            ))
            .with_outbox(store.clone())
            .with_effect_ledger(store.clone())
            .with_run_store(store.clone())
            .with_session_store(store.clone())
            .with_journal_manager(session_manager.clone())
            .with_lease_manager(lease_manager.clone())
            .with_workspace_coordinator(workspace_coordinator.clone())
            .with_admission_coordinator(admission_coordinator.clone())
            .with_supervision(supervision.clone())
            .with_completion_hook(completion_hook.clone())
            .with_memory(Arc::new(store.memory().clone()))
            .with_tool_executor(model_tool_executor.clone()),
    );
    let wf_port: Arc<dyn custos_contracts::WorkflowPort> = workflow.clone();
    model_tool_executor.attach_workflow(&wf_port);
    completion_hook.attach_runtime(&wf_port, task_service.clone());
    workflow.validate_ready()?;
    let active_claims = store.runs().list_active_claims()?;
    workflow
        .dispatcher()
        .restore_from_active_claims(active_claims);

    let terminal_coordinator = Arc::new(TerminalCoordinator::new(Arc::new(NativePtyDriver)));
    // Register lazily-spawned PythonKernelCoordinator so on-demand packages requiring `notebook`
    // (e.g. `research`) can be enabled dynamically without restarting the daemon; no Python worker
    // process is spawned until a cell executes.
    let python_coordinator = Some(Arc::new(
        PythonKernelCoordinator::new(Arc::new(custos_integrations::notebook::LocalPythonDriver))
            .with_admission_coordinator(admission_coordinator.clone()),
    ));

    let oauth_callback_server =
        Arc::new(OAuthCallbackServer::with_credentials(credentials.clone()));

    let api_deps = LocalApiDependencies {
        terminal: terminal_coordinator.clone(),
        files: files_coordinator,
        harnesses: harnesses.clone(),
        python_kernel: python_coordinator.clone(),
        pack_registry: pack_registry.clone(),
        mcp_hub: mcp_hub.clone(),
        target_resolver: None,
    };

    let pty_term_for_poller = terminal_coordinator.clone();
    let pty_bus_for_poller = event_bus.clone();

    let environment_coordinator =
        Arc::new(custos_engine::environment::EnvironmentCoordinator::new(
            workspace_coordinator.clone(),
            Some(terminal_coordinator.clone() as Arc<dyn custos_engine::contracts::TerminalPort>),
        ));

    let local_api = LocalApiDispatcher::with_dependencies(
        task_service,
        session_manager,
        bridge_service,
        api_deps,
    )
    .with_event_bus(event_bus)
    .with_workflow(workflow.clone())
    .with_supervision(supervision)
    .with_usage_runs(store.clone())
    .with_sqlite_store(store.clone())
    .with_cas(cas_store)
    .with_trusted_kernel(kernel)
    .with_grants(kernel_grants)
    .with_workspace(workspace_coordinator.clone())
    .with_sandbox(sandbox)
    .with_environment_coordinator(environment_coordinator.clone())
    .with_model_availability(availability)
    .with_model_port(model)
    .with_providers(Arc::new(store.providers().clone()))
    .with_credentials(credentials)
    .with_fleet_automation(Arc::new(store.fleet_automation().clone()))
    .with_oauth_callback_server(oauth_callback_server);

    let push_gateway = Arc::new(custos_protocol::relay::ZeroPiiPushGateway::new(Arc::new(
        crate::push::RelayZeroPiiPushAdapter::from_env(),
    )));

    let local_api = Arc::new(
        local_api
            .with_outbox(Arc::new(store.outbox().clone()))
            .with_admission_coordinator(admission_coordinator.clone())
            .with_push_gateway(push_gateway),
    );
    {
        let weak_api = Arc::downgrade(&local_api);
        let _ = model_tool_executor
            .wake_workbench
            .set(Arc::new(move |wb_id: &str| {
                if let Some(api) = weak_api.upgrade() {
                    api.ensure_workbench_awake(wb_id);
                }
            }));
    }

    if let Ok(rt_handle) = tokio::runtime::Handle::try_current() {
        let idle_store = store.clone();
        let idle_mcp = mcp_hub;
        let idle_py = python_coordinator.clone();
        let idle_term = terminal_coordinator.clone();
        let idle_live = live_runs_for_reaper;
        let idle_llm = local_inference;
        let idle_workers = local_api.workbenches.worker_supervisor.clone();
        let idle_api = Arc::downgrade(&local_api);
        rt_handle.spawn(async move {
            let mut ticker = tokio::time::interval(std::time::Duration::from_secs(60));
            loop {
                ticker.tick().await;
                let st = idle_store.clone();
                let idle_mins = tokio::task::spawn_blocking(move || {
                    st.get_settings()
                        .ok()
                        .and_then(|m| m.get("runtime.idle_hibernate_minutes").cloned())
                        .and_then(|v| v.parse::<u64>().ok())
                        .unwrap_or(10)
                        .clamp(1, 10_080)
                })
                .await
                .unwrap_or(10);
                let idle_ttl = std::time::Duration::from_secs(idle_mins.saturating_mul(60));

                let mcp_reaped = idle_mcp.reap_idle_connections(idle_ttl).await;
                let py_reaped = match idle_py.as_ref() {
                    Some(py) => py.reap_idle_kernels(idle_ttl).await,
                    None => 0,
                };
                let term_reaped = idle_term.reap_exited_and_idle(idle_ttl);
                let live_reaped = idle_live.evict_expired();
                let llm_reaped = match idle_llm.as_ref() {
                    Some(llm) => llm.evict_idle_models(idle_ttl).await,
                    None => 0,
                };
                let workers_reaped = idle_workers.reap_idle(idle_ttl);
                let pods_reaped = if let Some(api) = idle_api.upgrade() {
                    let now_ms = chrono::Utc::now().timestamp_millis();
                    let idle_ids = api
                        .workbenches
                        .idle_workbenches(now_ms, idle_ttl.as_millis() as i64);
                    let count = idle_ids.len();
                    for wb_id in idle_ids {
                        api.release_workbench_resources(&wb_id).await;
                    }
                    count
                } else {
                    0
                };
                if mcp_reaped
                    + py_reaped
                    + term_reaped
                    + live_reaped
                    + llm_reaped
                    + workers_reaped
                    + pods_reaped
                    > 0
                {
                    tracing::info!(
                        mcp_reaped,
                        py_reaped,
                        term_reaped,
                        live_reaped,
                        llm_reaped,
                        workers_reaped,
                        pods_reaped,
                        idle_mins,
                        "Hibernated idle child runtimes, workbench pods, sidecar workers, and evicted expired replay buffers"
                    );
                }
            }
        });

        rt_handle.spawn(async move {
            use custos_engine::contracts::terminal::TerminalPort;
            let mut seen: std::collections::HashMap<String, (u64, bool)> =
                std::collections::HashMap::new();
            let mut idle_ticks: u32 = 0;
            loop {
                let sessions = pty_term_for_poller
                    .list_sessions(None)
                    .await
                    .unwrap_or_default();
                if sessions.is_empty() {
                    if !seen.is_empty() {
                        seen.clear();
                    }
                    idle_ticks = 0;
                    tokio::time::sleep(std::time::Duration::from_millis(3000)).await;
                    continue;
                }
                seen.retain(|id, _| sessions.iter().any(|s| &s.id == id));
                let mut any_changed = false;
                for s in &sessions {
                    if let Ok(chunk) = pty_term_for_poller.read_output(&s.id, u64::MAX, 1).await {
                        let next_state = (chunk.next_seq, chunk.is_eof);
                        let changed = match seen.get(&s.id) {
                            Some(&(prev_seq, prev_eof)) => {
                                chunk.next_seq > prev_seq || chunk.is_eof != prev_eof
                            }
                            None => chunk.next_seq > 0 || chunk.is_eof,
                        };
                        seen.insert(s.id.clone(), next_state);
                        if changed {
                            any_changed = true;
                            let _ = pty_bus_for_poller.send(
                                crate::api::contexts::DaemonBroadcastEvent::TerminalOutputReady {
                                    session_id: s.id.clone(),
                                    next_seq: chunk.next_seq,
                                    is_eof: chunk.is_eof,
                                },
                            );
                        }
                    }
                }
                let sleep_ms = if any_changed {
                    idle_ticks = 0;
                    60
                } else {
                    idle_ticks = idle_ticks.saturating_add(1);
                    if idle_ticks < 10 {
                        250
                    } else {
                        1500
                    }
                };
                tokio::time::sleep(std::time::Duration::from_millis(sleep_ms)).await;
            }
        });
    }

    Ok(CoordinatorServices {
        workflow,
        harnesses,
        lease_manager,
        workspace_coordinator,
        environment_coordinator,
        terminal_coordinator,
        python_coordinator,
        admission_coordinator,
        local_api,
    })
}
