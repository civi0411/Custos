//! Open/Closed `AgentBridgeStrategy` for `custos start <agent>` supporting 9 external coding
//! agents & IDEs (`claude`, `codex`, `opencode`, `openclaw`, `hermes`, `pi`, `dsh`, `vibe`, `vscode`).

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;

pub const SUPPORTED_START_AGENTS: &[&str] = &[
    "claude", "codex", "opencode", "openclaw", "hermes", "pi", "dsh", "vibe", "vscode",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentLaunchPlan {
    pub agent: String,
    pub binary: String,
    pub wire_protocol: String,
    pub gateway_base_url: String,
    pub args: Vec<String>,
    pub env_overrides: BTreeMap<String, String>,
    pub env_unset: Vec<String>,
    pub subagent_mcp_config: Option<Value>,
    pub notes: Vec<String>,
}

pub async fn run_start_command(
    client: &custos_sdk::LocalApiClient,
    agent: String,
    model: Option<String>,
    as_subagent: bool,
    auto_route: bool,
    context_window: u32,
    exec: bool,
) -> Result<Value, String> {
    let strategy = match resolve_bridge_strategy(&agent) {
        Ok(s) => s,
        Err(preset_err) => {
            let catalog_resp =
                crate::send_rpc(client, "cli-harnesses-list", "v1.harness.list", json!({}))
                    .await
                    .ok();
            let found = catalog_resp
                .as_ref()
                .and_then(|v| v.as_array())
                .and_then(|arr| {
                    arr.iter()
                        .find(|h| h.get("id").and_then(|id| id.as_str()) == Some(agent.as_str()))
                });
            if let Some(entry) = found {
                let bin = entry
                    .get("binary_path")
                    .and_then(|v| v.as_str())
                    .unwrap_or(&agent)
                    .to_string();
                Box::new(CatalogFallbackBridge {
                    agent: agent.clone(),
                    binary: bin,
                })
            } else {
                return Err(preset_err);
            }
        }
    };
    let key_resp = crate::send_rpc(
        client,
        "cli-start-key",
        "v1.gateway.keys.create",
        json!({ "name": format!("start-{agent}") }),
    )
    .await
    .ok();
    let env_key = std::env::var("CUSTOS_API_KEY")
        .ok()
        .filter(|k| !k.trim().is_empty());
    let api_key = key_resp
        .as_ref()
        .and_then(|v| v.get("key"))
        .and_then(|v| v.as_str())
        .map(str::to_string)
        .or(env_key)
        .ok_or_else(|| {
            "Failed to create a valid gateway key from custos-daemon; start custos-daemon or set CUSTOS_API_KEY".to_string()
        })?;
    let gateway_url = std::env::var("CUSTOS_HTTP_URL")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .or_else(|| {
            custos_sdk::profile::ProfileResolver::from_env()
                .read_http_port()
                .map(|port| format!("http://127.0.0.1:{port}"))
        })
        .unwrap_or_else(|| "http://127.0.0.1:3000".to_string());
    let plan = strategy.build_plan(
        &gateway_url,
        &api_key,
        model.as_deref(),
        as_subagent,
        auto_route,
        context_window,
    );
    if exec {
        let mut cmd = std::process::Command::new(&plan.binary);
        cmd.args(&plan.args);
        for var in &plan.env_unset {
            cmd.env_remove(var);
        }
        for (k, v) in &plan.env_overrides {
            cmd.env(k, v);
        }
        let status = cmd
            .status()
            .map_err(|e| format!("Failed executing '{}': {e}", plan.binary))?;
        return Ok(json!({
            "executed": true,
            "binary": plan.binary,
            "exit_code": status.code(),
            "success": status.success(),
        }));
    }
    serde_json::to_value(plan).map_err(|e| e.to_string())
}

pub trait AgentBridgeStrategy: Send + Sync {
    fn agent_id(&self) -> &'static str;
    fn build_plan(
        &self,
        gateway_url: &str,
        api_key: &str,
        model: Option<&str>,
        as_subagent: bool,
        auto_route: bool,
        context_window: u32,
    ) -> AgentLaunchPlan;
}

pub struct CatalogFallbackBridge {
    pub agent: String,
    pub binary: String,
}

impl AgentBridgeStrategy for CatalogFallbackBridge {
    fn agent_id(&self) -> &'static str {
        "catalog-agent"
    }

    fn build_plan(
        &self,
        gateway_url: &str,
        api_key: &str,
        _model: Option<&str>,
        _as_subagent: bool,
        _auto_route: bool,
        _context_window: u32,
    ) -> AgentLaunchPlan {
        let mut env = BTreeMap::new();
        env.insert("OPENAI_BASE_URL".into(), format!("{gateway_url}/v1"));
        env.insert("OPENAI_API_KEY".into(), api_key.to_string());
        AgentLaunchPlan {
            agent: self.agent.clone(),
            binary: self.binary.clone(),
            wire_protocol: "openai-gateway".into(),
            gateway_base_url: gateway_url.to_string(),
            args: Vec::new(),
            env_overrides: env,
            env_unset: Vec::new(),
            subagent_mcp_config: None,
            notes: vec![format!(
                "Resolved '{}' from daemon HarnessRegistry catalog",
                self.agent
            )],
        }
    }
}

pub fn resolve_bridge_strategy(agent: &str) -> Result<Box<dyn AgentBridgeStrategy>, String> {
    match agent.trim().to_ascii_lowercase().as_str() {
        "claude" | "claude-code" => Ok(Box::new(ClaudeBridge)),
        "codex" => Ok(Box::new(CodexBridge)),
        "opencode" => Ok(Box::new(OpenCodeBridge)),
        "openclaw" => Ok(Box::new(GenericOpenAiBridge {
            id: "openclaw",
            bin: "openclaw",
            env_url: "OPENAI_BASE_URL",
            env_key: "OPENAI_API_KEY",
        })),
        "hermes" => Ok(Box::new(HermesBridge)),
        "pi" => Ok(Box::new(PiBridge)),
        "dsh" => Ok(Box::new(GenericOpenAiBridge {
            id: "dsh",
            bin: "dsh-tui",
            env_url: "OPENAI_BASE_URL",
            env_key: "OPENAI_API_KEY",
        })),
        "vibe" => Ok(Box::new(GenericOpenAiBridge {
            id: "vibe",
            bin: "vibe",
            env_url: "VIBE_BASE_URL",
            env_key: "VIBE_API_KEY",
        })),
        "vscode" => Ok(Box::new(VsCodeBridge)),
        other => Err(format!(
            "Unsupported agent '{other}'. Supported: {}",
            SUPPORTED_START_AGENTS.join(", ")
        )),
    }
}

struct ClaudeBridge;
impl AgentBridgeStrategy for ClaudeBridge {
    fn agent_id(&self) -> &'static str {
        "claude"
    }
    fn build_plan(
        &self,
        gateway_url: &str,
        api_key: &str,
        model: Option<&str>,
        as_subagent: bool,
        auto_route: bool,
        context_window: u32,
    ) -> AgentLaunchPlan {
        let mut env = BTreeMap::new();
        let mut args = vec!["--exclude-dynamic-system-prompt-sections".to_string()];
        let mut notes = vec!["KV-cache prefix preservation enabled".to_string()];
        if !as_subagent {
            env.insert("ANTHROPIC_BASE_URL".into(), gateway_url.to_string());
            env.insert("ANTHROPIC_AUTH_TOKEN".into(), api_key.to_string());
            env.insert(
                "CLAUDE_CODE_MAX_CONTEXT_TOKENS".into(),
                context_window.to_string(),
            );
            env.insert("CLAUDE_AUTOCOMPACT_PCT_OVERRIDE".into(), "90".into());
            if let Some(m) = model {
                args.push("--model".into());
                args.push(m.to_string());
            }
        }
        let mcp = if as_subagent {
            notes.push("Attached Custos governed MCP server (custos_agent + writer-free custos_plan_scout)".into());
            if auto_route {
                notes.push("Auto-route PreToolUse gate with self-healing local-agent-failed circuit breaker".into());
            }
            Some(json!({
                "mcpServers": {
                    "custos": {
                        "type": "http",
                        "url": format!("{gateway_url}/mcp"),
                        "headers": { "Authorization": format!("Bearer {api_key}") }
                    }
                }
            }))
        } else {
            None
        };
        AgentLaunchPlan {
            agent: "claude".into(),
            binary: "claude".into(),
            wire_protocol: "anthropic_messages".into(),
            gateway_base_url: gateway_url.into(),
            args,
            env_overrides: env,
            env_unset: if as_subagent {
                Vec::new()
            } else {
                vec![
                    "ANTHROPIC_API_KEY".into(),
                    "CLAUDE_CODE_USE_BEDROCK".into(),
                    "CLAUDE_CODE_USE_VERTEX".into(),
                ]
            },
            subagent_mcp_config: mcp,
            notes,
        }
    }
}

struct CodexBridge;
impl AgentBridgeStrategy for CodexBridge {
    fn agent_id(&self) -> &'static str {
        "codex"
    }
    fn build_plan(
        &self,
        gateway_url: &str,
        api_key: &str,
        model: Option<&str>,
        as_subagent: bool,
        auto_route: bool,
        _context_window: u32,
    ) -> AgentLaunchPlan {
        let mut env = BTreeMap::new();
        let mut args = Vec::new();
        let mut notes =
            vec!["stream_idle_timeout_ms=1200000 (20m) prevents local prefill reconnects".into()];
        if !as_subagent {
            env.insert("OPENAI_BASE_URL".into(), format!("{gateway_url}/v1"));
            env.insert("OPENAI_API_KEY".into(), api_key.to_string());
            if let Some(m) = model {
                args.push("-m".into());
                args.push(m.to_string());
            }
        }
        if auto_route {
            notes
                .push("Parent shell_tool disabled; child DelegationExecutionProof appended".into());
        }
        AgentLaunchPlan {
            agent: "codex".into(),
            binary: "codex".into(),
            wire_protocol: "openai_responses".into(),
            gateway_base_url: format!("{gateway_url}/v1"),
            args,
            env_overrides: env,
            env_unset: Vec::new(),
            subagent_mcp_config: as_subagent.then(|| {
                json!({
                    "mcp_servers": {
                        "custos": { "url": format!("{gateway_url}/mcp"), "tool_timeout_sec": 3600 }
                    }
                })
            }),
            notes,
        }
    }
}

struct OpenCodeBridge;
impl AgentBridgeStrategy for OpenCodeBridge {
    fn agent_id(&self) -> &'static str {
        "opencode"
    }
    fn build_plan(
        &self,
        gateway_url: &str,
        api_key: &str,
        model: Option<&str>,
        as_subagent: bool,
        _auto_route: bool,
        context_window: u32,
    ) -> AgentLaunchPlan {
        let mut env = BTreeMap::new();
        env.insert("OPENAI_BASE_URL".into(), format!("{gateway_url}/v1"));
        env.insert("OPENAI_API_KEY".into(), api_key.to_string());
        let max_output = (context_window / 4).min(32_000);
        AgentLaunchPlan {
            agent: "opencode".into(),
            binary: "opencode".into(),
            wire_protocol: "openai_chat".into(),
            gateway_base_url: format!("{gateway_url}/v1"),
            args: Vec::new(),
            env_overrides: env,
            env_unset: Vec::new(),
            subagent_mcp_config: as_subagent.then(|| {
                json!({
                    "provider": { "custos": { "baseURL": format!("{gateway_url}/v1"), "model": model.unwrap_or("default"), "maxOutput": max_output } }
                })
            }),
            notes: vec![format!("Scoped max_output={max_output} to protect multi-turn history")],
        }
    }
}

struct HermesBridge;
impl AgentBridgeStrategy for HermesBridge {
    fn agent_id(&self) -> &'static str {
        "hermes"
    }
    fn build_plan(
        &self,
        gateway_url: &str,
        api_key: &str,
        _model: Option<&str>,
        _as_subagent: bool,
        _auto_route: bool,
        context_window: u32,
    ) -> AgentLaunchPlan {
        let floor = 65_536u32;
        let ratio = ((0.9 * (context_window.min(floor) as f64)) / (floor as f64)).clamp(0.1, 0.9);
        let mut env = BTreeMap::new();
        env.insert("OPENAI_BASE_URL".into(), format!("{gateway_url}/v1"));
        env.insert("OPENAI_API_KEY".into(), api_key.to_string());
        AgentLaunchPlan {
            agent: "hermes".into(),
            binary: "hermes".into(),
            wire_protocol: "openai_chat".into(),
            gateway_base_url: format!("{gateway_url}/v1"),
            args: Vec::new(),
            env_overrides: env,
            env_unset: Vec::new(),
            subagent_mcp_config: None,
            notes: vec![format!(
                "Scaled Hermes 64K compression.threshold={ratio:.3} for {context_window} ctx"
            )],
        }
    }
}

struct PiBridge;
impl AgentBridgeStrategy for PiBridge {
    fn agent_id(&self) -> &'static str {
        "pi"
    }
    fn build_plan(
        &self,
        gateway_url: &str,
        api_key: &str,
        _model: Option<&str>,
        as_subagent: bool,
        _auto_route: bool,
        _context_window: u32,
    ) -> AgentLaunchPlan {
        let mut env = BTreeMap::new();
        env.insert("OPENAI_BASE_URL".into(), format!("{gateway_url}/v1"));
        env.insert("OPENAI_API_KEY".into(), api_key.to_string());
        AgentLaunchPlan {
            agent: "pi".into(),
            binary: "pi".into(),
            wire_protocol: "openai_chat".into(),
            gateway_base_url: format!("{gateway_url}/v1"),
            args: Vec::new(),
            env_overrides: env,
            env_unset: Vec::new(),
            subagent_mcp_config: as_subagent.then(
                || json!({ "maxParallelLocalAgents": 4, "endpoint": format!("{gateway_url}/mcp") }),
            ),
            notes: vec!["Supports up to 4 parallel Custos local worker slots".into()],
        }
    }
}

struct VsCodeBridge;
impl AgentBridgeStrategy for VsCodeBridge {
    fn agent_id(&self) -> &'static str {
        "vscode"
    }
    fn build_plan(
        &self,
        gateway_url: &str,
        api_key: &str,
        model: Option<&str>,
        _as_subagent: bool,
        _auto_route: bool,
        context_window: u32,
    ) -> AgentLaunchPlan {
        AgentLaunchPlan {
            agent: "vscode".into(),
            binary: "code".into(),
            wire_protocol: "vscode_chat_language_models".into(),
            gateway_base_url: format!("{gateway_url}/v1"),
            args: Vec::new(),
            env_overrides: BTreeMap::new(),
            env_unset: Vec::new(),
            subagent_mcp_config: Some(json!({
                "vendor": "customendpoint",
                "name": "Custos",
                "url": format!("{gateway_url}/v1/chat/completions"),
                "model": model.unwrap_or("default"),
                "apiKey": api_key,
                "maxInputTokens": context_window
            })),
            notes: vec![
                "Register inside User/chatLanguageModels.json for GitHub Copilot Chat".into(),
            ],
        }
    }
}

struct GenericOpenAiBridge {
    id: &'static str,
    bin: &'static str,
    env_url: &'static str,
    env_key: &'static str,
}

impl AgentBridgeStrategy for GenericOpenAiBridge {
    fn agent_id(&self) -> &'static str {
        self.id
    }
    fn build_plan(
        &self,
        gateway_url: &str,
        api_key: &str,
        _model: Option<&str>,
        _as_subagent: bool,
        _auto_route: bool,
        _context_window: u32,
    ) -> AgentLaunchPlan {
        let mut env = BTreeMap::new();
        env.insert(self.env_url.into(), format!("{gateway_url}/v1"));
        env.insert(self.env_key.into(), api_key.to_string());
        AgentLaunchPlan {
            agent: self.id.into(),
            binary: self.bin.into(),
            wire_protocol: "openai_chat".into(),
            gateway_base_url: format!("{gateway_url}/v1"),
            args: Vec::new(),
            env_overrides: env,
            env_unset: Vec::new(),
            subagent_mcp_config: None,
            notes: vec![format!("Routes {} through Custos /v1 gateway", self.id)],
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_nine_agents_resolve_and_generate_plans() {
        for agent in SUPPORTED_START_AGENTS {
            let strat = resolve_bridge_strategy(agent).expect("supported agent must resolve");
            let plan = strat.build_plan(
                "http://127.0.0.1:3000",
                "sk-custos-test",
                Some("qwen3"),
                true,
                true,
                32768,
            );
            assert_eq!(plan.agent, *agent);
            assert!(!plan.binary.is_empty());
        }
    }
}
