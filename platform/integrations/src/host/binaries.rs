//! Host OS Binary Resolution Utilities
//!
//! Resolves paths to external CLI binaries on the host machine (`agent-browser`,
//! `ssh`, `gh`, `git`) using environment overrides and the hydrated login-shell `PATH`
//! without spawning blocking `which` subprocesses.

use std::path::PathBuf;

use crate::harnesses::binary::{is_executable_file, resolve_binary_path};

fn resolve_env_override(var: &str) -> Option<PathBuf> {
    let raw = std::env::var(var).ok()?;
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let p = PathBuf::from(trimmed);
    if is_executable_file(&p) {
        Some(p)
    } else {
        resolve_binary_path(trimmed)
    }
}

pub fn resolve_agent_browser_binary() -> Option<PathBuf> {
    resolve_env_override("AGENT_BROWSER_BINARY").or_else(|| resolve_binary_path("agent-browser"))
}

pub fn resolve_ssh_binary() -> Option<PathBuf> {
    resolve_env_override("SSH_BINARY").or_else(|| resolve_binary_path("ssh"))
}

pub fn resolve_gh_binary() -> Option<PathBuf> {
    resolve_env_override("GH_BINARY").or_else(|| resolve_binary_path("gh"))
}

pub fn resolve_git_binary() -> PathBuf {
    resolve_env_override("GIT_BINARY")
        .or_else(|| resolve_binary_path("git"))
        .unwrap_or_else(|| PathBuf::from("git"))
}
