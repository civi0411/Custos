//! Runtime Storage, CAS Quota, Stale Scratch, and Clean Worktree Reaper (SADE R8 §6.8).
//!
//! Enforces user-configurable `storage.cas_quota_mb` and `storage.worktree_ttl_hours` policies.
//! Never deletes any Git worktree with uncommitted changes, untracked files, or an active run/task.

use custos_storage::SqliteTaskStore;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub(crate) struct RuntimeReapReport {
    pub scratch_entries_removed: usize,
    pub worktrees_reaped: usize,
    pub dirty_worktrees_skipped: usize,
    pub cas_bytes_reclaimed: u64,
}

pub(crate) async fn reap_stale_runtime_storage(
    store: &Arc<SqliteTaskStore>,
    custos_home: &Path,
) -> RuntimeReapReport {
    let st = store.clone();
    let home_owned = custos_home.to_path_buf();
    let Ok((
        worktree_ttl_hours,
        scratch_removed,
        cas_reclaimed,
        active_ws_ids,
        active_ws_paths,
        active_task_ids,
        registered_workspaces,
    )) = tokio::task::spawn_blocking(move || {
        let settings = st.get_settings().unwrap_or_default();
        let cas_quota_mb = settings
            .get("storage.cas_quota_mb")
            .and_then(|v| v.parse::<u64>().ok())
            .unwrap_or(2048);
        let worktree_ttl_hours = settings
            .get("storage.worktree_ttl_hours")
            .and_then(|v| v.parse::<u64>().ok())
            .unwrap_or(24);

        let cas_dir = home_owned.join("artifacts");
        let cas_reclaimed = custos_storage::FsArtifactStore::new(cas_dir)
            .enforce_quota_bytes(cas_quota_mb.saturating_mul(1024 * 1024))
            .unwrap_or(0);

        let scratch_dir = home_owned.join("runtime").join("scratch");
        let scratch_cutoff = SystemTime::now()
            .checked_sub(Duration::from_secs(24 * 3600))
            .unwrap_or(UNIX_EPOCH);
        let scratch_removed = prune_stale_scratch_children(&scratch_dir, scratch_cutoff);

        let mut active_ws_ids = HashSet::new();
        let mut active_ws_paths = HashSet::new();
        let mut active_task_ids = HashSet::new();

        if let Ok(runs) = st.runs().list_all_runs() {
            for r in runs {
                if !r.status.is_terminal() {
                    active_task_ids.insert(r.task_id);
                    if let Some(ws_id) = r.metadata.get("workspace_id").and_then(|v| v.as_str()) {
                        active_ws_ids.insert(ws_id.to_string());
                    }
                    for key in ["workspace_root", "lease_path"] {
                        if let Some(p) = r.metadata.get(key).and_then(|v| v.as_str()) {
                            let pb = PathBuf::from(p);
                            active_ws_paths.insert(pb.canonicalize().unwrap_or(pb));
                        }
                    }
                }
            }
        }
        if let Ok(tasks) = st.list_tasks() {
            for t in tasks {
                if matches!(
                    t.status,
                    custos_contracts::TaskStatus::Queued
                        | custos_contracts::TaskStatus::Running
                        | custos_contracts::TaskStatus::Blocked
                ) {
                    active_task_ids.insert(t.id);
                }
            }
        }

        let registered = st.workspaces().list_workspaces().unwrap_or_default();
        (
            worktree_ttl_hours,
            scratch_removed,
            cas_reclaimed,
            active_ws_ids,
            active_ws_paths,
            active_task_ids,
            registered,
        )
    })
    .await
    else {
        return RuntimeReapReport::default();
    };

    let mut report = RuntimeReapReport {
        scratch_entries_removed: scratch_removed,
        cas_bytes_reclaimed: cas_reclaimed,
        ..Default::default()
    };

    let worktrees_root = custos_home.join("worktrees");
    if !worktrees_root.exists() {
        return report;
    }
    let canon_wt_root = worktrees_root
        .canonicalize()
        .unwrap_or_else(|_| worktrees_root.clone());
    let ttl_cutoff = SystemTime::now()
        .checked_sub(Duration::from_secs(
            worktree_ttl_hours.max(1).saturating_mul(3600),
        ))
        .unwrap_or(UNIX_EPOCH);

    let coordinator = custos_engine::workspace::WorkspaceCoordinator::new(
        store.clone(),
        Arc::new(custos_integrations::workspace::LocalWorkspaceProvider::new()),
    );

    let mut handled_paths = HashSet::new();
    for ws in registered_workspaces {
        if ws.status == custos_contracts::WorkspaceStatus::Archived {
            continue;
        }
        let ws_path = PathBuf::from(&ws.path);
        let canon_ws = ws_path.canonicalize().unwrap_or_else(|_| ws_path.clone());
        if !canon_ws.starts_with(&canon_wt_root) && !ws_path.starts_with(&worktrees_root) {
            continue;
        }
        handled_paths.insert(canon_ws.clone());

        if active_ws_ids.contains(ws.id.as_str())
            || active_ws_paths.contains(&canon_ws)
            || ws
                .owner_task_id
                .as_ref()
                .is_some_and(|tid| active_task_ids.contains(tid))
        {
            continue;
        }
        if !is_path_older_than(&ws_path, ttl_cutoff) {
            continue;
        }
        match custos_integrations::host::workspace::git_ops::is_working_tree_clean(&ws_path).await {
            Ok(true) => {
                if coordinator
                    .archive_workspace_with_force(&ws.id, true, false)
                    .await
                    .is_ok()
                {
                    report.worktrees_reaped += 1;
                }
            }
            Ok(false) => {
                report.dirty_worktrees_skipped += 1;
            }
            Err(_) => {}
        }
    }

    for candidate in discover_unregistered_worktree_dirs(&worktrees_root) {
        let canon = candidate
            .canonicalize()
            .unwrap_or_else(|_| candidate.clone());
        if handled_paths.contains(&canon) || active_ws_paths.contains(&canon) {
            continue;
        }
        if !is_path_older_than(&candidate, ttl_cutoff) {
            continue;
        }
        match custos_integrations::host::workspace::git_ops::is_working_tree_clean(&candidate).await
        {
            Ok(true) => {
                if std::fs::remove_dir_all(&candidate).is_ok() {
                    report.worktrees_reaped += 1;
                }
            }
            Ok(false) => {
                report.dirty_worktrees_skipped += 1;
            }
            Err(_) => {}
        }
    }

    report
}

fn prune_stale_scratch_children(scratch_dir: &Path, cutoff: SystemTime) -> usize {
    let Ok(entries) = std::fs::read_dir(scratch_dir) else {
        return 0;
    };
    let mut removed = 0;
    for entry in entries.flatten() {
        let path = entry.path();
        if !is_path_older_than(&path, cutoff) {
            continue;
        }
        let ok = if path.is_dir() {
            std::fs::remove_dir_all(&path).is_ok()
        } else {
            std::fs::remove_file(&path).is_ok()
        };
        if ok {
            removed += 1;
        }
    }
    removed
}

fn is_path_older_than(path: &Path, cutoff: SystemTime) -> bool {
    std::fs::metadata(path)
        .and_then(|m| m.modified())
        .is_ok_and(|mtime| mtime <= cutoff)
}

fn discover_unregistered_worktree_dirs(worktrees_root: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    let Ok(level1) = std::fs::read_dir(worktrees_root) else {
        return out;
    };
    for entry1 in level1.flatten() {
        let p1 = entry1.path();
        if !p1.is_dir() {
            continue;
        }
        if p1.join(".git").exists() {
            out.push(p1);
            continue;
        }
        let Ok(level2) = std::fs::read_dir(&p1) else {
            continue;
        };
        for entry2 in level2.flatten() {
            let p2 = entry2.path();
            if p2.is_dir() && p2.join(".git").exists() {
                out.push(p2);
            }
        }
    }
    out
}
