//! Unified CLI & Governed Harness Adapter (Gate 4 Hardened)
//!
//! Provides a standardized execution and capability wrapper for external coding agent CLIs
//! (Claude Code, OpenAI Codex, OpenCode, Block Goose, Antigravity, Aider, Cursor, etc.)
//! adhering to Port 7 contracts and declarative [`HarnessSpec`] profiles.

use async_trait::async_trait;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::{mpsc, Mutex};

use custos_contracts::contracts::harness::{
    AgentRuntimePort, CostVisibility, HarnessExecutionResult, HarnessProfile, ToolMediationLevel,
    WorktreeOwnership,
};
use custos_contracts::{ActionIntent, ContextPack, DomainError, SandboxWrapPolicy, WorkerRun};

use super::catalog::find_spec;
#[cfg(any(test, feature = "test-support"))]
use super::mock::MockHarnessState;
use super::spec::{
    ArgsTemplate, CliTransportMode, GatewayWireStyle, HarnessSpec, HeadlessArgs, StreamProtocol,
};
use super::stream::codec_for;
pub use super::stream::{ActiveStdinGuard, ActiveStdinRegistry};
use super::transport::WarmAcpPool;

/// Gateway routing mode for CLI harnesses:
/// - `DirectByoe` preserves 100% provider KV-cache and subscription login.
/// - `CustosProxy` routes through Custos local gateway with token budget enforcement.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub enum GatewayMode {
    #[default]
    DirectByoe,
    CustosProxy {
        base_url: String,
        api_key: String,
        run_id: Option<String>,
    },
}

/// Standardized CLI Agent Adapter alias conforming to SADE Ring 2 specifications.
pub type CliAgentAdapter = CliHarness;

#[derive(Clone)]
pub struct CliHarness {
    pub(crate) id: String,
    pub(crate) binary_path: PathBuf,
    pub(crate) workspace_root: PathBuf,
    pub(crate) default_timeout: Duration,
    pub(crate) mediation_level: ToolMediationLevel,
    pub(crate) headless: HeadlessArgs,
    pub(crate) args_template: Option<ArgsTemplate>,
    pub(crate) protocol: StreamProtocol,
    pub(crate) transport_mode: CliTransportMode,
    pub(crate) state_dirs: Vec<String>,
    pub(crate) gateway_wire: Option<GatewayWireStyle>,
    pub(crate) gateway_mode: GatewayMode,
    pub(crate) cost_visibility: CostVisibility,
    pub(crate) interactive_stdin: bool,
    pub(crate) sandbox_policy: SandboxWrapPolicy,
    pub(crate) warm_pool: WarmAcpPool,
    #[cfg(any(test, feature = "test-support"))]
    pub(crate) mock_state: MockHarnessState,
    pub(crate) active_runs: Arc<Mutex<HashMap<String, Arc<std::sync::atomic::AtomicBool>>>>,
    pub(crate) active_stdin: ActiveStdinRegistry,
    pub steer_messages: Arc<Mutex<HashMap<String, Vec<String>>>>,
}

impl CliHarness {
    /// Construct a harness runtime adapter from a declarative specification.
    pub fn from_spec(spec: &HarnessSpec, workspace_root: impl Into<PathBuf>) -> Self {
        Self {
            id: spec.id.to_string(),
            binary_path: PathBuf::from(spec.bins.trim()),
            workspace_root: workspace_root.into(),
            default_timeout: Duration::from_secs(1800),
            mediation_level: spec.mediation,
            headless: spec.headless,
            args_template: spec.args_template.clone(),
            protocol: spec.protocol,
            transport_mode: spec.transport_mode,
            state_dirs: spec.state_dirs.clone(),
            gateway_wire: spec.gateway_wire,
            gateway_mode: GatewayMode::DirectByoe,
            cost_visibility: spec.cost,
            interactive_stdin: spec.uses_interactive_stdin(),
            sandbox_policy: if std::env::var("CUSTOS_CLI_SANDBOX").ok().as_deref() == Some("0") {
                tracing::warn!(harness_id = %spec.id, "CUSTOS_CLI_SANDBOX=0 disables OS sandbox");
                SandboxWrapPolicy::ExplicitUnsafeOptIn
            } else {
                SandboxWrapPolicy::FailClosed
            },
            warm_pool: WarmAcpPool::new(),
            #[cfg(any(test, feature = "test-support"))]
            mock_state: MockHarnessState::new(),
            active_runs: Arc::new(Mutex::new(HashMap::new())),
            active_stdin: ActiveStdinRegistry::new(),
            steer_messages: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    /// Custom constructor for ad-hoc CLI harnesses or tests.
    pub fn new(
        id: impl Into<String>,
        binary_name: impl Into<PathBuf>,
        workspace_root: impl Into<PathBuf>,
        mediation_level: ToolMediationLevel,
    ) -> Self {
        let id_str = id.into();
        if let Some(spec) = find_spec(&id_str) {
            let mut harness = Self::from_spec(spec, workspace_root);
            harness.binary_path = binary_name.into();
            harness.mediation_level = mediation_level;
            return harness;
        }

        Self {
            id: id_str,
            binary_path: binary_name.into(),
            workspace_root: workspace_root.into(),
            default_timeout: Duration::from_secs(1800),
            mediation_level,
            headless: HeadlessArgs::Positional,
            args_template: None,
            protocol: StreamProtocol::PlainText,
            transport_mode: CliTransportMode::OneShotArgv,
            state_dirs: Vec::new(),
            gateway_wire: None,
            gateway_mode: GatewayMode::DirectByoe,
            cost_visibility: CostVisibility::Estimated,
            interactive_stdin: false,
            sandbox_policy: SandboxWrapPolicy::FailClosed,
            warm_pool: WarmAcpPool::new(),
            #[cfg(any(test, feature = "test-support"))]
            mock_state: MockHarnessState::new(),
            active_runs: Arc::new(Mutex::new(HashMap::new())),
            active_stdin: ActiveStdinRegistry::new(),
            steer_messages: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub fn claude_code(workspace_root: impl Into<PathBuf>) -> Self {
        match find_spec("claude-code") {
            Some(spec) => Self::from_spec(spec, workspace_root),
            None => Self::new(
                "claude-code",
                "claude",
                workspace_root,
                ToolMediationLevel::ProviderGoverned,
            ),
        }
    }

    pub fn codex(workspace_root: impl Into<PathBuf>) -> Self {
        match find_spec("codex") {
            Some(spec) => Self::from_spec(spec, workspace_root),
            None => Self::new(
                "codex",
                "codex",
                workspace_root,
                ToolMediationLevel::ProviderGoverned,
            ),
        }
    }

    pub fn goose(workspace_root: impl Into<PathBuf>) -> Self {
        match find_spec("goose") {
            Some(spec) => Self::from_spec(spec, workspace_root),
            None => Self::new(
                "goose",
                "goose",
                workspace_root,
                ToolMediationLevel::ProviderGoverned,
            ),
        }
    }

    pub fn opencode(workspace_root: impl Into<PathBuf>) -> Self {
        match find_spec("opencode") {
            Some(spec) => Self::from_spec(spec, workspace_root),
            None => Self::new(
                "opencode",
                "opencode",
                workspace_root,
                ToolMediationLevel::ProviderGoverned,
            ),
        }
    }

    pub fn with_binary(mut self, binary: impl Into<PathBuf>) -> Self {
        self.binary_path = binary.into();
        self
    }

    #[cfg(any(test, feature = "test-support"))]
    pub fn with_mock_mode(mut self) -> Self {
        self.mock_state.enabled = true;
        self
    }

    pub fn with_timeout(mut self, timeout: Duration) -> Self {
        self.default_timeout = timeout;
        self
    }

    pub fn with_mediation_level(mut self, level: ToolMediationLevel) -> Self {
        self.mediation_level = level;
        self
    }

    pub fn with_protocol(mut self, protocol: StreamProtocol) -> Self {
        self.protocol = protocol;
        if protocol.uses_interactive_stdin() {
            self.interactive_stdin = true;
        }
        self
    }

    pub fn with_headless(mut self, headless: HeadlessArgs) -> Self {
        self.headless = headless;
        self
    }

    pub fn with_interactive_stdin(mut self) -> Self {
        self.interactive_stdin = true;
        self
    }

    pub fn with_gateway_mode(mut self, mode: GatewayMode) -> Self {
        self.gateway_mode = mode;
        self
    }

    pub fn with_transport_mode(mut self, mode: CliTransportMode) -> Self {
        self.transport_mode = mode;
        self
    }

    pub fn uses_interactive_stdin(&self) -> bool {
        self.interactive_stdin || self.protocol.uses_interactive_stdin()
    }

    pub fn workspace_root(&self) -> &Path {
        &self.workspace_root
    }

    #[cfg(any(test, feature = "test-support"))]
    pub async fn push_mock_response(&self, response: impl Into<String>) {
        self.mock_state.push_response(response).await;
    }

    pub fn normalize_output_to_intents(
        &self,
        task_id: &str,
        raw_output: &str,
    ) -> Vec<ActionIntent> {
        super::stream::extract_observed_intents(raw_output, &self.id, task_id)
    }

    pub fn build_command(
        &self,
        instruction: &str,
        cwd: &Path,
    ) -> Result<tokio::process::Command, DomainError> {
        self.build_command_resumable(instruction, cwd, None)
    }

    pub fn build_command_resumable(
        &self,
        instruction: &str,
        cwd: &Path,
        resume_session_id: Option<&str>,
    ) -> Result<tokio::process::Command, DomainError> {
        let resolved_bin = self.resolve_binary().ok_or_else(|| {
            DomainError::Validation(format!(
                "CLI binary '{}' for agent '{}' is not installed or not found on PATH",
                self.binary_path.display(),
                self.id
            ))
        })?;

        let args = if let Some(ref tpl) = self.args_template {
            tpl.render(instruction, resume_session_id)
        } else {
            self.headless
                .build_args_resumable(instruction, resume_session_id)
        };
        let bin_str = resolved_bin.to_string_lossy().to_string();
        let mut cmd = match self.sandbox_policy {
            SandboxWrapPolicy::FailClosed => crate::sandbox::wrap_host_sandbox_command_with_spec(
                &crate::sandbox::HostSandboxSpec {
                    workspace_root: cwd.to_path_buf(),
                    writable_state_dirs: self.state_dirs.clone(),
                    allow_network: true,
                    deny_keychain: false,
                    denied_read_paths: crate::sandbox::default_developer_denied_read_paths(cwd),
                },
                &bin_str,
                &args,
            )?,
            SandboxWrapPolicy::ExplicitUnsafeOptIn => {
                let mut c = tokio::process::Command::new(&resolved_bin);
                c.args(&args);
                c
            }
        };
        crate::sandbox::apply_cli_sandbox_env(&mut cmd);
        cmd.current_dir(cwd);
        cmd.env("PATH", crate::host::with_cli_runtime_on_path(&resolved_bin));
        cmd.env("NO_COLOR", "1");
        if let GatewayMode::CustosProxy {
            ref base_url,
            ref api_key,
            ref run_id,
        } = self.gateway_mode
        {
            match self.gateway_wire {
                Some(GatewayWireStyle::Anthropic) => {
                    cmd.env("ANTHROPIC_BASE_URL", base_url);
                    cmd.env("ANTHROPIC_AUTH_TOKEN", api_key);
                }
                Some(GatewayWireStyle::Gemini) => {
                    cmd.env("GOOGLE_GEMINI_BASE_URL", base_url);
                    cmd.env("GEMINI_API_KEY", api_key);
                }
                _ => {
                    cmd.env("OPENAI_BASE_URL", format!("{base_url}/v1"));
                    cmd.env("OPENAI_API_KEY", api_key);
                }
            }
            if let Some(rid) = run_id {
                cmd.env("CUSTOS_RUN_ID", rid);
            }
        }
        Ok(cmd)
    }

    pub fn resolve_binary(&self) -> Option<PathBuf> {
        super::binary::resolve_binary_path(self.binary_path.to_str().unwrap_or(""))
    }
}

#[async_trait]
impl AgentRuntimePort for CliHarness {
    fn harness_id(&self) -> &str {
        &self.id
    }

    fn profile(&self) -> HarnessProfile {
        HarnessProfile {
            harness_id: self.id.clone(),
            tool_mediation: self.mediation_level,
            worktree_ownership: WorktreeOwnership::SharedLive,
            supports_cancel: true,
            supports_steer: self.uses_interactive_stdin()
                && codec_for(self.protocol).supports_live_steer(),
            cost_visibility: self.cost_visibility,
        }
    }

    async fn execute_turn(
        &self,
        worker_run: &WorkerRun,
        context_pack: &ContextPack,
    ) -> Result<Vec<ActionIntent>, DomainError> {
        let profile = self.profile();
        let effective_run_id = worker_run
            .run_id
            .clone()
            .unwrap_or_else(|| worker_run.id.clone());

        let mut prompt = String::new();
        prompt.push_str(&format!("Goal for task {}: \n", worker_run.task_id));

        // Inject any pending steer guidance
        {
            let mut steer_map = self.steer_messages.lock().await;
            if let Some(steer_notes) = steer_map.remove(&effective_run_id) {
                prompt.push_str("\n--- Steering Guidance ---\n");
                for note in steer_notes {
                    prompt.push_str(&format!("- {}\n", note));
                }
                prompt.push('\n');
            }
        }

        for item in &context_pack.items {
            prompt.push_str(&item.content);
            prompt.push('\n');
        }

        struct TurnObserver {
            run_id: String,
        }
        impl custos_contracts::contracts::harness::RunObserver for TurnObserver {
            fn emit(&self, _kind: &str, _payload: serde_json::Value) {}
            fn is_cancelled(&self) -> bool {
                false
            }
            fn run_id(&self) -> Option<&str> {
                Some(&self.run_id)
            }
        }

        let observer = Arc::new(TurnObserver {
            run_id: effective_run_id.clone(),
        });

        let res = self
            .run_native_observed(&prompt, &self.workspace_root, observer)
            .await?;

        let mut effects = res.observed_effects;
        for intent in &mut effects {
            intent.task_id = Some(worker_run.task_id.clone());
            profile.validate_intent_assurance(intent)?;
        }
        Ok(effects)
    }

    async fn cancel_run(&self, run_id: &str) -> Result<(), DomainError> {
        let active = self.active_runs.lock().await;
        if let Some(flag) = active.get(run_id) {
            flag.store(true, std::sync::atomic::Ordering::Relaxed);
        }
        Ok(())
    }

    async fn steer_run(&self, run_id: &str, guidance: &str) -> Result<(), DomainError> {
        let live_tx = {
            let mut steer = self.steer_messages.lock().await;
            steer
                .entry(run_id.to_string())
                .or_default()
                .push(guidance.to_string());
            self.active_stdin.sender(run_id).await
        };
        if let (Some(tx), Some(frame)) = (
            live_tx,
            codec_for(self.protocol).format_steer(run_id, guidance),
        ) {
            let _ = tx.send(frame.into_bytes()).await;
        }
        Ok(())
    }

    async fn send_protocol_response(
        &self,
        run_id: &str,
        json_rpc_line: &str,
    ) -> Result<bool, DomainError> {
        Ok(self
            .active_stdin
            .send_json_rpc_line(run_id, json_rpc_line.trim())
            .await)
    }

    async fn run_native_observed(
        &self,
        instruction: &str,
        cwd: &Path,
        observer: std::sync::Arc<dyn custos_contracts::contracts::harness::RunObserver>,
    ) -> Result<HarnessExecutionResult, DomainError> {
        self.run_native_resumable(instruction, cwd, None, observer)
            .await
    }

    async fn run_native_resumable(
        &self,
        instruction: &str,
        cwd: &Path,
        resume_session_id: Option<&str>,
        observer: std::sync::Arc<dyn custos_contracts::contracts::harness::RunObserver>,
    ) -> Result<HarnessExecutionResult, DomainError> {
        #[cfg(any(test, feature = "test-support"))]
        if self.mock_state.enabled {
            let default_output = if self.id == "claude-code" {
                "[tool_call:bash] cargo check\nWriting file: src/lib.rs\nDone".to_string()
            } else {
                format!("{}: processed task '{instruction}'", self.id)
            };
            let output = self.mock_state.next_response(&default_output).await;
            let external_session_id = output
                .lines()
                .filter_map(|l| serde_json::from_str::<serde_json::Value>(l).ok())
                .filter_map(|v| super::stream::extract_session_id(&v, self.protocol))
                .next_back()
                .or_else(|| {
                    super::spec::sanitize_resume_session_id(resume_session_id).map(str::to_string)
                });
            let observed_effects = self.normalize_output_to_intents("mock_task", &output);
            return Ok(HarnessExecutionResult {
                success: true,
                exit_code: Some(0),
                stdout: output,
                stderr: String::new(),
                observed_effects,
                mediation_level: self.mediation_level,
                external_session_id,
            });
        }

        let cmd = self.build_command_resumable(instruction, cwd, resume_session_id)?;
        let run_id = observer
            .run_id()
            .filter(|id| !id.trim().is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| custos_contracts::new_id("cli_run"));
        let cancel_flag = Arc::new(std::sync::atomic::AtomicBool::new(false));
        {
            let mut active = self.active_runs.lock().await;
            active.insert(run_id.clone(), cancel_flag.clone());
        }
        let wrapped_observer = Arc::new(super::observer::CancellableObserver::new(
            observer,
            cancel_flag,
        ));

        if self.transport_mode == CliTransportMode::WarmStdioAcp {
            let mut res = self
                .warm_pool
                .run_turn(
                    &self.id,
                    cwd,
                    cmd,
                    &run_id,
                    instruction,
                    resume_session_id,
                    wrapped_observer,
                    &self.active_stdin,
                    self.default_timeout,
                )
                .await?;
            res.mediation_level = self.mediation_level;
            let mut active = self.active_runs.lock().await;
            active.remove(&run_id);
            return Ok(res);
        }

        let (stdin_rx, stdin_guard) = if self.uses_interactive_stdin() {
            let mut steer = self.steer_messages.lock().await;
            let pre_queued = steer.remove(&run_id).unwrap_or_default();
            let cap = 32usize.max(pre_queued.len().saturating_add(16));
            let (stdin_tx, stdin_rx) = mpsc::channel(cap);
            let guard = self
                .active_stdin
                .register(run_id.clone(), stdin_tx.clone())
                .await;
            drop(steer);
            for note in pre_queued {
                if let Some(frame) = codec_for(self.protocol).format_steer(&run_id, &note) {
                    let _ = stdin_tx.try_send(frame.into_bytes());
                }
            }
            (Some(stdin_rx), Some(guard))
        } else {
            (None, None)
        };

        let res = super::stream::run_observed_process_with_stdin(
            cmd,
            wrapped_observer,
            self.protocol,
            self.default_timeout,
            stdin_rx,
        )
        .await;

        if let Some(guard) = stdin_guard {
            guard.release().await;
        }
        {
            let mut active = self.active_runs.lock().await;
            active.remove(&run_id);
        }
        let mut res = res?;
        res.mediation_level = self.mediation_level;
        Ok(res)
    }

    async fn run_native(
        &self,
        instruction: &str,
        cwd: &Path,
    ) -> Result<HarnessExecutionResult, DomainError> {
        self.run_native_observed(
            instruction,
            cwd,
            std::sync::Arc::new(super::observer::NoopObserver),
        )
        .await
    }
}

#[cfg(test)]
#[path = "adapter_tests.rs"]
mod tests;
