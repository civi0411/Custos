//! Extended GitHub Hub & remote Git synchronization over `gh` CLI and `git`.
//! Credentials never leave this adapter; every external command is bounded and validated.

use super::git_discovery::parse_github_remote;
use super::github::{
    account_binding, account_token, attach_remote_auth, clean_gh, error, execute,
    execute_with_timeout, fetch_ambient_github_viewer, git_command, github_accounts, repository,
    text, validate_root, GitHubBinding,
};
use custos_contracts::DomainError;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use tokio::process::Command;

const OVERVIEW_CACHE_TTL: Duration = Duration::from_secs(300);
static OVERVIEW_CACHE: OnceLock<Mutex<HashMap<String, (Instant, Value)>>> = OnceLock::new();

fn overview_cache() -> &'static Mutex<HashMap<String, (Instant, Value)>> {
    OVERVIEW_CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

pub fn invalidate_github_overview_cache() {
    let mut guard = match overview_cache().lock() {
        Ok(g) => g,
        Err(p) => p.into_inner(),
    };
    guard.clear();
}

pub fn validate_repo_slug(slug: &str) -> Result<(&str, &str), DomainError> {
    let trimmed = slug.trim();
    let Some((owner, repo)) = trimmed.split_once('/') else {
        return Err(error("Repository must be in owner/repo format"));
    };
    let valid_part = |part: &str| {
        !part.is_empty()
            && !part.starts_with('-')
            && part != "."
            && part != ".."
            && part
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b))
    };
    if !valid_part(owner) || !valid_part(repo) || repo.contains('/') {
        return Err(error("Invalid GitHub repository slug"));
    }
    Ok((owner, repo))
}

async fn run_gh_with_binding(
    gh: &Path,
    binding: Option<&GitHubBinding>,
    args: &[&str],
    cwd: Option<&Path>,
    timeout_secs: u64,
) -> Result<Vec<u8>, DomainError> {
    let mut command = Command::new(gh);
    clean_gh(&mut command);
    if let Some(dir) = cwd {
        command.current_dir(dir);
    }
    if let Some(binding) = binding {
        let token = account_token(gh, binding).await?;
        let key = if binding.host == "github.com" || binding.host.ends_with(".ghe.com") {
            "GH_TOKEN"
        } else {
            "GH_ENTERPRISE_TOKEN"
        };
        command.env(key, token);
    }
    command.args(args);
    let (success, stdout, stderr) = execute_with_timeout(&mut command, timeout_secs).await?;
    if !success {
        let msg = String::from_utf8_lossy(&stderr).trim().to_string();
        return Err(error(if msg.is_empty() {
            "GitHub CLI command failed".to_string()
        } else {
            msg
        }));
    }
    Ok(stdout)
}

async fn resolve_workspace_github_target(
    path: &Path,
) -> Result<(String, Option<GitHubBinding>), DomainError> {
    validate_root(path).await?;
    let binding = account_binding(path).await?;
    let remotes_raw = text(path, &["remote"]).await?;
    let mut candidates: Vec<&str> = remotes_raw.lines().collect();
    if let Some(pos) = candidates.iter().position(|r| *r == "origin") {
        let origin = candidates.remove(pos);
        candidates.insert(0, origin);
    }
    for remote in candidates {
        if let Ok(url) = text(path, &["remote", "get-url", "--", remote]).await {
            if let (Some(host), Some(owner), Some(repo), _) = parse_github_remote(&url) {
                let target = if host == "github.com" {
                    format!("{owner}/{repo}")
                } else {
                    format!("{host}/{owner}/{repo}")
                };
                return Ok((target, binding));
            }
        }
    }
    Err(error(
        "This workspace does not have a GitHub remote configured",
    ))
}

pub async fn read_git_identity() -> Value {
    let read_key = |key: &'static str| async move {
        let mut cmd = Command::new("git");
        cmd.args(["config", "--global", "--get", key])
            .env("GIT_TERMINAL_PROMPT", "0");
        match execute(&mut cmd).await {
            Ok((true, stdout, _)) => {
                let s = String::from_utf8_lossy(&stdout).trim().to_string();
                if s.is_empty() {
                    None
                } else {
                    Some(s)
                }
            }
            _ => None,
        }
    };
    let (name, email) = tokio::join!(read_key("user.name"), read_key("user.email"));
    json!({ "name": name, "email": email })
}

pub async fn set_git_identity(name: &str, email: &str) -> Result<Value, DomainError> {
    let name = name.trim();
    let email = email.trim();
    if name.is_empty() || name.contains(['\n', '\r']) || name.len() > 120 {
        return Err(error("Valid Git author name is required"));
    }
    if email.is_empty() || !email.contains('@') || email.contains(['\n', '\r']) || email.len() > 160
    {
        return Err(error("Valid Git author email is required"));
    }
    for (key, val) in [("user.name", name), ("user.email", email)] {
        let mut cmd = Command::new("git");
        cmd.args(["config", "--global", key, val])
            .env("GIT_TERMINAL_PROMPT", "0");
        let (ok, _, stderr) = execute(&mut cmd).await?;
        if !ok {
            return Err(error(format!(
                "Failed to update git {key}: {}",
                String::from_utf8_lossy(&stderr).trim()
            )));
        }
    }
    invalidate_github_overview_cache();
    Ok(json!({ "name": name, "email": email }))
}

async fn gh_version(gh: &Path) -> Option<String> {
    let mut cmd = Command::new(gh);
    clean_gh(&mut cmd);
    cmd.arg("--version");
    let (ok, stdout, _) = execute(&mut cmd).await.ok()?;
    if !ok {
        return None;
    }
    String::from_utf8_lossy(&stdout)
        .lines()
        .next()
        .map(|s| s.trim().to_string())
}

async fn gh_rate_limit(gh: &Path) -> Option<Value> {
    let mut cmd = Command::new(gh);
    clean_gh(&mut cmd);
    cmd.args(["api", "rate_limit"]);
    let (ok, stdout, _) = execute(&mut cmd).await.ok()?;
    if !ok {
        return None;
    }
    let raw: Value = serde_json::from_slice(&stdout).ok()?;
    let res = raw.get("resources")?;
    Some(json!({
        "core": res.get("core"),
        "search": res.get("search"),
        "graphql": res.get("graphql"),
    }))
}

pub async fn github_overview(gh: Option<&Path>) -> Value {
    github_overview_for_workspace(gh, None).await
}

pub async fn github_overview_for_workspace(
    gh: Option<&Path>,
    workspace_root: Option<&Path>,
) -> Value {
    let root_key = workspace_root
        .and_then(|p| p.canonicalize().ok().or_else(|| Some(p.to_path_buf())))
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_else(|| "__global__".to_string());
    let gh_key = gh
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_else(|| "__none__".to_string());
    let cache_key = format!("{root_key}|{gh_key}");

    {
        let guard = match overview_cache().lock() {
            Ok(g) => g,
            Err(p) => p.into_inner(),
        };
        if let Some((cached_at, val)) = guard.get(&cache_key) {
            if cached_at.elapsed() < OVERVIEW_CACHE_TTL {
                return val.clone();
            }
        }
    }

    let git_identity = read_git_identity().await;
    let Some(gh) = gh else {
        let val = json!({
            "installed": false,
            "gh_version": Value::Null,
            "authenticated": false,
            "viewer": Value::Null,
            "accounts": [],
            "git_identity": git_identity,
            "rate_limit": Value::Null,
        });
        let mut guard = match overview_cache().lock() {
            Ok(g) => g,
            Err(p) => p.into_inner(),
        };
        guard.insert(cache_key, (Instant::now(), val.clone()));
        return val;
    };

    let (version, accounts_res, viewer_res, rate_limit) = tokio::join!(
        gh_version(gh),
        github_accounts(gh),
        fetch_ambient_github_viewer(gh),
        gh_rate_limit(gh),
    );

    let accounts = accounts_res
        .ok()
        .and_then(|v| v.get("accounts").cloned())
        .unwrap_or_else(|| json!([]));

    let viewer = viewer_res.ok().map(|u| {
        json!({
            "login": u["login"],
            "name": u["name"],
            "email": u["email"],
            "avatar_url": u["avatar_url"],
            "html_url": u["html_url"],
            "bio": u["bio"],
            "public_repos": u["public_repos"],
            "total_private_repos": u["total_private_repos"],
        })
    });
    let authenticated = viewer
        .as_ref()
        .and_then(|v| v.get("login"))
        .and_then(|v| v.as_str())
        .is_some();

    let val = json!({
        "installed": true,
        "gh_version": version,
        "authenticated": authenticated,
        "viewer": viewer,
        "accounts": accounts,
        "git_identity": git_identity,
        "rate_limit": rate_limit,
    });
    let mut guard = match overview_cache().lock() {
        Ok(g) => g,
        Err(p) => p.into_inner(),
    };
    guard.insert(cache_key, (Instant::now(), val.clone()));
    val
}

pub async fn list_github_repos(
    gh: &Path,
    query: Option<&str>,
    limit: u32,
) -> Result<Value, DomainError> {
    let limit_str = limit.clamp(1, 60).to_string();
    let stdout = run_gh_with_binding(
        gh,
        None,
        &[
            "repo",
            "list",
            "--limit",
            &limit_str,
            "--json",
            "nameWithOwner,name,owner,description,url,sshUrl,isPrivate,defaultBranchRef,primaryLanguage,stargazerCount,updatedAt,viewerPermission",
        ],
        None,
        15,
    )
    .await?;
    let mut repos: Vec<Value> = serde_json::from_slice(&stdout)
        .map_err(|_| error("Invalid JSON returned from gh repo list"))?;
    if let Some(q) = query.map(str::trim).filter(|s| !s.is_empty()) {
        let needle = q.to_ascii_lowercase();
        repos.retain(|item| {
            let name = item["nameWithOwner"]
                .as_str()
                .unwrap_or("")
                .to_ascii_lowercase();
            let desc = item["description"]
                .as_str()
                .unwrap_or("")
                .to_ascii_lowercase();
            name.contains(&needle) || desc.contains(&needle)
        });
    }
    Ok(json!({ "repos": repos }))
}

pub async fn clone_github_repo(
    gh: &Path,
    full_name: &str,
    parent_dir: &Path,
) -> Result<PathBuf, DomainError> {
    let (_, repo_name) = validate_repo_slug(full_name)?;
    if !parent_dir.is_absolute() {
        return Err(error(
            "Clone destination must be an absolute directory path",
        ));
    }
    tokio::fs::create_dir_all(parent_dir)
        .await
        .map_err(|e| error(format!("Cannot prepare clone directory: {e}")))?;
    let dest = parent_dir.join(repo_name);
    if dest.exists() {
        let mut entries = tokio::fs::read_dir(&dest)
            .await
            .map_err(|e| error(format!("Cannot inspect destination folder: {e}")))?;
        if entries.next_entry().await.ok().flatten().is_some() {
            return Err(error(format!(
                "Destination '{}' already exists and is not empty",
                dest.display()
            )));
        }
    }
    let dest_str = dest
        .to_str()
        .ok_or_else(|| error("Destination path is not valid UTF-8"))?;
    let _ = run_gh_with_binding(
        gh,
        None,
        &["repo", "clone", full_name.trim(), dest_str],
        None,
        60,
    )
    .await?;
    Ok(dest)
}

pub async fn list_repo_prs(
    gh: &Path,
    path: &Path,
    state: &str,
    limit: u32,
) -> Result<Value, DomainError> {
    let (repo_target, binding) = resolve_workspace_github_target(path).await?;
    let safe_state = match state {
        "closed" | "merged" | "all" => state,
        _ => "open",
    };
    let limit_str = limit.clamp(1, 30).to_string();
    let stdout = run_gh_with_binding(
        gh,
        binding.as_ref(),
        &[
            "pr",
            "list",
            "--repo",
            &repo_target,
            "--state",
            safe_state,
            "--limit",
            &limit_str,
            "--json",
            "number,title,state,isDraft,url,headRefName,baseRefName,author,updatedAt,reviewDecision,statusCheckRollup,additions,deletions",
        ],
        Some(path),
        15,
    )
    .await?;
    let prs: Value = serde_json::from_slice(&stdout)
        .map_err(|_| error("Invalid JSON returned from gh pr list"))?;
    Ok(json!({ "repo": repo_target, "prs": prs }))
}

pub async fn create_repo_pr(
    gh: &Path,
    path: &Path,
    title: &str,
    body: &str,
    base: Option<&str>,
    draft: bool,
) -> Result<Value, DomainError> {
    let title = title.trim();
    if title.is_empty() || title.len() > 240 {
        return Err(error("Pull request title is required"));
    }
    let (repo_target, binding) = resolve_workspace_github_target(path).await?;
    let mut args = vec![
        "pr",
        "create",
        "--repo",
        &repo_target,
        "--title",
        title,
        "--body",
        body,
    ];
    if let Some(base_branch) = base.map(str::trim).filter(|s| !s.is_empty()) {
        args.push("--base");
        args.push(base_branch);
    }
    if draft {
        args.push("--draft");
    }
    let stdout = run_gh_with_binding(gh, binding.as_ref(), &args, Some(path), 20).await?;
    let url = String::from_utf8_lossy(&stdout).trim().to_string();
    Ok(json!({ "ok": true, "repo": repo_target, "url": url }))
}

pub async fn list_repo_issues(
    gh: &Path,
    path: &Path,
    state: &str,
    limit: u32,
) -> Result<Value, DomainError> {
    let (repo_target, binding) = resolve_workspace_github_target(path).await?;
    let safe_state = match state {
        "closed" | "all" => state,
        _ => "open",
    };
    let limit_str = limit.clamp(1, 30).to_string();
    let stdout = run_gh_with_binding(
        gh,
        binding.as_ref(),
        &[
            "issue",
            "list",
            "--repo",
            &repo_target,
            "--state",
            safe_state,
            "--limit",
            &limit_str,
            "--json",
            "number,title,state,url,author,labels,updatedAt,comments",
        ],
        Some(path),
        15,
    )
    .await?;
    let issues: Value = serde_json::from_slice(&stdout)
        .map_err(|_| error("Invalid JSON returned from gh issue list"))?;
    Ok(json!({ "repo": repo_target, "issues": issues }))
}

pub async fn list_repo_runs(gh: &Path, path: &Path, limit: u32) -> Result<Value, DomainError> {
    let (repo_target, binding) = resolve_workspace_github_target(path).await?;
    let limit_str = limit.clamp(1, 15).to_string();
    let stdout = run_gh_with_binding(
        gh,
        binding.as_ref(),
        &[
            "run",
            "list",
            "--repo",
            &repo_target,
            "--limit",
            &limit_str,
            "--json",
            "databaseId,displayTitle,workflowName,status,conclusion,headBranch,url,createdAt",
        ],
        Some(path),
        15,
    )
    .await?;
    let runs: Value = serde_json::from_slice(&stdout)
        .map_err(|_| error("Invalid JSON returned from gh run list"))?;
    Ok(json!({ "repo": repo_target, "runs": runs }))
}

pub async fn pull_remote(
    path: &Path,
    gh: Option<&Path>,
    remote: &str,
) -> Result<Value, DomainError> {
    validate_root(path).await?;
    let names = text(path, &["remote"]).await?;
    if remote.starts_with('-') || !names.lines().any(|name| name == remote) {
        return Err(error("Select an existing remote"));
    }
    let mut command = git_command(path, &[]);
    attach_remote_auth(&mut command, path, gh, remote).await?;
    command.args(["pull", "--ff-only", "--no-recurse-submodules", "--", remote]);
    let (success, stdout, stderr) = execute_with_timeout(&mut command, 30).await?;
    if !success {
        let msg = String::from_utf8_lossy(&stderr).trim().to_string();
        return Err(error(if msg.is_empty() {
            "Pull failed (fast-forward only). Resolve divergence or fetch first.".to_string()
        } else {
            msg
        }));
    }
    let mut repo = repository(path).await?;
    if let Some(obj) = repo.as_object_mut() {
        obj.insert(
            "sync_output".into(),
            json!(String::from_utf8_lossy(&stdout).trim()),
        );
    }
    Ok(repo)
}

pub(super) async fn text_pub(path: &Path, args: &[&str]) -> Result<String, DomainError> {
    text(path, args).await
}

pub async fn push_remote(
    path: &Path,
    gh: Option<&Path>,
    remote: &str,
    set_upstream: bool,
    expected_oid: Option<&str>,
) -> Result<Value, DomainError> {
    validate_root(path).await?;
    let names = text(path, &["remote"]).await?;
    if remote.starts_with('-') || !names.lines().any(|name| name == remote) {
        return Err(error("Select an existing remote"));
    }
    let refspec = super::github_refs::resolve_push_refspec(path, expected_oid).await?;
    let mut command = git_command(path, &[]);
    attach_remote_auth(&mut command, path, gh, remote).await?;
    let args = if set_upstream {
        vec!["push", "--set-upstream", "--", remote, refspec.as_str()]
    } else {
        vec!["push", "--", remote, refspec.as_str()]
    };
    command.args(args);
    let (success, stdout, stderr) = execute_with_timeout(&mut command, 30).await?;
    if !success {
        let msg = String::from_utf8_lossy(&stderr).trim().to_string();
        return Err(error(if msg.is_empty() {
            "Push failed; verify branch upstream and repository write permissions.".to_string()
        } else {
            msg
        }));
    }
    let mut repo = repository(path).await?;
    if let Some(obj) = repo.as_object_mut() {
        let out = String::from_utf8_lossy(&stdout);
        let err = String::from_utf8_lossy(&stderr);
        let summary = if out.trim().is_empty() {
            err.trim()
        } else {
            out.trim()
        };
        obj.insert("sync_output".into(), json!(summary));
    }
    Ok(repo)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_github_repo_slugs() {
        assert_eq!(
            validate_repo_slug("civi0411/Custos").unwrap(),
            ("civi0411", "Custos")
        );
        assert!(validate_repo_slug("bad").is_err());
        assert!(validate_repo_slug("../evil/repo").is_err());
        assert!(validate_repo_slug("-flag/repo").is_err());
        assert!(validate_repo_slug("owner/repo/extra").is_err());
    }
}
