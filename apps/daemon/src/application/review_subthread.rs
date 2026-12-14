//! Delta-grade Review Plane RPCs:
//! - `v1.review.blame.resolve` (3-tier rebase-resistant Agent Blame)
//! - `v1.review.units.list` (CSI1 Semantic Review Units + test-tampering audit)
//! - `v1.review.subthread.fork` / `apply` / `discard` (isolated detached git worktrees)

use crate::api::{ApiRequest, ApiResponse, LocalApiDispatcher};
use custos_contracts::{new_id, resolve_line_blame, DomainError};
use std::path::{Component, Path, PathBuf};
use std::process::Command;

impl LocalApiDispatcher {
    pub(crate) async fn handle_review_and_subthread(&self, req: ApiRequest) -> ApiResponse {
        match req.method.as_str() {
            "v1.review.blame.resolve" => self.handle_blame_resolve(req).await,
            "v1.review.units.list" => self.handle_review_units_list(req).await,
            "v1.review.subthread.fork" => self.handle_subthread_fork(req).await,
            "v1.review.subthread.apply" => self.handle_subthread_apply(req).await,
            "v1.review.subthread.discard" => self.handle_subthread_discard(req).await,
            _ => ApiResponse::error(req.id, format!("Unknown review method: {}", req.method)),
        }
    }

    async fn handle_blame_resolve(&self, req: ApiRequest) -> ApiResponse {
        let Some(rel_path) = req
            .params
            .get("rel_path")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return ApiResponse::error(req.id, "'rel_path' is required");
        };
        let Some(line) = req
            .params
            .get("line")
            .and_then(|v| v.as_u64())
            .and_then(|l| u32::try_from(l).ok())
            .filter(|&l| l >= 1)
        else {
            return ApiResponse::error(req.id, "'line' (>= 1) is required");
        };
        let Some(store) = self.kernel.sqlite_store.as_ref() else {
            return ApiResponse::error(req.id, "SQLite store unavailable");
        };
        let content_owned = match req.params.get("content").and_then(|v| v.as_str()) {
            Some(c) => c.to_string(),
            None => {
                let Some(root) = req.params.get("workspace_root").and_then(|v| v.as_str()) else {
                    return ApiResponse::error(req.id, "Either 'content' or 'workspace_root' is required");
                };
                match std::fs::read_to_string(Path::new(root).join(rel_path)) {
                    Ok(c) => c,
                    Err(e) => return ApiResponse::error(req.id, format!("Failed reading file: {e}")),
                }
            }
        };
        let hunks = match store.file_snapshots().list_blame_hunks_for_path(rel_path) {
            Ok(h) => h,
            Err(e) => return ApiResponse::error(req.id, e.to_string()),
        };
        let lines: Vec<&str> = content_owned.lines().collect();
        let resolution = resolve_line_blame(rel_path, line, &lines, &hunks);
        ApiResponse::success(req.id, serde_json::json!({ "resolution": resolution }))
    }

    async fn handle_review_units_list(&self, req: ApiRequest) -> ApiResponse {
        let diff_text = match req.params.get("unified_diff").and_then(|v| v.as_str()) {
            Some(d) => d.to_string(),
            None => {
                let Some(root) = req.params.get("workspace_root").and_then(|v| v.as_str()) else {
                    return ApiResponse::error(
                        req.id,
                        "Either 'unified_diff' or 'workspace_root' is required",
                    );
                };
                match run_git(Path::new(root), &["diff", "HEAD"]) {
                    Ok(out) => out,
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                }
            }
        };
        #[cfg(feature = "custos-workbench-coding")]
        {
            let units = custos_workbench_coding::build_semantic_review_units(&diff_text);
            ApiResponse::success(req.id, serde_json::json!({ "units": units }))
        }
        #[cfg(not(feature = "custos-workbench-coding"))]
        {
            let _ = diff_text;
            ApiResponse::success(req.id, serde_json::json!({ "units": [] }))
        }
    }

    async fn handle_subthread_fork(&self, req: ApiRequest) -> ApiResponse {
        let Some(root) = req
            .params
            .get("workspace_root")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return ApiResponse::error(req.id, "'workspace_root' is required");
        };
        let sub_id = req
            .params
            .get("subthread_id")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| new_id("sub"));
        match fork_subthread_worktree(Path::new(root), &sub_id) {
            Ok(sub_path) => ApiResponse::success(
                req.id,
                serde_json::json!({
                    "subthread_id": sub_id,
                    "subthread_path": sub_path.to_string_lossy(),
                    "parent_root": root,
                }),
            ),
            Err(e) => ApiResponse::error(req.id, e.to_string()),
        }
    }

    async fn handle_subthread_apply(&self, req: ApiRequest) -> ApiResponse {
        let Some(parent) = req.params.get("parent_root").and_then(|v| v.as_str()) else {
            return ApiResponse::error(req.id, "'parent_root' is required");
        };
        let Some(sub) = req.params.get("subthread_path").and_then(|v| v.as_str()) else {
            return ApiResponse::error(req.id, "'subthread_path' is required");
        };
        match apply_subthread_worktree(Path::new(parent), Path::new(sub)) {
            Ok(applied_bytes) => ApiResponse::success(
                req.id,
                serde_json::json!({ "applied": true, "patch_bytes": applied_bytes }),
            ),
            Err(e) => ApiResponse::error(req.id, e.to_string()),
        }
    }

    async fn handle_subthread_discard(&self, req: ApiRequest) -> ApiResponse {
        let Some(parent) = req.params.get("parent_root").and_then(|v| v.as_str()) else {
            return ApiResponse::error(req.id, "'parent_root' is required");
        };
        let Some(sub) = req.params.get("subthread_path").and_then(|v| v.as_str()) else {
            return ApiResponse::error(req.id, "'subthread_path' is required");
        };
        match discard_subthread_worktree(Path::new(parent), Path::new(sub)) {
            Ok(()) => ApiResponse::success(req.id, serde_json::json!({ "discarded": true })),
            Err(e) => ApiResponse::error(req.id, e.to_string()),
        }
    }
}

fn validate_safe_id(id: &str) -> Result<&str, DomainError> {
    let mut comps = Path::new(id).components();
    match (comps.next(), comps.next()) {
        (Some(Component::Normal(_)), None) => Ok(id),
        _ => Err(DomainError::Validation(format!("Invalid subthread_id '{id}'"))),
    }
}

fn run_git(cwd: &Path, args: &[&str]) -> Result<String, DomainError> {
    let out = Command::new("git")
        .args(args)
        .current_dir(cwd)
        .output()
        .map_err(|e| DomainError::Validation(format!("git {args:?} failed: {e}")))?;
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr);
        return Err(DomainError::Validation(format!(
            "git {} exited {}: {}",
            args.join(" "),
            out.status,
            stderr.trim()
        )));
    }
    Ok(String::from_utf8_lossy(&out.stdout).to_string())
}

pub(crate) fn fork_subthread_worktree(
    parent_root: &Path,
    subthread_id: &str,
) -> Result<PathBuf, DomainError> {
    let safe_id = validate_safe_id(subthread_id)?;
    let sub_root = custos_protocol::profile::custos_home_dir().join("subthreads");
    std::fs::create_dir_all(&sub_root)
        .map_err(|e| DomainError::Validation(format!("Failed creating subthreads dir: {e}")))?;
    let sub_path = sub_root.join(safe_id);
    if sub_path.exists() {
        return Err(DomainError::Conflict(format!(
            "Subthread worktree '{}' already exists",
            sub_path.display()
        )));
    }
    let sub_str = sub_path.to_string_lossy().to_string();
    run_git(parent_root, &["worktree", "add", "--detach", &sub_str, "HEAD"])?;

    let dirty_patch = run_git(parent_root, &["diff", "HEAD"])?;
    if !dirty_patch.trim().is_empty() {
        let patch_file = sub_path.join(".custos_parent.patch");
        if std::fs::write(&patch_file, dirty_patch.as_bytes()).is_ok() {
            let patch_arg = patch_file.to_string_lossy().to_string();
            let _ = run_git(&sub_path, &["apply", "--whitespace=nowarn", &patch_arg]);
            let _ = std::fs::remove_file(&patch_file);
        }
    }
    Ok(sub_path)
}

pub(crate) fn apply_subthread_worktree(
    parent_root: &Path,
    sub_path: &Path,
) -> Result<usize, DomainError> {
    let patch = run_git(sub_path, &["diff", "HEAD"])?;
    let bytes = patch.len();
    if !patch.trim().is_empty() {
        let tmp_patch = parent_root.join(".git").join("custos_subthread_apply.patch");
        std::fs::write(&tmp_patch, patch.as_bytes())
            .map_err(|e| DomainError::Validation(format!("Failed staging subthread patch: {e}")))?;
        let arg = tmp_patch.to_string_lossy().to_string();
        let check = run_git(parent_root, &["apply", "--check", "--3way", &arg]);
        if let Err(err) = check {
            let _ = std::fs::remove_file(&tmp_patch);
            return Err(err);
        }
        let apply = run_git(parent_root, &["apply", "--3way", &arg]);
        let _ = std::fs::remove_file(&tmp_patch);
        apply?;
    }
    let _ = discard_subthread_worktree(parent_root, sub_path);
    Ok(bytes)
}

pub(crate) fn discard_subthread_worktree(
    parent_root: &Path,
    sub_path: &Path,
) -> Result<(), DomainError> {
    let sub_str = sub_path.to_string_lossy().to_string();
    run_git(parent_root, &["worktree", "remove", "--force", &sub_str])?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn subthread_worktree_isolates_edits_and_applies_cleanly_to_parent() {
        let tmp = tempfile::tempdir().unwrap();
        std::env::set_var("CUSTOS_HOME", tmp.path().join("custos_home"));
        let repo = tmp.path().join("repo");
        std::fs::create_dir_all(&repo).unwrap();
        run_git(&repo, &["init"]).unwrap();
        run_git(&repo, &["config", "user.email", "test@custos.local"]).unwrap();
        run_git(&repo, &["config", "user.name", "Custos Test"]).unwrap();
        std::fs::write(repo.join("lib.rs"), "pub fn v() -> i32 { 1 }\n").unwrap();
        run_git(&repo, &["add", "."]).unwrap();
        run_git(&repo, &["commit", "-m", "init"]).unwrap();

        let sub = fork_subthread_worktree(&repo, "sub_isolate_1").unwrap();
        assert!(sub.is_dir());
        std::fs::write(sub.join("lib.rs"), "pub fn v() -> i32 { 42 }\n").unwrap();
        // Parent remains untouched while subthread experiments
        assert!(std::fs::read_to_string(repo.join("lib.rs"))
            .unwrap()
            .contains("1"));

        let bytes = apply_subthread_worktree(&repo, &sub).unwrap();
        assert!(bytes > 0);
        assert!(std::fs::read_to_string(repo.join("lib.rs"))
            .unwrap()
            .contains("42"));
        assert!(!sub.exists());
    }
}
