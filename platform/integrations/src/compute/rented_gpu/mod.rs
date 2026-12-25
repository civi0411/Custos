//! Rented GPU / Remote SSH Compute Target Adapter (F10 / P3).
//!
//! Controls dedicated remote GPU hosts and on-demand cloud GPU pods (RunPod,
//! Vast.ai, Lambda Cloud, or generic SSH instances).
//! Features preflight nvidia-smi GPU validation, remote process group supervision,
//! live progress log parsing, and cloud pod deallocation to prevent billing leakage.

use async_trait::async_trait;
use sha2::{Digest, Sha256};
use std::path::PathBuf;
#[cfg(any(test, feature = "test-support"))]
use std::sync::Arc;
#[cfg(any(test, feature = "test-support"))]
use tokio::sync::Mutex;

use custos_contracts::contracts::compute::{
    AttemptObservation, ExecutionTargetPort, PreflightReport, TargetCapabilities,
};
use custos_contracts::{
    ComputeBackendKind, DomainError, ExecState, ExecutionArtifact, ExecutionAttempt,
    ExternalJobRef, ProgressTriplet, ResourceState,
};

mod ops;

#[derive(Clone)]
pub struct RentedGpuTargetAdapter {
    host: String,
    port: u16,
    user: String,
    ssh_key_path: Option<PathBuf>,
    backend_kind: ComputeBackendKind,
    work_dir: PathBuf,
    pod_id: Option<String>,
    cloud_api_key: Option<String>,
    auth_failures: std::sync::Arc<std::sync::atomic::AtomicU32>,
    #[cfg(any(test, feature = "test-support"))]
    mock_mode: bool,
    #[cfg(any(test, feature = "test-support"))]
    mock_status: Arc<Mutex<String>>,
    #[cfg(any(test, feature = "test-support"))]
    mock_released: Arc<Mutex<bool>>,
    #[cfg(any(test, feature = "test-support"))]
    mock_progress: Arc<Mutex<ProgressTriplet>>,
    #[cfg(any(test, feature = "test-support"))]
    mock_preflight_blockers: Arc<Mutex<Vec<String>>>,
}

impl RentedGpuTargetAdapter {
    pub fn new(
        host: impl Into<String>,
        port: u16,
        user: impl Into<String>,
        backend_kind: ComputeBackendKind,
        work_dir: impl Into<PathBuf>,
    ) -> Self {
        Self {
            host: host.into(),
            port: if port == 0 { 22 } else { port },
            user: user.into(),
            ssh_key_path: None,
            backend_kind,
            work_dir: work_dir.into(),
            pod_id: None,
            cloud_api_key: None,
            auth_failures: std::sync::Arc::new(std::sync::atomic::AtomicU32::new(0)),
            #[cfg(any(test, feature = "test-support"))]
            mock_mode: false,
            #[cfg(any(test, feature = "test-support"))]
            mock_status: Arc::new(Mutex::new("running".to_string())),
            #[cfg(any(test, feature = "test-support"))]
            mock_released: Arc::new(Mutex::new(false)),
            #[cfg(any(test, feature = "test-support"))]
            mock_progress: Arc::new(Mutex::new(ProgressTriplet::default())),
            #[cfg(any(test, feature = "test-support"))]
            mock_preflight_blockers: Arc::new(Mutex::new(Vec::new())),
        }
    }

    pub fn with_ssh_key(mut self, key_path: impl Into<PathBuf>) -> Self {
        self.ssh_key_path = Some(key_path.into());
        self
    }

    pub fn with_pod_lease(mut self, pod_id: impl Into<String>, api_key: Option<String>) -> Self {
        self.pod_id = Some(pod_id.into());
        self.cloud_api_key = api_key;
        self
    }

    #[cfg(any(test, feature = "test-support"))]
    pub fn with_mock_mode(mut self) -> Self {
        self.mock_mode = true;
        self
    }

    pub fn is_available(&self) -> bool {
        which::which("ssh").is_ok()
    }

    #[cfg(any(test, feature = "test-support"))]
    pub async fn set_mock_status(&self, status: impl Into<String>) {
        let mut guard = self.mock_status.lock().await;
        *guard = status.into();
    }

    #[cfg(any(test, feature = "test-support"))]
    pub async fn set_mock_progress(&self, progress: ProgressTriplet) {
        let mut guard = self.mock_progress.lock().await;
        *guard = progress;
    }

    #[cfg(any(test, feature = "test-support"))]
    pub async fn set_mock_preflight_blockers(&self, blockers: Vec<String>) {
        let mut guard = self.mock_preflight_blockers.lock().await;
        *guard = blockers;
    }

    #[cfg(any(test, feature = "test-support"))]
    pub async fn is_released(&self) -> bool {
        *self.mock_released.lock().await
    }

    fn is_safe_host(&self) -> bool {
        !self.host.is_empty()
            && !self.host.starts_with('-')
            && self
                .host
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == ':')
    }

    fn is_safe_user(&self) -> bool {
        !self.user.is_empty()
            && !self.user.starts_with('-')
            && self
                .user
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    }

    fn build_ssh_command(&self, remote_cmd: &str) -> tokio::process::Command {
        let mut cmd = tokio::process::Command::new("ssh");
        cmd.arg("-p").arg(self.port.to_string());
        cmd.arg("-o").arg("BatchMode=yes");
        cmd.arg("-o").arg("ConnectTimeout=10");
        cmd.arg("-o").arg("ServerAliveInterval=15");
        cmd.arg("-o").arg("ServerAliveCountMax=3");
        // Pin host key automatically on first contact without disabling verification
        cmd.arg("-o").arg("StrictHostKeyChecking=accept-new");

        if let Some(ref key) = self.ssh_key_path {
            cmd.arg("-i").arg(key);
        }

        // Prevent flag injection via -- delimiter
        cmd.arg("--");
        cmd.arg(format!("{}@{}", self.user, self.host));
        cmd.arg(remote_cmd);
        cmd
    }
}

#[async_trait]
impl ExecutionTargetPort for RentedGpuTargetAdapter {
    async fn capabilities(&self) -> TargetCapabilities {
        TargetCapabilities {
            supports_interactive_control: true,
            supports_checkpoint_request: true,
            supports_direct_storage_upload: true,
            supports_live_telemetry_streaming: true,
            supports_graceful_stop: true,
        }
    }

    async fn preflight(&self, _recipe_id: &str) -> Result<PreflightReport, DomainError> {
        #[cfg(any(test, feature = "test-support"))]
        if self.mock_mode {
            let blockers = self.mock_preflight_blockers.lock().await.clone();
            if !blockers.is_empty() {
                return Ok(PreflightReport {
                    allowed: false,
                    blockers,
                    warnings: Vec::new(),
                });
            }
            return Ok(PreflightReport {
                allowed: true,
                blockers: Vec::new(),
                warnings: vec!["Mock NVIDIA A100-SXM4-80GB verified".to_string()],
            });
        }

        ops::run_gpu_preflight(self).await
    }

    async fn submit(
        &self,
        attempt: &ExecutionAttempt,
        _idempotency_key: &str,
    ) -> Result<ExternalJobRef, DomainError> {
        #[cfg(any(test, feature = "test-support"))]
        if self.mock_mode {
            return ExternalJobRef::new(&self.host, &attempt.id, "pid_41920");
        }

        if !self.is_safe_host() || !self.is_safe_user() {
            return Err(DomainError::Validation(
                "Invalid characters in remote SSH host or username".into(),
            ));
        }
        if !attempt
            .id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
        {
            return Err(DomainError::Validation(
                "Invalid characters in execution attempt id".into(),
            ));
        }

        if attempt.recipe_id == "default" || attempt.recipe_id.trim().is_empty() {
            return Err(DomainError::Validation(
                "Cannot submit real GPU job without a valid recipe_id".into(),
            ));
        }

        if self
            .auth_failures
            .load(std::sync::atomic::Ordering::Relaxed)
            >= 3
        {
            return Err(DomainError::Validation(format!(
                "SSH Auth Breaker tripped for {}:{} after 3 consecutive auth failures",
                self.host, self.port
            )));
        }

        let preflight = ops::run_gpu_preflight(self).await?;
        if !preflight.allowed {
            return Err(DomainError::Validation(format!(
                "Remote GPU preflight failed before 'custos-worker execute-recipe' on {}:{}: {}",
                self.host,
                self.port,
                preflight.blockers.join("; ")
            )));
        }

        let is_safe_id = |s: &str| {
            !s.is_empty()
                && s.len() <= 128
                && s.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
        };
        if !is_safe_id(&attempt.id) || !is_safe_id(&attempt.recipe_id) {
            return Err(DomainError::Validation(format!(
                "Unsafe remote execute-recipe identifier: attempt_id='{}', recipe_id='{}'",
                attempt.id, attempt.recipe_id
            )));
        }
        let remote_cmd = format!(
            "custos-worker execute-recipe --attempt-id {} --recipe-id {}",
            attempt.id, attempt.recipe_id
        );
        let out = self
            .build_ssh_command(&remote_cmd)
            .output()
            .await
            .map_err(|e| DomainError::Validation(format!("SSH submit failed: {e}")))?;
        if !out.status.success() {
            if out.status.code() == Some(255) {
                self.auth_failures
                    .fetch_add(1, std::sync::atomic::Ordering::Relaxed);
            }
            return Err(DomainError::Validation(format!(
                "Remote 'custos-worker execute-recipe' failed: {}",
                String::from_utf8_lossy(&out.stderr).trim()
            )));
        }
        self.auth_failures
            .store(0, std::sync::atomic::Ordering::Relaxed);
        let pid_raw = String::from_utf8_lossy(&out.stdout).trim().to_string();
        let version_id = if pid_raw.is_empty() {
            "remote_pid"
        } else {
            &pid_raw
        };
        ExternalJobRef::new(&self.host, &attempt.id, version_id)
    }

    async fn observe(
        &self,
        external_ref: &ExternalJobRef,
    ) -> Result<AttemptObservation, DomainError> {
        #[cfg(any(test, feature = "test-support"))]
        let (raw_status, exit_code, progress) = if self.mock_mode {
            let guard = self.mock_status.lock().await;
            let prog = self.mock_progress.lock().await;
            (guard.clone(), None, *prog)
        } else {
            let pid = &external_ref.version_id;
            let run_dir = format!("/tmp/custos/runs/{}", external_ref.job_id);

            let check_cmd = format!(
                "ls -1a {run_dir} >/dev/null 2>&1; \
                 if kill -0 {pid} 2>/dev/null; then echo RUNNING; \
                 elif [ -f {run_dir}/exit.json ]; then cat {run_dir}/exit.json; \
                 elif [ -f {run_dir}/exit_code ]; then cat {run_dir}/exit_code; \
                 else echo DEAD; fi; \
                 if [ -f {run_dir}/train.log ]; then tail -n 5 {run_dir}/train.log; fi"
            );

            let mut cmd = self.build_ssh_command(&check_cmd);
            let output = cmd.output().await.map_err(|e| {
                DomainError::Validation(format!("Failed to probe remote process: {e}"))
            })?;

            let stdout = String::from_utf8_lossy(&output.stdout);
            let first_line = stdout.lines().next().unwrap_or("DEAD").trim().to_string();

            let code = first_line.parse::<i32>().ok();
            (first_line, code, ProgressTriplet::default())
        };
        #[cfg(not(any(test, feature = "test-support")))]
        let (raw_status, exit_code, progress) = {
            let pid = &external_ref.version_id;
            let run_dir = format!("/tmp/custos/runs/{}", external_ref.job_id);

            let check_cmd = format!(
                "ls -1a {run_dir} >/dev/null 2>&1; \
                 if kill -0 {pid} 2>/dev/null; then echo RUNNING; \
                 elif [ -f {run_dir}/exit.json ]; then cat {run_dir}/exit.json; \
                 elif [ -f {run_dir}/exit_code ]; then cat {run_dir}/exit_code; \
                 else echo DEAD; fi; \
                 if [ -f {run_dir}/train.log ]; then tail -n 5 {run_dir}/train.log; fi"
            );

            let mut cmd = self.build_ssh_command(&check_cmd);
            let output = cmd.output().await.map_err(|e| {
                DomainError::Validation(format!("Failed to probe remote process: {e}"))
            })?;

            let stdout = String::from_utf8_lossy(&output.stdout);
            let first_line = stdout.lines().next().unwrap_or("DEAD").trim().to_string();

            let code = first_line.parse::<i32>().ok();
            (first_line, code, ProgressTriplet::default())
        };

        #[cfg(any(test, feature = "test-support"))]
        let released = if self.mock_mode {
            *self.mock_released.lock().await
        } else {
            false
        };
        #[cfg(not(any(test, feature = "test-support")))]
        let released = false;

        let resource_state = if released {
            ResourceState::ReleaseConfirmed
        } else {
            ResourceState::Held
        };

        let exec_state = if raw_status == "RUNNING" || raw_status == "running" {
            ExecState::Running
        } else if raw_status == "0" || raw_status == "completed" {
            ExecState::Completed
        } else if raw_status == "stopped" {
            ExecState::Stopped
        } else if raw_status == "DEAD" || raw_status == "failed" || exit_code.is_some() {
            ExecState::Failed
        } else {
            ExecState::Uncertain
        };

        Ok(AttemptObservation {
            exec_state,
            resource_state,
            progress,
            exit_code,
        })
    }

    async fn request_checkpoint(&self, external_ref: &ExternalJobRef) -> Result<(), DomainError> {
        #[cfg(any(test, feature = "test-support"))]
        if self.mock_mode {
            return Ok(());
        }

        let pid = &external_ref.version_id;
        let job_id = &external_ref.job_id;
        if !pid
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
            || !job_id
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
        {
            return Err(DomainError::Validation(
                "Invalid characters in external ref identifiers".into(),
            ));
        }

        let run_dir = format!("/tmp/custos/runs/{job_id}");
        let trigger_cmd =
            format!("touch {run_dir}/checkpoint.trigger; kill -USR1 {pid} 2>/dev/null || true");
        let mut cmd = self.build_ssh_command(&trigger_cmd);
        let out = cmd
            .output()
            .await
            .map_err(|e| DomainError::Validation(format!("SSH checkpoint trigger failed: {e}")))?;
        if !out.status.success() {
            return Err(DomainError::Validation(format!(
                "Remote checkpoint trigger exited with error: {}",
                String::from_utf8_lossy(&out.stderr)
            )));
        }
        Ok(())
    }

    async fn stop_job(&self, external_ref: &ExternalJobRef) -> Result<(), DomainError> {
        #[cfg(any(test, feature = "test-support"))]
        if self.mock_mode {
            let mut guard = self.mock_status.lock().await;
            *guard = "stopped".to_string();
            return Ok(());
        }

        let pid = &external_ref.version_id;
        if !pid
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
        {
            return Err(DomainError::Validation("Invalid characters in PID".into()));
        }

        let stop_cmd = format!("kill -TERM {pid} 2>/dev/null || kill -9 {pid} 2>/dev/null || true");
        let mut cmd = self.build_ssh_command(&stop_cmd);
        let out = cmd
            .output()
            .await
            .map_err(|e| DomainError::Validation(format!("SSH stop command failed: {e}")))?;
        if !out.status.success() {
            return Err(DomainError::Validation(format!(
                "Remote stop command exited with error: {}",
                String::from_utf8_lossy(&out.stderr)
            )));
        }
        Ok(())
    }

    async fn release_compute(&self, external_ref: &ExternalJobRef) -> Result<(), DomainError> {
        // Ensure remote process is stopped prior to deallocating compute
        let _ = self.stop_job(external_ref).await;

        #[cfg(any(test, feature = "test-support"))]
        if self.mock_mode {
            let mut guard = self.mock_released.lock().await;
            *guard = true;
            return Ok(());
        }

        let job_id = &external_ref.job_id;
        if !job_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
        {
            return Err(DomainError::Validation(
                "Invalid characters in job_id".into(),
            ));
        }

        // Clean remote staging with explicit safe path
        let run_dir = format!("/tmp/custos/runs/{job_id}");
        let cleanup_cmd = format!("rm -rf -- '{run_dir}'");
        let mut cmd = self.build_ssh_command(&cleanup_cmd);
        let _ = cmd.output().await;

        // If this is a cloud pod with an API key, invoke cloud provider to deallocate
        if let (Some(ref pod), Some(ref key)) = (&self.pod_id, &self.cloud_api_key) {
            ops::deallocate_cloud_pod(self.backend_kind, pod, key).await?;
        }

        Ok(())
    }

    async fn collect_artifacts(
        &self,
        external_ref: &ExternalJobRef,
    ) -> Result<Vec<ExecutionArtifact>, DomainError> {
        let dest = self
            .work_dir
            .join("gpu_artifacts")
            .join(&external_ref.job_id);
        tokio::fs::create_dir_all(&dest).await.map_err(|e| {
            DomainError::Validation(format!("Failed to create local destination: {e}"))
        })?;

        #[cfg(any(test, feature = "test-support"))]
        if self.mock_mode {
            let dummy = dest.join("train.log");
            let _ = tokio::fs::write(&dummy, b"Epoch 10: Loss 0.129\nTraining finished.\n").await;
        } else {
            ops::fetch_remote_train_log(self, &external_ref.job_id, &dest).await;
        }
        #[cfg(not(any(test, feature = "test-support")))]
        ops::fetch_remote_train_log(self, &external_ref.job_id, &dest).await;

        let mut artifacts = Vec::new();
        let mut entries = tokio::fs::read_dir(&dest)
            .await
            .map_err(|e| DomainError::Validation(format!("Failed to read artifact dir: {e}")))?;

        while let Ok(Some(entry)) = entries.next_entry().await {
            let path = entry.path();
            if path.is_file() {
                if let Ok(bytes) = tokio::fs::read(&path).await {
                    let hash = format!("{:x}", Sha256::digest(&bytes));
                    artifacts.push(ExecutionArtifact::new(
                        path.to_string_lossy().to_string(),
                        hash,
                        bytes.len() as u64,
                    ));
                }
            }
        }

        Ok(artifacts)
    }
}

#[cfg(test)]
mod tests;
