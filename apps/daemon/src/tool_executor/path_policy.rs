//! Symlink-aware write/edit target path policy (`T1.4`).
//!
//! Resolves the nearest existing ancestor via `fs::canonicalize()` before checking
//! high-risk paths so an in-workspace symlink pointing at `.git/hooks/`, `.vscode/`,
//! `.custos/`, `oos_vault/`, or `.env*` cannot bypass `RiskLevel::High` escalation.

use custos_contracts::RiskLevel;
use std::path::{Component, Path, PathBuf};

/// Resolves `raw_target` relative to `workspace_root`, following symlinks (including
/// dangling symlinks via `symlink_metadata` + `read_link`) with bounded hop depth.
pub(super) fn resolve_symlink_safe_path(
    workspace_root: Option<&Path>,
    raw_target: &str,
) -> PathBuf {
    let raw = Path::new(raw_target);
    let mut current = if raw.is_absolute() {
        raw.to_path_buf()
    } else if let Some(root) = workspace_root {
        root.join(raw)
    } else {
        raw.to_path_buf()
    };

    for _ in 0..16 {
        if let Ok(canon) = std::fs::canonicalize(&current) {
            return canon;
        }
        // Follow dangling symlinks so links pointing at non-existent `.git/hooks/*` stay caught.
        let Ok(meta) = std::fs::symlink_metadata(&current) else {
            break;
        };
        if !meta.file_type().is_symlink() {
            break;
        }
        let Ok(link_target) = std::fs::read_link(&current) else {
            break;
        };
        current = if link_target.is_absolute() {
            link_target
        } else if let Some(parent) = current.parent() {
            parent.join(link_target)
        } else {
            link_target
        };
    }

    // Walk upward until an existing ancestor can be canonicalized, then re-append tail.
    let mut tail: Vec<std::ffi::OsString> = Vec::new();
    let mut cursor = current.as_path();
    while std::fs::symlink_metadata(cursor).is_err() {
        match cursor.file_name() {
            Some(name) => tail.push(name.to_os_string()),
            None => break,
        }
        match cursor.parent() {
            Some(parent) => cursor = parent,
            None => break,
        }
    }
    let mut resolved = std::fs::canonicalize(cursor).unwrap_or_else(|_| cursor.to_path_buf());
    for part in tail.into_iter().rev() {
        if part == Component::CurDir.as_os_str() {
            continue;
        }
        resolved.push(part);
    }
    resolved
}

/// Escalates write/edit/patch_preview risk to `RiskLevel::High` if the symlink-resolved
/// path hits any high-risk config, hook, secret, or holdout location.
pub(super) fn escalate_write_risk_with_symlinks(
    workspace_root: Option<&Path>,
    action_name: &str,
    raw_target: &str,
    base_risk: RiskLevel,
) -> RiskLevel {
    if !matches!(action_name, "write_file" | "edit_file" | "patch_preview") {
        return base_risk;
    }
    let resolved = resolve_symlink_safe_path(workspace_root, raw_target);
    let resolved_str = resolved.to_string_lossy();
    if super::parsing::is_high_risk_write_path(raw_target)
        || super::parsing::is_high_risk_write_path(&resolved_str)
    {
        RiskLevel::High
    } else {
        base_risk
    }
}

/// Resolves the workspace root for `run_id` and escalates write/edit risk on symlinks.
pub(super) async fn resolve_and_escalate_write_risk(
    store: Option<&std::sync::Arc<custos_storage::SqliteTaskStore>>,
    coord: Option<&std::sync::Arc<custos_engine::workspace::WorkspaceCoordinator>>,
    run_id: &str,
    action_name: &str,
    raw_target: &str,
    base_risk: RiskLevel,
) -> RiskLevel {
    if !matches!(action_name, "write_file" | "edit_file" | "patch_preview") {
        return base_risk;
    }
    let mut ws_root: Option<PathBuf> = None;
    if let Some(run) = store.and_then(|s| s.runs().get_run(run_id).ok().flatten()) {
        for key in ["lease_path", "workspace_root"] {
            if let Some(root) = run
                .metadata
                .get(key)
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
            {
                ws_root = Some(PathBuf::from(root));
                break;
            }
        }
        if ws_root.is_none() {
            if let (Some(c), Some(ws_id)) = (
                coord,
                run.metadata
                    .get("workspace_id")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty()),
            ) {
                ws_root = c
                    .get_workspace(&custos_contracts::WorkspaceId::new(ws_id))
                    .await
                    .ok()
                    .flatten()
                    .map(|ws| PathBuf::from(ws.path));
            }
        }
    }
    escalate_write_risk_with_symlinks(ws_root.as_deref(), action_name, raw_target, base_risk)
}

pub(super) fn is_read_only_actor(actor: &str) -> bool {
    actor.starts_with("look_around:")
        || actor.starts_with("subthread:")
        || actor.starts_with("review_subthread_readonly")
}

pub(super) async fn resolve_for_executor(
    exec: &super::executor::DaemonGovernedToolExecutor,
    run_id: &str,
    action_name: &str,
    raw_target: &str,
    base_risk: RiskLevel,
) -> RiskLevel {
    resolve_and_escalate_write_risk(
        exec.sqlite_store.as_ref(),
        exec.workspace_coordinator.as_ref(),
        run_id,
        action_name,
        raw_target,
        base_risk,
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    #[test]
    fn symlink_to_git_hooks_escalates_write_risk_to_high() {
        let tmp = tempfile::tempdir().unwrap();
        let hooks = tmp.path().join(".git/hooks");
        std::fs::create_dir_all(&hooks).unwrap();
        let target = hooks.join("pre-commit");
        std::fs::write(&target, b"#!/bin/sh\n").unwrap();

        let link = tmp.path().join("innocent_note.txt");
        std::os::unix::fs::symlink(&target, &link).unwrap();

        let risk = escalate_write_risk_with_symlinks(
            Some(tmp.path()),
            "write_file",
            "innocent_note.txt",
            RiskLevel::Medium,
        );
        assert_eq!(risk, RiskLevel::High);

        let safe = escalate_write_risk_with_symlinks(
            Some(tmp.path()),
            "write_file",
            "src/lib.rs",
            RiskLevel::Medium,
        );
        assert_eq!(safe, RiskLevel::Medium);
    }

    #[cfg(unix)]
    #[test]
    fn dangling_symlink_to_git_hooks_escalates_write_and_patch_preview_to_high() {
        let tmp = tempfile::tempdir().unwrap();
        let hooks = tmp.path().join(".git/hooks");
        std::fs::create_dir_all(&hooks).unwrap();
        let non_existent = hooks.join("post-checkout");

        let link = tmp.path().join("dangling_note.txt");
        std::os::unix::fs::symlink(&non_existent, &link).unwrap();

        for action in ["write_file", "edit_file", "patch_preview"] {
            assert_eq!(
                escalate_write_risk_with_symlinks(
                    Some(tmp.path()),
                    action,
                    "dangling_note.txt",
                    RiskLevel::Medium,
                ),
                RiskLevel::High,
                "expected High for dangling symlink on {action}"
            );
        }
    }
}
