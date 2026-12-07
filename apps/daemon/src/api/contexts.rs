//! Sub-contexts decomposing [`super::LocalApiDispatcher`] into 4 cohesive bounded contexts.

use super::*;

#[derive(Debug, Clone, serde::Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum DaemonBroadcastEvent {
    HookPermissionRequested {
        request_id: String,
        tool_name: String,
        session_id: Option<String>,
    },
    HookPermissionResolved {
        request_id: String,
        allow: bool,
    },
    AutomationJobDispatched {
        job_id: String,
        task_id: String,
    },
    PersonaItemUpdated {
        persona_id: String,
        item_id: String,
        bucket: String,
    },
    PersonaRoomMessageAdded {
        persona_id: String,
        room_id: String,
        message_id: String,
    },
    MemoryProposalResolved {
        proposal_id: String,
        accept: bool,
    },
    OutboxUpdated {
        id: String,
        status: String,
    },
    GrantUpdated {
        id: String,
        action: String,
    },
    RunUpdated {
        run_id: String,
        task_id: String,
        status: String,
    },
    BlackboardUpdated {
        artifact_id: String,
        kind: String,
        task_id: Option<String>,
        room_id: Option<String>,
    },
    TerminalOutputReady {
        session_id: String,
        next_seq: u64,
        is_eof: bool,
    },
}

pub type GlobalEventBus = tokio::sync::broadcast::Sender<DaemonBroadcastEvent>;

#[derive(Clone)]
pub(crate) struct KernelServices {
    pub(crate) task_service: Arc<TaskService>,
    pub(crate) session_manager: Arc<SessionManager>,
    pub(crate) bridge_service: Arc<BridgeService>,
    pub(crate) workflow: Option<Arc<dyn WorkflowPort>>,
    pub(crate) usage_runs: Option<Arc<dyn custos_engine::contracts::storage::RunPort>>,
    pub(crate) sqlite_store: Option<Arc<custos_storage::SqliteTaskStore>>,
    pub(crate) supervision: Arc<custos_engine::workflow::SupervisionCoordinator>,
    pub(crate) hook_channel: Arc<custos_engine::authority::HeldPermissionHookChannel>,
    pub(crate) event_bus: GlobalEventBus,
    pub(crate) push_gateway: Option<Arc<custos_protocol::relay::ZeroPiiPushGateway>>,
    pub(crate) scheduler: Arc<custos_engine::orchestration::WorkflowScheduler>,
    pub(crate) pairing: Arc<crate::application::pairing::PairingRegistry>,
    pub(crate) grants: custos_engine::authority::GrantStore,
    pub(crate) trusted_kernel: Option<Arc<custos_engine::contracts::kernel::TrustedKernel>>,
}

#[derive(Clone)]
pub(crate) struct EnvironmentServices {
    pub(crate) workspace: Option<Arc<WorkspaceCoordinator>>,
    pub(crate) candidate_mutation: Arc<tokio::sync::Mutex<()>>,
    pub(crate) terminal: Arc<TerminalCoordinator>,
    pub(crate) files: Arc<dyn WorkspaceFilesPort>,
    pub(crate) harnesses: Arc<HarnessRegistry>,
    pub(crate) python_kernel: Option<Arc<PythonKernelCoordinator>>,
    pub(crate) admission_coordinator:
        Option<Arc<custos_engine::compute::WorkloadAdmissionCoordinator>>,
    pub(crate) environment_coordinator:
        Option<Arc<custos_engine::environment::EnvironmentCoordinator>>,
    pub(crate) sandbox: Option<Arc<dyn custos_engine::contracts::sandbox::SandboxPort>>,
    pub(crate) target_resolver: Arc<dyn ExecutionTargetResolver>,
}

#[derive(Clone)]
pub(crate) struct ProviderServices {
    pub(crate) repo: Option<Arc<ProviderRepository>>,
    pub(crate) credentials: Option<Arc<crate::credentials::ProviderCredentials>>,
    pub(crate) model_availability: custos_integrations::routing::availability::ModelAvailability,
    pub(crate) model_catalog: custos_integrations::catalog::ModelCatalogService,
    pub(crate) oauth_callback_server:
        Option<Arc<crate::oauth_callback_server::OAuthCallbackServer>>,
}

#[derive(Clone)]
pub(crate) struct WorkbenchServices {
    pub(crate) pack_registry: Arc<custos_engine::DomainPackRegistry>,
    pub(crate) mcp_hub: Arc<custos_integrations::mcp::McpFederationHub>,
    pub(crate) shared_capabilities: Option<Arc<custos_storage::SharedCapabilitiesRepository>>,
    pub(crate) outbox: Option<Arc<OutboxRepository>>,
    #[cfg(feature = "custos-workbench-research")]
    pub(crate) research: Arc<std::sync::RwLock<Option<Arc<ResearchRepository>>>>,
    #[cfg(feature = "custos-workbench-research")]
    pub(crate) literature_lookup:
        Arc<std::sync::RwLock<Option<Arc<dyn custos_workbench_research::LiteratureLookupPort>>>>,
    #[cfg(feature = "custos-workbench-quant")]
    pub(crate) quant: Arc<std::sync::RwLock<Option<Arc<dyn custos_workbench_quant::QuantPort>>>>,
    #[cfg(feature = "custos-workbench-quant")]
    pub(crate) public_market_feed:
        Arc<std::sync::RwLock<Option<Arc<dyn custos_workbench_quant::PublicMarketFeedPort>>>>,
    #[cfg(feature = "custos-workbench-assistant")]
    pub(crate) assistant: Arc<std::sync::RwLock<Option<Arc<AssistantRepository>>>>,
    pub(crate) browser: Option<Arc<BrowserRepository>>,
    pub(crate) fleet_automation: Option<Arc<FleetAutomationRepository>>,
}

#[cfg(feature = "custos-workbench-quant")]
#[derive(Clone, Default)]
pub(crate) struct IntegrationsMarketFeedAdapter {
    client: custos_integrations::protocols::HttpOhlcvFeedClient,
}

#[cfg(feature = "custos-workbench-quant")]
impl IntegrationsMarketFeedAdapter {
    pub(crate) fn new() -> Self {
        Self {
            client: custos_integrations::protocols::HttpOhlcvFeedClient::new(),
        }
    }
}

#[cfg(feature = "custos-workbench-quant")]
#[async_trait::async_trait]
impl custos_workbench_quant::PublicMarketFeedPort for IntegrationsMarketFeedAdapter {
    async fn fetch_public_bars(
        &self,
        symbol: &str,
        timeframe: &str,
        limit: usize,
    ) -> Result<custos_workbench_quant::PublicMarketFeedBatch, custos_contracts::DomainError> {
        let batch = self.client.fetch_bars(symbol, timeframe, limit).await?;
        let bars = batch
            .candles
            .into_iter()
            .map(|c| custos_workbench_quant::services::OhlcvBarDto {
                timestamp: c.timestamp,
                open: c.open,
                high: c.high,
                low: c.low,
                close: c.close,
                volume: c.volume,
            })
            .collect();
        Ok(custos_workbench_quant::PublicMarketFeedBatch {
            symbol: batch.symbol,
            timeframe: batch.timeframe,
            source: batch.source,
            bars,
        })
    }
}
