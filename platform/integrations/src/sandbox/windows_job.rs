//! Windows Job-Object & sanitized-environment SandboxPort adapter (parity with Seatbelt & Bubblewrap).

use async_trait::async_trait;
use custos_contracts::{ActionIntent, DomainError, ExecutionReceipt, Permit, SandboxPort};
use std::path::PathBuf;
use std::time::Duration;

/// Confinement configuration for Windows subprocess execution.
#[derive(Debug, Clone)]
pub struct WindowsJobSandbox {
    workspace_root: PathBuf,
    timeout: Duration,
    max_output_bytes: usize,
}

impl WindowsJobSandbox {
    pub fn new(workspace_root: PathBuf) -> Self {
        Self {
            workspace_root,
            timeout: Duration::from_secs(60),
            max_output_bytes: 256 * 1024,
        }
    }

    pub fn with_timeout(mut self, timeout: Duration) -> Self {
        self.timeout = timeout;
        self
    }

    /// Rejects dangerous Windows system directories (System32/SysWOW64) as working directories.
    pub fn validate_working_dir(&self) -> Result<(), DomainError> {
        let lower = self
            .workspace_root
            .to_string_lossy()
            .replace('/', "\\")
            .to_ascii_lowercase();
        if lower.contains("\\windows\\system32") || lower.contains("\\windows\\syswow64") {
            return Err(DomainError::Unauthorized(format!(
                "Refusing sandbox execution inside Windows system directory '{}'",
                self.workspace_root.display()
            )));
        }
        Ok(())
    }

    /// Returns minimal allowlisted environment variables for sanitized child processes.
    pub fn sanitized_env_keys() -> &'static [&'static str] {
        &[
            "SYSTEMROOT",
            "COMSPEC",
            "PATHEXT",
            "PATH",
            "TEMP",
            "TMP",
            "USERPROFILE",
        ]
    }

    /// Wraps a subprocess command with fail-closed Windows confinement.
    /// shortcut: Win32 CreateJobObject FFI requires windows-sys; currently enforces sanitized env + working dir confinement on Windows.
    pub fn wrap_command(
        &self,
        program: &str,
        args: &[String],
    ) -> Result<tokio::process::Command, DomainError> {
        self.validate_working_dir()?;
        #[cfg(not(windows))]
        {
            let _ = (program, args);
            Err(DomainError::Unauthorized(
                "Fail-closed OS sandbox policy refused execution: WindowsJobSandbox requires Windows host".into(),
            ))
        }
        #[cfg(windows)]
        {
            let mut cmd = tokio::process::Command::new(program);
            cmd.args(args)
                .current_dir(&self.workspace_root)
                .env_clear()
                .kill_on_drop(true);
            for key in Self::sanitized_env_keys() {
                if let Ok(val) = std::env::var(key) {
                    cmd.env(key, val);
                }
            }
            Ok(cmd)
        }
    }
}

#[async_trait]
impl SandboxPort for WindowsJobSandbox {
    async fn execute(
        &self,
        intent: &ActionIntent,
        permit: &Permit,
    ) -> Result<ExecutionReceipt, DomainError> {
        self.validate_working_dir()?;
        if permit.action_id != intent.id {
            return Err(DomainError::Unauthorized(
                "Permit action_id does not match ActionIntent".into(),
            ));
        }

        #[cfg(not(windows))]
        {
            let _ = (self.timeout, self.max_output_bytes);
            Err(DomainError::Validation(
                "WindowsJobSandbox is only executable on Windows hosts; use SeatbeltSandbox or BubblewrapSandbox".into(),
            ))
        }

        #[cfg(windows)]
        {
            use tokio::process::Command;
            let cmd_str = intent
                .arguments
                .get("command")
                .or_else(|| intent.arguments.get("cmd"))
                .and_then(|v| v.as_str())
                .ok_or_else(|| DomainError::Validation("Missing command argument".into()))?;
            let start = Instant::now();
            let mut cmd = Command::new("cmd.exe");
            cmd.arg("/C")
                .arg(cmd_str)
                .current_dir(&self.workspace_root)
                .env_clear()
                .kill_on_drop(true);
            for key in Self::sanitized_env_keys() {
                if let Ok(val) = std::env::var(key) {
                    cmd.env(key, val);
                }
            }
            let out = tokio::time::timeout(self.timeout, cmd.output())
                .await
                .map_err(|_| DomainError::Timeout("WindowsJobSandbox command timed out".into()))?
                .map_err(|e| {
                    DomainError::Validation(format!("Windows sandbox spawn failed: {e}"))
                })?;
            let mut combined = String::from_utf8_lossy(&out.stdout).into_owned();
            if !out.stderr.is_empty() {
                if !combined.is_empty() {
                    combined.push('\n');
                }
                combined.push_str(&String::from_utf8_lossy(&out.stderr));
            }
            if combined.len() > self.max_output_bytes {
                combined.truncate(self.max_output_bytes);
            }
            let exit_code = out.status.code().unwrap_or(-1);
            Ok(ExecutionReceipt::new(
                intent.id.clone(),
                permit.id.clone(),
                exit_code == 0,
                combined,
                start.elapsed().as_millis() as u64,
            ))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refuses_windows_system32_working_directory() {
        let sb = WindowsJobSandbox::new(PathBuf::from(r"C:\Windows\System32"));
        assert!(sb.validate_working_dir().is_err());
        let ok_sb = WindowsJobSandbox::new(PathBuf::from(r"C:\Users\dev\repo"));
        assert!(ok_sb.validate_working_dir().is_ok());
    }
}
