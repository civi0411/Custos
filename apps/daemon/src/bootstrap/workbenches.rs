//! Workbenches, Packs, and Governed Harness Setup (SADE R8 §6.8)

use std::path::Path;
use std::sync::Arc;

use custos_contracts::ModelPort;
use custos_engine::contracts::harness::AgentRuntimePort;
use custos_engine::contracts::kernel::TrustedKernel;
use custos_engine::DomainPackRegistry;
use custos_integrations::harness::{ClaudeCodeHarnessAdapter, HarnessRegistry};
use custos_integrations::mcp::McpFederationHub;
use custos_integrations::sandbox::SovereignDeveloperAdapter;
use custos_storage::SqliteTaskStore;

pub struct WorkbenchHarnessSetup {
    pub pack_registry: Arc<DomainPackRegistry>,
    pub mcp_hub: Arc<McpFederationHub>,
    pub harnesses: Arc<HarnessRegistry>,
    pub harness: Arc<dyn AgentRuntimePort>,
}

pub fn init_workbenches_and_harness(
    store: &Arc<SqliteTaskStore>,
    workspace_root: &Path,
    kernel: Arc<TrustedKernel>,
    _model: Arc<dyn ModelPort>,
    _sandbox: Arc<SovereignDeveloperAdapter>,
    supervision: Option<Arc<dyn custos_engine::contracts::supervision::SupervisionTraceSink>>,
) -> WorkbenchHarnessSetup {
    let mut harness_reg = HarnessRegistry::default_with_workspace(workspace_root.to_path_buf());

    // Auto-probe pre-existing local packages from disk (~/.custos/packages) into inventory
    let packages_dir = custos_protocol::profile::custos_home_dir().join("packages");
    if let Ok(discovered) =
        custos_integrations::host::packages::inventory::scan_local_packages(&packages_dir)
    {
        for pkg in discovered {
            let _ = store.packages().register_discovered_candidate(
                &pkg.component_id,
                &pkg.version,
                &pkg.platform,
                &pkg.digest,
                &pkg.installed_path.to_string_lossy(),
            );
        }
    }

    // Register only workbench modules actually installed/builtin in package inventory
    let installed_inventory = store.packages().list_inventory().unwrap_or_default();
    if installed_inventory.is_empty() {
        crate::api::LocalApiDispatcher::ensure_module_registered("assistant");
    } else {
        for item in &installed_inventory {
            if item.state == "builtin" || item.state == "installed" || item.state == "disabled" {
                crate::api::LocalApiDispatcher::ensure_module_registered(&item.component_id);
            }
        }
    }
    #[cfg(feature = "custos-workbench-assistant")]
    crate::api::LocalApiDispatcher::ensure_assistant_module_with_grants(Arc::new(
        kernel.authority().grants.clone(),
    ));

    let enabled_components = match store.packages().list_enabled_components() {
        Ok(comps) => comps,
        Err(e) => {
            tracing::error!(
                "Failed to query enabled packages from store: {e}; falling closed to safe built-in 'assistant' only"
            );
            vec!["assistant".into()]
        }
    };
    let enabled_refs: Vec<&str> = enabled_components.iter().map(String::as_str).collect();
    let pack_registry = Arc::new(custos_engine::create_pack_registry_from_inventory(
        &enabled_refs,
    ));

    let mcp_hub = Arc::new(McpFederationHub::new());
    {
        let store_ref = Arc::clone(store);
        let hub_ref = Arc::clone(&mcp_hub);
        if let Ok(handle) = tokio::runtime::Handle::try_current() {
            handle.spawn(async move {
                crate::application::mcp_registry::register_enabled_mcp_servers(
                    &store_ref, &hub_ref,
                )
                .await;
            });
        }
    }

    // GovernedAgentRuntime + DaemonGovernedToolExecutor are constructed once in `coordinators.rs`
    // where WorkspaceCoordinator and GlobalEventBus are available (zero duplicate allocation).
    // Wrap registered CLI agents with SupervisedAgentRunner for telemetry spans and watchdog coverage.
    if let Some(ref sink) = supervision {
        for (id, runtime) in harness_reg.runtimes() {
            let supervised = Arc::new(custos_engine::agent::SupervisedAgentRunner::new(
                runtime,
                sink.clone(),
            ));
            harness_reg.replace_runtime(&id, supervised);
        }
    }

    let harnesses = Arc::new(harness_reg);
    let harness = harnesses.get("claude-code").unwrap_or_else(|| {
        let fallback: Arc<dyn AgentRuntimePort> =
            Arc::new(ClaudeCodeHarnessAdapter::new(workspace_root.to_path_buf()));
        if let Some(ref sink) = supervision {
            Arc::new(custos_engine::agent::SupervisedAgentRunner::new(
                fallback,
                sink.clone(),
            ))
        } else {
            fallback
        }
    });

    WorkbenchHarnessSetup {
        pack_registry,
        mcp_hub,
        harnesses,
        harness,
    }
}
