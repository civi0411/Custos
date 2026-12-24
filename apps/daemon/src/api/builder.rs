//! Builder and dependency injection methods for LocalApiDispatcher.

use super::*;
use std::sync::Arc;

impl LocalApiDispatcher {
    pub fn with_environment_coordinator(
        mut self,
        environment_coordinator: Arc<custos_engine::environment::EnvironmentCoordinator>,
    ) -> Self {
        self.env.environment_coordinator = Some(environment_coordinator);
        self
    }

    pub fn with_admission_coordinator(
        mut self,
        admission_coordinator: Arc<custos_engine::compute::WorkloadAdmissionCoordinator>,
    ) -> Self {
        self.env.admission_coordinator = Some(admission_coordinator);
        self
    }

    pub fn with_mcp_hub(mut self, hub: Arc<custos_integrations::mcp::McpFederationHub>) -> Self {
        self.workbenches.mcp_hub = hub;
        self
    }

    pub fn mcp_hub(&self) -> Arc<custos_integrations::mcp::McpFederationHub> {
        self.workbenches.mcp_hub.clone()
    }

    pub fn with_model_availability(
        mut self,
        availability: custos_integrations::routing::availability::ModelAvailability,
    ) -> Self {
        self.providers.model_availability = availability;
        self
    }

    pub fn with_trusted_kernel(
        mut self,
        kernel: Arc<custos_engine::contracts::kernel::TrustedKernel>,
    ) -> Self {
        self.kernel.grants = kernel.authority().grants.clone();
        self.kernel.trusted_kernel = Some(kernel);
        if self.kernel.sqlite_store.is_some()
            && self.workbenches.pack_registry.has_pack("assistant")
        {
            self.wire_pack_ports_for("assistant");
        }
        self
    }

    pub fn with_sqlite_store(mut self, store: Arc<custos_storage::SqliteTaskStore>) -> Self {
        if self.workbenches.shared_capabilities.is_none() {
            self.workbenches.shared_capabilities =
                Some(Arc::new(store.shared_capabilities().clone()));
        }
        if self.workbenches.browser.is_none() {
            self.workbenches.browser = Some(Arc::new(store.browser().clone()));
        }
        let enabled = store
            .packages()
            .list_enabled_components()
            .unwrap_or_default();
        if self.kernel.trusted_kernel.is_none() {
            self.kernel.grants = custos_engine::authority::GrantStore::with_persistence(Arc::new(
                store.authority().clone(),
            ));
        }
        self.kernel.sqlite_store = Some(store);
        for component_id in enabled {
            if matches!(component_id.as_str(), "assistant" | "copilot") {
                self.workbenches.set_hibernated(&component_id, true);
                if let Err(error) = self.activate_workbench_resources(&component_id) {
                    self.workbenches
                        .record_init_error(&component_id, &error.to_string());
                    self.workbenches.pack_registry.unregister(&component_id);
                    tracing::error!(component_id = %component_id, %error, "Assistant runtime initialization failed during daemon startup");
                }
            } else {
                // Lazy boot: keep non-builtin workbench pods at 0-RAM until first RPC/tool touch.
                self.workbenches.set_hibernated(&component_id, true);
            }
        }
        self
    }

    pub fn with_shared_capabilities(
        mut self,
        repo: Arc<custos_storage::SharedCapabilitiesRepository>,
    ) -> Self {
        self.workbenches.shared_capabilities = Some(repo);
        self
    }

    pub fn with_cas(mut self, cas: Arc<dyn custos_contracts::CasPort>) -> Self {
        self.env.cas = Some(cas);
        self
    }

    pub(crate) fn resolve_cas_store(&self) -> Arc<dyn custos_contracts::CasPort> {
        if let Some(ref cas) = self.env.cas {
            return cas.clone();
        }
        let dir = self
            .kernel
            .sqlite_store
            .as_ref()
            .and_then(|s| s.db().database_path())
            .and_then(|p| p.parent().map(|d| d.join("artifacts")))
            .unwrap_or_else(|| custos_protocol::profile::custos_home_dir().join("artifacts"));
        Arc::new(custos_storage::FsArtifactStore::new(dir))
    }

    #[cfg(feature = "custos-workbench-quant")]
    pub fn with_quant(self, quant: Arc<dyn custos_workbench_quant::QuantPort>) -> Self {
        if let Ok(mut guard) = self.workbenches.quant.write() {
            *guard = Some(quant.clone());
        }
        if self.workbenches.pack_registry.has_pack("quant") {
            let feed = self.public_market_feed_port();
            self.workbenches.pack_registry.register(Arc::new(
                custos_workbench_quant::QuantPack::with_ports(quant, feed),
            ));
        }
        self
    }

    #[cfg(feature = "custos-workbench-quant")]
    pub fn quant_port(&self) -> Option<Arc<dyn custos_workbench_quant::QuantPort>> {
        self.ensure_workbench_awake("quant");
        self.existing_quant_port()
    }

    #[cfg(feature = "custos-workbench-quant")]
    pub fn existing_quant_port(&self) -> Option<Arc<dyn custos_workbench_quant::QuantPort>> {
        self.workbenches.quant.read().ok().and_then(|g| g.clone())
    }

    #[cfg(feature = "custos-workbench-quant")]
    pub(crate) fn public_market_feed_port(
        &self,
    ) -> Arc<dyn custos_workbench_quant::PublicMarketFeedPort> {
        if let Some(existing) = self
            .workbenches
            .public_market_feed
            .read()
            .ok()
            .and_then(|g| g.clone())
        {
            return existing;
        }
        let adapter: Arc<dyn custos_workbench_quant::PublicMarketFeedPort> =
            Arc::new(contexts::IntegrationsMarketFeedAdapter::new());
        if let Ok(mut guard) = self.workbenches.public_market_feed.write() {
            return guard.get_or_insert_with(|| adapter.clone()).clone();
        }
        adapter
    }

    #[cfg(feature = "custos-workbench-research")]
    pub(crate) fn research_repo(&self) -> Option<Arc<ResearchRepository>> {
        self.ensure_workbench_awake("research");
        self.existing_research_repo()
    }

    #[cfg(feature = "custos-workbench-research")]
    pub(crate) fn existing_research_repo(&self) -> Option<Arc<ResearchRepository>> {
        self.workbenches
            .research
            .read()
            .ok()
            .and_then(|g| g.clone())
    }

    #[cfg(feature = "custos-workbench-research")]
    pub(crate) fn literature_lookup_port(
        &self,
    ) -> Arc<dyn custos_workbench_research::LiteratureLookupPort> {
        if let Some(existing) = self
            .workbenches
            .literature_lookup
            .read()
            .ok()
            .and_then(|g| g.clone())
        {
            return existing;
        }
        let adapter: Arc<dyn custos_workbench_research::LiteratureLookupPort> =
            Arc::new(contexts::ResilientLiteratureLookupAdapter::new());
        if let Ok(mut guard) = self.workbenches.literature_lookup.write() {
            return guard.get_or_insert_with(|| adapter.clone()).clone();
        }
        adapter
    }

    #[cfg(feature = "custos-workbench-assistant")]
    pub(crate) fn assistant_repo(&self) -> Option<Arc<AssistantRepository>> {
        self.ensure_workbench_awake("assistant");
        self.existing_assistant_repo()
    }

    #[cfg(feature = "custos-workbench-assistant")]
    pub(crate) fn existing_assistant_repo(&self) -> Option<Arc<AssistantRepository>> {
        self.workbenches
            .assistant
            .read()
            .ok()
            .and_then(|g| g.clone())
    }

    pub(crate) fn activate_workbench_resources(
        &self,
        component_id: &str,
    ) -> Result<(), custos_contracts::DomainError> {
        let store = self.kernel.sqlite_store.as_ref().ok_or_else(|| {
            custos_contracts::DomainError::Validation(
                "Cannot activate a workbench without profile storage".into(),
            )
        })?;
        match component_id {
            #[cfg(feature = "custos-workbench-quant")]
            "quant" => {
                let mut guard = self.workbenches.quant.write().map_err(|error| {
                    custos_contracts::DomainError::Validation(format!(
                        "Quant runtime lock is unavailable: {error}"
                    ))
                })?;
                if guard.is_none() {
                    match store.db().open_workbench_writer("quant") {
                        Ok((wb_conn, _)) => {
                            let repo = Arc::new(custos_workbench_quant::QuantRepository::new(
                                wb_conn.clone(),
                            ));
                            repo.ensure_tables().and_then(|()| {
                                store.db().migrate_legacy_workbench_tables(
                                    &wb_conn,
                                    &[
                                        "quant_strategies",
                                        "quant_positions",
                                        "quant_fills",
                                        "quant_order_tickets",
                                        "quant_backtest_tearsheets",
                                        "quant_market_bars",
                                        "quant_market_bar_meta",
                                        "quant_evidence_snapshots",
                                    ],
                                )
                            })?;
                            let mut repo_guard =
                                self.workbenches.quant_repo.write().map_err(|error| {
                                    custos_contracts::DomainError::Validation(format!(
                                        "Quant repository lock is unavailable: {error}"
                                    ))
                                })?;
                            *guard = Some(repo.clone());
                            *repo_guard = Some(repo);
                        }
                        Err(err) => {
                            return Err(err);
                        }
                    }
                }
                let mut feed_guard =
                    self.workbenches
                        .public_market_feed
                        .write()
                        .map_err(|error| {
                            custos_contracts::DomainError::Validation(format!(
                                "Quant market feed lock is unavailable: {error}"
                            ))
                        })?;
                if feed_guard.is_none() {
                    *feed_guard = Some(Arc::new(contexts::IntegrationsMarketFeedAdapter::new()));
                }
            }
            #[cfg(feature = "custos-workbench-research")]
            "research" => {
                let lookup_adapter: Arc<dyn custos_workbench_research::LiteratureLookupPort> = {
                    if let Ok(mut lookup_guard) = self.workbenches.literature_lookup.write() {
                        lookup_guard
                            .get_or_insert_with(|| {
                                Arc::new(contexts::ResilientLiteratureLookupAdapter::new())
                            })
                            .clone()
                    } else {
                        return Err(custos_contracts::DomainError::Validation(
                            "Research lookup adapter lock is unavailable".into(),
                        ));
                    }
                };
                let mut guard = self.workbenches.research.write().map_err(|error| {
                    custos_contracts::DomainError::Validation(format!(
                        "Research runtime lock is unavailable: {error}"
                    ))
                })?;
                if guard.is_none() {
                    match store.db().open_workbench_writer("research") {
                        Ok((wb_conn, _)) => {
                            let repo = match custos_workbench_research::ResearchRepository::try_new(
                                custos_workbench_research::repository::DbConnection::new(
                                    wb_conn.clone(),
                                ),
                            ) {
                                Ok(repo) => Arc::new(repo),
                                Err(error) => {
                                    return Err(error);
                                }
                            };
                            store.db().migrate_legacy_workbench_tables(
                                &wb_conn,
                                &[
                                    "research_sources",
                                    "research_passage_anchors",
                                    "research_claims",
                                    "research_claim_evidence_links",
                                    "research_experiment_runs",
                                    "research_recipes",
                                    "research_execution_records",
                                    "research_synthesis_proposals",
                                ],
                            )?;
                            *guard = Some(repo.clone());
                            self.workbenches.pack_registry.register(Arc::new(
                                custos_workbench_research::ResearchPack::with_ports(
                                    repo,
                                    lookup_adapter.clone(),
                                ),
                            ));
                        }
                        Err(err) => {
                            return Err(err);
                        }
                    }
                } else if let Some(existing) = guard.clone() {
                    if self.workbenches.pack_registry.has_pack("research") {
                        self.workbenches.pack_registry.register(Arc::new(
                            custos_workbench_research::ResearchPack::with_ports(
                                existing,
                                lookup_adapter.clone(),
                            ),
                        ));
                    }
                }
            }
            #[cfg(feature = "custos-workbench-coding")]
            "coding" | "engineering" => {
                use custos_engine::contracts::pack::WorkbenchModule;
                store.db().init_workbench_sqlite_migrations(
                    "coding",
                    custos_workbench_coding::CodingModule::new().migrations(),
                )?;
            }
            #[cfg(feature = "custos-workbench-assistant")]
            "assistant" | "copilot" => {
                let mut guard = self.workbenches.assistant.write().map_err(|error| {
                    custos_contracts::DomainError::Validation(format!(
                        "Assistant runtime lock is unavailable: {error}"
                    ))
                })?;
                if guard.is_none() {
                    match custos_workbench_assistant::AssistantRepository::try_from_raw(
                        store.db().writer_arc(),
                    ) {
                        Ok(repo) => *guard = Some(Arc::new(repo)),
                        Err(error) => {
                            return Err(error);
                        }
                    }
                }
            }
            _ => {
                return Err(custos_contracts::DomainError::Validation(format!(
                    "Unsupported workbench component '{component_id}'"
                )));
            }
        }
        self.workbenches.set_hibernated(component_id, false);
        self.wire_pack_ports_for(component_id);
        self.sync_supervision_profiles();
        self.sync_pack_verifiers();
        Ok(())
    }

    pub(crate) fn sync_pack_verifiers(&self) {
        if let Some(ref kernel) = self.kernel.trusted_kernel {
            custos_engine::components::register_pack_verifiers_shared(
                &self.workbenches.pack_registry,
                kernel.evidence(),
            );
        }
    }

    pub fn with_supervision(
        mut self,
        supervision: Arc<custos_engine::workflow::SupervisionCoordinator>,
    ) -> Self {
        self.kernel.supervision = supervision;
        self.sync_supervision_profiles();
        self
    }

    pub(crate) fn sync_supervision_profiles(&self) {
        for (wb_id, profile) in self.workbenches.pack_registry.list_supervision_profiles() {
            self.kernel
                .supervision
                .profiles()
                .register_profile(&wb_id, profile);
        }
    }

    pub fn has_shared_capabilities(&self) -> bool {
        self.workbenches.shared_capabilities.is_some()
    }

    pub fn has_research(&self) -> bool {
        #[cfg(feature = "custos-workbench-research")]
        {
            self.research_repo().is_some() && self.workbenches.pack_registry.has_pack("research")
        }
        #[cfg(not(feature = "custos-workbench-research"))]
        {
            false
        }
    }

    pub fn has_quant(&self) -> bool {
        #[cfg(feature = "custos-workbench-quant")]
        {
            self.quant_port().is_some() && self.workbenches.pack_registry.has_pack("quant")
        }
        #[cfg(not(feature = "custos-workbench-quant"))]
        {
            false
        }
    }

    pub fn has_assistant(&self) -> bool {
        #[cfg(feature = "custos-workbench-assistant")]
        {
            self.assistant_repo().is_some()
        }
        #[cfg(not(feature = "custos-workbench-assistant"))]
        {
            false
        }
    }

    pub fn with_python_kernel(mut self, python_kernel: Arc<PythonKernelCoordinator>) -> Self {
        self.env.python_kernel = Some(python_kernel);
        self
    }

    pub fn with_harnesses(mut self, harnesses: Arc<HarnessRegistry>) -> Self {
        self.env.harnesses = harnesses;
        self
    }

    pub fn with_files(mut self, files: Arc<dyn WorkspaceFilesPort>) -> Self {
        self.env.files = files;
        self
    }

    pub fn with_terminal(mut self, terminal: Arc<TerminalCoordinator>) -> Self {
        self.env.terminal = terminal;
        self
    }

    pub fn with_usage_runs(
        mut self,
        runs: Arc<dyn custos_engine::contracts::storage::RunPort>,
    ) -> Self {
        self.kernel.usage_runs = Some(runs);
        self
    }

    pub fn with_workflow(mut self, workflow: Arc<dyn WorkflowPort>) -> Self {
        self.kernel.workflow = Some(workflow);
        self
    }

    pub fn with_workspace(mut self, workspace: Arc<WorkspaceCoordinator>) -> Self {
        self.env.workspace = Some(workspace);
        self.wire_pack_ports_for("coding");
        self
    }

    pub fn with_sandbox(
        mut self,
        sandbox: Arc<dyn custos_engine::contracts::sandbox::SandboxPort>,
    ) -> Self {
        self.env.sandbox = Some(sandbox);
        self
    }

    #[cfg(feature = "custos-workbench-quant")]
    pub fn with_public_market_feed(
        self,
        feed: Arc<dyn custos_workbench_quant::PublicMarketFeedPort>,
    ) -> Self {
        if let Ok(mut guard) = self.workbenches.public_market_feed.write() {
            *guard = Some(feed);
        }
        self.wire_pack_ports_for("quant");
        self
    }

    #[cfg(feature = "custos-workbench-research")]
    pub fn with_literature_lookup(
        self,
        lookup: Arc<dyn custos_workbench_research::LiteratureLookupPort>,
    ) -> Self {
        if let Ok(mut guard) = self.workbenches.literature_lookup.write() {
            *guard = Some(lookup);
        }
        self
    }

    #[cfg(feature = "custos-workbench-research")]
    pub fn with_research(self, research: Arc<ResearchRepository>) -> Self {
        if let Ok(mut guard) = self.workbenches.research.write() {
            *guard = Some(research);
        }
        self
    }

    #[cfg(feature = "custos-workbench-assistant")]
    pub fn with_assistant(self, assistant: Arc<AssistantRepository>) -> Self {
        if let Ok(mut guard) = self.workbenches.assistant.write() {
            *guard = Some(assistant);
        }
        self
    }

    pub fn with_outbox(mut self, outbox: Arc<OutboxRepository>) -> Self {
        self.workbenches.outbox = Some(outbox);
        self
    }

    pub(crate) fn outbox_repo(&self) -> Option<&OutboxRepository> {
        self.workbenches
            .outbox
            .as_deref()
            .or_else(|| self.kernel.sqlite_store.as_ref().map(|s| s.outbox()))
    }

    pub fn with_providers(mut self, providers: Arc<ProviderRepository>) -> Self {
        #[cfg(test)]
        {
            self.providers.credentials =
                Some(crate::credential_tests::fake_credentials(providers.clone()));
        }
        self.providers.repo = Some(providers);
        self
    }

    #[cfg(test)]
    pub(crate) fn with_usage_quota_probe(
        mut self,
        probe: Arc<dyn crate::application::providers::usage::UsageQuotaProbe>,
    ) -> Self {
        self.providers.quota_probe = probe;
        self
    }

    pub fn with_credentials(
        mut self,
        credentials: Arc<crate::credentials::ProviderCredentials>,
    ) -> Self {
        self.providers.credentials = Some(credentials);
        self
    }

    pub fn with_pack_registry(
        mut self,
        pack_registry: Arc<custos_engine::DomainPackRegistry>,
    ) -> Self {
        self.workbenches.pack_registry = pack_registry;
        let active_ids: Vec<String> = self
            .workbenches
            .pack_registry
            .list_packs()
            .into_iter()
            .map(|m| m.id)
            .collect();
        for id in active_ids {
            self.wire_pack_ports_for(&id);
        }
        self
    }

    pub fn with_browser(mut self, browser: Arc<BrowserRepository>) -> Self {
        self.workbenches.browser = Some(browser);
        self
    }
}
