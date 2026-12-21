//! Delta-grade Review Plane RPCs:
//! - `v1.review.blame.resolve` (3-tier rebase-resistant Agent Blame)
//! - `v1.review.units.list` (CSI1 Semantic Review Units + test-tampering audit)
//! - `v1.review.subthread.fork` / `apply` / `discard` (isolated detached git worktrees)

use crate::api::{ApiRequest, ApiResponse, LocalApiDispatcher};
use custos_contracts::{new_id, resolve_line_blame, DomainError, ShadowGitPort};
use custos_integrations::filesystem::workspace::LocalShadowGitAdapter;
use std::path::{Component, Path, PathBuf};

impl LocalApiDispatcher {
    pub(crate) async fn handle_review_and_subthread(&self, req: ApiRequest) -> ApiResponse {
        match req.method.as_str() {
            "v1.review.blame.resolve" => self.handle_blame_resolve(req).await,
            "v1.review.units.list" => self.handle_review_units_list(req).await,
            "v1.review.subthread.create" => self.handle_subthread_create(req).await,
            "v1.review.subthread.ask" => self.handle_subthread_ask(req).await,
            "v1.review.subthread.promote" => self.handle_subthread_promote(req).await,
            "v1.review.subthread.resolve" => self.handle_subthread_resolve(req).await,
            "v1.review.subthread.list" => self.handle_subthread_list(req).await,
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
                    return ApiResponse::error(
                        req.id,
                        "Either 'content' or 'workspace_root' is required",
                    );
                };
                match super::review_anchor::resolve_sandboxed_path(Path::new(root), rel_path)
                    .and_then(|safe_path| {
                        std::fs::read_to_string(safe_path)
                            .map_err(|e| format!("Failed reading file: {e}"))
                    }) {
                    Ok(c) => c,
                    Err(e) => return ApiResponse::error(req.id, e),
                }
            }
        };
        let hunks = match store.file_snapshots().list_blame_hunks_for_path(rel_path) {
            Ok(h) => h,
            Err(e) => return ApiResponse::error(req.id, e.to_string()),
        };
        let lines: Vec<&str> = content_owned.lines().collect();
        let resolution = resolve_line_blame(rel_path, line, &lines, &hunks);
        let include_history = req
            .params
            .get("include_history")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        if include_history {
            let chain = store
                .file_snapshots()
                .list_blame_chain_for_path(rel_path)
                .unwrap_or_default();
            ApiResponse::success(
                req.id,
                serde_json::json!({
                    "resolution": resolution,
                    "history_depth": chain.len(),
                    "chain": chain,
                }),
            )
        } else {
            ApiResponse::success(req.id, serde_json::json!({ "resolution": resolution }))
        }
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
                match LocalShadowGitAdapter::new().diff_head(Path::new(root)) {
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

    async fn handle_subthread_create(&self, req: ApiRequest) -> ApiResponse {
        let mode = req
            .params
            .get("mode")
            .and_then(|v| v.as_str())
            .filter(|m| *m == "writable_fork" || *m == "virtual_peek")
            .unwrap_or("virtual_peek");
        let root_opt: Option<PathBuf> = req
            .params
            .get("workspace_root")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(PathBuf::from);
        if mode == "writable_fork" && root_opt.is_none() {
            return ApiResponse::error(req.id, "'workspace_root' is required for writable_fork");
        }
        let anchor_val = req
            .params
            .get("anchor")
            .cloned()
            .unwrap_or_else(|| serde_json::json!({}));
        let selector = match super::review_anchor::parse_anchor_selector_strict(&anchor_val) {
            Ok(s) => s,
            Err(e) => return ApiResponse::error(req.id, e),
        };
        let anchor_json = serde_json::to_string(&selector).unwrap_or_else(|_| "{}".to_string());
        let session_id = req
            .params
            .get("session_id")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("default");
        let sub_id = req
            .params
            .get("subthread_id")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| new_id("sub"));
        let sub_path = if mode == "writable_fork" {
            let Some(root) = root_opt.as_deref() else {
                return ApiResponse::error(
                    req.id,
                    "'workspace_root' is required for writable_fork",
                );
            };
            match fork_subthread_worktree(root, &sub_id) {
                Ok(p) => Some(p.to_string_lossy().to_string()),
                Err(e) => return ApiResponse::error(req.id, e.to_string()),
            }
        } else {
            None
        };
        let git = LocalShadowGitAdapter::new();
        let base_snapshot_oid = root_opt
            .as_deref()
            .and_then(|r| git.rev_parse(r, "HEAD").ok());
        let now = chrono::Utc::now().timestamp();
        let rec = custos_storage::ReviewSubthreadRecord {
            subthread_id: sub_id.clone(),
            parent_session_id: session_id.to_string(),
            parent_turn_id: req
                .params
                .get("parent_turn_id")
                .and_then(|v| v.as_str())
                .map(str::to_string),
            parent_root: root_opt.clone(),
            anchor_json,
            mode: mode.to_string(),
            base_snapshot_oid,
            subthread_path: sub_path.clone(),
            status: "open".to_string(),
            resolution_summary_md: None,
            created_at: now,
            last_active_at: now,
        };
        let resolved_ctx = if let Some(store) = self.kernel.sqlite_store.as_ref() {
            let resolver_ctx = self.resolver_context(store);
            super::review_anchor::AnchorResolverRegistry::default()
                .resolve(&resolver_ctx, rec.parent_root.as_deref(), &selector)
                .await
                .ok()
        } else {
            None
        };
        if let Some(store) = self.kernel.sqlite_store.as_ref() {
            if let Err(e) = store.review_subthreads().upsert(&rec) {
                return ApiResponse::error(req.id, e.to_string());
            }
            super::review_subthread_apply::emit_subthread_event(Some(self.event_bus()), &rec);
        }
        let mut payload = serde_json::to_value(&rec).unwrap_or_default();
        if let (Some(obj), Some(ctx)) = (payload.as_object_mut(), resolved_ctx) {
            obj.insert(
                "context".into(),
                serde_json::to_value(ctx).unwrap_or_default(),
            );
        }
        ApiResponse::success(req.id, payload)
    }

    async fn handle_subthread_promote(&self, req: ApiRequest) -> ApiResponse {
        let Some(sub_id) = req.params.get("subthread_id").and_then(|v| v.as_str()) else {
            return ApiResponse::error(req.id, "'subthread_id' is required");
        };
        let Some(store) = self.kernel.sqlite_store.as_ref() else {
            return ApiResponse::error(req.id, "SQLite store unavailable");
        };
        let mut rec = match store.review_subthreads().get(sub_id) {
            Ok(Some(r)) => r,
            Ok(None) => {
                return ApiResponse::error(req.id, format!("Subthread '{sub_id}' not found"))
            }
            Err(e) => return ApiResponse::error(req.id, e.to_string()),
        };
        if rec.status != "open" {
            return ApiResponse::error(
                req.id,
                format!("Cannot promote subthread in status '{}'", rec.status),
            );
        }
        if rec.mode != "writable_fork" || rec.subthread_path.is_none() {
            let Some(parent_root) = rec.parent_root.as_deref() else {
                return ApiResponse::error(
                    req.id,
                    "Cannot promote non-Git subthread without workspace_root",
                );
            };
            match fork_subthread_worktree(parent_root, &rec.subthread_id) {
                Ok(p) => {
                    rec.mode = "writable_fork".to_string();
                    rec.subthread_path = Some(p.to_string_lossy().to_string());
                    rec.last_active_at = chrono::Utc::now().timestamp();
                    let _ = store.review_subthreads().upsert(&rec);
                    super::review_subthread_apply::emit_subthread_event(
                        Some(self.event_bus()),
                        &rec,
                    );
                }
                Err(e) => return ApiResponse::error(req.id, e.to_string()),
            }
        }
        ApiResponse::success(req.id, serde_json::to_value(&rec).unwrap_or_default())
    }

    async fn handle_subthread_list(&self, req: ApiRequest) -> ApiResponse {
        let session_id = req
            .params
            .get("session_id")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("default");
        let Some(store) = self.kernel.sqlite_store.as_ref() else {
            return ApiResponse::error(req.id, "SQLite store unavailable");
        };
        match store.review_subthreads().list_for_session(session_id) {
            Ok(items) => ApiResponse::success(req.id, serde_json::json!({ "subthreads": items })),
            Err(e) => ApiResponse::error(req.id, e.to_string()),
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
        let session_id = req
            .params
            .get("session_id")
            .and_then(|v| v.as_str())
            .unwrap_or("default");
        match fork_subthread_worktree(Path::new(root), &sub_id) {
            Ok(sub_path) => {
                if let Some(store) = self.kernel.sqlite_store.as_ref() {
                    let now = chrono::Utc::now().timestamp();
                    let rec = custos_storage::ReviewSubthreadRecord {
                        subthread_id: sub_id.clone(),
                        parent_session_id: session_id.to_string(),
                        parent_turn_id: None,
                        parent_root: Some(PathBuf::from(root)),
                        anchor_json: "{}".to_string(),
                        mode: "writable_fork".to_string(),
                        base_snapshot_oid: LocalShadowGitAdapter::new()
                            .rev_parse(Path::new(root), "HEAD")
                            .ok(),
                        subthread_path: Some(sub_path.to_string_lossy().to_string()),
                        status: "open".to_string(),
                        resolution_summary_md: None,
                        created_at: now,
                        last_active_at: now,
                    };
                    let _ = store.review_subthreads().upsert(&rec);
                    super::review_subthread_apply::emit_subthread_event(
                        Some(self.event_bus()),
                        &rec,
                    );
                }
                ApiResponse::success(
                    req.id,
                    serde_json::json!({
                        "subthread_id": sub_id,
                        "subthread_path": sub_path.to_string_lossy(),
                        "parent_root": root,
                    }),
                )
            }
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
        let sub_id = req.params.get("subthread_id").and_then(|v| v.as_str());
        if let (Some(store), Some(sid)) = (self.kernel.sqlite_store.as_ref(), sub_id) {
            if let Ok(Some(rec)) = store.review_subthreads().get(sid) {
                if rec.mode != "writable_fork" || rec.status != "open" {
                    return ApiResponse::error(
                        req.id,
                        format!(
                            "Cannot apply subthread '{}' (mode={}, status={})",
                            sid, rec.mode, rec.status
                        ),
                    );
                }
            }
        }
        match super::review_subthread_apply::apply_with_three_way_check(
            Path::new(parent),
            Path::new(sub),
            sub_id,
            self.kernel.sqlite_store.as_deref(),
            Some(self.event_bus()),
        ) {
            Ok((applied_bytes, summary)) => ApiResponse::success(
                req.id,
                serde_json::json!({
                    "applied": true,
                    "patch_bytes": applied_bytes,
                    "resolution_summary_md": summary,
                }),
            ),
            Err(e) => ApiResponse::error(req.id, e.to_string()),
        }
    }

    async fn handle_subthread_discard(&self, req: ApiRequest) -> ApiResponse {
        let Some(parent) = req.params.get("parent_root").and_then(|v| v.as_str()) else {
            return ApiResponse::error(req.id, "'parent_root' is required");
        };
        let sub = req.params.get("subthread_path").and_then(|v| v.as_str());
        if let Some(sub_path) = sub {
            if let Err(e) = discard_subthread_worktree(Path::new(parent), Path::new(sub_path)) {
                return ApiResponse::error(req.id, e.to_string());
            }
        }
        if let (Some(store), Some(sub_id)) = (
            self.kernel.sqlite_store.as_ref(),
            req.params.get("subthread_id").and_then(|v| v.as_str()),
        ) {
            if let Ok(Some(mut rec)) = store.review_subthreads().get(sub_id) {
                rec.status = "discarded".into();
                rec.last_active_at = chrono::Utc::now().timestamp();
                let _ = store.review_subthreads().upsert(&rec);
                super::review_subthread_apply::emit_subthread_event(Some(self.event_bus()), &rec);
            }
        }
        ApiResponse::success(req.id, serde_json::json!({ "discarded": true }))
    }
}

fn validate_safe_id(id: &str) -> Result<&str, DomainError> {
    let mut comps = Path::new(id).components();
    match (comps.next(), comps.next()) {
        (Some(Component::Normal(_)), None) => Ok(id),
        _ => Err(DomainError::Validation(format!(
            "Invalid subthread_id '{id}'"
        ))),
    }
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
    let git = LocalShadowGitAdapter::new();
    git.worktree_add_detach(parent_root, &sub_path, "HEAD")?;

    let dirty_patch = git.diff_head(parent_root)?;
    if !dirty_patch.trim().is_empty() {
        let patch_file = sub_path.join(".custos_parent.patch");
        if std::fs::write(&patch_file, dirty_patch.as_bytes()).is_ok() {
            let _ = git.apply_patch_file(&sub_path, &patch_file, false, false);
            let _ = std::fs::remove_file(&patch_file);
        }
    }
    Ok(sub_path)
}

#[cfg(test)]
pub(crate) fn apply_subthread_worktree(
    parent_root: &Path,
    sub_path: &Path,
) -> Result<usize, DomainError> {
    let git = LocalShadowGitAdapter::new();
    let patch = git.diff_head(sub_path)?;
    let bytes = patch.len();
    if !patch.trim().is_empty() {
        git.apply_patch_check_3way(parent_root, &patch)?;
        git.apply_patch_3way(parent_root, &patch)?;
    }
    let _ = discard_subthread_worktree(parent_root, sub_path);
    Ok(bytes)
}

pub(crate) fn discard_subthread_worktree(
    parent_root: &Path,
    sub_path: &Path,
) -> Result<(), DomainError> {
    LocalShadowGitAdapter::new().worktree_remove_force(parent_root, sub_path)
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
        LocalShadowGitAdapter::init_test_repo(&repo).unwrap();
        std::fs::write(repo.join("lib.rs"), "pub fn v() -> i32 { 1 }\n").unwrap();
        LocalShadowGitAdapter::new()
            .create_clean_commit(&repo, "init")
            .unwrap();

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

    #[test]
    fn resolve_safe_workspace_file_blocks_traversal() {
        let tmp = tempfile::tempdir().unwrap();
        let ws = tmp.path().join("ws");
        std::fs::create_dir_all(&ws).unwrap();
        std::fs::write(ws.join("ok.txt"), "ok").unwrap();
        assert!(super::super::review_anchor::resolve_sandboxed_path(&ws, "ok.txt").is_ok());
        assert!(super::super::review_anchor::resolve_sandboxed_path(&ws, "../secret.txt").is_err());
        assert!(super::super::review_anchor::resolve_sandboxed_path(&ws, "/etc/passwd").is_err());
    }

    #[test]
    fn polymorphic_anchor_parse_and_legacy_fallback() {
        let legacy: custos_contracts::StoredAnchor =
            serde_json::from_str(r#"{"foo":"bar"}"#).unwrap();
        assert!(legacy.as_typed().is_none());
        let valid = serde_json::json!({ "kind": "quant_metric", "strategy_id": "s1", "tearsheet_id": "t1", "metric_key": "sharpe", "slice_range": [2, 8] });
        let parsed = super::super::review_anchor::parse_anchor_selector_strict(&valid).unwrap();
        assert_eq!(parsed.pod_id(), custos_contracts::CanonicalPodId::Quant);
        assert!(!parsed.requires_git_worktree());
        assert!(super::super::review_anchor::parse_anchor_selector_strict(
            &serde_json::json!({"bad": 1})
        )
        .is_err());
    }
}
