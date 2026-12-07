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
use custos_contracts::{ActionIntent, ContextPack, DomainError, WorkerRun};

use super::catalog::find_spec;
#[cfg(any(test, feature = "test-support"))]
use super::mock::MockHarnessState;
use super::spec::{HarnessSpec, HeadlessArgs, StreamProtocol};
pub use super::stream::{ActiveStdinGuard, ActiveStdinRegistry};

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
    pub(crate) protocol: StreamProtocol,
    pub(crate) cost_visibility: CostVisibility,
    pub(crate) interactive_stdin: bool,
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
            protocol: spec.protocol,
            cost_visibility: spec.cost,
            interactive_stdin: spec.uses_interactive_stdin(),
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
            protocol: StreamProtocol::PlainText,
            cost_visibility: CostVisibility::Estimated,
            interactive_stdin: false,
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

        let mut cmd = tokio::process::Command::new(&resolved_bin);
        cmd.current_dir(cwd);
        cmd.env("PATH", crate::host::with_cli_runtime_on_path(&resolved_bin));
        cmd.env("NO_COLOR", "1");
        self.headless
            .apply_resumable(&mut cmd, instruction, resume_session_id);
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
            supports_steer: self.uses_interactive_stdin(),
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
        if let Some(tx) = live_tx {
            let frame = super::stream::acp::format_acp_steer_frame(run_id, guidance);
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
                let frame = super::stream::acp::format_acp_steer_frame(&run_id, &note);
                let _ = stdin_tx.try_send(frame.into_bytes());
            }
            (Some(stdin_rx), Some(guard))
        } else {
            (None, None)
        };

        let wrapped_observer = Arc::new(super::observer::CancellableObserver::new(
            observer,
            cancel_flag,
        ));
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

pub type GenericCliHarnessAdapter = CliHarness;
pub type CodexHarnessAdapter = CliHarness;
pub type GooseHarnessAdapter = CliHarness;

macro_rules! impl_cli_harness_wrapper {
    ($wrapper:ident, $ctor:ident, $doc:literal) => {
        #[doc = $doc]
        #[derive(Clone)]
        pub struct $wrapper(pub CliHarness);

        impl $wrapper {
            pub fn new(workspace_root: impl Into<PathBuf>) -> Self {
                Self(CliHarness::$ctor(workspace_root))
            }
        }

        impl std::ops::Deref for $wrapper {
            type Target = CliHarness;
            fn deref(&self) -> &Self::Target {
                &self.0
            }
        }

        impl std::ops::DerefMut for $wrapper {
            fn deref_mut(&mut self) -> &mut Self::Target {
                &mut self.0
            }
        }

        #[async_trait]
        impl AgentRuntimePort for $wrapper {
            fn harness_id(&self) -> &str {
                self.0.harness_id()
            }
            fn profile(&self) -> HarnessProfile {
                self.0.profile()
            }
            async fn execute_turn(
                &self,
                worker_run: &WorkerRun,
                context_pack: &ContextPack,
            ) -> Result<Vec<ActionIntent>, DomainError> {
                self.0.execute_turn(worker_run, context_pack).await
            }
            async fn cancel_run(&self, run_id: &str) -> Result<(), DomainError> {
                self.0.cancel_run(run_id).await
            }
            async fn steer_run(&self, run_id: &str, guidance: &str) -> Result<(), DomainError> {
                self.0.steer_run(run_id, guidance).await
            }
            async fn send_protocol_response(
                &self,
                run_id: &str,
                json_rpc_line: &str,
            ) -> Result<bool, DomainError> {
                self.0.send_protocol_response(run_id, json_rpc_line).await
            }
            async fn run_native_observed(
                &self,
                instruction: &str,
                cwd: &Path,
                observer: std::sync::Arc<dyn custos_contracts::contracts::harness::RunObserver>,
            ) -> Result<HarnessExecutionResult, DomainError> {
                self.0.run_native_observed(instruction, cwd, observer).await
            }
            async fn run_native_resumable(
                &self,
                instruction: &str,
                cwd: &Path,
                resume_session_id: Option<&str>,
                observer: std::sync::Arc<dyn custos_contracts::contracts::harness::RunObserver>,
            ) -> Result<HarnessExecutionResult, DomainError> {
                self.0
                    .run_native_resumable(instruction, cwd, resume_session_id, observer)
                    .await
            }
            async fn run_native(
                &self,
                instruction: &str,
                cwd: &Path,
            ) -> Result<HarnessExecutionResult, DomainError> {
                self.0.run_native(instruction, cwd).await
            }
        }
    };
}

impl_cli_harness_wrapper!(
    ClaudeCodeHarnessAdapter,
    claude_code,
    "Transparent compatibility adapter preserving `ClaudeCodeHarnessAdapter::new(workspace_root)`."
);
impl_cli_harness_wrapper!(
    OpenCodeHarnessAdapter,
    opencode,
    "Transparent compatibility adapter preserving `OpenCodeHarnessAdapter::new(workspace_root)`."
);

#[cfg(test)]
#[path = "adapter_tests.rs"]
mod tests;
