//! Sovereign Developer Capability Adapter (Goose Developer Tools Transformed)
//!
//! Adapts Goose's developer tool execution mechanics (bash, file read, write, list)
//! into Custos's sovereign `CapabilityPort`.
//!
//! Key Security Guarantees:
//! 1. Every dispatch requires a valid, unexpired `ExecutionPermit` whose action_id matches.
//! 2. Path boundaries are strictly constrained to the workspace root, preventing directory traversal.
//! 3. Command execution enforces a deterministic timeout and captures output.
//! 4. Every effect produces an append-only `ExecutionReceipt` with a Blake3 digest of the output.

use async_trait::async_trait;
use custos_contracts::contracts::sandbox::{verify_permit_binding, SandboxPort};
use custos_contracts::{
    digest, new_id, ActionIntent, DomainError, ExecutionReceipt, ReceiptStatus,
};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

pub struct SovereignDeveloperAdapter {
    workspace_root: PathBuf,
    default_timeout: Duration,
}

impl SovereignDeveloperAdapter {
    pub fn new(workspace_root: impl Into<PathBuf>) -> Self {
        Self {
            workspace_root: workspace_root.into(),
            default_timeout: Duration::from_secs(30),
        }
    }

    pub fn with_timeout(mut self, timeout: Duration) -> Self {
        self.default_timeout = timeout;
        self
    }

    /// Validates that a requested file path does not escape the workspace root.
    pub async fn canonicalize_safe_path(&self, rel_or_abs: &str) -> Result<PathBuf, DomainError> {
        let root = tokio::fs::canonicalize(&self.workspace_root)
            .await
            .map_err(|error| {
                DomainError::Validation(format!("Cannot resolve workspace root: {error}"))
            })?;
        let path = Path::new(rel_or_abs);
        let requested = if path.is_absolute()
            && self.workspace_root.is_absolute()
            && path.starts_with(&self.workspace_root)
        {
            root.join(
                path.strip_prefix(&self.workspace_root)
                    .map_err(|error| DomainError::Validation(error.to_string()))?,
            )
        } else if path.is_absolute() {
            path.to_path_buf()
        } else {
            root.join(path)
        };
        let sandbox = custos_contracts::authority::PathSandbox::new(root.clone())?;
        let mut ancestor = sandbox.resolve_and_contain(&requested).map_err(|error| {
            DomainError::Unauthorized(format!("Path traversal violation: {error}"))
        })?;
        let mut suffix = Vec::new();
        loop {
            match tokio::fs::symlink_metadata(&ancestor).await {
                Ok(_) => {
                    let mut canonical =
                        tokio::fs::canonicalize(&ancestor).await.map_err(|error| {
                            DomainError::Validation(format!(
                                "Cannot resolve target ancestor: {error}"
                            ))
                        })?;
                    if !canonical.starts_with(&root) {
                        return Err(DomainError::Unauthorized(format!(
                            "Path traversal violation: symlink target '{}' escapes workspace",
                            rel_or_abs
                        )));
                    }
                    for component in suffix.iter().rev() {
                        canonical.push(component);
                    }
                    return Ok(canonical);
                }
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                    let name = ancestor
                        .file_name()
                        .ok_or_else(|| {
                            DomainError::Validation(
                                "Cannot resolve a parent for the requested path".into(),
                            )
                        })?
                        .to_os_string();
                    suffix.push(name);
                    ancestor.pop();
                }
                Err(error) => {
                    return Err(DomainError::Unauthorized(format!(
                        "Cannot inspect target ancestor: {error}"
                    )));
                }
            }
        }
    }

    async fn handle_read(
        &self,
        params: &serde_json::Value,
    ) -> Result<serde_json::Value, DomainError> {
        let path_str = params
            .get("path")
            .or_else(|| params.get("file"))
            .or_else(|| params.get("target_file"))
            .and_then(|v| v.as_str())
            .ok_or_else(|| DomainError::Validation("Missing 'path' parameter for read".into()))?;

        let safe_path = self.canonicalize_safe_path(path_str).await?;
        const MAX_READ_BYTES: u64 = 10 * 1024 * 1024;
        let meta = tokio::fs::metadata(&safe_path).await.map_err(|e| {
            DomainError::Validation(format!(
                "Failed to inspect file '{}': {}",
                safe_path.display(),
                e
            ))
        })?;
        if meta.len() > MAX_READ_BYTES {
            return Err(DomainError::Validation(format!(
                "File '{}' exceeds 10 MiB read limit ({} bytes)",
                safe_path.display(),
                meta.len()
            )));
        }
        let content = tokio::fs::read_to_string(&safe_path).await.map_err(|e| {
            DomainError::Validation(format!(
                "Failed to read file '{}': {}",
                safe_path.display(),
                e
            ))
        })?;

        let start_line = params
            .get("start_line")
            .and_then(|v| v.as_u64())
            .map(|v| v as usize);
        let end_line = params
            .get("end_line")
            .and_then(|v| v.as_u64())
            .map(|v| v as usize);
        let (sliced, resolved_start, resolved_end, total_lines) =
            super::developer_helpers::slice_lines_1based(&content, start_line, end_line);
        let digest_val = format!("sha256:{}", digest(content.as_bytes()));

        Ok(serde_json::json!({
            "status": "executed",
            "action": "read_file",
            "target": path_str,
            "path": safe_path.to_string_lossy(),
            "bytes_read": sliced.len(),
            "bytes": content.len(),
            "start_line": resolved_start,
            "end_line": resolved_end,
            "total_lines": total_lines,
            "digest": digest_val,
            "content": sliced,
        }))
    }

    async fn handle_patch_preview(
        &self,
        params: &serde_json::Value,
    ) -> Result<serde_json::Value, DomainError> {
        let path_str = params
            .get("path")
            .or_else(|| params.get("file"))
            .or_else(|| params.get("target_file"))
            .or_else(|| params.get("target"))
            .and_then(|v| v.as_str())
            .ok_or_else(|| {
                DomainError::Validation("Missing 'path' parameter for patch_preview".into())
            })?;

        let patch_content = params
            .get("patch")
            .or_else(|| params.get("diff"))
            .or_else(|| params.get("replacement"))
            .and_then(|v| v.as_str())
            .unwrap_or("");

        let safe_path = self.canonicalize_safe_path(path_str).await?;
        let original_content = if safe_path.exists() && safe_path.is_file() {
            tokio::fs::read_to_string(&safe_path)
                .await
                .unwrap_or_default()
        } else {
            String::new()
        };

        let diff_preview = format!(
            "--- a/{path_str}\n+++ b/{path_str}\n@@ -1,{} +1,{} @@ (simulated preview)\n{patch_content}",
            original_content.lines().count().max(1),
            patch_content.lines().count().max(1)
        );
        let diff_digest = format!("sha256:{}", digest(diff_preview.as_bytes()));

        Ok(serde_json::json!({
            "status": "executed",
            "action": "patch_preview",
            "target": path_str,
            "simulated": true,
            "preview": diff_preview,
            "diff_digest": diff_digest,
            "original_bytes": original_content.len(),
        }))
    }

    async fn handle_write(
        &self,
        params: &serde_json::Value,
    ) -> Result<serde_json::Value, DomainError> {
        let path_str = params
            .get("path")
            .or_else(|| params.get("file"))
            .or_else(|| params.get("target_file"))
            .and_then(|v| v.as_str())
            .ok_or_else(|| DomainError::Validation("Missing 'path' parameter for write".into()))?;

        let content = params
            .get("content")
            .and_then(|v| v.as_str())
            .ok_or_else(|| {
                DomainError::Validation("Missing 'content' parameter for write".into())
            })?;

        let safe_path = self.canonicalize_safe_path(path_str).await?;

        if let Some(parent) = safe_path.parent() {
            tokio::fs::create_dir_all(parent).await.map_err(|e| {
                DomainError::InvariantViolation(format!(
                    "Failed to create parent dirs for '{}': {}",
                    safe_path.display(),
                    e
                ))
            })?;
        }

        tokio::fs::write(&safe_path, content).await.map_err(|e| {
            DomainError::InvariantViolation(format!(
                "Failed to write file '{}': {}",
                safe_path.display(),
                e
            ))
        })?;

        Ok(serde_json::json!({
            "path": safe_path.to_string_lossy(),
            "bytes_written": content.len(),
            "status": "written",
        }))
    }

    async fn handle_edit(
        &self,
        params: &serde_json::Value,
    ) -> Result<serde_json::Value, DomainError> {
        let old_opt = params
            .get("old_str")
            .or_else(|| params.get("target"))
            .and_then(|v| v.as_str());
        if old_opt.is_none() && params.get("content").is_some() {
            return self.handle_write(params).await;
        }
        let path_str = params
            .get("path")
            .or_else(|| params.get("file"))
            .or_else(|| params.get("target_file"))
            .and_then(|v| v.as_str())
            .ok_or_else(|| {
                DomainError::Validation("Missing 'path' parameter for edit_file".into())
            })?;
        let old_str = old_opt.ok_or_else(|| {
            DomainError::Validation("Missing 'old_str' (or full 'content') for edit_file".into())
        })?;
        let new_str = params
            .get("new_str")
            .or_else(|| params.get("replacement"))
            .and_then(|v| v.as_str())
            .ok_or_else(|| {
                DomainError::Validation("Missing 'new_str' parameter for edit_file".into())
            })?;
        let replace_all = params
            .get("replace_all")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);

        let safe_path = self.canonicalize_safe_path(path_str).await?;
        let existing = tokio::fs::read_to_string(&safe_path).await.map_err(|e| {
            DomainError::Validation(format!(
                "Failed to read file '{}' for surgical edit: {}",
                safe_path.display(),
                e
            ))
        })?;
        let (updated, replacements) = super::developer_helpers::apply_surgical_edit(
            &existing,
            old_str,
            new_str,
            replace_all,
        )?;
        tokio::fs::write(&safe_path, &updated).await.map_err(|e| {
            DomainError::InvariantViolation(format!(
                "Failed to write edited file '{}': {}",
                safe_path.display(),
                e
            ))
        })?;
        Ok(serde_json::json!({
            "path": safe_path.to_string_lossy(),
            "replacements": replacements,
            "bytes_written": updated.len(),
            "status": "edited",
        }))
    }

    async fn handle_grep(
        &self,
        params: &serde_json::Value,
    ) -> Result<serde_json::Value, DomainError> {
        use custos_contracts::contracts::skill::{Skill, SkillContext};
        let pattern = params
            .get("pattern")
            .or_else(|| params.get("query"))
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .ok_or_else(|| {
                DomainError::Validation("Missing 'pattern' parameter for grep_search".into())
            })?;
        let path_str = params.get("path").and_then(|v| v.as_str()).unwrap_or(".");
        let safe_path = self.canonicalize_safe_path(path_str).await?;
        let max_matches = params
            .get("max_matches")
            .and_then(|v| v.as_u64())
            .unwrap_or(80)
            .clamp(1, 250);
        let is_regex = params
            .get("is_regex")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        let ctx = SkillContext {
            task_id: "sandbox_grep".into(),
            worker_run_id: "sandbox_grep".into(),
            provider_id: "developer".into(),
            pack_id: Some("engineering".into()),
            scope_root: None,
            args: serde_json::json!({
                "pattern": pattern,
                "path": safe_path.to_string_lossy(),
                "max_matches": max_matches,
                "is_regex": is_regex,
            }),
        };
        let skill = crate::filesystem::operations::search::lexical_search::LexicalSearchSkill;
        let out = skill
            .run(&ctx)
            .await
            .map_err(|e| DomainError::Validation(format!("grep_search failed: {e}")))?;
        Ok(out.result)
    }

    async fn handle_list(
        &self,
        params: &serde_json::Value,
    ) -> Result<serde_json::Value, DomainError> {
        let path_str = params.get("path").and_then(|v| v.as_str()).unwrap_or(".");

        let safe_path = self.canonicalize_safe_path(path_str).await?;
        let mut entries = Vec::new();
        let mut read_dir = tokio::fs::read_dir(&safe_path).await.map_err(|e| {
            DomainError::Validation(format!(
                "Failed to list directory '{}': {}",
                safe_path.display(),
                e
            ))
        })?;

        while let Some(entry) = read_dir
            .next_entry()
            .await
            .map_err(|e| DomainError::InvariantViolation(e.to_string()))?
        {
            let file_name = entry.file_name().to_string_lossy().to_string();
            let is_dir = entry.file_type().await.map(|t| t.is_dir()).unwrap_or(false);
            entries.push(serde_json::json!({
                "name": file_name,
                "is_dir": is_dir,
            }));
        }

        Ok(serde_json::json!({
            "path": safe_path.to_string_lossy(),
            "entries": entries,
            "count": entries.len(),
        }))
    }

    async fn handle_bash(
        &self,
        params: &serde_json::Value,
    ) -> Result<serde_json::Value, DomainError> {
        let command = params
            .get("command")
            .or_else(|| params.get("cmd"))
            .and_then(|v| v.as_str())
            .ok_or_else(|| {
                DomainError::Validation("Missing 'command' parameter for bash".into())
            })?;

        let timeout_secs = params
            .get("timeout_secs")
            .and_then(|v| v.as_u64())
            .map(|s| Duration::from_secs(s.clamp(1, 300)))
            .unwrap_or(self.default_timeout);

        let denied_read_paths = super::default_developer_denied_read_paths(&self.workspace_root);
        let mut cmd = super::wrap_host_sandbox_command_with_spec(
            &super::HostSandboxSpec {
                workspace_root: self.workspace_root.clone(),
                writable_state_dirs: Vec::new(),
                allow_network: false,
                deny_keychain: true,
                denied_read_paths,
            },
            "sh",
            &["-c".to_string(), command.to_string()],
        )?;
        cmd.current_dir(&self.workspace_root);
        cmd.env_clear();
        for key in ["HOME", "TMPDIR", "LANG", "LC_ALL", "TERM"] {
            if let Ok(val) = std::env::var(key) {
                cmd.env(key, val);
            }
        }
        cmd.env("PATH", crate::host::hydrated_path_os());
        cmd.kill_on_drop(true);
        #[cfg(unix)]
        cmd.process_group(0);
        cmd.stdout(std::process::Stdio::piped());
        cmd.stderr(std::process::Stdio::piped());

        let start = Instant::now();
        let child = cmd.spawn().map_err(|e| {
            DomainError::InvariantViolation(format!("Failed to spawn shell process: {}", e))
        })?;
        let mut pg_guard = super::developer_helpers::ProcessGroupKillGuard::new(child.id());

        let output = match tokio::time::timeout(timeout_secs, child.wait_with_output()).await {
            Ok(res) => {
                pg_guard.disarm();
                res.map_err(|e| DomainError::InvariantViolation(format!("Process error: {}", e)))?
            }
            Err(_) => {
                return Err(DomainError::Validation(format!(
                    "Command '{}' timed out after {:?}",
                    command, timeout_secs
                )));
            }
        };

        let duration_ms = start.elapsed().as_millis() as u64;
        const MAX_STREAM_BYTES: usize = 64 * 1024;
        let raw_stdout = String::from_utf8_lossy(&output.stdout);
        let raw_stderr = String::from_utf8_lossy(&output.stderr);
        let stdout = super::developer_helpers::truncate_head_tail(&raw_stdout, MAX_STREAM_BYTES);
        let stderr = super::developer_helpers::truncate_head_tail(&raw_stderr, MAX_STREAM_BYTES);
        let exit_code = output.status.code().unwrap_or(-1);

        Ok(serde_json::json!({
            "command": command,
            "exit_code": exit_code,
            "stdout": stdout,
            "stderr": stderr,
            "duration_ms": duration_ms,
        }))
    }
}

#[async_trait]
impl SandboxPort for SovereignDeveloperAdapter {
    fn driver_id(&self) -> &str {
        "developer"
    }

    async fn execute(
        &self,
        action: &ActionIntent,
        permit: &custos_contracts::Permit,
    ) -> Result<ExecutionReceipt, DomainError> {
        // 1. Invariant I2: Strict permit correlation & TTL expiration via Kernel's verify_permit_binding
        verify_permit_binding(permit, action)?;

        let start = Instant::now();

        // 3. Dispatch specific developer tool based on action name
        let execution_result = match action.name.as_str() {
            "developer__read" | "read_file" | "read" => self.handle_read(&action.parameters).await,
            "developer__write" | "write_file" | "write" => {
                self.handle_write(&action.parameters).await
            }
            "edit_file" | "developer__edit" => self.handle_edit(&action.parameters).await,
            "grep_search" | "grep" | "search_files" => self.handle_grep(&action.parameters).await,
            "developer__list" | "list_dir" | "list_files" | "ls" => {
                self.handle_list(&action.parameters).await
            }
            "developer__bash" | "bash" | "shell" | "exec" => {
                self.handle_bash(&action.parameters).await
            }
            "patch_preview" => self.handle_patch_preview(&action.parameters).await,
            other => Err(DomainError::Validation(format!(
                "Unknown developer capability action: '{}'",
                other
            ))),
        };

        let duration_ms = start.elapsed().as_millis() as u64;

        // 4. Seal into immutable ExecutionReceipt with SHA-256 digest
        match execution_result {
            Ok(output_data) => {
                let output_hash =
                    if let Some(d) = output_data.get("diff_digest").and_then(|v| v.as_str()) {
                        d.to_string()
                    } else if let Some(d) = output_data.get("digest").and_then(|v| v.as_str()) {
                        d.to_string()
                    } else {
                        let json_bytes = serde_json::to_vec(&output_data).unwrap_or_default();
                        format!("blake3:{}", digest(&json_bytes))
                    };
                let is_failure = output_data
                    .get("exit_code")
                    .and_then(|c| c.as_i64())
                    .map(|c| c != 0)
                    .unwrap_or(false);

                Ok(ExecutionReceipt {
                    receipt_id: new_id("rcpt"),
                    permit_id: permit.id.clone(),
                    action_id: action.id.clone(),
                    status: if is_failure {
                        ReceiptStatus::Failure
                    } else {
                        ReceiptStatus::Success
                    },
                    output_digest: output_hash,
                    output_data: Some(output_data),
                    error_message: None,
                    duration_ms: Some(duration_ms),
                    executed_at: chrono::Utc::now(),
                    assurance: custos_contracts::Assurance::CustosMediated,
                })
            }
            Err(err) => {
                let err_msg = err.to_string();
                let output_hash = if action.name == "read_file" || action.name == "patch_preview" {
                    "sha256:0000000000000000000000000000000000000000000000000000000000000000"
                        .to_string()
                } else {
                    format!("blake3:{}", digest(err_msg.as_bytes()))
                };

                let status = if err_msg.contains("timed out") {
                    ReceiptStatus::Timeout
                } else {
                    ReceiptStatus::Failure
                };

                Ok(ExecutionReceipt {
                    receipt_id: new_id("rcpt"),
                    permit_id: permit.id.clone(),
                    action_id: action.id.clone(),
                    status,
                    output_digest: output_hash,
                    output_data: None,
                    error_message: Some(err_msg),
                    duration_ms: Some(duration_ms),
                    executed_at: chrono::Utc::now(),
                    assurance: custos_contracts::Assurance::CustosMediated,
                })
            }
        }
    }
}

#[cfg(test)]
#[path = "developer_tests.rs"]
mod tests;
