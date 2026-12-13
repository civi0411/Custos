//! Zero-I/O Principal, Registration & Sandbox Policy Value Objects for Dual-Plane Agents.

use serde::{Deserialize, Serialize};

/// Authenticated principal extracted from a scoped `sk-custos-...` gateway key.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GatewayPrincipal {
    pub key_id: String,
    pub name: String,
    #[serde(default)]
    pub allowed_workbenches: Vec<String>,
    #[serde(default)]
    pub allowed_models: Vec<String>,
    pub owner_pid: Option<i64>,
    #[serde(default)]
    pub run_budget_tokens: Option<u64>,
}

impl GatewayPrincipal {
    pub fn allows_model(&self, model: &str) -> bool {
        self.allowed_models.is_empty() || self.allowed_models.iter().any(|m| m == "*" || m == model)
    }

    pub fn allows_workbench(&self, workbench_id: &str) -> bool {
        self.allowed_workbenches.is_empty()
            || self
                .allowed_workbenches
                .iter()
                .any(|w| w == "*" || w == workbench_id)
    }
}

/// Policy governing OS sandbox command wrapping for Tier 1 and Tier 2 agents.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum SandboxWrapPolicy {
    #[default]
    FailClosed,
    ExplicitUnsafeOptIn,
}

/// Registration payload submitted by Tier 1 inbound ACP/A2A agents.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AgentRegistrationSpec {
    pub harness_id: String,
    pub display_name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub version: String,
    #[serde(default)]
    pub capabilities: Vec<String>,
    #[serde(default)]
    pub supports_steer: bool,
    #[serde(default)]
    pub supports_cancel: bool,
    #[serde(default)]
    pub supports_artifacts: bool,
    #[serde(default)]
    pub supports_claims: bool,
}
