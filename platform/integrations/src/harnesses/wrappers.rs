use super::adapter::CliHarness;
use async_trait::async_trait;
use custos_contracts::contracts::harness::{
    AgentRuntimePort, HarnessExecutionResult, HarnessProfile,
};
use custos_contracts::{ActionIntent, ContextPack, DomainError, WorkerRun};
use std::path::{Path, PathBuf};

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
