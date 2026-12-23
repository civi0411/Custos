//! Custos Local API Contracts & Dispatcher
//!
//! Protocol types and dispatcher for IPC communication between CLI / UI / VS Code and custosd.

use custos_contracts::DomainError;
use std::sync::Arc;

mod builder;

pub use crate::custos_local_api::{
    AdvanceTaskRequest, ApiRequest, ApiResponse, ArchiveWorkspaceApiRequest,
    ArtifactDetailResponse, CancelHarnessRunRequest, CancelRunRequest, CancelTaskRequest,
    CompleteTaskRequest, CreateTaskRequest, CreateWorkspaceApiRequest, GetCapabilityApiRequest,
    GetHarnessRequest, GetWorkspaceApiRequest, InspectWorkspaceDirtyApiRequest,
    JobOperationalStatus, OAuthAuthorizeParams, OAuthExchangeParams, OAuthRefreshParams,
    PacksJobCatalogItem, RecoverWorkspaceApiRequest, RunNativeHarnessRequest, SaveNoteParams,
    StartRunRequest, SteerHarnessRunRequest, METHOD_ARTIFACTS_GET, METHOD_ARTIFACTS_KV_GET,
    METHOD_ARTIFACTS_KV_SET, METHOD_ARTIFACTS_LINEAGE_GRAPH, METHOD_ARTIFACTS_LIST,
    METHOD_ARTIFACTS_LIST_SCOPED, METHOD_ARTIFACTS_RECORD_LINEAGE, METHOD_ARTIFACTS_SAVE_VERSION,
    METHOD_ASSISTANT_DRAFTS_DELETE, METHOD_ASSISTANT_DRAFTS_GET, METHOD_ASSISTANT_DRAFTS_LIST,
    METHOD_ASSISTANT_DRAFTS_SAVE, METHOD_ASSISTANT_OUTBOX_APPROVE, METHOD_ASSISTANT_OUTBOX_CREATE,
    METHOD_ASSISTANT_OUTBOX_DISPATCH, METHOD_ASSISTANT_OUTBOX_LIST, METHOD_AUTOMATION_JOBS_CREATE,
    METHOD_AUTOMATION_JOBS_LIST, METHOD_AUTOMATION_JOBS_RUN, METHOD_BLACKBOARD_ARTIFACTS_LIST,
    METHOD_BLACKBOARD_ARTIFACTS_PUBLISH, METHOD_BROWSER_SESSIONS_CREATE,
    METHOD_BROWSER_SESSIONS_LIST, METHOD_BROWSER_TABS_CLICK, METHOD_BROWSER_TABS_CLOSE,
    METHOD_BROWSER_TABS_CREATE, METHOD_BROWSER_TABS_FILL, METHOD_BROWSER_TABS_LIST,
    METHOD_BROWSER_TABS_NAVIGATE, METHOD_BROWSER_TABS_SCREENSHOT, METHOD_BROWSER_TABS_SNAPSHOT,
    METHOD_CAPABILITIES_GET, METHOD_CAPABILITIES_LIST, METHOD_COMPUTE_TARGETS_LIST,
    METHOD_EMULATOR_DEVICES_LIST, METHOD_EMULATOR_LAUNCH, METHOD_EMULATOR_NAVIGATE,
    METHOD_EMULATOR_SCREENSHOT, METHOD_EMULATOR_SNAPSHOT, METHOD_EMULATOR_TAP,
    METHOD_EXPERIMENT_COLLECT, METHOD_EXPERIMENT_OBSERVE, METHOD_EXPERIMENT_PREFLIGHT,
    METHOD_EXPERIMENT_RELEASE, METHOD_EXPERIMENT_STOP, METHOD_EXPERIMENT_SUBMIT, METHOD_FLEET_EXEC,
    METHOD_FLEET_HOSTS_LIST, METHOD_FLEET_HOSTS_PING, METHOD_FLEET_HOSTS_REGISTER,
    METHOD_GITHUB_ACCOUNTS, METHOD_GITHUB_ACTIVATE_DEFAULTS, METHOD_GITHUB_AUTH_STATUS,
    METHOD_GITHUB_GIT_IDENTITY_SET, METHOD_GITHUB_ISSUES_LIST, METHOD_GITHUB_LOGIN,
    METHOD_GITHUB_OVERVIEW, METHOD_GITHUB_PRS_CREATE, METHOD_GITHUB_PRS_LIST,
    METHOD_GITHUB_REPOS_CLONE, METHOD_GITHUB_REPOS_LIST, METHOD_GITHUB_RUNS_LIST,
    METHOD_GITHUB_VIEWER, METHOD_GIT_ACCOUNT, METHOD_GIT_FETCH, METHOD_GIT_GITHUB, METHOD_GIT_PULL,
    METHOD_GIT_PUSH, METHOD_GIT_REPOSITORY, METHOD_GIT_SWITCH, METHOD_GOVERNANCE_SNAPSHOT,
    METHOD_HARNESS_CANCEL, METHOD_HARNESS_GET, METHOD_HARNESS_LIST, METHOD_HARNESS_RUN_NATIVE,
    METHOD_HARNESS_STEER, METHOD_MODELS_CATALOG, METHOD_MODELS_PRICING, METHOD_MODELS_PROBE,
    METHOD_NOTEBOOK_CELLS_LIST, METHOD_NOTEBOOK_CELLS_SAVE, METHOD_NOTEBOOK_EXECUTE,
    METHOD_NOTEBOOK_INTERRUPT, METHOD_NOTEBOOK_RESET, METHOD_NOTEBOOK_STATUS, METHOD_NOTES_GET,
    METHOD_NOTES_HISTORY, METHOD_NOTES_LIST, METHOD_NOTES_SAVE, METHOD_OAUTH_AUTHORIZE,
    METHOD_OAUTH_CANCEL, METHOD_OAUTH_DELETE, METHOD_OAUTH_EXCHANGE, METHOD_OAUTH_GET,
    METHOD_OAUTH_REFRESH, METHOD_OAUTH_STATUS, METHOD_PACKS_JOBS_GET, METHOD_PACKS_JOBS_LIST,
    METHOD_PACKS_JOBS_RUN, METHOD_PACKS_MANIFESTS_LIST, METHOD_PACKS_ROLES_LIST,
    METHOD_PAIRING_LAN_STATUS, METHOD_PAIRING_LAN_TOGGLE, METHOD_PERSONAS_ITEMS_BATCH_RESOLVE,
    METHOD_PIPELINE_RUN, METHOD_PIPELINE_STATUS, METHOD_PIPELINE_STRUCTURE_DETECT,
    METHOD_PROVIDERS_DELETE, METHOD_PROVIDERS_GET, METHOD_PROVIDERS_LIST, METHOD_PROVIDERS_SAVE,
    METHOD_QUANT_BACKTEST_SUBMIT, METHOD_QUANT_EVIDENCE_ASSESS, METHOD_QUANT_FACTORS_DISCOVER,
    METHOD_QUANT_FILLS_LIST, METHOD_QUANT_GATE_EVALUATE, METHOD_QUANT_GRID_EVALUATE,
    METHOD_QUANT_INDICATORS_COMPUTE, METHOD_QUANT_KILL_SWITCH, METHOD_QUANT_MARKET_BARS_GET,
    METHOD_QUANT_MARKET_BARS_INGEST, METHOD_QUANT_MARKET_FETCH_PUBLIC, METHOD_QUANT_ORDERBOOK_GET,
    METHOD_QUANT_ORDERS_APPROVE, METHOD_QUANT_ORDERS_CLOSE_POSITION, METHOD_QUANT_ORDERS_CREATE,
    METHOD_QUANT_ORDERS_LIST, METHOD_QUANT_PBO_COMPUTE, METHOD_QUANT_POSITIONS_LIST,
    METHOD_QUANT_REVIEW_COMPUTE, METHOD_QUANT_STRATEGIES_LIST, METHOD_QUANT_STRATEGIES_SAVE,
    METHOD_QUANT_SWEEP_EVALUATE, METHOD_QUANT_SWEEP_RUN, METHOD_QUANT_TEARSHEET_GET,
    METHOD_RESEARCH_ANCHORS_LIST, METHOD_RESEARCH_ANCHORS_SAVE, METHOD_RESEARCH_CLAIMS_LIST,
    METHOD_RESEARCH_CLAIMS_SAVE, METHOD_RESEARCH_HANDOFF_CODING, METHOD_RESEARCH_LINEAGE_LIST,
    METHOD_RESEARCH_RUNS_LIST, METHOD_RESEARCH_RUNS_SAVE, METHOD_RESEARCH_SOURCES_LIST,
    METHOD_RESEARCH_SOURCES_LOOKUP, METHOD_RESEARCH_SOURCES_SAVE, METHOD_RESOURCES_CAPABILITIES,
    METHOD_REVIEWS_GET, METHOD_REVIEWS_LIST, METHOD_REVIEWS_MARK_STALE, METHOD_REVIEWS_RECORD,
    METHOD_SESSIONS_DELETE, METHOD_SETTINGS_GET, METHOD_SETTINGS_SET,
    METHOD_SYNTHESIS_HANDOFF_EXECUTE, METHOD_SYNTHESIS_PROPOSALS_GET,
    METHOD_SYNTHESIS_PROPOSALS_LIST, METHOD_SYNTHESIS_PROPOSALS_SAVE,
    METHOD_SYSTEM_STORAGE_QUOTA_GET, METHOD_SYSTEM_STORAGE_QUOTA_SET, METHOD_TERMINAL_GET,
    METHOD_TERMINAL_LIST, METHOD_TERMINAL_READ, METHOD_TERMINAL_RESIZE, METHOD_TERMINAL_SPAWN,
    METHOD_TERMINAL_TERMINATE, METHOD_TERMINAL_WRITE, METHOD_WORKFLOW_CANCEL_RUN,
    METHOD_WORKFLOW_START_RUN, METHOD_WORKSPACES_AGENT_STEER, METHOD_WORKSPACES_ARCHIVE,
    METHOD_WORKSPACES_CANDIDATES_COMPARE, METHOD_WORKSPACES_CANDIDATES_RACE,
    METHOD_WORKSPACES_CANDIDATES_SPAWN, METHOD_WORKSPACES_CREATE, METHOD_WORKSPACES_DETECT,
    METHOD_WORKSPACES_GET, METHOD_WORKSPACES_INSPECT_DIRTY, METHOD_WORKSPACES_INTEGRATE,
    METHOD_WORKSPACES_LIST, METHOD_WORKSPACES_PICK_FOLDER, METHOD_WORKSPACES_RECOVER,
    METHOD_WORKSPACE_DIFF, METHOD_WORKSPACE_FILES_CREATE_DIR, METHOD_WORKSPACE_FILES_DELETE,
    METHOD_WORKSPACE_FILES_READ, METHOD_WORKSPACE_FILES_RENAME, METHOD_WORKSPACE_FILES_SEARCH,
    METHOD_WORKSPACE_FILES_TREE, METHOD_WORKSPACE_FILES_WRITE, METHOD_WORKSPACE_FILE_DIFF,
    METHOD_WORKSPACE_GIT_COMMIT, METHOD_WORKSPACE_GIT_DISCARD, METHOD_WORKSPACE_GIT_STAGE,
    METHOD_WORKSPACE_GIT_UNSTAGE,
};
#[cfg(test)]
pub(crate) use custos_contracts::ResourceActionCapability;
pub(crate) use custos_contracts::{
    new_id, validate_browser_url, BrowserConsoleEntry, BrowserNetworkRequest, BrowserPageSnapshot,
    BrowserSession, BrowserTab, BrowserTabStatus, ComputeBackendKind, CreateHeadlessJobParams,
    FleetExecReceipt, HeadlessAutomationJob, HeadlessJobStatus, OutboxActionItem,
    RegisterHostParams, RemoteHostNode, RemoteHostStatus, SessionId, SshAuthMethod,
};
pub(crate) use custos_engine::bridge::BridgeService;
pub(crate) use custos_engine::contracts::compute::{ExecutionTargetPort, ExecutionTargetResolver};
pub(crate) use custos_engine::contracts::workflow::WorkflowPort;
pub(crate) use custos_engine::contracts::workspace_files::WorkspaceFilesPort;
pub(crate) use custos_engine::session::SessionManager;
#[cfg(test)]
pub(crate) use custos_engine::workspace::CreateWorkspaceRequest;
pub(crate) use custos_engine::workspace::WorkspaceCoordinator;
#[allow(unused_imports)]
pub(crate) use custos_engine::{AdvanceTask, CreateTask, TaskService};
pub(crate) use custos_engine::{PythonKernelCoordinator, TerminalCoordinator};
pub(crate) use custos_integrations::harness::HarnessRegistry;
pub(crate) use custos_integrations::workspace::LocalWorkspaceFilesAdapter;
pub(crate) use custos_storage::repositories::OutboxRepository;
pub(crate) use custos_storage::{BrowserRepository, FleetAutomationRepository, ProviderRepository};
#[cfg(feature = "custos-workbench-assistant")]
pub(crate) use custos_workbench_assistant::AssistantRepository;
#[cfg(feature = "custos-workbench-research")]
pub(crate) use custos_workbench_research::ResearchRepository;

pub mod admission;
pub mod commands;
pub(crate) mod contexts;

/// Local API Dispatcher wrapping 4 cohesive bounded sub-contexts for IPC callers.
#[derive(Clone)]
pub struct LocalApiDispatcher {
    pub(crate) kernel: contexts::KernelServices,
    pub(crate) env: contexts::EnvironmentServices,
    pub(crate) providers: contexts::ProviderServices,
    pub(crate) workbenches: contexts::WorkbenchServices,
}

/// Concrete coordinators and registries injected by daemon composition root (A02).
pub struct LocalApiDependencies {
    pub terminal: Arc<TerminalCoordinator>,
    pub files: Arc<dyn WorkspaceFilesPort>,
    pub harnesses: Arc<HarnessRegistry>,
    pub python_kernel: Option<Arc<PythonKernelCoordinator>>,
    pub pack_registry: Arc<custos_engine::DomainPackRegistry>,
    pub mcp_hub: Arc<custos_integrations::mcp::McpFederationHub>,
    pub target_resolver: Option<Arc<dyn ExecutionTargetResolver>>,
}

#[cfg(test)]
pub(crate) static MODULE_REGISTRY_TEST_LOCK: tokio::sync::Mutex<()> =
    tokio::sync::Mutex::const_new(());

impl LocalApiDispatcher {
    #[cfg(feature = "custos-workbench-assistant")]
    pub fn ensure_assistant_module_with_grants(grants: Arc<custos_engine::authority::GrantStore>) {
        let reg = custos_engine::ModuleRegistry::global();
        reg.register(Arc::new(
            custos_workbench_assistant::AssistantModule::with_grant_store(grants),
        ));
    }

    pub fn ensure_module_registered(component_id: &str) {
        let reg = custos_engine::ModuleRegistry::global();
        let _ = &reg;
        match component_id {
            #[cfg(feature = "custos-workbench-assistant")]
            "assistant" | "copilot" if !reg.has("assistant") => {
                reg.register(Arc::new(custos_workbench_assistant::AssistantModule::new()));
            }
            #[cfg(feature = "custos-workbench-coding")]
            "coding" | "engineering" if !reg.has("coding") => {
                reg.register(Arc::new(custos_workbench_coding::CodingModule::new()));
            }
            #[cfg(feature = "custos-workbench-research")]
            "research" if !reg.has("research") => {
                reg.register(Arc::new(custos_workbench_research::ResearchModule::new()));
            }
            #[cfg(feature = "custos-workbench-quant")]
            "quant" if !reg.has("quant") => {
                reg.register(Arc::new(custos_workbench_quant::QuantModule::new()));
            }
            _ => {}
        }
    }

    pub fn ensure_default_modules_registered() {
        for id in ["assistant", "coding", "research", "quant"] {
            Self::ensure_module_registered(id);
        }
    }

    pub fn hook_channel(&self) -> &Arc<custos_engine::authority::HeldPermissionHookChannel> {
        &self.kernel.hook_channel
    }

    pub fn event_bus(&self) -> &contexts::GlobalEventBus {
        &self.kernel.event_bus
    }

    pub fn scheduler(&self) -> &Arc<custos_engine::orchestration::WorkflowScheduler> {
        &self.kernel.scheduler
    }

    pub fn with_event_bus(mut self, event_bus: contexts::GlobalEventBus) -> Self {
        self.kernel.event_bus = event_bus;
        self
    }

    pub fn with_grants(mut self, grants: custos_engine::authority::GrantStore) -> Self {
        self.kernel.grants = grants;
        self
    }

    pub fn with_push_gateway(
        mut self,
        gateway: Arc<custos_protocol::relay::ZeroPiiPushGateway>,
    ) -> Self {
        self.kernel.push_gateway = Some(gateway);
        self
    }

    pub fn push_gateway(&self) -> Option<&Arc<custos_protocol::relay::ZeroPiiPushGateway>> {
        self.kernel.push_gateway.as_ref()
    }

    /// Production constructor: receives explicit graph dependencies instantiated by the composition root.
    pub fn with_dependencies(
        task_service: Arc<TaskService>,
        session_manager: Arc<SessionManager>,
        bridge_service: Arc<BridgeService>,
        deps: LocalApiDependencies,
    ) -> Self {
        let (event_bus, _) = tokio::sync::broadcast::channel(256);
        Self {
            kernel: contexts::KernelServices {
                task_service,
                session_manager,
                bridge_service,
                workflow: None,
                usage_runs: None,
                sqlite_store: None,
                supervision: Arc::new(custos_engine::workflow::SupervisionCoordinator::default()),
                hook_channel: Arc::new(custos_engine::authority::HeldPermissionHookChannel::new(
                    custos_engine::authority::HookHoldPolicy::default(),
                )),
                event_bus,
                push_gateway: None,
                scheduler: Arc::new(custos_engine::orchestration::WorkflowScheduler::new()),
                pairing: Arc::new(crate::application::pairing::PairingRegistry::new()),
                grants: custos_engine::authority::GrantStore::new(),
                trusted_kernel: None,
            },
            env: contexts::EnvironmentServices {
                workspace: None,
                candidate_mutation: Arc::new(tokio::sync::Mutex::new(())),
                terminal: deps.terminal,
                files: deps.files,
                harnesses: deps.harnesses,
                python_kernel: deps.python_kernel,
                admission_coordinator: None,
                environment_coordinator: None,
                sandbox: None,
                cas: None,
                target_resolver: deps.target_resolver.unwrap_or_else(|| {
                    Arc::new(custos_integrations::compute::DefaultExecutionTargetResolver)
                }),
            },
            providers: contexts::ProviderServices {
                repo: None,
                credentials: None,
                quota_probe: Arc::new(crate::application::providers::usage::LiveUsageQuotaProbe),
                usage_cache: Default::default(),
                model: None,
                model_availability: Default::default(),
                model_catalog: custos_integrations::catalog::ModelCatalogService::new(),
                oauth_callback_server: None,
            },
            workbenches: contexts::WorkbenchServices {
                pack_registry: deps.pack_registry,
                mcp_hub: deps.mcp_hub,
                shared_capabilities: None,
                outbox: None,
                #[cfg(feature = "custos-workbench-research")]
                research: Arc::new(std::sync::RwLock::new(None)),
                #[cfg(feature = "custos-workbench-research")]
                literature_lookup: Arc::new(std::sync::RwLock::new(None)),
                #[cfg(feature = "custos-workbench-quant")]
                quant: Arc::new(std::sync::RwLock::new(None)),
                #[cfg(feature = "custos-workbench-quant")]
                quant_repo: Arc::new(std::sync::RwLock::new(None)),
                #[cfg(feature = "custos-workbench-quant")]
                public_market_feed: Arc::new(std::sync::RwLock::new(None)),
                #[cfg(feature = "custos-workbench-quant")]
                price_level_index: Arc::new(std::sync::RwLock::new(None)),
                #[cfg(feature = "custos-workbench-assistant")]
                assistant: Arc::new(std::sync::RwLock::new(None)),
                worker_supervisor: Arc::new(
                    crate::application::packs::WorkbenchWorkerSupervisor::new(),
                ),
                hibernated_clusters: Arc::new(std::sync::RwLock::new(
                    std::collections::HashSet::new(),
                )),
                init_errors: Arc::new(std::sync::RwLock::new(std::collections::HashMap::new())),
                last_touched_ms: Arc::new(std::sync::RwLock::new(std::collections::HashMap::new())),
                browser: None,
                fleet_automation: None,
            },
        }
    }

    /// Legacy constructor for test fixtures. Production should use `with_dependencies`.
    pub fn new(
        task_service: Arc<TaskService>,
        session_manager: Arc<SessionManager>,
        bridge_service: Arc<BridgeService>,
    ) -> Self {
        Self::ensure_default_modules_registered();
        let dispatcher = Self::with_dependencies(
            task_service,
            session_manager,
            bridge_service,
            LocalApiDependencies {
                terminal: Arc::new(TerminalCoordinator::new(Arc::new(
                    custos_integrations::terminal::NativePtyDriver,
                ))),
                files: Arc::new(LocalWorkspaceFilesAdapter::new()),
                harnesses: Arc::new(HarnessRegistry::new()),
                python_kernel: Some(Arc::new(PythonKernelCoordinator::new(Arc::new(
                    custos_integrations::notebook::LocalPythonDriver,
                )))),
                pack_registry: Arc::new(custos_engine::create_default_pack_registry()),
                mcp_hub: Arc::new(custos_integrations::mcp::McpFederationHub::new()),
                target_resolver: None,
            },
        );
        #[cfg(test)]
        let dispatcher = {
            let mut dispatcher = dispatcher;
            let store = Arc::new(
                custos_storage::SqliteTaskStore::new_in_memory()
                    .expect("test dispatcher should create an in-memory command ledger"),
            );
            for component_id in ["assistant", "coding", "research", "quant"] {
                store
                    .packages()
                    .commit_installed(component_id, "builtin", "test", None, "builtin://test")
                    .expect("test dispatcher should seed the built-in workbench profile");
            }
            dispatcher.kernel.sqlite_store = Some(store);
            dispatcher
        };
        dispatcher
    }

    pub fn with_target_resolver(
        mut self,
        target_resolver: Arc<dyn ExecutionTargetResolver>,
    ) -> Self {
        self.env.target_resolver = target_resolver;
        self
    }

    #[cfg(test)]
    pub fn for_test(
        task_service: Arc<TaskService>,
        session_manager: Arc<SessionManager>,
        bridge_service: Arc<BridgeService>,
    ) -> Self {
        Self::new(task_service, session_manager, bridge_service)
    }

    // Builder and dependency injection methods are decomposed into api/builder.rs

    pub(crate) async fn resolve_workspace_for_dispatch(
        &self,
        req_id: &str,
        ws_id_str: &str,
    ) -> Result<custos_contracts::ExecutionWorkspace, ApiResponse> {
        let coordinator = match self.env.workspace.as_ref() {
            Some(c) => c,
            None => {
                return Err(ApiResponse::error(
                    req_id,
                    "WorkspaceCoordinator not configured on daemon",
                ))
            }
        };
        let ws_id = custos_contracts::WorkspaceId::new(ws_id_str);
        match coordinator.get_workspace(&ws_id).await {
            Ok(Some(ws)) => Ok(ws),
            Ok(None) => Err(ApiResponse::error(
                req_id,
                format!("Workspace {ws_id_str} not found"),
            )),
            Err(e) => Err(ApiResponse::error(
                req_id,
                format!("Workspace {ws_id_str} lookup failed: {e}"),
            )),
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub(crate) fn resolve_target_adapter(
        &self,
        backend: ComputeBackendKind,
        work_dir: &std::path::Path,
        ssh_host: Option<&str>,
        ssh_port: Option<u16>,
        ssh_user: Option<&str>,
        pod_id: Option<&str>,
        cloud_api_key: Option<&str>,
    ) -> Arc<dyn ExecutionTargetPort> {
        self.env.target_resolver.resolve(
            backend,
            work_dir,
            ssh_host,
            ssh_port,
            ssh_user,
            pod_id,
            cloud_api_key,
        )
    }

    pub fn is_capability_available(&self, cap: &str) -> bool {
        match cap {
            "notebook" => self.env.python_kernel.is_some(),
            "workspace" => true,
            "terminal" => true,
            "documents" => true,
            "compute" => true,
            other => self.list_capabilities().iter().any(|c| {
                (c.id == other || c.resource_id.as_deref() == Some(other))
                    && c.status == custos_contracts::CapabilityStatus::Available
            }),
        }
    }

    pub fn validate_pack_capabilities(&self, pack_id: &str) -> Result<(), String> {
        let canonical = match pack_id {
            "quant" => "quant",
            "research" => "research",
            "coding" | "engineering" => "coding",
            "assistant" | "copilot" => "assistant",
            other => other,
        };
        let manifest = self
            .workbenches
            .pack_registry
            .get_pack_manifest(canonical)
            .or_else(|| custos_engine::get_manifest_for_pack(canonical));

        if let Some(manifest) = manifest {
            for cap in &manifest.required_capabilities {
                if !self.is_capability_available(cap) {
                    return Err(format!(
                        "Cannot enable workbench '{pack_id}': missing required capability '{cap}'"
                    ));
                }
            }
        }
        Ok(())
    }

    pub fn validate_mobile_device_token(&self, raw_token: &str) -> bool {
        if let Some(store) = self.kernel.sqlite_store.as_ref() {
            if let Ok(valid) = store.mobile_pairing().validate_device_token(raw_token) {
                return valid;
            }
        }
        self.kernel.pairing.is_valid_paired_token(raw_token)
    }

    pub async fn dispatch_raw(&self, raw: &str) -> String {
        let response = match serde_json::from_str::<ApiRequest>(raw) {
            Ok(request) => self.handle_request(request).await,
            Err(error) => ApiResponse::error("", format!("Invalid request JSON: {error}")),
        };
        serde_json::to_string(&response).unwrap_or_else(|e| format!("{{\"error\":\"{e}\"}}"))
    }

    pub async fn live_run(
        &self,
        session_id: &str,
        run_id: &str,
        cursor: u64,
    ) -> Result<custos_contracts::LiveRunReplay, DomainError> {
        if self
            .kernel
            .session_manager
            .get_session(&SessionId(session_id.into()))
            .await
            .is_none()
        {
            return Err(DomainError::Validation("Unknown session".into()));
        }
        self.kernel
            .workflow
            .as_ref()
            .ok_or_else(|| DomainError::Validation("Workflow unavailable".into()))?
            .live_run(session_id, run_id, cursor)
            .await
    }
}

#[async_trait::async_trait]
impl crate::custos_local_api::ApiTransport for LocalApiDispatcher {
    async fn send_request(&self, req: ApiRequest) -> Result<ApiResponse, String> {
        Ok(self.handle_request(req).await)
    }
}

#[cfg(test)]
mod tests;
