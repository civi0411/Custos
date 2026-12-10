//! Declarative Open/Closed `MethodSpec` Registry for Local API RPC Classification & Caller Scopes.

use serde::{Deserialize, Serialize};

/// Classification of an RPC method for command-ledger admission and idempotency fencing.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RpcAccessKind {
    Read,
    Mutation,
}

/// Mobile caller scope policy for an RPC method.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MobileScopePolicy {
    Allowed,
    OwnerOnly,
}

/// Canonical declarative specification for a Local API RPC method.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MethodSpec {
    pub name: &'static str,
    pub access: RpcAccessKind,
    pub retry_safe: bool,
    pub mobile: MobileScopePolicy,
}

impl MethodSpec {
    pub const fn read(name: &'static str, mobile: MobileScopePolicy) -> Self {
        Self {
            name,
            access: RpcAccessKind::Read,
            retry_safe: true,
            mobile,
        }
    }

    pub const fn mutation(name: &'static str, retry_safe: bool, mobile: MobileScopePolicy) -> Self {
        Self {
            name,
            access: RpcAccessKind::Mutation,
            retry_safe,
            mobile,
        }
    }
}

/// Explicit RPC method overrides and mobile policy entries.
pub const METHOD_SPECS: &[MethodSpec] = &[
    // Health & inventory
    MethodSpec::read("v1.ping", MobileScopePolicy::Allowed),
    MethodSpec::read("v1.health", MobileScopePolicy::Allowed),
    MethodSpec::read("v1.governance.snapshot", MobileScopePolicy::Allowed),
    MethodSpec::read("v1.blackboard.artifacts.list", MobileScopePolicy::Allowed),
    MethodSpec::mutation(
        "v1.blackboard.artifacts.publish",
        false,
        MobileScopePolicy::Allowed,
    ),
    MethodSpec::mutation(
        "v1.personas.items.batch_resolve",
        false,
        MobileScopePolicy::Allowed,
    ),
    MethodSpec::read("v1.system.storage.quota.get", MobileScopePolicy::Allowed),
    MethodSpec::mutation(
        "v1.system.storage.quota.set",
        true,
        MobileScopePolicy::OwnerOnly,
    ),
    MethodSpec::read("packages.list_inventory", MobileScopePolicy::Allowed),
    MethodSpec::read("v1.packages.list_inventory", MobileScopePolicy::Allowed),
    MethodSpec::read(
        "custos.packages.list_inventory",
        MobileScopePolicy::OwnerOnly,
    ),
    MethodSpec::mutation("packages.install", false, MobileScopePolicy::OwnerOnly),
    MethodSpec::mutation("v1.packages.install", false, MobileScopePolicy::OwnerOnly),
    MethodSpec::mutation(
        "custos.packages.install",
        false,
        MobileScopePolicy::OwnerOnly,
    ),
    MethodSpec::mutation("packages.enable", true, MobileScopePolicy::OwnerOnly),
    MethodSpec::mutation("v1.packages.enable", true, MobileScopePolicy::OwnerOnly),
    MethodSpec::mutation("custos.packages.enable", true, MobileScopePolicy::OwnerOnly),
    MethodSpec::mutation("packages.disable", true, MobileScopePolicy::OwnerOnly),
    MethodSpec::mutation("v1.packages.disable", true, MobileScopePolicy::OwnerOnly),
    MethodSpec::mutation(
        "custos.packages.disable",
        true,
        MobileScopePolicy::OwnerOnly,
    ),
    MethodSpec::mutation("packages.uninstall", false, MobileScopePolicy::OwnerOnly),
    MethodSpec::mutation("v1.packages.uninstall", false, MobileScopePolicy::OwnerOnly),
    MethodSpec::mutation(
        "custos.packages.uninstall",
        false,
        MobileScopePolicy::OwnerOnly,
    ),
    // Per-workbench URR dataset & rebuildable index lifecycle
    MethodSpec::read("v1.datasets.list", MobileScopePolicy::Allowed),
    MethodSpec::read("datasets.list", MobileScopePolicy::Allowed),
    MethodSpec::read("v1.datasets.inspect", MobileScopePolicy::Allowed),
    MethodSpec::read("datasets.inspect", MobileScopePolicy::Allowed),
    MethodSpec::mutation(
        "v1.datasets.publish_columnar",
        false,
        MobileScopePolicy::OwnerOnly,
    ),
    MethodSpec::mutation(
        "v1.datasets.clear_indexes",
        true,
        MobileScopePolicy::OwnerOnly,
    ),
    // Quant PIT universe, fundamentals, fenced decimal ledger & sidecar columnar scan
    MethodSpec::read("v1.quant.universe.get_as_of", MobileScopePolicy::Allowed),
    MethodSpec::mutation("v1.quant.universe.save", true, MobileScopePolicy::OwnerOnly),
    MethodSpec::read("v1.quant.fundamentals.list_pit", MobileScopePolicy::Allowed),
    MethodSpec::mutation(
        "v1.quant.fundamentals.save",
        true,
        MobileScopePolicy::OwnerOnly,
    ),
    MethodSpec::read("v1.quant.ledger.count_fenced", MobileScopePolicy::Allowed),
    MethodSpec::mutation(
        "v1.quant.ledger.append_fenced",
        false,
        MobileScopePolicy::OwnerOnly,
    ),
    MethodSpec::read(
        "v1.quant.worker.columnar_scan",
        MobileScopePolicy::OwnerOnly,
    ),
    // Interactive terminal stream controls (bypass mutation ledger)
    MethodSpec {
        name: "v1.terminal.write",
        access: RpcAccessKind::Read,
        retry_safe: false,
        mobile: MobileScopePolicy::Allowed,
    },
    MethodSpec::read("v1.terminal.resize", MobileScopePolicy::Allowed),
    // Personas explicit owner-only administrative mutations
    MethodSpec::mutation("v1.personas.upsert", false, MobileScopePolicy::OwnerOnly),
    MethodSpec::mutation("v1.personas.delete", false, MobileScopePolicy::OwnerOnly),
    MethodSpec::mutation(
        "v1.personas.rooms.clear",
        false,
        MobileScopePolicy::OwnerOnly,
    ),
    // Quant mobile-allowed reads/kill-switch vs owner-only order execution
    MethodSpec::mutation("v1.quant.kill_switch", true, MobileScopePolicy::Allowed),
    MethodSpec::mutation("v1.quant.sweep.run", true, MobileScopePolicy::Allowed),
    MethodSpec::read("v1.quant.strategies.list", MobileScopePolicy::Allowed),
    MethodSpec::read("v1.quant.positions.list", MobileScopePolicy::Allowed),
    MethodSpec::read("v1.quant.orders.list", MobileScopePolicy::Allowed),
    MethodSpec::mutation(
        "v1.quant.orders.create",
        false,
        MobileScopePolicy::OwnerOnly,
    ),
    MethodSpec::mutation(
        "v1.quant.orders.approve",
        false,
        MobileScopePolicy::OwnerOnly,
    ),
    MethodSpec::mutation(
        "v1.quant.orders.close_position",
        false,
        MobileScopePolicy::OwnerOnly,
    ),
    MethodSpec::mutation(
        "v1.quant.market.fetch_public",
        false,
        MobileScopePolicy::OwnerOnly,
    ),
    MethodSpec::mutation(
        "v1.quant.levels.register",
        false,
        MobileScopePolicy::OwnerOnly,
    ),
    MethodSpec::mutation(
        "v1.quant.levels.match_tick",
        false,
        MobileScopePolicy::OwnerOnly,
    ),
    MethodSpec::mutation("v1.quant.levels.clear", false, MobileScopePolicy::OwnerOnly),
    MethodSpec::mutation(
        "v1.research.index.upsert_vectors",
        false,
        MobileScopePolicy::Allowed,
    ),
    MethodSpec::read(
        "v1.research.index.search_vectors",
        MobileScopePolicy::Allowed,
    ),
    MethodSpec::mutation(
        "v1.research.index.rebuild_from_sources",
        false,
        MobileScopePolicy::Allowed,
    ),
    // Authority grants
    MethodSpec::mutation(
        "v1.authority.grants.create",
        false,
        MobileScopePolicy::OwnerOnly,
    ),
    // Experiments & MCP
    MethodSpec::read("v1.experiment.observe", MobileScopePolicy::Allowed),
    MethodSpec::read("v1.experiment.list", MobileScopePolicy::Allowed),
    MethodSpec::read("v1.mcp.servers.list", MobileScopePolicy::Allowed),
    MethodSpec::mutation("v1.mcp.servers.toggle", false, MobileScopePolicy::Allowed),
    MethodSpec::read("v1.mcp.tools.list", MobileScopePolicy::Allowed),
    // Workspace files, diff & git
    MethodSpec::read("v1.workspace.files.read", MobileScopePolicy::Allowed),
    MethodSpec::read("v1.workspace.files.tree", MobileScopePolicy::Allowed),
    MethodSpec::mutation(
        "v1.workspace.files.write",
        false,
        MobileScopePolicy::Allowed,
    ),
    MethodSpec::mutation(
        "v1.workspace.files.create_dir",
        true,
        MobileScopePolicy::Allowed,
    ),
    MethodSpec::mutation(
        "v1.workspace.files.rename",
        false,
        MobileScopePolicy::Allowed,
    ),
    MethodSpec::mutation(
        "v1.workspace.files.delete",
        false,
        MobileScopePolicy::OwnerOnly,
    ),
    MethodSpec::read("v1.workspace.files.search", MobileScopePolicy::Allowed),
    MethodSpec::read("v1.workspace.diff", MobileScopePolicy::Allowed),
    MethodSpec::read("v1.workspace.diff.file", MobileScopePolicy::Allowed),
    MethodSpec::read("v1.workspace.git.repository", MobileScopePolicy::Allowed),
    MethodSpec::mutation("v1.workspace.git.fetch", false, MobileScopePolicy::Allowed),
    MethodSpec::mutation("v1.workspace.git.pull", false, MobileScopePolicy::Allowed),
    MethodSpec::mutation("v1.workspace.git.push", false, MobileScopePolicy::Allowed),
    MethodSpec::read("v1.workspace.git.account", MobileScopePolicy::Allowed),
    MethodSpec::read("v1.workspace.git.github", MobileScopePolicy::Allowed),
    MethodSpec::mutation("v1.workspace.git.stage", false, MobileScopePolicy::Allowed),
    MethodSpec::mutation(
        "v1.workspace.git.unstage",
        false,
        MobileScopePolicy::Allowed,
    ),
    MethodSpec::mutation(
        "v1.workspace.git.discard",
        false,
        MobileScopePolicy::Allowed,
    ),
    MethodSpec::mutation("v1.workspace.git.commit", false, MobileScopePolicy::Allowed),
    // GitHub integration
    MethodSpec::read("v1.github.overview", MobileScopePolicy::Allowed),
    MethodSpec::read("v1.github.accounts", MobileScopePolicy::Allowed),
    MethodSpec::read("v1.github.auth_status", MobileScopePolicy::Allowed),
    MethodSpec::read("v1.github.viewer", MobileScopePolicy::Allowed),
    MethodSpec::read("v1.github.repos.list", MobileScopePolicy::Allowed),
    MethodSpec::mutation("v1.github.repos.clone", false, MobileScopePolicy::Allowed),
    MethodSpec::mutation(
        "v1.github.activate_defaults",
        false,
        MobileScopePolicy::Allowed,
    ),
    // System, settings, providers, harnesses, models & OI
    MethodSpec::read("v1.system.metrics", MobileScopePolicy::Allowed),
    MethodSpec::read("v1.system.telemetry", MobileScopePolicy::Allowed),
    MethodSpec::read("v1.system.storage.stats", MobileScopePolicy::Allowed),
    MethodSpec::mutation("v1.system.storage.prune", false, MobileScopePolicy::Allowed),
    MethodSpec::read("v1.settings.get", MobileScopePolicy::Allowed),
    MethodSpec::mutation("v1.settings.set", false, MobileScopePolicy::Allowed),
    MethodSpec::read("v1.stats.summary", MobileScopePolicy::Allowed),
    MethodSpec::read("v1.harnesses.list", MobileScopePolicy::Allowed),
    MethodSpec::read("v1.providers.list", MobileScopePolicy::Allowed),
    MethodSpec::read("v1.providers.routing.get", MobileScopePolicy::Allowed),
    MethodSpec::read("v1.providers.usage", MobileScopePolicy::Allowed),
    MethodSpec::mutation("v1.providers.save", false, MobileScopePolicy::OwnerOnly),
    MethodSpec::mutation("v1.providers.delete", false, MobileScopePolicy::OwnerOnly),
    MethodSpec::read("v1.oi.explain", MobileScopePolicy::Allowed),
    MethodSpec::read("v1.models.catalog", MobileScopePolicy::Allowed),
    // Mobile pairing
    MethodSpec::mutation("v1.pairing.exchange", false, MobileScopePolicy::Allowed),
    MethodSpec::read("v1.pairing.devices.list", MobileScopePolicy::Allowed),
    MethodSpec::read("v1.pairing.lan.status", MobileScopePolicy::Allowed),
    MethodSpec::mutation("v1.pairing.lan.toggle", false, MobileScopePolicy::OwnerOnly),
    // Workbench clusters & hybrid search
    MethodSpec::read("v1.clusters.list", MobileScopePolicy::Allowed),
    MethodSpec::mutation("v1.clusters.hibernate", false, MobileScopePolicy::OwnerOnly),
    MethodSpec::read(
        "v1.research.index.search_hybrid",
        MobileScopePolicy::Allowed,
    ),
    MethodSpec::mutation(
        "v1.research.synthesis.audit",
        true,
        MobileScopePolicy::Allowed,
    ),
    // Gateway API keys, Hardware-Fit, SystemOne, AgentSkills, CAS Rewind & Curation
    MethodSpec::read("v1.gateway.keys.list", MobileScopePolicy::Allowed),
    MethodSpec::mutation(
        "v1.gateway.keys.create",
        false,
        MobileScopePolicy::OwnerOnly,
    ),
    MethodSpec::mutation("v1.gateway.keys.revoke", true, MobileScopePolicy::OwnerOnly),
    MethodSpec::read("v1.gateway.hardware_fit", MobileScopePolicy::Allowed),
    MethodSpec::mutation("v1.gateway.complete", false, MobileScopePolicy::OwnerOnly),
    MethodSpec::read("v1.skills.list", MobileScopePolicy::Allowed),
    MethodSpec::read("v1.skills.read", MobileScopePolicy::Allowed),
    MethodSpec::mutation("v1.skills.save", false, MobileScopePolicy::OwnerOnly),
    MethodSpec::mutation("v1.skills.toggle", true, MobileScopePolicy::OwnerOnly),
    MethodSpec::read("v1.sessions.file_history.list", MobileScopePolicy::Allowed),
    MethodSpec::mutation("v1.sessions.rewind", false, MobileScopePolicy::Allowed),
    MethodSpec::read("v1.system.decide", MobileScopePolicy::Allowed),
    MethodSpec::mutation(
        "v1.datasets.curate_from_runs",
        false,
        MobileScopePolicy::OwnerOnly,
    ),
    MethodSpec::read("v1.datasets.validate_recipe", MobileScopePolicy::Allowed),
    MethodSpec::mutation("v1.import.external", false, MobileScopePolicy::OwnerOnly),
    // Local model management & host VRAM monitoring (load/unload allowed on paired Mobile; FS mutations OwnerOnly)
    MethodSpec::read("v1.local_models.list", MobileScopePolicy::Allowed),
    MethodSpec::read("v1.local_models.hardware", MobileScopePolicy::Allowed),
    MethodSpec::read("v1.local_models.instances", MobileScopePolicy::Allowed),
    MethodSpec::read("v1.local_models.preflight", MobileScopePolicy::Allowed),
    MethodSpec::read("v1.local_models.engine.status", MobileScopePolicy::Allowed),
    MethodSpec::mutation("v1.local_models.load", false, MobileScopePolicy::Allowed),
    MethodSpec::mutation("v1.local_models.ensure", false, MobileScopePolicy::Allowed),
    MethodSpec::mutation("v1.local_models.unload", true, MobileScopePolicy::Allowed),
    MethodSpec::mutation(
        "v1.local_models.folders.add",
        false,
        MobileScopePolicy::OwnerOnly,
    ),
    MethodSpec::mutation(
        "v1.local_models.folders.remove",
        true,
        MobileScopePolicy::OwnerOnly,
    ),
    MethodSpec::mutation(
        "v1.local_models.engine.install",
        false,
        MobileScopePolicy::OwnerOnly,
    ),
    MethodSpec::mutation(
        "v1.local_models.hub.download",
        false,
        MobileScopePolicy::OwnerOnly,
    ),
    MethodSpec::read(
        "v1.workspaces.symbol_index.rank",
        MobileScopePolicy::Allowed,
    ),
    MethodSpec::mutation(
        "v1.quant.pit.materialize_factor_frame",
        true,
        MobileScopePolicy::OwnerOnly,
    ),
    MethodSpec::mutation(
        "v1.research.index.remove_vector",
        true,
        MobileScopePolicy::OwnerOnly,
    ),
    MethodSpec::mutation(
        "v1.system.backup.export",
        false,
        MobileScopePolicy::OwnerOnly,
    ),
];

/// Suffixes identifying pure read/query RPCs across dynamic and workbench namespaces.
const READ_METHOD_SUFFIXES: &[&str] = &[
    ".get",
    ".list",
    ".read",
    ".tree",
    ".diff",
    ".file",
    ".repository",
    ".account",
    ".github",
    ".accounts",
    ".observe",
    ".evaluate",
    ".status",
    ".history",
    ".inspect_dirty",
    ".detect",
    ".pick_folder",
    ".compare",
    ".pricing",
    ".probe",
    ".catalog",
    ".snapshot",
    ".screenshot",
    ".metrics",
    ".usage",
    ".journal",
    ".overview",
    ".runs",
    ".inspect",
    ".logs",
    ".findings",
    ".errors",
    ".profiles",
    ".session_runs",
    ".hardware",
    ".instances",
    ".preflight",
    ".viewer",
    ".auth_status",
    ".lineage_graph",
    ".capabilities",
    ".compute",
    ".assess",
    ".pending",
    ".summary",
    ".live_run",
    ".waterfall",
    ".spans",
    ".explain",
    ".pending_payload",
    ".stats",
    ".telemetry",
    ".discover",
    ".search",
    ".lookup",
];

/// Namespace prefixes delegated to mobile callers unless overridden as `OwnerOnly` in [`METHOD_SPECS`].
const MOBILE_ALLOWED_NAMESPACE_PREFIXES: &[&str] = &[
    "v1.capabilities.",
    "v1.tasks.",
    "v1.workflow.",
    "v1.assistant.outbox.",
    "v1.memory.proposals.",
    "v1.memory.facts.",
    "v1.authority.grants.",
    "v1.hooks.permission.",
    "v1.terminal.",
    "v1.personas.",
    "v1.automation.jobs.",
    "v1.github.prs.",
    "v1.github.issues.",
    "v1.github.runs.",
    "v1.workspaces.",
    "v1.sessions.",
    "v1.bridge.",
    "v1.research.",
    "v1.assistant.drafts.",
    "v1.mobile.bundle.",
];

/// Looks up an explicit [`MethodSpec`] by exact method name.
pub fn find_method_spec(method: &str) -> Option<&'static MethodSpec> {
    METHOD_SPECS.iter().find(|spec| spec.name == method)
}

fn find_method_spec_ignore_ascii_case(method: &str) -> Option<&'static MethodSpec> {
    METHOD_SPECS
        .iter()
        .find(|spec| spec.name.eq_ignore_ascii_case(method))
}

/// Classifies an RPC method as [`RpcAccessKind::Read`] or [`RpcAccessKind::Mutation`].
pub fn classify_rpc_access(method: &str) -> RpcAccessKind {
    if let Some(spec) = find_method_spec_ignore_ascii_case(method) {
        return spec.access;
    }
    let lower = method.to_ascii_lowercase();
    if READ_METHOD_SUFFIXES
        .iter()
        .any(|suffix| lower.ends_with(suffix))
    {
        RpcAccessKind::Read
    } else {
        RpcAccessKind::Mutation
    }
}

/// Returns whether an RPC method is safe to retry automatically without duplicating side effects.
pub fn is_retry_safe_rpc(method: &str) -> bool {
    if let Some(spec) = find_method_spec_ignore_ascii_case(method) {
        return spec.retry_safe;
    }
    classify_rpc_access(method) == RpcAccessKind::Read
}

/// Evaluates whether a `Mobile` caller scope is permitted to invoke `method`.
pub fn mobile_allows_rpc(method: &str) -> bool {
    if let Some(spec) = find_method_spec(method) {
        return spec.mobile == MobileScopePolicy::Allowed;
    }
    MOBILE_ALLOWED_NAMESPACE_PREFIXES
        .iter()
        .any(|prefix| method.starts_with(prefix))
}

/// Evaluates whether a `RuntimePaired` peer is permitted to invoke `method`.
pub fn runtime_paired_allows_rpc(method: &str, allow_desktop_control: bool) -> bool {
    if method.starts_with("v1.roaming.trust.") || method.starts_with("v1.pairing.") {
        return false;
    }
    if !allow_desktop_control && method.starts_with("v1.desktop_control.") {
        return false;
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn method_specs_have_unique_names() {
        let mut seen = HashSet::new();
        for spec in METHOD_SPECS {
            assert!(
                seen.insert(spec.name),
                "Duplicate MethodSpec entry: {}",
                spec.name
            );
        }
    }

    #[test]
    fn classifies_access_and_retry_safety() {
        assert_eq!(classify_rpc_access("v1.ping"), RpcAccessKind::Read);
        assert_eq!(
            classify_rpc_access("v1.terminal.write"),
            RpcAccessKind::Read
        );
        assert!(!is_retry_safe_rpc("v1.terminal.write"));
        assert!(is_retry_safe_rpc("v1.terminal.resize"));
        assert_eq!(
            classify_rpc_access("v1.workspace.files.search"),
            RpcAccessKind::Read
        );
        assert_eq!(
            classify_rpc_access("v1.research.sources.lookup"),
            RpcAccessKind::Read
        );
        assert_eq!(
            classify_rpc_access("v1.workspace.files.delete"),
            RpcAccessKind::Mutation
        );
        assert!(!is_retry_safe_rpc("v1.workspace.files.delete"));
    }

    #[test]
    fn enforces_mobile_and_runtime_paired_scopes() {
        assert!(mobile_allows_rpc("v1.personas.ask"));
        assert!(!mobile_allows_rpc("v1.personas.upsert"));
        assert!(!mobile_allows_rpc("v1.personas.delete"));
        assert!(!mobile_allows_rpc("v1.personas.rooms.clear"));
        assert!(!mobile_allows_rpc("v1.quant.orders.create"));
        assert!(!mobile_allows_rpc("v1.authority.grants.create"));
        assert!(!mobile_allows_rpc("v1.workspace.files.delete"));
        assert!(!mobile_allows_rpc("v1.pairing.lan.toggle"));
        assert!(mobile_allows_rpc("v1.providers.list"));
        assert!(mobile_allows_rpc("v1.providers.routing.get"));
        assert!(!mobile_allows_rpc("v1.providers.save"));
        assert!(!mobile_allows_rpc("v1.providers.delete"));
        assert!(mobile_allows_rpc("v1.harnesses.list"));
        assert!(mobile_allows_rpc("v1.workspace.git.discard"));
        assert!(mobile_allows_rpc("v1.system.metrics"));
        assert!(mobile_allows_rpc("v1.system.telemetry"));
        assert!(mobile_allows_rpc("v1.system.storage.prune"));
        assert!(mobile_allows_rpc("v1.workspace.files.search"));
        assert!(mobile_allows_rpc("v1.github.repos.clone"));
        assert!(mobile_allows_rpc("v1.packages.list_inventory"));
        assert!(mobile_allows_rpc("v1.local_models.list"));
        assert!(mobile_allows_rpc("v1.local_models.hardware"));
        assert!(mobile_allows_rpc("v1.local_models.load"));
        assert!(mobile_allows_rpc("v1.local_models.unload"));
        assert!(!mobile_allows_rpc("v1.local_models.folders.add"));
        assert!(!mobile_allows_rpc("v1.local_models.engine.install"));
        assert!(!mobile_allows_rpc("v1.local_models.hub.download"));

        assert!(!runtime_paired_allows_rpc("v1.roaming.trust.revoke", true));
        assert!(!runtime_paired_allows_rpc("v1.pairing.lan.toggle", true));
        assert!(!runtime_paired_allows_rpc(
            "v1.desktop_control.click",
            false
        ));
        assert!(runtime_paired_allows_rpc("v1.desktop_control.click", true));
    }
}
