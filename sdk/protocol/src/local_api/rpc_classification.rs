use super::{MethodSpec, MobileScopePolicy, RpcAccessKind, METHOD_SPECS};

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
