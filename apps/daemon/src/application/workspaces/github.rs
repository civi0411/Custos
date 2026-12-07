//! GitHub accounts, overview, repositories, PRs, issues, CI runs, and one-click activation.

use crate::api::*;
use custos_engine::contracts::terminal::TerminalPort;
use custos_engine::workspace::CreateWorkspaceRequest;
use custos_integrations::github_hub;
use custos_integrations::host::binaries::resolve_gh_binary;
use custos_integrations::host::workspace::git_discovery::{
    github_login_command, GITHUB_LOGIN_LOCK,
};
use custos_integrations::repository_git::{self, GitHubBinding};
use std::collections::HashMap;
use std::path::{Path, PathBuf};

fn expand_user_dir(raw: &str) -> PathBuf {
    let trimmed = raw.trim();
    if let Some(stripped) = trimmed.strip_prefix("~/") {
        if let Some(home) = dirs::home_dir() {
            return home.join(stripped);
        }
    } else if trimmed == "~" {
        if let Some(home) = dirs::home_dir() {
            return home;
        }
    }
    PathBuf::from(trimmed)
}

impl LocalApiDispatcher {
    pub(crate) async fn handle_workspaces_github(&self, req: ApiRequest) -> ApiResponse {
        match req.method.as_str() {
            METHOD_GITHUB_ACCOUNTS => {
                let Some(gh) = resolve_gh_binary() else {
                    return ApiResponse::success(
                        req.id,
                        serde_json::json!({"installed": false, "accounts": []}),
                    );
                };
                match repository_git::github_accounts(&gh).await {
                    Ok(value) => ApiResponse::success(req.id, value),
                    Err(error) => ApiResponse::error(req.id, error.to_string()),
                }
            }
            METHOD_GITHUB_LOGIN => self.handle_github_login(req).await,
            METHOD_GITHUB_AUTH_STATUS => {
                let Some(gh) = resolve_gh_binary() else {
                    return ApiResponse::success(
                        req.id,
                        serde_json::json!({
                            "authenticated": false,
                            "source": "gh_cli",
                            "installed": false,
                            "error": "GitHub CLI (gh) is not installed. Local Git/worktrees remain available."
                        }),
                    );
                };
                let value = repository_git::github_auth_status_probe(&gh).await;
                ApiResponse::success(req.id, value)
            }
            METHOD_GITHUB_VIEWER => {
                let Some(gh) = resolve_gh_binary() else {
                    return ApiResponse::error(
                        req.id,
                        "GitHub CLI (`gh`) is not installed or not in PATH",
                    );
                };
                match repository_git::fetch_ambient_github_viewer(&gh).await {
                    Ok(val) => ApiResponse::success(req.id, val),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_GITHUB_OVERVIEW => {
                let gh = resolve_gh_binary();
                let value = github_hub::github_overview(gh.as_deref()).await;
                ApiResponse::success(req.id, value)
            }
            METHOD_GITHUB_REPOS_LIST => {
                let Some(gh) = resolve_gh_binary() else {
                    return ApiResponse::error(req.id, "GitHub CLI (`gh`) is not installed");
                };
                let query = req.params.get("query").and_then(|v| v.as_str());
                let limit = req
                    .params
                    .get("limit")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(30) as u32;
                match github_hub::list_github_repos(&gh, query, limit).await {
                    Ok(val) => ApiResponse::success(req.id, val),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_GITHUB_REPOS_CLONE => self.handle_github_clone(req).await,
            METHOD_GITHUB_PRS_LIST
            | METHOD_GITHUB_PRS_CREATE
            | METHOD_GITHUB_ISSUES_LIST
            | METHOD_GITHUB_RUNS_LIST => self.handle_workspace_github_items(req).await,
            METHOD_GITHUB_GIT_IDENTITY_SET => {
                let name = req
                    .params
                    .get("name")
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let email = req
                    .params
                    .get("email")
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                match github_hub::set_git_identity(name, email).await {
                    Ok(val) => ApiResponse::success(req.id, val),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_GITHUB_ACTIVATE_DEFAULTS => self.handle_github_activate_defaults(req).await,
            unknown => ApiResponse::error(req.id, format!("Unknown github method: {unknown}")),
        }
    }

    async fn handle_github_login(&self, req: ApiRequest) -> ApiResponse {
        let _login_guard = GITHUB_LOGIN_LOCK.lock().await;
        let Some(gh) = resolve_gh_binary() else {
            return ApiResponse::error(
                req.id,
                "Install GitHub CLI (gh) to connect. Local Git/worktrees remain available.",
            );
        };
        if let Ok(sessions) = self.env.terminal.list_sessions(Some("github-auth")).await {
            if let Some(session) = sessions
                .into_iter()
                .find(|s| matches!(s.status, custos_contracts::TerminalSessionStatus::Active))
            {
                return match serde_json::to_value(session) {
                    Ok(value) => ApiResponse::success(req.id, value),
                    Err(error) => ApiResponse::error(req.id, error.to_string()),
                };
            }
        }
        let command = github_login_command(&gh);
        tracing::info!(request_id = %req.id, "Starting user-requested GitHub CLI login");
        match self
            .env
            .terminal
            .spawn(
                "github-auth",
                &std::env::temp_dir(),
                Some(&command),
                100,
                28,
            )
            .await
        {
            Ok(session) => match serde_json::to_value(session) {
                Ok(value) => ApiResponse::success(req.id, value),
                Err(error) => ApiResponse::error(req.id, error.to_string()),
            },
            Err(error) => ApiResponse::error(req.id, error.to_string()),
        }
    }

    async fn handle_github_clone(&self, req: ApiRequest) -> ApiResponse {
        let Some(gh) = resolve_gh_binary() else {
            return ApiResponse::error(req.id, "GitHub CLI (`gh`) is not installed");
        };
        let repo_slug = req
            .params
            .get("repo")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim();
        let default_dir = self
            .kernel
            .sqlite_store
            .as_ref()
            .and_then(|s| s.get_settings().ok())
            .and_then(|m| m.get("general.default_clone_dir").cloned())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "~/Projects".to_string());
        let parent_raw = req
            .params
            .get("target_dir")
            .and_then(|v| v.as_str())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(&default_dir);
        let parent_dir = expand_user_dir(parent_raw);
        let register_workspace = req
            .params
            .get("register_workspace")
            .and_then(|v| v.as_bool())
            .unwrap_or(true);

        let cloned_path = match github_hub::clone_github_repo(&gh, repo_slug, &parent_dir).await {
            Ok(path) => path,
            Err(e) => return ApiResponse::error(req.id, e.to_string()),
        };

        let mut workspace_val = serde_json::Value::Null;
        if register_workspace {
            if let Some(coordinator) = self.env.workspace.as_ref() {
                let repo_name = cloned_path
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or(repo_slug)
                    .to_string();
                let path_str = cloned_path.to_string_lossy().to_string();
                let branch =
                    custos_integrations::host::workspace::git_ops::current_branch(&cloned_path)
                        .await
                        .unwrap_or_else(|_| "main".to_string());
                let create_req = CreateWorkspaceRequest {
                    name: repo_name,
                    kind: custos_contracts::WorkspaceKind::Git {
                        repo_path: path_str.clone(),
                        branch,
                        base_commit: None,
                    },
                    path: path_str,
                    lineage: None,
                    owner_task_id: None,
                    metadata: Some(serde_json::json!({ "github_repo": repo_slug })),
                    setup_script: None,
                };
                if let Ok(ws) = coordinator.create_workspace(create_req).await {
                    workspace_val = serde_json::to_value(ws).unwrap_or(serde_json::Value::Null);
                }
            }
        }

        ApiResponse::success(
            req.id,
            serde_json::json!({
                "ok": true,
                "repo": repo_slug,
                "path": cloned_path.to_string_lossy(),
                "workspace": workspace_val,
            }),
        )
    }

    async fn handle_workspace_github_items(&self, req: ApiRequest) -> ApiResponse {
        let Some(gh) = resolve_gh_binary() else {
            return ApiResponse::error(req.id, "GitHub CLI (`gh`) is not installed");
        };
        let Some(workspace_id) = req
            .params
            .get("workspace_id")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
        else {
            return ApiResponse::error(req.id, "workspace_id is required");
        };
        let ws = match self
            .resolve_workspace_for_dispatch(&req.id, workspace_id)
            .await
        {
            Ok(ws) => ws,
            Err(resp) => return resp,
        };
        let path = Path::new(&ws.path);
        let result = match req.method.as_str() {
            METHOD_GITHUB_PRS_LIST => {
                let state = req
                    .params
                    .get("state")
                    .and_then(|v| v.as_str())
                    .unwrap_or("open");
                let limit = req
                    .params
                    .get("limit")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(20) as u32;
                github_hub::list_repo_prs(&gh, path, state, limit).await
            }
            METHOD_GITHUB_PRS_CREATE => {
                let title = req
                    .params
                    .get("title")
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let body = req
                    .params
                    .get("body")
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let base = req.params.get("base").and_then(|v| v.as_str());
                let draft = req
                    .params
                    .get("draft")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                github_hub::create_repo_pr(&gh, path, title, body, base, draft).await
            }
            METHOD_GITHUB_ISSUES_LIST => {
                let state = req
                    .params
                    .get("state")
                    .and_then(|v| v.as_str())
                    .unwrap_or("open");
                let limit = req
                    .params
                    .get("limit")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(20) as u32;
                github_hub::list_repo_issues(&gh, path, state, limit).await
            }
            METHOD_GITHUB_RUNS_LIST => {
                let limit = req
                    .params
                    .get("limit")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(10) as u32;
                github_hub::list_repo_runs(&gh, path, limit).await
            }
            _ => unreachable!(),
        };
        match result {
            Ok(val) => ApiResponse::success(req.id, val),
            Err(e) => ApiResponse::error(req.id, e.to_string()),
        }
    }

    async fn handle_github_activate_defaults(&self, req: ApiRequest) -> ApiResponse {
        let Some(gh) = resolve_gh_binary() else {
            return ApiResponse::error(req.id, "GitHub CLI (`gh`) is not installed");
        };
        let viewer = match repository_git::fetch_ambient_github_viewer(&gh).await {
            Ok(v) => v,
            Err(e) => return ApiResponse::error(req.id, e.to_string()),
        };
        let Some(login) = viewer.get("login").and_then(|v| v.as_str()) else {
            return ApiResponse::error(req.id, "No active GitHub CLI account found");
        };
        let host = req
            .params
            .get("host")
            .and_then(|v| v.as_str())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or("github.com")
            .to_string();
        let binding = GitHubBinding {
            host: host.clone(),
            user: login.to_string(),
        };

        let mut bound_workspaces = Vec::new();
        let mut already_bound_count = 0usize;
        if let Some(coordinator) = self.env.workspace.as_ref() {
            if let Ok(workspaces) = coordinator.list_workspaces().await {
                for ws in workspaces {
                    if !matches!(ws.kind, custos_contracts::WorkspaceKind::Git { .. }) {
                        continue;
                    }
                    let path = Path::new(&ws.path);
                    if !path.exists() {
                        continue;
                    }
                    if let Ok(Some(_)) = repository_git::account_binding(path).await {
                        already_bound_count += 1;
                        continue;
                    }
                    if repository_git::bind_account(path, Some(&gh), Some(&binding))
                        .await
                        .is_ok()
                    {
                        bound_workspaces.push(ws.name);
                    }
                }
            }
        }

        if let Some(store) = self.kernel.sqlite_store.as_ref() {
            let mut updates = HashMap::new();
            updates.insert("github.linked_login".into(), login.to_string());
            updates.insert("github.linked_host".into(), host.clone());
            updates.insert("github.auto_bind_workspaces".into(), "true".into());
            updates.insert("github.pr_checks_enabled".into(), "true".into());
            updates.insert("github.remote_sync_enabled".into(), "true".into());
            let _ = store.set_settings(&updates);
        }

        ApiResponse::success(
            req.id,
            serde_json::json!({
                "ok": true,
                "account": binding,
                "bound_workspaces": bound_workspaces,
                "already_bound_count": already_bound_count,
                "settings_updated": true,
            }),
        )
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use custos_integrations::host::workspace::git_discovery::github_auth_metadata;

    #[test]
    fn test_github_auth_metadata_offline() {
        let meta = github_auth_metadata(false, b"");
        assert_eq!(
            meta.get("authenticated").and_then(|v| v.as_bool()),
            Some(false)
        );
    }
}
