//! 3-tier Caller Scope Policy & Public Source Refusal for remote RPC surfaces.

use std::net::{IpAddr, Ipv4Addr};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CallerScope {
    Owner,
    RuntimePaired { allow_desktop_control: bool },
    Mobile,
    Agent(custos_contracts::GatewayPrincipal),
}

impl CallerScope {
    pub fn from_header(raw: Option<&str>) -> Self {
        match raw.map(str::trim).map(str::to_ascii_lowercase).as_deref() {
            Some("mobile") => Self::Mobile,
            Some("runtime-paired") | Some("runtime_paired") => Self::RuntimePaired {
                allow_desktop_control: false,
            },
            _ => Self::Owner,
        }
    }
}

pub struct CallerScopePolicy;

impl CallerScopePolicy {
    pub fn allows(scope: CallerScope, method: &str) -> bool {
        match scope {
            CallerScope::Owner => true,
            CallerScope::RuntimePaired {
                allow_desktop_control,
            } => {
                custos_protocol::local_api::runtime_paired_allows_rpc(method, allow_desktop_control)
            }
            CallerScope::Mobile => custos_protocol::local_api::mobile_allows_rpc(method),
            CallerScope::Agent(_) => matches!(
                method,
                "v1.ping"
                    | "v1.governance.snapshot"
                    | "v1.workspaces.list"
                    | "v1.workspaces.candidates.spawn"
                    | "v1.workspaces.candidates.compare"
                    | "v1.research.index.search_hybrid"
                    | "v1.assistant.outbox.list"
                    | "v1.system.decide"
                    | "v1.skills.list"
                    | "v1.review.blame.resolve"
                    | "v1.experiment.failed.list"
                    | "v1.gateway.complete"
                    | "v1.models.catalog"
            ),
        }
    }

    pub fn allows_workbench(scope: &CallerScope, workbench_id: Option<&str>) -> bool {
        match (scope, workbench_id) {
            (CallerScope::Agent(principal), Some(wb)) if !wb.trim().is_empty() => {
                principal.allows_workbench(wb)
            }
            _ => true,
        }
    }

    /// Stamps server-verified caller identity onto persona ask/room RPCs for non-owner callers,
    /// overriding any client-supplied `caller_scope` or `is_paired_owner` fields.
    pub fn sanitize_scoped_request(
        mut req: crate::custos_local_api::ApiRequest,
        scope: CallerScope,
        paired_mobile_valid: bool,
    ) -> crate::custos_local_api::ApiRequest {
        if scope == CallerScope::Owner {
            return req;
        }
        if req.method == crate::custos_local_api::METHOD_PERSONAS_ASK
            || req.method == crate::custos_local_api::METHOD_PERSONAS_ROOMS_POST_MESSAGE
        {
            if let Some(obj) = req.params.as_object_mut() {
                let scope_label = match scope {
                    CallerScope::Mobile => {
                        if paired_mobile_valid {
                            "paired_mobile"
                        } else {
                            "mobile"
                        }
                    }
                    CallerScope::RuntimePaired { .. } => "runtime_paired",
                    CallerScope::Owner => "owner_desktop",
                    CallerScope::Agent(_) => "agent_gateway",
                };
                obj.insert("caller_scope".into(), serde_json::json!(scope_label));
                obj.insert(
                    "is_paired_owner".into(),
                    serde_json::json!(paired_mobile_valid && scope == CallerScope::Mobile),
                );
            }
        }
        req
    }
}

/// Admits loopback, RFC1918 private LAN, and Tailscale CGNAT (`100.64.0.0/10`) by default.
pub fn is_allowed_remote_ip(ip: IpAddr, allow_public: bool) -> bool {
    if allow_public || ip.is_loopback() {
        return true;
    }
    match ip {
        IpAddr::V4(v4) => is_private_or_tailscale_v4(v4),
        IpAddr::V6(v6) => (v6.segments()[0] & 0xfe00) == 0xfc00, // ULA fc00::/7
    }
}

fn is_private_or_tailscale_v4(ip: Ipv4Addr) -> bool {
    let o = ip.octets();
    ip.is_private() || (o[0] == 100 && (o[1] & 0b1100_0000) == 64)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn caller_scope_enforces_mobile_allowlist_and_paired_admin_blocks() {
        assert!(CallerScopePolicy::allows(
            CallerScope::Owner,
            "v1.roaming.trust.revoke"
        ));
        assert!(!CallerScopePolicy::allows(
            CallerScope::RuntimePaired {
                allow_desktop_control: false
            },
            "v1.roaming.trust.revoke"
        ));
        assert!(CallerScopePolicy::allows(
            CallerScope::Mobile,
            "v1.quant.kill_switch"
        ));
        assert!(CallerScopePolicy::allows(
            CallerScope::Mobile,
            "v1.quant.orders.list"
        ));
        assert!(CallerScopePolicy::allows(
            CallerScope::Mobile,
            "v1.quant.positions.list"
        ));
        assert!(!CallerScopePolicy::allows(
            CallerScope::Mobile,
            "v1.quant.orders.create"
        ));
        assert!(!CallerScopePolicy::allows(
            CallerScope::Mobile,
            "v1.quant.orders.approve"
        ));
        assert!(!CallerScopePolicy::allows(
            CallerScope::Mobile,
            "v1.quant.orders.close_position"
        ));
        assert!(CallerScopePolicy::allows(
            CallerScope::Mobile,
            "v1.authority.grants.list"
        ));
        assert!(CallerScopePolicy::allows(
            CallerScope::Mobile,
            "v1.authority.grants.revoke"
        ));
        assert!(!CallerScopePolicy::allows(
            CallerScope::Mobile,
            "v1.authority.grants.create"
        ));
        assert!(!CallerScopePolicy::allows(
            CallerScope::Mobile,
            "v1.providers.save"
        ));
        assert!(CallerScopePolicy::allows(
            CallerScope::Owner,
            "v1.workspace.files.delete"
        ));
        assert!(!CallerScopePolicy::allows(
            CallerScope::Mobile,
            "v1.workspace.files.delete"
        ));
        assert!(CallerScopePolicy::allows(
            CallerScope::Mobile,
            "v1.workspace.files.search"
        ));
        assert!(CallerScopePolicy::allows(
            CallerScope::Owner,
            "v1.pairing.lan.toggle"
        ));
        assert!(!CallerScopePolicy::allows(
            CallerScope::Mobile,
            "v1.pairing.lan.toggle"
        ));

        assert!(is_allowed_remote_ip("100.80.1.2".parse().unwrap(), false));
        assert!(!is_allowed_remote_ip("8.8.8.8".parse().unwrap(), false));
        assert!(is_allowed_remote_ip("8.8.8.8".parse().unwrap(), true));
    }

    #[test]
    fn caller_scope_agent_enforces_rpc_and_workbench_bounds() {
        let principal = custos_contracts::GatewayPrincipal {
            key_id: "gk_1".into(),
            name: "ext-agent".into(),
            allowed_workbenches: vec!["coding".into()],
            allowed_models: vec!["claude-sonnet-4".into()],
            owner_pid: None,
            run_budget_tokens: Some(50_000),
        };
        let scope = CallerScope::Agent(principal);
        assert!(CallerScopePolicy::allows(
            scope.clone(),
            "v1.workspaces.list"
        ));
        assert!(!CallerScopePolicy::allows(
            scope.clone(),
            "v1.providers.save"
        ));
        assert!(!CallerScopePolicy::allows(
            scope.clone(),
            "v1.datasets.curate_from_runs"
        ));
        assert!(!CallerScopePolicy::allows(
            scope.clone(),
            "v1.hooks.permission.resolve"
        ));
        assert!(CallerScopePolicy::allows_workbench(&scope, Some("coding")));
        assert!(!CallerScopePolicy::allows_workbench(&scope, Some("quant")));
    }
}
