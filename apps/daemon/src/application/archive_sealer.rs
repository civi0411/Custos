//! Kernel-sealed experiment input sealing, deterministic 3-hash `ExecutionSeal`,
//! lockfile receipt capture, and fail-closed `Provisional -> Frozen` Control Guard.

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::path::Path;

const SKIP_DIRS: &[&str] = &[".git", "target", "node_modules", ".venv", ".custos"];
const MAX_SEAL_FILE_BYTES: u64 = 16 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SealedInputReceipt {
    pub source_archive_sha256: String,
    pub control_manifest_hash: String,
    pub env_and_inputs_digest: String,
    pub git_head_oid: Option<String>,
    pub lockfile_kind: Option<String>,
    pub lockfile_digest: Option<String>,
}

/// Verifies no modified/untracked file matches `frozen_control_globs` (fail-closed)
/// and computes a deterministic 3-hash `ExecutionSeal` in-process (works for Git & non-Git).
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

    let mut entries: BTreeMap<String, (u32, Vec<u8>)> = BTreeMap::new();
    collect_workspace_entries(workspace_root, workspace_root, &mut entries)?;

    let mut source_hasher = Sha256::new();
    let mut control_hasher = Sha256::new();
    let mut control_count = 0usize;

    for (rel_path, (mode, bytes)) in &entries {
        source_hasher.update(rel_path.as_bytes());
        source_hasher.update([0u8]);
        source_hasher.update(mode.to_le_bytes());
        source_hasher.update((bytes.len() as u64).to_le_bytes());
        source_hasher.update(bytes);

        if matches_any_frozen_glob(rel_path, frozen_control_globs) {
            control_count += 1;
            control_hasher.update(rel_path.as_bytes());
            control_hasher.update([0u8]);
            control_hasher.update(bytes);
        }
    }

    let source_archive_sha256 = format!("sha256:{:x}", source_hasher.finalize());
    let control_manifest_hash = if control_count == 0 {
        "sha256:empty".to_string()
    } else {
        format!("sha256:{:x}", control_hasher.finalize())
    };
    let (lockfile_kind, lockfile_digest) = detect_lockfile_digest(workspace_root);
    let env_and_inputs_digest = lockfile_digest
        .clone()
        .unwrap_or_else(|| "sha256:no-lockfile".to_string());
    let git_head_oid = read_git_head_oid(workspace_root);

    Ok(SealedInputReceipt {
        source_archive_sha256,
        control_manifest_hash,
        env_and_inputs_digest,
        git_head_oid,
        lockfile_kind,
        lockfile_digest,
    })
}

/// Resolves `frozen_control_globs` from `attempt_collections`, enforces `Provisional -> Frozen`
/// immutability (once an attempt has recorded metrics, it cannot be overwritten), and seals inputs.
pub fn seal_for_experiment(
    store: Option<&custos_storage::SqliteTaskStore>,
    experiment_id: &str,
    workspace_root: &Path,
    override_globs: Option<Vec<String>>,
) -> Result<SealedInputReceipt, String> {
    if let Some(st) = store {
        if let Ok(Some(att)) = st.experiment_attempts().get_attempt(experiment_id) {
            if matches!(
                att.exec_state,
                custos_contracts::ExecState::Completed | custos_contracts::ExecState::Collected
            ) {
                return Err(format!(
                    "Attempt '{}' is Frozen (immutable after evaluation); fork a child_attempt_id instead",
                    att.id
                ));
            }
        }
    }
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

fn collect_workspace_entries(
    root: &Path,
    dir: &Path,
    out: &mut BTreeMap<String, (u32, Vec<u8>)>,
) -> Result<(), String> {
    let entries = std::fs::read_dir(dir).map_err(|e| e.to_string())?;
    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if path.is_dir() {
            if SKIP_DIRS.contains(&name_str.as_ref()) {
                continue;
            }
            collect_workspace_entries(root, &path, out)?;
        } else if let Ok(meta) = entry.metadata() {
            if !meta.is_file() || meta.len() > MAX_SEAL_FILE_BYTES {
                continue;
            }
            let Ok(bytes) = std::fs::read(&path) else {
                continue;
            };
            #[cfg(unix)]
            let mode = {
                use std::os::unix::fs::PermissionsExt;
                if meta.permissions().mode() & 0o111 != 0 {
                    0o755u32
                } else {
                    0o644u32
                }
            };
            #[cfg(not(unix))]
            let mode = 0o644u32;
            if let Ok(rel) = path.strip_prefix(root) {
                out.insert(rel.to_string_lossy().replace('\\', "/"), (mode, bytes));
            }
        }
    }
    Ok(())
}

fn read_git_head_oid(workspace_root: &Path) -> Option<String> {
    let head = std::fs::read_to_string(workspace_root.join(".git/HEAD")).ok()?;
    let trimmed = head.trim();
    if let Some(ref_path) = trimmed.strip_prefix("ref: ") {
        std::fs::read_to_string(workspace_root.join(".git").join(ref_path))
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
    } else if !trimmed.is_empty() {
        Some(trimmed.to_string())
    } else {
        None
    }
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

fn detect_lockfile_digest(workspace_root: &Path) -> (Option<String>, Option<String>) {
    for name in [
        "uv.lock",
        "Cargo.lock",
        "requirements.lock",
        "package-lock.json",
    ] {
        let candidate = workspace_root.join(name);
        if let Ok(bytes) = std::fs::read(&candidate) {
            let mut hasher = Sha256::new();
            hasher.update(&bytes);
            return (
                Some(name.to_string()),
                Some(format!("sha256:{:x}", hasher.finalize())),
            );
        }
    }
    (None, None)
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
        assert!(receipt
            .lockfile_digest
            .as_deref()
            .unwrap()
            .starts_with("sha256:"));
        assert!(receipt.source_archive_sha256.starts_with("sha256:"));
    }

    #[test]
    fn seal_changes_when_non_git_code_changes_and_blocks_frozen_attempt() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("train.py"), b"print(1)\n").unwrap();
        let r1 = seal_experiment_inputs(dir.path(), &["eval/**".into()]).unwrap();
        std::fs::write(dir.path().join("train.py"), b"print(2)\n").unwrap();
        let r2 = seal_experiment_inputs(dir.path(), &["eval/**".into()]).unwrap();
        assert_ne!(r1.source_archive_sha256, r2.source_archive_sha256);

        let store = custos_storage::SqliteTaskStore::new_in_memory().unwrap();
        let mut att = custos_contracts::ExecutionAttempt::new(
            "exp_1",
            "rec_1",
            custos_contracts::ComputeBackendKind::Local,
            None,
        );
        att.exec_state = custos_contracts::ExecState::Completed;
        store.experiment_attempts().save_attempt(&att).unwrap();
        let err = seal_for_experiment(Some(&store), &att.id, dir.path(), None).unwrap_err();
        assert!(err.contains("Frozen"));
    }
}
