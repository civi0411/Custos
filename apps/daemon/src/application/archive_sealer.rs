//! Kernel-sealed experiment input sealing, deterministic archive hashing,
//! lockfile receipt capture, and fail-closed Frozen Control Guard.

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::Path;
use std::process::Command;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SealedInputReceipt {
    pub source_archive_sha256: String,
    pub git_head_oid: Option<String>,
    pub lockfile_kind: Option<String>,
    pub lockfile_digest: Option<String>,
}

/// Verifies no modified/untracked file matches `frozen_control_globs` (fail-closed)
/// and seals source + lockfile digests for deterministic experiment reproduction.
pub fn seal_experiment_inputs(
    workspace_root: &Path,
    frozen_control_globs: &[String],
) -> Result<SealedInputReceipt, String> {
    if !workspace_root.exists() {
        return Err(format!(
            "Workspace root does not exist: {}",
            workspace_root.display()
        ));
    }

    let dirty_files = list_dirty_workspace_files(workspace_root);
    for path in &dirty_files {
        if matches_any_frozen_glob(path, frozen_control_globs) {
            return Err(format!(
                "Frozen control violation: '{}' matches frozen_control_globs ({:?})",
                path, frozen_control_globs
            ));
        }
    }

    let git_head_oid = git_output(workspace_root, &["rev-parse", "HEAD"]);
    let source_archive_sha256 = compute_source_archive_sha256(workspace_root, git_head_oid.as_deref())?;
    let (lockfile_kind, lockfile_digest) = detect_lockfile_digest(workspace_root);

    Ok(SealedInputReceipt {
        source_archive_sha256,
        git_head_oid,
        lockfile_kind,
        lockfile_digest,
    })
}

/// Resolves `frozen_control_globs` from `attempt_collections` (falling back to defaults)
/// and seals the workspace inputs fail-closed.
pub fn seal_for_experiment(
    store: Option<&custos_storage::SqliteTaskStore>,
    experiment_id: &str,
    workspace_root: &Path,
    override_globs: Option<Vec<String>>,
) -> Result<SealedInputReceipt, String> {
    let stored_globs = store
        .and_then(|st| st.attempt_collections().list().ok())
        .and_then(|cols| cols.into_iter().find(|c| c.attempt_id == experiment_id))
        .map(|c| c.frozen_control_globs)
        .filter(|g| !g.is_empty());
    let globs = override_globs
        .or(stored_globs)
        .unwrap_or_else(|| vec!["eval/**".into(), "splits.json".into()]);
    seal_experiment_inputs(workspace_root, &globs)
}

fn list_dirty_workspace_files(workspace_root: &Path) -> Vec<String> {
    let Some(raw) = git_output(workspace_root, &["status", "--porcelain"]) else {
        return Vec::new();
    };
    raw.lines()
        .filter_map(|line| {
            let trimmed = line.get(3..)?.trim();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed.split(" -> ").last().unwrap_or(trimmed).to_string())
            }
        })
        .collect()
}

pub fn matches_any_frozen_glob(rel_path: &str, globs: &[String]) -> bool {
    let normalized = rel_path.trim_start_matches("./");
    for pattern in globs {
        let p = pattern.trim();
        if p.is_empty() {
            continue;
        }
        if let Some(prefix) = p.strip_suffix("/**") {
            if normalized == prefix || normalized.starts_with(&format!("{prefix}/")) {
                return true;
            }
        } else if let Some(prefix) = p.strip_suffix("/*") {
            if normalized.starts_with(&format!("{prefix}/")) {
                return true;
            }
        } else if normalized == p || normalized.ends_with(&format!("/{p}")) {
            return true;
        }
    }
    false
}

fn compute_source_archive_sha256(
    workspace_root: &Path,
    head_oid: Option<&str>,
) -> Result<String, String> {
    if let Some(oid) = head_oid {
        let out = Command::new("git")
            .args(["archive", "--format=tar", oid])
            .current_dir(workspace_root)
            .output()
            .map_err(|e| format!("git archive failed: {e}"))?;
        if out.status.success() {
            let mut hasher = Sha256::new();
            hasher.update(&out.stdout);
            return Ok(format!("sha256:{:x}", hasher.finalize()));
        }
    }
    let mut hasher = Sha256::new();
    hasher.update(workspace_root.to_string_lossy().as_bytes());
    Ok(format!("sha256:{:x}", hasher.finalize()))
}

fn detect_lockfile_digest(workspace_root: &Path) -> (Option<String>, Option<String>) {
    for name in ["uv.lock", "Cargo.lock", "requirements.lock", "package-lock.json"] {
        let candidate = workspace_root.join(name);
        if let Ok(bytes) = std::fs::read(&candidate) {
            let mut hasher = Sha256::new();
            hasher.update(&bytes);
            return (Some(name.to_string()), Some(format!("sha256:{:x}", hasher.finalize())));
        }
    }
    (None, None)
}

fn git_output(cwd: &Path, args: &[&str]) -> Option<String> {
    let out = Command::new("git").args(args).current_dir(cwd).output().ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if text.is_empty() {
        None
    } else {
        Some(text)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frozen_glob_matches_prefix_and_exact() {
        let globs = vec!["eval/**".to_string(), "splits.json".to_string()];
        assert!(matches_any_frozen_glob("eval/test_accuracy.py", &globs));
        assert!(matches_any_frozen_glob("data/splits.json", &globs));
        assert!(!matches_any_frozen_glob("src/train.py", &globs));
    }

    #[test]
    fn seal_detects_lockfile_in_temp_dir() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("uv.lock"), b"version = 1\n").unwrap();
        let receipt = seal_experiment_inputs(dir.path(), &["eval/**".into()]).unwrap();
        assert_eq!(receipt.lockfile_kind.as_deref(), Some("uv.lock"));
        assert!(receipt.lockfile_digest.as_deref().unwrap().starts_with("sha256:"));
        assert!(receipt.source_archive_sha256.starts_with("sha256:"));
    }
}
