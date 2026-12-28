pub mod bubblewrap;
pub mod capability_observations;
pub mod developer;
pub mod developer_helpers;
pub mod seatbelt;
pub mod windows_job;

pub use bubblewrap::*;
pub use capability_observations::*;
pub use developer::*;
pub use developer_helpers::*;
pub use seatbelt::*;
pub use windows_job::*;

/// Shared 3-layer OS sandbox specification (`Base OS + Workspace Lock + CLI State Allowlist`).
#[derive(Debug, Clone, Default)]
pub struct HostSandboxSpec {
    pub workspace_root: std::path::PathBuf,
    pub writable_state_dirs: Vec<String>,
    pub allow_network: bool,
    /// When true, blocks macOS Keychains in addition to SSH/AWS/GPG secret stores (`DeveloperBashSandbox`).
    /// CLI harnesses keep `false` so OAuth tokens in Keychain remain accessible (`CliHarnessSandbox`).
    pub deny_keychain: bool,
    /// Paths blocked from `file-read*` in the OS sandbox (e.g. Blinded Quant `oos_vault`).
    pub denied_read_paths: Vec<std::path::PathBuf>,
}

/// Default deny-read paths for developer bash execution (`oos_vault/`, `~/.custos`,
/// browser profile dirs, and `~/Documents`).
pub fn default_developer_denied_read_paths(
    workspace_root: &std::path::Path,
) -> Vec<std::path::PathBuf> {
    let mut denied = vec![workspace_root.join("oos_vault")];
    if let Some(home) = dirs::home_dir() {
        for rel in [
            ".custos",
            "Documents",
            "Library/Application Support/Google/Chrome",
            "Library/Application Support/Firefox",
            "Library/Application Support/Arc",
            "Library/Safari",
            ".config/google-chrome",
            ".mozilla",
        ] {
            denied.push(home.join(rel));
        }
    }
    denied
}

/// Emits both raw and canonicalized forms of a path so symlinked macOS prefixes
/// (`/var -> /private/var`, `/tmp -> /private/tmp`) never bypass Seatbelt subpath rules.
pub fn expand_raw_and_canonical(path: &std::path::Path) -> Vec<std::path::PathBuf> {
    let mut out = vec![path.to_path_buf()];
    if let Ok(canon) = std::fs::canonicalize(path) {
        if canon != path {
            out.push(canon);
        }
    }
    out
}

/// Resolves validated relative `$HOME/<dir>` state paths (rejecting traversal or absolute paths).
pub fn resolve_safe_home_state_dirs(rel_dirs: &[String]) -> Vec<std::path::PathBuf> {
    let Some(home) = dirs::home_dir() else {
        return Vec::new();
    };
    rel_dirs
        .iter()
        .filter_map(|raw| {
            let trimmed = raw.trim();
            if trimmed.is_empty()
                || trimmed.starts_with('/')
                || trimmed.starts_with('\\')
                || trimmed.contains("..")
                || trimmed.chars().any(char::is_control)
            {
                return None;
            }
            Some(home.join(trimmed))
        })
        .collect()
}

/// Wraps a host command in the OS-native fail-closed sandbox (`Seatbelt`, `Bubblewrap`, or `WindowsJob`).
pub fn wrap_host_sandbox_command(
    workspace_root: &std::path::Path,
    allow_network: bool,
    program: &str,
    args: &[String],
) -> Result<tokio::process::Command, custos_contracts::DomainError> {
    wrap_host_sandbox_command_with_spec(
        &HostSandboxSpec {
            workspace_root: workspace_root.to_path_buf(),
            writable_state_dirs: Vec::new(),
            allow_network,
            deny_keychain: true,
            ..Default::default()
        },
        program,
        args,
    )
}

/// Strips inherited parent environment secrets while preserving minimal POSIX/XDG keys
/// needed by sandboxed CLI harnesses.
pub fn apply_cli_sandbox_env(cmd: &mut tokio::process::Command) {
    cmd.env_clear();
    for key in [
        "HOME",
        "USER",
        "LOGNAME",
        "TMPDIR",
        "LANG",
        "LC_ALL",
        "TERM",
        "SHELL",
        "XDG_CONFIG_HOME",
        "XDG_DATA_HOME",
        "XDG_STATE_HOME",
        "SSL_CERT_FILE",
    ] {
        if let Ok(val) = std::env::var(key) {
            cmd.env(key, val);
        }
    }
}

pub fn wrap_host_sandbox_command_with_spec(
    spec: &HostSandboxSpec,
    program: &str,
    args: &[String],
) -> Result<tokio::process::Command, custos_contracts::DomainError> {
    #[cfg(target_os = "macos")]
    {
        SeatbeltSandbox::new(&spec.workspace_root, spec.allow_network)
            .with_state_dirs(spec.writable_state_dirs.clone())
            .with_deny_keychain(spec.deny_keychain)
            .with_denied_read_paths(spec.denied_read_paths.clone())
            .wrap_command(program, args)
    }
    #[cfg(target_os = "linux")]
    {
        let denied_read = spec
            .denied_read_paths
            .iter()
            .map(|p| p.to_string_lossy().into_owned())
            .collect();
        BubblewrapSandbox::new(&spec.workspace_root, spec.allow_network)
            .with_state_dirs(spec.writable_state_dirs.clone())
            .with_denied_read_paths(denied_read)
            .wrap_command(program, args)
    }
    #[cfg(target_os = "windows")]
    {
        WindowsJobSandbox::new(spec.workspace_root.clone()).wrap_command(program, args)
    }
    #[cfg(not(any(target_os = "macos", target_os = "linux", target_os = "windows")))]
    {
        let _ = (spec, program, args);
        Err(custos_contracts::DomainError::Unauthorized(
            "Fail-closed OS sandbox unsupported on this host OS".into(),
        ))
    }
}
