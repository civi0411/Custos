//! Real local process compute driver (WS2).
//!
//! Spawns detached process-group runs for local `.custos/recipes/<recipe_id>.json`
//! definitions, enforces an atomic `started` fence, captures provenance (`source_digest`
//! and `EnvReceipt`), streams append-only `train.log`, and writes atomic `exit.json`.

use async_trait::async_trait;
use chrono::Utc;
use custos_contracts::contracts::compute::{
    AttemptObservation, ExecutionTargetPort, PreflightReport, TargetCapabilities,
};
use custos_contracts::{
    DomainError, EnvReceipt, ExecState, ExecutionArtifact, ExecutionAttempt, ExternalJobRef,
    ProgressTriplet, ResourceState,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::process::{Command, Stdio};
use tracing::{info, warn};

#[derive(Debug, Clone, Deserialize)]
struct LocalRecipeSpec {
    #[serde(default, alias = "command")]
    argv: Vec<String>,
    #[serde(default)]
    env: BTreeMap<String, String>,
    #[serde(default)]
    cwd: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct StartedFence {
    pid: u32,
    pgid: u32,
    #[serde(default)]
    node_id: String,
    #[serde(default)]
    boot_id: String,
    idempotency_key: String,
    started_at: i64,
}

fn current_node_id() -> String {
    std::env::var("HOSTNAME")
        .or_else(|_| std::fs::read_to_string("/etc/hostname").map(|s| s.trim().to_string()))
        .unwrap_or_else(|_| "localhost".to_string())
}

fn current_boot_id() -> String {
    #[cfg(target_os = "linux")]
    if let Ok(id) = std::fs::read_to_string("/proc/sys/kernel/random/boot_id") {
        let trimmed = id.trim();
        if !trimmed.is_empty() {
            return trimmed.to_string();
        }
    }
    #[cfg(target_os = "macos")]
    if let Ok(out) = std::process::Command::new("sysctl")
        .args(["-n", "kern.boottime"])
        .output()
    {
        if out.status.success() {
            let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if !s.is_empty() {
                return s;
            }
        }
    }
    "unknown".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct ExitReceipt {
    exit_code: i32,
    finished_at: i64,
}

#[derive(Debug, Clone)]
pub struct LocalProcessComputeDriver {
    work_dir: PathBuf,
}

impl LocalProcessComputeDriver {
    pub fn new(work_dir: impl Into<PathBuf>) -> Self {
        Self {
            work_dir: work_dir.into(),
        }
    }

    fn validate_segment(seg: &str, label: &str) -> Result<String, DomainError> {
        let trimmed = seg.trim();
        if trimmed.is_empty() {
            return Err(DomainError::Validation(format!("{label} cannot be empty")));
        }
        let mut comps = Path::new(trimmed).components();
        match (comps.next(), comps.next()) {
            (Some(Component::Normal(_)), None) => Ok(trimmed.to_string()),
            _ => Err(DomainError::Validation(format!(
                "Invalid {label} '{seg}': path traversal rejected"
            ))),
        }
    }

    fn resolve_recipe(&self, recipe_id: &str) -> Result<LocalRecipeSpec, DomainError> {
        let safe_id = Self::validate_segment(recipe_id, "recipe_id")?;
        let candidates = [
            self.work_dir
                .join(".custos")
                .join("recipes")
                .join(format!("{safe_id}.json")),
            self.work_dir
                .join("recipes")
                .join(format!("{safe_id}.json")),
        ];
        let recipe_path = candidates
            .into_iter()
            .find(|p| p.is_file())
            .ok_or_else(|| {
                DomainError::Validation(format!(
                    "Local recipe '{safe_id}' not found under .custos/recipes/ or recipes/"
                ))
            })?;
        let raw = fs::read_to_string(&recipe_path).map_err(|e| {
            DomainError::Validation(format!(
                "Failed to read recipe '{}': {e}",
                recipe_path.display()
            ))
        })?;
        let spec: LocalRecipeSpec = serde_json::from_str(&raw).map_err(|e| {
            DomainError::Validation(format!(
                "Invalid JSON in recipe '{}': {e}",
                recipe_path.display()
            ))
        })?;
        if spec.argv.is_empty() || spec.argv[0].trim().is_empty() {
            return Err(DomainError::Validation(format!(
                "Recipe '{safe_id}' has empty argv"
            )));
        }
        Ok(spec)
    }

    fn run_dir_for(&self, attempt_id: &str) -> Result<PathBuf, DomainError> {
        let safe_id = Self::validate_segment(attempt_id, "attempt_id")?;
        Ok(self.work_dir.join(".custos").join("runs").join(safe_id))
    }

    fn check_executable(bin: &str) -> Result<(), DomainError> {
        let p = Path::new(bin);
        if p.components().count() > 1 {
            if p.is_file() {
                return Ok(());
            }
            return Err(DomainError::Validation(format!(
                "Executable '{bin}' does not exist"
            )));
        }
        which::which(bin).map(|_| ()).map_err(|e| {
            DomainError::Validation(format!("Executable '{bin}' not found in PATH: {e}"))
        })
    }

    fn is_pid_alive(pid: u32) -> bool {
        #[cfg(unix)]
        {
            let Ok(raw_pid) = i32::try_from(pid) else {
                return false;
            };
            // SAFETY: kill(pid, 0) checks process existence without sending a signal.
            let rc = unsafe { libc::kill(raw_pid, 0) };
            if rc == 0 {
                return true;
            }
            let err = std::io::Error::last_os_error().raw_os_error();
            err == Some(libc::EPERM)
        }
        #[cfg(not(unix))]
        {
            let _ = pid;
            false
        }
    }

    fn write_exit_atomic(run_dir: &Path, exit_code: i32) {
        let receipt = ExitReceipt {
            exit_code,
            finished_at: Utc::now().timestamp(),
        };
        let Ok(payload) = serde_json::to_vec_pretty(&receipt) else {
            return;
        };
        let tmp = run_dir.join("exit.json.tmp");
        let dst = run_dir.join("exit.json");
        if fs::write(&tmp, payload).is_ok() {
            let _ = fs::rename(&tmp, &dst);
        }
    }

    fn sha256_file(path: &Path) -> Option<(String, u64)> {
        let bytes = fs::read(path).ok()?;
        let size = bytes.len() as u64;
        let mut hasher = Sha256::new();
        hasher.update(&bytes);
        Some((format!("sha256:{:x}", hasher.finalize()), size))
    }
}

/// Captures git-HEAD source digest and lockfile `EnvReceipt` for a local workspace.
pub fn capture_local_provenance(work_dir: &Path) -> (Option<String>, Option<EnvReceipt>) {
    let source_digest = Command::new("git")
        .args(["archive", "--format=tar", "HEAD"])
        .current_dir(work_dir)
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .output()
        .ok()
        .filter(|out| out.status.success() && !out.stdout.is_empty())
        .map(|out| {
            let mut hasher = Sha256::new();
            hasher.update(&out.stdout);
            format!("sha256:{:x}", hasher.finalize())
        });

    let lock_candidates = [
        "uv.lock",
        "requirements.txt",
        "pyproject.toml",
        "Cargo.lock",
    ];
    let mut lock_hasher = Sha256::new();
    let mut package_count = 0usize;
    let mut found_lock = false;
    for name in lock_candidates {
        let p = work_dir.join(name);
        if let Ok(content) = fs::read(&p) {
            found_lock = true;
            lock_hasher.update(name.as_bytes());
            lock_hasher.update(&content);
            package_count += String::from_utf8_lossy(&content)
                .lines()
                .filter(|l| !l.trim().is_empty() && !l.trim_start().starts_with('#'))
                .count();
        }
    }
    let lockfile_digest = if found_lock {
        format!("sha256:{:x}", lock_hasher.finalize())
    } else {
        "none".to_string()
    };

    let python_version = Command::new("python3")
        .arg("--version")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .filter(|s| !s.is_empty());

    let receipt = EnvReceipt {
        python_version,
        lockfile_digest,
        package_count,
        captured_at: Utc::now().timestamp(),
    };
    (source_digest, Some(receipt))
}

#[async_trait]
impl ExecutionTargetPort for LocalProcessComputeDriver {
    async fn capabilities(&self) -> TargetCapabilities {
        TargetCapabilities {
            supports_interactive_control: true,
            supports_checkpoint_request: false,
            supports_direct_storage_upload: true,
            supports_live_telemetry_streaming: true,
            supports_graceful_stop: true,
        }
    }

    async fn preflight(&self, recipe_id: &str) -> Result<PreflightReport, DomainError> {
        let spec = match self.resolve_recipe(recipe_id) {
            Ok(s) => s,
            Err(e) => return Ok(PreflightReport::blocked(vec![e.to_string()])),
        };
        if let Err(e) = Self::check_executable(&spec.argv[0]) {
            return Ok(PreflightReport::blocked(vec![e.to_string()]));
        }
        Ok(PreflightReport::ok())
    }

    async fn submit(
        &self,
        attempt: &ExecutionAttempt,
        idempotency_key: &str,
    ) -> Result<ExternalJobRef, DomainError> {
        let spec = self.resolve_recipe(&attempt.recipe_id)?;
        Self::check_executable(&spec.argv[0])?;

        let run_dir = self.run_dir_for(&attempt.id)?;
        fs::create_dir_all(&run_dir).map_err(|e| {
            DomainError::Validation(format!(
                "Failed to create run_dir '{}': {e}",
                run_dir.display()
            ))
        })?;

        let started_path = run_dir.join("started");
        let mut started_file = match OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&started_path)
        {
            Ok(f) => f,
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                return Err(DomainError::Conflict(format!(
                    "Attempt '{}' already has a started fence",
                    attempt.id
                )));
            }
            Err(e) => {
                return Err(DomainError::Validation(format!(
                    "Failed to create started fence: {e}"
                )));
            }
        };

        let log_path = run_dir.join("train.log");
        let stdout_file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&log_path)
            .map_err(|e| DomainError::Validation(format!("Failed to open train.log: {e}")))?;
        let stderr_file = stdout_file
            .try_clone()
            .map_err(|e| DomainError::Validation(format!("Failed to clone log fd: {e}")))?;

        let cwd = match &spec.cwd {
            Some(rel) => self.work_dir.join(rel),
            None => self.work_dir.clone(),
        };

        let started_at = Utc::now().timestamp();
        let run_tag = format!("{}:{started_at}", attempt.id);
        let mut cmd = Command::new(&spec.argv[0]);
        cmd.args(&spec.argv[1..])
            .current_dir(&cwd)
            .stdin(Stdio::null())
            .stdout(Stdio::from(stdout_file))
            .stderr(Stdio::from(stderr_file))
            .env("CUSTOS_ATTEMPT_ID", &attempt.id)
            .env("CUSTOS_EXPERIMENT_ID", &attempt.experiment_id)
            .env("CUSTOS_IDEMPOTENCY_KEY", idempotency_key)
            .env("CUSTOS_RUN_TAG", &run_tag);
        for (k, v) in &spec.env {
            cmd.env(k, v);
        }

        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt;
            cmd.process_group(0);
        }

        let mut child = match cmd.spawn() {
            Ok(c) => c,
            Err(e) => {
                let _ = fs::remove_file(&started_path);
                return Err(DomainError::Validation(format!(
                    "Failed to spawn local recipe '{}': {e}",
                    attempt.recipe_id
                )));
            }
        };

        let pid = child.id();
        let fence = StartedFence {
            pid,
            pgid: pid,
            node_id: current_node_id(),
            boot_id: current_boot_id(),
            idempotency_key: idempotency_key.to_string(),
            started_at,
        };
        if let Ok(bytes) = serde_json::to_vec_pretty(&fence) {
            if let Err(e) = started_file.write_all(&bytes) {
                warn!(
                    "Failed to write started fence metadata for {}: {e}",
                    attempt.id
                );
            }
        }

        let run_dir_waiter = run_dir.clone();
        let attempt_id_waiter = attempt.id.clone();
        std::thread::Builder::new()
            .name(format!("custos-local-wait-{}", attempt.id))
            .spawn(move || {
                let code = match child.wait() {
                    Ok(status) => status.code().unwrap_or(-1),
                    Err(e) => {
                        warn!("Wait failed for attempt {attempt_id_waiter}: {e}");
                        -1
                    }
                };
                Self::write_exit_atomic(&run_dir_waiter, code);
            })
            .ok();

        info!(attempt_id = %attempt.id, pid = pid, "LocalProcessComputeDriver spawned attempt");
        ExternalJobRef::new("local", &attempt.id, format!("pid-{pid}"))
    }

    async fn observe(
        &self,
        external_ref: &ExternalJobRef,
    ) -> Result<AttemptObservation, DomainError> {
        let run_dir = self.run_dir_for(&external_ref.job_id)?;
        let exit_path = run_dir.join("exit.json");
        if exit_path.is_file() {
            let raw = fs::read_to_string(&exit_path)
                .map_err(|e| DomainError::Validation(format!("Failed to read exit.json: {e}")))?;
            let receipt: ExitReceipt = serde_json::from_str(&raw)
                .map_err(|e| DomainError::Validation(format!("Corrupt exit.json: {e}")))?;
            let exec_state = if receipt.exit_code == 0 {
                ExecState::Completed
            } else {
                ExecState::Failed
            };
            return Ok(AttemptObservation {
                exec_state,
                resource_state: ResourceState::ReleaseConfirmed,
                progress: ProgressTriplet::default(),
                exit_code: Some(receipt.exit_code),
            });
        }

        let started_path = run_dir.join("started");
        if let Ok(raw) = fs::read_to_string(&started_path) {
            if let Ok(fence) = serde_json::from_str::<StartedFence>(&raw) {
                let same_node = fence.node_id.is_empty() || fence.node_id == current_node_id();
                let rebooted = same_node
                    && !fence.boot_id.is_empty()
                    && fence.boot_id != "unknown"
                    && fence.boot_id != current_boot_id();
                if rebooted {
                    return Ok(AttemptObservation {
                        exec_state: ExecState::Failed,
                        resource_state: ResourceState::ReleaseConfirmed,
                        progress: ProgressTriplet::default(),
                        exit_code: None,
                    });
                }
                if same_node && Self::is_pid_alive(fence.pid) {
                    return Ok(AttemptObservation {
                        exec_state: ExecState::Running,
                        resource_state: ResourceState::Held,
                        progress: ProgressTriplet::default(),
                        exit_code: None,
                    });
                }
            }
        }

        Ok(AttemptObservation {
            exec_state: ExecState::Uncertain,
            resource_state: ResourceState::Unknown,
            progress: ProgressTriplet::default(),
            exit_code: None,
        })
    }

    async fn request_checkpoint(&self, _external_ref: &ExternalJobRef) -> Result<(), DomainError> {
        Err(DomainError::Validation(
            "LocalProcessComputeDriver does not support out-of-band checkpoint requests".into(),
        ))
    }

    async fn stop_job(&self, external_ref: &ExternalJobRef) -> Result<(), DomainError> {
        let run_dir = self.run_dir_for(&external_ref.job_id)?;
        let started_path = run_dir.join("started");
        let raw = fs::read_to_string(&started_path).map_err(|e| {
            DomainError::Validation(format!("Cannot stop unknown local attempt: {e}"))
        })?;
        let fence: StartedFence = serde_json::from_str(&raw)
            .map_err(|e| DomainError::Validation(format!("Corrupt started fence: {e}")))?;
        let same_node = fence.node_id.is_empty() || fence.node_id == current_node_id();
        let same_boot = fence.boot_id.is_empty()
            || fence.boot_id == "unknown"
            || fence.boot_id == current_boot_id();
        #[cfg(unix)]
        if same_node && same_boot {
            if let Ok(pgid) = i32::try_from(fence.pgid) {
                // SAFETY: Sending SIGTERM to negative pgid terminates the entire detached process group.
                unsafe {
                    libc::kill(-pgid, libc::SIGTERM);
                }
            }
        }
        Ok(())
    }

    async fn release_compute(&self, external_ref: &ExternalJobRef) -> Result<(), DomainError> {
        let _ = self.stop_job(external_ref).await;
        Ok(())
    }

    async fn collect_artifacts(
        &self,
        external_ref: &ExternalJobRef,
    ) -> Result<Vec<ExecutionArtifact>, DomainError> {
        let run_dir = self.run_dir_for(&external_ref.job_id)?;
        let mut out = Vec::new();
        for name in ["train.log", "exit.json", "started"] {
            let p = run_dir.join(name);
            if let Some((digest, size_bytes)) = Self::sha256_file(&p) {
                out.push(ExecutionArtifact::new(
                    p.to_string_lossy().to_string(),
                    digest,
                    size_bytes,
                ));
            }
        }
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use custos_contracts::ComputeBackendKind;

    #[tokio::test]
    async fn local_runner_preflight_blocks_missing_recipe() {
        let tmp = tempfile::tempdir().unwrap();
        let driver = LocalProcessComputeDriver::new(tmp.path());
        let report = driver.preflight("missing_recipe").await.unwrap();
        assert!(!report.allowed);
        assert!(!report.blockers.is_empty());
    }

    #[tokio::test]
    async fn local_runner_executes_real_recipe_captures_log_and_exit() {
        let tmp = tempfile::tempdir().unwrap();
        let recipes_dir = tmp.path().join(".custos/recipes");
        fs::create_dir_all(&recipes_dir).unwrap();
        fs::write(
            recipes_dir.join("echo_test.json"),
            r#"{"argv":["/bin/sh","-c","echo '::custos:: {\"step\":1,\"total\":1,\"metrics\":{\"loss\":0.25}}'"]}"#,
        )
        .unwrap();

        let driver = LocalProcessComputeDriver::new(tmp.path());
        let report = driver.preflight("echo_test").await.unwrap();
        assert!(report.allowed);

        let attempt = ExecutionAttempt::new("exp_1", "echo_test", ComputeBackendKind::Local, None);
        let ext = driver.submit(&attempt, "idem_local_1").await.unwrap();

        // Duplicate submit on same attempt must fail fence check.
        assert!(driver.submit(&attempt, "idem_local_2").await.is_err());

        let mut obs = driver.observe(&ext).await.unwrap();
        for _ in 0..40 {
            if matches!(obs.exec_state, ExecState::Completed | ExecState::Failed) {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
            obs = driver.observe(&ext).await.unwrap();
        }
        assert_eq!(obs.exec_state, ExecState::Completed);
        assert_eq!(obs.exit_code, Some(0));

        let artifacts = driver.collect_artifacts(&ext).await.unwrap();
        assert!(artifacts.iter().any(|a| a.path.ends_with("train.log")));
        assert!(artifacts.iter().any(|a| a.path.ends_with("exit.json")));
    }
}
