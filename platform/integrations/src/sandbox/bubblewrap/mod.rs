//! Linux bwrap unprivileged namespace containment

use async_trait::async_trait;
use custos_contracts::contracts::sandbox::{verify_permit_binding, SandboxCommand, SandboxPort};
use custos_contracts::{
    digest, new_id, ActionIntent, DomainError, ExecutionReceipt, Permit, ReceiptStatus,
};
use std::path::PathBuf;
use std::time::Instant;

pub struct BubblewrapSandbox {
    workspace_root: PathBuf,
    #[cfg_attr(not(target_os = "linux"), allow(dead_code))]
    allow_network: bool,
    #[cfg_attr(not(target_os = "linux"), allow(dead_code))]
    writable_state_dirs: Vec<String>,
    #[cfg_attr(not(target_os = "linux"), allow(dead_code))]
    denied_read_paths: Vec<String>,
}

impl BubblewrapSandbox {
    pub fn new(workspace_root: impl Into<PathBuf>, allow_network: bool) -> Self {
        Self {
            workspace_root: workspace_root.into(),
            allow_network,
            writable_state_dirs: Vec::new(),
            denied_read_paths: Vec::new(),
        }
    }

    pub fn with_state_dirs(mut self, dirs: Vec<String>) -> Self {
        self.writable_state_dirs = dirs;
        self
    }

    pub fn with_denied_read_paths(mut self, paths: Vec<String>) -> Self {
        self.denied_read_paths = paths;
        self
    }

    pub fn wrap_command(
        &self,
        program: &str,
        args: &[String],
    ) -> Result<tokio::process::Command, DomainError> {
        #[cfg(target_os = "linux")]
        {
            if which::which("bwrap").is_ok() {
                let mut cmd = tokio::process::Command::new("bwrap");
                cmd.args([
                    "--ro-bind",
                    "/",
                    "/",
                    "--dev",
                    "/dev",
                    "--proc",
                    "/proc",
                    "--tmpfs",
                    "/tmp",
                    "--unshare-pid",
                    "--die-with-parent",
                ]);
                if let Some(home) = std::env::var_os("HOME").map(PathBuf::from) {
                    for rel in [
                        ".ssh",
                        ".aws",
                        ".gnupg",
                        ".kube",
                        ".config/gcloud",
                        ".custos",
                    ] {
                        let secret_dir = home.join(rel);
                        if secret_dir.is_dir() {
                            cmd.args(["--tmpfs", &secret_dir.to_string_lossy()]);
                        }
                    }
                    let netrc = home.join(".netrc");
                    if netrc.is_file() {
                        cmd.args(["--ro-bind", "/dev/null", &netrc.to_string_lossy()]);
                    }
                }
                let ws = self.workspace_root.to_string_lossy();
                cmd.args(["--bind", &ws, &ws]);
                for dir in super::resolve_safe_home_state_dirs(&self.writable_state_dirs) {
                    if dir.exists() {
                        let s = dir.to_string_lossy().to_string();
                        cmd.args(["--bind", &s, &s]);
                    }
                }
                for denied in &self.denied_read_paths {
                    let p = std::path::Path::new(denied);
                    if p.is_dir() {
                        cmd.args(["--tmpfs", denied]);
                    } else if p.is_file() {
                        cmd.args(["--ro-bind", "/dev/null", denied]);
                    }
                }
                if !self.allow_network {
                    cmd.arg("--unshare-net");
                }
                cmd.arg(program);
                cmd.args(args);
                return Ok(cmd);
            }
        }

        #[cfg(not(target_os = "linux"))]
        let _ = (program, args);

        Err(DomainError::Unauthorized(
            "Fail-closed OS sandbox policy refused execution: Linux bwrap is unavailable".into(),
        ))
    }
}

impl Default for BubblewrapSandbox {
    fn default() -> Self {
        Self::new(".", false)
    }
}

#[async_trait]
impl SandboxPort for BubblewrapSandbox {
    fn driver_id(&self) -> &str {
        "bubblewrap"
    }

    async fn execute(
        &self,
        intent: &ActionIntent,
        permit: &Permit,
    ) -> Result<ExecutionReceipt, DomainError> {
        verify_permit_binding(permit, intent)?;
        let sandbox_cmd = SandboxCommand::from_intent(intent)?;

        let start = Instant::now();
        let ws_canon = self
            .workspace_root
            .canonicalize()
            .unwrap_or_else(|_| self.workspace_root.clone());
        let cwd_path = if sandbox_cmd.cwd == "." {
            ws_canon.clone()
        } else {
            let requested = PathBuf::from(&sandbox_cmd.cwd);
            let resolved = if requested.is_absolute() {
                requested
            } else {
                ws_canon.join(requested)
            };
            let canon_cwd = resolved.canonicalize().map_err(|e| {
                DomainError::Validation(format!("Invalid sandbox cwd '{}': {e}", sandbox_cmd.cwd))
            })?;
            if !canon_cwd.starts_with(&ws_canon) {
                return Err(DomainError::Unauthorized(format!(
                    "Sandbox cwd '{}' escapes workspace root",
                    sandbox_cmd.cwd
                )));
            }
            canon_cwd
        };
        let mut cmd = self.wrap_command(&sandbox_cmd.program, &sandbox_cmd.args)?;
        cmd.current_dir(cwd_path);
        cmd.kill_on_drop(true);
        cmd.stdout(std::process::Stdio::piped());
        cmd.stderr(std::process::Stdio::piped());

        let output = cmd
            .spawn()
            .map_err(|e| {
                DomainError::InvariantViolation(format!("Failed to spawn bwrap process: {e}"))
            })?
            .wait_with_output()
            .await
            .map_err(|e| {
                DomainError::InvariantViolation(format!("Bubblewrap process execution failed: {e}"))
            })?;

        let duration_ms = start.elapsed().as_millis() as u64;
        let is_failure = !output.status.success();
        let stdout = String::from_utf8_lossy(&output.stdout).to_string();
        let stderr = String::from_utf8_lossy(&output.stderr).to_string();
        let out_json = serde_json::json!({
            "exit_code": output.status.code().unwrap_or(-1),
            "stdout": stdout,
            "stderr": stderr,
        });
        let json_bytes = serde_json::to_vec(&out_json).unwrap_or_default();
        let output_digest = format!("sha256:{}", digest(&json_bytes));

        Ok(ExecutionReceipt {
            receipt_id: new_id("rcpt"),
            permit_id: permit.id.clone(),
            action_id: intent.id.clone(),
            status: if is_failure {
                ReceiptStatus::Failure
            } else {
                ReceiptStatus::Success
            },
            output_digest,
            output_data: Some(out_json),
            error_message: if is_failure { Some(stderr) } else { None },
            duration_ms: Some(duration_ms),
            executed_at: chrono::Utc::now(),
            assurance: custos_contracts::Assurance::CustosMediated,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_bubblewrap_creation() {
        let bw = BubblewrapSandbox::new("/tmp/test_ws", false);
        assert_eq!(bw.driver_id(), "bubblewrap");
        assert_eq!(bw.workspace_root, PathBuf::from("/tmp/test_ws"));
        assert!(!bw.allow_network);
    }

    #[cfg(not(target_os = "linux"))]
    #[test]
    fn test_bubblewrap_fails_closed_when_unavailable() {
        let bw = BubblewrapSandbox::new("/tmp/test_ws", false);
        let err = bw.wrap_command("echo", &["hi".into()]).unwrap_err();
        assert!(matches!(err, DomainError::Unauthorized(_)));
    }
}
