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
    HarnessRegistryUpdated {
        harness_id: String,
        connected: bool,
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
    DomainDataUpdated {
        workbench_id: String,
        topic: String,
        workspace_id: Option<String>,
        task_id: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        actor: Option<String>,
    },
    PresentWorkbenchSurface {
        workbench_id: String,
        tab: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        resource_id: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        url: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        title: Option<String>,
        placement: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        session_id: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        actor: Option<String>,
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
    pub(crate) cas: Option<Arc<dyn custos_contracts::CasPort>>,
    pub(crate) target_resolver: Arc<dyn ExecutionTargetResolver>,
}

#[derive(Clone)]
pub(crate) struct ProviderServices {
    pub(crate) repo: Option<Arc<ProviderRepository>>,
    pub(crate) credentials: Option<Arc<crate::credentials::ProviderCredentials>>,
    pub(crate) quota_probe: Arc<dyn crate::application::providers::usage::UsageQuotaProbe>,
    pub(crate) usage_cache: crate::application::providers::usage::ProviderUsageCache,
    pub(crate) model: Option<Arc<dyn custos_contracts::ModelPort>>,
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
    pub(crate) quant_repo:
        Arc<std::sync::RwLock<Option<Arc<custos_workbench_quant::QuantRepository>>>>,
    #[cfg(feature = "custos-workbench-quant")]
    pub(crate) public_market_feed:
        Arc<std::sync::RwLock<Option<Arc<dyn custos_workbench_quant::PublicMarketFeedPort>>>>,
    #[cfg(feature = "custos-workbench-quant")]
    pub(crate) price_level_index:
        Arc<std::sync::RwLock<Option<custos_workbench_quant::OrderedPriceLevelIndex>>>,
    #[cfg(feature = "custos-workbench-assistant")]
    pub(crate) assistant: Arc<std::sync::RwLock<Option<Arc<AssistantRepository>>>>,
    pub(crate) worker_supervisor: Arc<crate::application::packs::WorkbenchWorkerSupervisor>,
    pub(crate) hibernated_clusters: Arc<std::sync::RwLock<std::collections::HashSet<String>>>,
    pub(crate) init_errors: Arc<std::sync::RwLock<std::collections::HashMap<String, String>>>,
    pub(crate) last_touched_ms: Arc<std::sync::RwLock<std::collections::HashMap<String, i64>>>,
    pub(crate) browser: Option<Arc<BrowserRepository>>,
    pub(crate) fleet_automation: Option<Arc<FleetAutomationRepository>>,
}

impl WorkbenchServices {
    pub(crate) fn set_hibernated(&self, workbench_id: &str, hibernated: bool) {
        let canon = match workbench_id {
            "engineering" => "coding",
            "copilot" => "assistant",
            other => other,
        };
        if let Ok(mut guard) = self.hibernated_clusters.write() {
            if hibernated {
                guard.insert(canon.to_string());
            } else {
                guard.remove(canon);
                self.clear_init_error(canon);
            }
        }
    }

    pub(crate) fn record_init_error(&self, workbench_id: &str, error: &str) {
        let canon = match workbench_id {
            "engineering" => "coding",
            "copilot" => "assistant",
            other => other,
        };
        if let Ok(mut guard) = self.init_errors.write() {
            guard.insert(canon.to_string(), error.to_string());
        }
    }

    pub(crate) fn clear_init_error(&self, workbench_id: &str) {
        let canon = match workbench_id {
            "engineering" => "coding",
            "copilot" => "assistant",
            other => other,
        };
        if let Ok(mut guard) = self.init_errors.write() {
            guard.remove(canon);
        }
    }

    pub(crate) fn init_error(&self, workbench_id: &str) -> Option<String> {
        let canon = match workbench_id {
            "engineering" => "coding",
            "copilot" => "assistant",
            other => other,
        };
        self.init_errors
            .read()
            .ok()
            .and_then(|g| g.get(canon).cloned())
    }

    pub(crate) fn is_hibernated(&self, workbench_id: &str) -> bool {
        let canon = match workbench_id {
            "engineering" => "coding",
            "copilot" => "assistant",
            other => other,
        };
        self.hibernated_clusters
            .read()
            .map(|g| g.contains(canon))
            .unwrap_or(false)
    }

    pub(crate) fn touch_workbench(&self, workbench_id: &str) {
        let canon = match workbench_id {
            "engineering" => "coding",
            "copilot" => "assistant",
            other => other,
        };
        let now_ms = chrono::Utc::now().timestamp_millis();
        if let Ok(mut guard) = self.last_touched_ms.write() {
            guard.insert(canon.to_string(), now_ms);
        }
    }

    pub(crate) fn idle_workbenches(&self, now_ms: i64, idle_ttl_ms: i64) -> Vec<String> {
        let hibernated = self.hibernated_clusters.read().ok();
        let Ok(guard) = self.last_touched_ms.read() else {
            return Vec::new();
        };
        guard
            .iter()
            .filter(|(wb, ts)| {
                !matches!(wb.as_str(), "assistant" | "copilot")
                    && !hibernated.as_ref().is_some_and(|h| h.contains(*wb))
                    && now_ms.saturating_sub(**ts) >= idle_ttl_ms
            })
            .map(|(wb, _)| wb.clone())
            .collect()
    }

    pub(crate) fn hibernated_count(&self) -> u64 {
        self.hibernated_clusters
            .read()
            .map(|g| g.len() as u64)
            .unwrap_or(0)
    }
}

#[cfg(feature = "custos-workbench-quant")]
#[derive(Clone)]
pub(crate) struct IntegrationsMarketFeedAdapter {
    client: custos_integrations::protocols::HttpOhlcvFeedClient,
    pipeline: Arc<
        custos_integrations::protocols::ResilientFeedPipeline<
            String,
            custos_workbench_quant::PublicMarketFeedBatch,
        >,
    >,
}

#[cfg(feature = "custos-workbench-quant")]
impl Default for IntegrationsMarketFeedAdapter {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(feature = "custos-workbench-quant")]
impl IntegrationsMarketFeedAdapter {
    pub(crate) fn new() -> Self {
        Self {
            client: custos_integrations::protocols::HttpOhlcvFeedClient::new(),
            pipeline: Arc::new(custos_integrations::protocols::ResilientFeedPipeline::new(
                "public_market_ohlcv",
                std::time::Duration::from_secs(15),
                512,
                120,
                std::time::Duration::from_secs(60),
                5,
                std::time::Duration::from_secs(30),
            )),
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
        let upper_sym = symbol.trim().to_uppercase();
        let venue_partition = if upper_sym.ends_with("USDT")
            || upper_sym.ends_with("USDC")
            || upper_sym.ends_with("BUSD")
            || upper_sym.starts_with("BINANCE:")
        {
            "binance"
        } else {
            "yahoo_equity"
        };
        let key = format!("{}:{}:{}", upper_sym, timeframe.trim(), limit);
        let client = self.client.clone();
        let sym = symbol.to_string();
        let tf = timeframe.to_string();
        self.pipeline
            .fetch_partitioned(venue_partition, key, move || async move {
                let batch = client.fetch_bars(&sym, &tf, limit).await?;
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
            })
            .await
    }
}

#[cfg(feature = "custos-workbench-research")]
pub(crate) struct ResilientLiteratureLookupAdapter {
    inner: custos_workbench_research::HttpLiteratureLookupAdapter,
    pipeline: custos_integrations::protocols::ResilientFeedPipeline<
        String,
        custos_workbench_research::LiteratureMetadata,
    >,
}

#[cfg(feature = "custos-workbench-research")]
impl ResilientLiteratureLookupAdapter {
    pub(crate) fn new() -> Self {
        Self {
            inner: custos_workbench_research::HttpLiteratureLookupAdapter::new(),
            pipeline: custos_integrations::protocols::ResilientFeedPipeline::new(
                "literature_lookup",
                std::time::Duration::from_secs(600),
                1024,
                60,
                std::time::Duration::from_secs(60),
                4,
                std::time::Duration::from_secs(30),
            ),
        }
    }
}

#[cfg(feature = "custos-workbench-research")]
#[async_trait::async_trait]
impl custos_workbench_research::LiteratureLookupPort for ResilientLiteratureLookupAdapter {
    async fn lookup(
        &self,
        identifier: &str,
    ) -> Result<custos_workbench_research::LiteratureMetadata, custos_contracts::DomainError> {
        let key = identifier.trim().to_ascii_lowercase();
        let id_owned = identifier.to_string();
        self.pipeline
            .fetch_or_coalesce(key, || async { self.inner.lookup(&id_owned).await })
            .await
    }
}

impl super::LocalApiDispatcher {
    pub fn with_fleet_automation(
        mut self,
        fleet_automation: std::sync::Arc<custos_storage::FleetAutomationRepository>,
    ) -> Self {
        self.workbenches.fleet_automation = Some(fleet_automation);
        self
    }

    pub fn with_oauth_callback_server(
        mut self,
        oauth_callback_server: std::sync::Arc<crate::oauth_callback_server::OAuthCallbackServer>,
    ) -> Self {
        self.providers.oauth_callback_server = Some(oauth_callback_server);
        self
    }
}
