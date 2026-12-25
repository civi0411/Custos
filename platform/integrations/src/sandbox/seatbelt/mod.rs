//! macOS sandbox-exec / Seatbelt profile containment

use async_trait::async_trait;
use custos_contracts::contracts::sandbox::{verify_permit_binding, SandboxCommand, SandboxPort};
use custos_contracts::{
    digest, new_id, ActionIntent, DomainError, ExecutionReceipt, Permit, ReceiptStatus,
};
#[cfg(target_os = "macos")]
use std::path::Path;
use std::path::PathBuf;
use std::time::Instant;

pub struct SeatbeltSandbox {
    workspace_root: PathBuf,
    allow_network: bool,
    writable_state_dirs: Vec<String>,
    deny_keychain: bool,
    denied_read_paths: Vec<PathBuf>,
}

impl SeatbeltSandbox {
    pub fn new(workspace_root: impl Into<PathBuf>, allow_network: bool) -> Self {
        Self {
            workspace_root: workspace_root.into(),
            allow_network,
            writable_state_dirs: Vec::new(),
            deny_keychain: false,
            denied_read_paths: Vec::new(),
        }
    }

    /// Strict Developer/Bash sandbox: blocks macOS Keychains, SSH/AWS/GPG, `~/.custos`, network, and `oos_vault/`.
    pub fn developer_bash(workspace_root: impl Into<PathBuf>) -> Self {
        let root: PathBuf = workspace_root.into();
        let denied = super::default_developer_denied_read_paths(&root);
        Self::new(root, false)
            .with_deny_keychain(true)
            .with_denied_read_paths(denied)
    }

    /// Tier-2 CLI Harness sandbox: blocks SSH/AWS/GPG, `~/.custos`, `~/Documents`, browser profiles,
    /// and `oos_vault/` while keeping macOS Keychain readable for CLI OAuth tokens (e.g. Claude Code / Codex).
    pub fn cli_harness(
        workspace_root: impl Into<PathBuf>,
        state_dirs: Vec<String>,
        allow_network: bool,
    ) -> Self {
        let root: PathBuf = workspace_root.into();
        let denied = super::default_developer_denied_read_paths(&root);
        Self::new(root, allow_network)
            .with_state_dirs(state_dirs)
            .with_deny_keychain(false)
            .with_denied_read_paths(denied)
    }

    pub fn with_state_dirs(mut self, dirs: Vec<String>) -> Self {
        self.writable_state_dirs = dirs;
        self
    }

    pub fn with_deny_keychain(mut self, deny: bool) -> Self {
        self.deny_keychain = deny;
        self
    }

    pub fn with_denied_read_paths(mut self, paths: Vec<PathBuf>) -> Self {
        self.denied_read_paths = paths;
        self
    }

    fn sanitize_subpath(raw: &str) -> String {
        raw.chars()
            .filter(|c| !c.is_control())
            .map(|c| match c {
                '\\' | '"' => ' ',
                other => other,
            })
            .collect()
    }

    /// Generates a 3-layer Seatbelt S-expression profile:
    /// 1) Base macOS runtime (`mach-lookup`, `$TMPDIR`), 2) Workspace lock, 3) Declared CLI `state_dirs`.
    pub fn generate_profile(&self) -> String {
        let ws_paths = super::expand_raw_and_canonical(&self.workspace_root);
        let net_rule = if self.allow_network {
            "(allow network*)"
        } else {
            "(deny network*)"
        };
        let mut extra_write_rules = String::new();
        for ws_p in &ws_paths {
            let ws = Self::sanitize_subpath(&ws_p.to_string_lossy());
            extra_write_rules.push_str(&format!("\n    (subpath \"{ws}\")"));
        }
        for dir in super::resolve_safe_home_state_dirs(&self.writable_state_dirs) {
            let safe = Self::sanitize_subpath(&dir.to_string_lossy());
            extra_write_rules.push_str(&format!("\n    (subpath \"{safe}\")"));
        }
        let mut expanded_denied: Vec<String> = Vec::new();
        for denied in &self.denied_read_paths {
            for p in super::expand_raw_and_canonical(denied) {
                let safe = Self::sanitize_subpath(&p.to_string_lossy());
                if !expanded_denied.contains(&safe) {
                    expanded_denied.push(safe);
                }
            }
        }
        let mut deny_secret_reads = String::new();
        if let Some(home) = dirs::home_dir() {
            let h = Self::sanitize_subpath(&home.to_string_lossy());
            deny_secret_reads.push_str(&format!(
                "\n(deny file-read*\n    (subpath \"{h}/.ssh\")\n    (subpath \"{h}/.aws\")\n    (subpath \"{h}/.gnupg\")"
            ));
            if self.deny_keychain {
                deny_secret_reads.push_str(&format!("\n    (subpath \"{h}/Library/Keychains\")"));
            }
            for safe in &expanded_denied {
                deny_secret_reads.push_str(&format!("\n    (subpath \"{safe}\")"));
            }
            deny_secret_reads.push(')');
        } else if !expanded_denied.is_empty() {
            deny_secret_reads.push_str("\n(deny file-read*");
            for safe in &expanded_denied {
                deny_secret_reads.push_str(&format!("\n    (subpath \"{safe}\")"));
            }
            deny_secret_reads.push(')');
        }

        format!(
            r#"(version 1)
(deny default)
(allow process-exec)
(allow process-fork)
(allow sysctl-read)
(allow mach-lookup)
(allow ipc-posix-shm)
(allow file-read*){deny_secret_reads}
(allow file-write*
    (subpath "/dev")
    (subpath "/private/tmp")
    (subpath "/tmp")
    (subpath "/private/var/folders"){extra_write_rules})
{net_rule}
"#
        )
    }

    pub fn wrap_command(
        &self,
        program: &str,
        args: &[String],
    ) -> Result<tokio::process::Command, DomainError> {
        #[cfg(target_os = "macos")]
        {
            if Path::new("/usr/bin/sandbox-exec").exists() {
                let mut cmd = tokio::process::Command::new("/usr/bin/sandbox-exec");
                cmd.arg("-p").arg(self.generate_profile());
                cmd.arg(program);
                cmd.args(args);
                return Ok(cmd);
            }
        }

        #[cfg(not(target_os = "macos"))]
        let _ = (program, args);

        Err(DomainError::Unauthorized(
            "Fail-closed OS sandbox policy refused execution: /usr/bin/sandbox-exec is unavailable"
                .into(),
        ))
    }
}

impl Default for SeatbeltSandbox {
    fn default() -> Self {
        Self::new(".", false)
    }
}

#[async_trait]
impl SandboxPort for SeatbeltSandbox {
    fn driver_id(&self) -> &str {
        "seatbelt"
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
                DomainError::InvariantViolation(format!("Failed to spawn sandboxed process: {e}"))
            })?
            .wait_with_output()
            .await
            .map_err(|e| {
                DomainError::InvariantViolation(format!("Sandbox process execution failed: {e}"))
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
    fn test_seatbelt_profile_generation() {
        let sb = SeatbeltSandbox::new("/Users/test/workspace", false);
        let profile = sb.generate_profile();
        assert!(profile.contains("(deny network*)"));
        assert!(profile.contains("/Users/test/workspace"));
        assert!(profile.contains("(deny default)"));

        let sb_net = SeatbeltSandbox::new("/Users/test/workspace", true)
            .with_state_dirs(vec![".claude".into(), "../evil".into()]);
        let net_profile = sb_net.generate_profile();
        assert!(net_profile.contains("(allow network*)"));
        assert!(net_profile.contains("(allow mach-lookup)"));
        assert!(net_profile.contains(".claude"));
        assert!(!net_profile.contains("../evil"));

        let dev_profile = SeatbeltSandbox::new("/Users/test/workspace", false)
            .with_deny_keychain(true)
            .generate_profile();
        assert!(dev_profile.contains(".ssh"));
        assert!(dev_profile.contains("Library/Keychains"));

        let cli_profile = SeatbeltSandbox::new("/Users/test/workspace", true)
            .with_deny_keychain(false)
            .with_denied_read_paths(vec![PathBuf::from("/data/quant/snapshots/s1/oos_vault")])
            .generate_profile();
        assert!(cli_profile.contains(".ssh"));
        assert!(!cli_profile.contains("Library/Keychains"));
        assert!(cli_profile.contains("/data/quant/snapshots/s1/oos_vault"));

        let dev_preset =
            SeatbeltSandbox::developer_bash("/Users/test/workspace").generate_profile();
        assert!(dev_preset.contains("Library/Keychains"));
        assert!(dev_preset.contains("/Users/test/workspace/oos_vault"));
        assert!(dev_preset.contains(".custos"));
        assert!(dev_preset.contains("(deny network*)"));

        let cli_preset =
            SeatbeltSandbox::cli_harness("/Users/test/workspace", vec![".claude".into()], true)
                .generate_profile();
        assert!(!cli_preset.contains("Library/Keychains"));
        assert!(cli_preset.contains("/Users/test/workspace/oos_vault"));
        assert!(cli_preset.contains("(allow network*)"));
    }
}
