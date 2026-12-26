use crate::api::LocalApiDispatcher;
pub use crate::credential_resolver::*;
pub use crate::tool_executor::*;
use custos_contracts::DomainError;
use custos_contracts::ModelPort;
use custos_engine::bridge::BridgeService;
use custos_engine::contracts::harness::AgentRuntimePort;
use custos_engine::contracts::kernel::KernelPort;
use custos_engine::contracts::sandbox::SandboxPort;
use custos_engine::contracts::workflow::WorkflowPort;
use custos_engine::session::SessionManager;
use custos_engine::TaskService;
use custos_integrations::harness::HarnessRegistry;
use custos_integrations::routing::router::RouterModelProvider;
use custos_storage::SqliteTaskStore;
use std::sync::Arc;

#[allow(dead_code)]
pub struct CustosRuntime {
    pub store: Arc<SqliteTaskStore>,
    pub credentials: Arc<crate::credentials::ProviderCredentials>,
    pub task_service: Arc<TaskService>,
    pub session_manager: Arc<SessionManager>,
    pub bridge_service: Arc<BridgeService>,
    pub local_api: Arc<LocalApiDispatcher>,

    // Architecture Ports
    pub kernel: Arc<dyn KernelPort>,
    pub sandbox: Arc<dyn SandboxPort>,
    pub model: Arc<dyn ModelPort>,
    pub harness: Arc<dyn AgentRuntimePort>,
    pub harnesses: Arc<HarnessRegistry>,
    pub workflow: Arc<dyn WorkflowPort>,
    pub lease_manager: Arc<custos_engine::workspace::WorkspaceLeaseManager>,
    pub workspace_coordinator: Arc<custos_engine::workspace::WorkspaceCoordinator>,
    pub terminal_coordinator: Arc<custos_engine::TerminalCoordinator>,
    pub python_coordinator: Option<Arc<custos_engine::PythonKernelCoordinator>>,
    pub pack_registry: Arc<custos_engine::DomainPackRegistry>,
}

impl CustosRuntime {
    pub fn bootstrap_profile(
        profile: &crate::profile::ProfileResolver,
    ) -> Result<Self, DomainError> {
        let db_path = profile.database_path();
        Self::bootstrap(&db_path.to_string_lossy())
    }

    pub fn bootstrap(database_path: &str) -> Result<Self, DomainError> {
        let store = Arc::new(SqliteTaskStore::new(database_path)?);

        // Multi-provider router: dynamically dispatches to OpenAI, Anthropic, Gemini, DeepSeek, or Ollama/local
        let credentials = Self::credential_service(&store);
        let availability = custos_integrations::routing::availability::ModelAvailability::default();
        let credential_resolver = Arc::new(DaemonCredentialResolver {
            availability: availability.clone(),
            store: store.clone(),
            credentials: credentials.clone(),
        });

        let local_adapter = match custos_integrations::local::InferenceRuntime::get_or_init() {
            Ok(runtime) => {
                let local_provider = Arc::new(
                    custos_integrations::local::LocalInferenceProvider::new(runtime),
                );
                Some(
                    Arc::new(custos_integrations::local::NativeLocalModelAdapter::new(
                        local_provider,
                    )) as Arc<dyn custos_integrations::ModelPort>,
                )
            }
            Err(err) => {
                tracing::warn!(error = %err, "Local inference engine not available on this platform");
                None
            }
        };

        let mut router = RouterModelProvider::new(credential_resolver);
        if let Some(adapter) = local_adapter {
            router = router.with_native_local(adapter);
        }
        let router_provider = Arc::new(router);

        // Wrap provider router in HealingModelProviderDecorator so all local & hybrid GGUF
        // models benefit from 11-family tool-call healing + 5-layer injection protection.
        let model: Arc<dyn ModelPort> = Arc::new(
            custos_integrations::models::routing::healing::HealingModelProviderDecorator::new(
                router_provider,
            ),
        );

        Self::bootstrap_with_store_and_model(store, model, credentials, availability)
    }

    pub fn bootstrap_with_model(
        database_path: &str,
        model: Arc<dyn ModelPort>,
    ) -> Result<Self, DomainError> {
        let store = Arc::new(SqliteTaskStore::new(database_path)?);
        let credentials = Self::credential_service(&store);
        Self::bootstrap_with_store_and_model(store, model, credentials, Default::default())
    }

    #[cfg(not(test))]
    pub(crate) fn build_default_vault(
    ) -> Arc<dyn custos_engine::contracts::credentials::CredentialVault> {
        if std::env::var("CUSTOS_VAULT_BACKEND").as_deref() == Ok("file") {
            tracing::warn!(
                "CUSTOS_VAULT_BACKEND=file opted into AEAD-encrypted (XChaCha20-Poly1305) local file vault; OS Keyring is recommended"
            );
            Arc::new(custos_integrations::host::vault::FileCredentialVault::new(
                custos_integrations::host::vault::FileCredentialVault::default_dir(),
            ))
        } else {
            Arc::new(custos_integrations::host::vault::KeyringCredentialVault)
        }
    }

    pub(crate) fn credential_service(
        store: &Arc<SqliteTaskStore>,
    ) -> Arc<crate::credentials::ProviderCredentials> {
        let repo = Arc::new(store.providers().clone());
        #[cfg(test)]
        {
            crate::credential_tests::fake_credentials(repo)
        }
        #[cfg(not(test))]
        {
            Arc::new(crate::credentials::ProviderCredentials::new(
                repo,
                Self::build_default_vault(),
            ))
        }
    }

    fn bootstrap_with_store_and_model(
        store: Arc<SqliteTaskStore>,
        model: Arc<dyn ModelPort>,
        credentials: Arc<crate::credentials::ProviderCredentials>,
        availability: custos_integrations::routing::availability::ModelAvailability,
    ) -> Result<Self, DomainError> {
        // Phase 1: Storage Crash Recovery and Reconciliation (Gate 3)
        crate::bootstrap::reconcile_storage_on_startup(&store)?;

        // SADE principle: seed only the canonical Boss coordinator on first boot.
        // Specialist Bots are created on demand from installed-workbench templates (zero clutter for uninstalled domains).
        if let Ok(existing) = store.personas().list_personas_sync() {
            if !existing
                .iter()
                .any(|p| p.role_tier == custos_contracts::oi::PersonaRoleTier::Boss)
            {
                let templates = custos_contracts::oi::builtin_superbot_templates();
                if let Some(boss_tpl) = templates
                    .iter()
                    .find(|t| t.role_tier == custos_contracts::oi::PersonaRoleTier::Boss)
                {
                    let _ = store
                        .personas()
                        .upsert_persona_sync(&boss_tpl.clone().into_profile(None, None));
                }
            }
        }

        // Phase 2: Background OAuth Sweeper and Uncertain Runs Reconciler
        crate::bootstrap::spawn_background_sweepers(credentials.clone(), store.clone());

        let workspace_root = custos_protocol::profile::custos_home_dir()
            .join("runtime")
            .join("scratch");
        let _ = std::fs::create_dir_all(&workspace_root);

        // Phase 3: Kernel and Isolation Services
        let kernel_services =
            crate::bootstrap::init_kernel_services(store.clone(), &workspace_root);

        // Phase 4: Workbenches, Packs, and Governed Harness Setup
        let wb_setup = crate::bootstrap::init_workbenches_and_harness(
            &store,
            &workspace_root,
            kernel_services.kernel.clone(),
            model.clone(),
            kernel_services.sandbox.clone(),
            Some(kernel_services.supervision.clone()),
        );

        // Register all enabled workbench pack verifiers into EvidencePipeline for real Proof Receipts.
        custos_engine::components::register_pack_verifiers_shared(
            &wb_setup.pack_registry,
            kernel_services.kernel.evidence(),
        );

        // Phase 5: Coordinators, TaskRuntime, and LocalApiDispatcher
        let coords = crate::bootstrap::init_coordinators_and_api(
            store.clone(),
            credentials.clone(),
            kernel_services.kernel.clone(),
            model.clone(),
            kernel_services.sandbox.clone(),
            kernel_services.task_service.clone(),
            kernel_services.session_manager.clone(),
            kernel_services.bridge_service.clone(),
            wb_setup.harnesses.clone(),
            wb_setup.pack_registry.clone(),
            wb_setup.mcp_hub,
            &workspace_root,
            availability,
            kernel_services.live_runs,
            kernel_services.supervision,
        )?;

        // Phase 5b: Unified WorkflowScheduler ticker sharing the API scheduler instance
        crate::bootstrap::spawn_workflow_scheduler_ticker(
            coords.local_api.scheduler().clone(),
            store.clone(),
            kernel_services.task_service.clone(),
            coords.workflow.clone(),
            coords.local_api.event_bus().clone(),
        );
        crate::bootstrap::experiment_supervisor::spawn_experiment_attempt_supervisor(
            store.clone(),
            Some(coords.local_api.event_bus().clone()),
        );

        Ok(Self {
            store,
            credentials,
            task_service: kernel_services.task_service,
            session_manager: kernel_services.session_manager,
            bridge_service: kernel_services.bridge_service,
            local_api: coords.local_api,
            kernel: kernel_services.kernel,
            sandbox: kernel_services.sandbox,
            model,
            harness: wb_setup.harness,
            harnesses: coords.harnesses,
            workflow: coords.workflow,
            lease_manager: coords.lease_manager,
            workspace_coordinator: coords.workspace_coordinator,
            terminal_coordinator: coords.terminal_coordinator,
            python_coordinator: coords.python_coordinator,
            pack_registry: wb_setup.pack_registry,
        })
    }
}
