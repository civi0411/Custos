//! Host Login-Shell Environment & Version-Manager PATH Hydration
//!
//! Ensures GUI-launched `custos-daemon` (from macOS Finder/Dock, Linux `.desktop`, or Windows Start Menu)
//! discovers user-installed toolchains (`nvm`, `fnm`, `volta`, `bun`, `pnpm`, `cargo`, `mise`, `asdf`,
//! Homebrew, `~/.local/bin`) both synchronously at boot and asynchronously via a detached login-shell probe.

use std::collections::HashSet;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::{OnceLock, RwLock};

static LOGIN_SHELL_PATHS: OnceLock<RwLock<Vec<PathBuf>>> = OnceLock::new();
static PROBE_STARTED: OnceLock<()> = OnceLock::new();

fn login_paths_store() -> &'static RwLock<Vec<PathBuf>> {
    LOGIN_SHELL_PATHS.get_or_init(|| RwLock::new(Vec::new()))
}

/// Spawns a non-blocking background probe to extract `$PATH` from the user's login shell (`$SHELL -ilc`).
/// Safe against interactive `.zshrc` prompts (`stdin` is `/dev/null`, isolated session, 3s wall-clock cap).
pub fn spawn_login_shell_path_hydration() {
    if PROBE_STARTED.set(()).is_err() {
        return;
    }
    #[cfg(unix)]
    {
        std::thread::Builder::new()
            .name("custos-shell-path-probe".into())
            .spawn(|| {
                if let Some(paths) = probe_unix_login_shell_path() {
                    if let Ok(mut guard) = login_paths_store().write() {
                        *guard = paths;
                    }
                    crate::harnesses::binary::invalidate_binary_cache();
                }
            })
            .ok();
    }
}

#[cfg(unix)]
fn probe_unix_login_shell_path() -> Option<Vec<PathBuf>> {
    use std::os::unix::process::CommandExt;
    use std::process::{Command, Stdio};
    use std::time::{Duration, Instant};

    let shell = std::env::var("SHELL").unwrap_or_else(|_| {
        if cfg!(target_os = "macos") {
            "/bin/zsh".to_string()
        } else {
            "/bin/bash".to_string()
        }
    });

    let marker_start = "__CUSTOS_PATH_START__";
    let marker_end = "__CUSTOS_PATH_END__";
    let expr = format!("printf '{marker_start}%s{marker_end}' \"$PATH\"");

    let mut cmd = Command::new(&shell);
    cmd.args(["-ilc", &expr])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());

    unsafe {
        cmd.pre_exec(|| {
            let _ = libc::setsid();
            Ok(())
        });
    }

    let mut child = cmd.spawn().ok()?;
    let pid = child.id();
    let deadline = Instant::now() + Duration::from_secs(3);

    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) => {
                if Instant::now() >= deadline {
                    unsafe {
                        let _ = libc::kill(-(pid as i32), libc::SIGKILL);
                    }
                    let _ = child.kill();
                    let _ = child.wait();
                    return None;
                }
                std::thread::sleep(Duration::from_millis(25));
            }
            Err(_) => return None,
        }
    }

    let out = child.wait_with_output().ok()?;
    let text = String::from_utf8_lossy(&out.stdout);
    let start_idx = text.find(marker_start)? + marker_start.len();
    let end_idx = text[start_idx..].find(marker_end)? + start_idx;
    let raw_path = &text[start_idx..end_idx];

    let parsed: Vec<PathBuf> = std::env::split_paths(raw_path)
        .filter(|p| !p.as_os_str().is_empty())
        .collect();
    if parsed.is_empty() {
        None
    } else {
        Some(parsed)
    }
}

/// Collects deterministic version-manager and standard user/system binary directories.
fn collect_seed_bin_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();

    #[cfg(unix)]
    {
        if let Some(home) = dirs::home_dir() {
            // Node version managers (sorted descending so newest Node runtime wins)
            append_sorted_version_bins(&home.join(".nvm/versions/node"), "bin", &mut dirs);
            append_sorted_version_bins(
                &home.join(".fnm/node-versions"),
                "installation/bin",
                &mut dirs,
            );

            for rel in [
                ".volta/bin",
                ".bun/bin",
                ".local/share/mise/shims",
                ".asdf/shims",
                ".local/bin",
                ".cargo/bin",
                ".opencode/bin",
                ".claude/local",
                "Library/pnpm",
                ".local/share/pnpm",
                "go/bin",
            ] {
                dirs.push(home.join(rel));
            }
        }
        for sys in [
            "/opt/homebrew/bin",
            "/opt/homebrew/sbin",
            "/usr/local/bin",
            "/usr/local/sbin",
            "/usr/bin",
            "/bin",
            "/usr/sbin",
            "/sbin",
        ] {
            dirs.push(PathBuf::from(sys));
        }
    }

    #[cfg(windows)]
    {
        if let Ok(userprofile) = std::env::var("USERPROFILE") {
            let home = Path::new(&userprofile);
            for rel in [".cargo\\bin", ".local\\bin", ".bun\\bin", ".volta\\bin"] {
                dirs.push(home.join(rel));
            }
        }
        if let Ok(appdata) = std::env::var("APPDATA") {
            dirs.push(Path::new(&appdata).join("npm"));
        }
        if let Ok(localappdata) = std::env::var("LOCALAPPDATA") {
            let local = Path::new(&localappdata);
            dirs.push(local.join("pnpm"));
            dirs.push(local.join("Programs\\Microsoft VS Code\\bin"));
            dirs.push(local.join("Programs\\Cursor\\resources\\app\\bin"));
        }
    }

    dirs
}

#[cfg(unix)]
fn append_sorted_version_bins(root: &Path, sub: &str, out: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(root) else {
        return;
    };
    let mut versions: Vec<PathBuf> = entries
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.is_dir())
        .collect();
    versions.sort_by(|a, b| b.file_name().cmp(&a.file_name()));
    for v in versions {
        let bin_dir = v.join(sub);
        if bin_dir.is_dir() {
            out.push(bin_dir);
        }
    }
}

/// Returns the deduplicated, hydrated `PATH` string combining login-shell PATH,
/// current process `PATH`, and version-manager / toolchain binary directories.
pub fn hydrated_path_os() -> OsString {
    let mut merged: Vec<PathBuf> = Vec::new();
    let mut seen: HashSet<PathBuf> = HashSet::new();

    let mut push_unique = |p: PathBuf| {
        if !p.as_os_str().is_empty() && seen.insert(p.clone()) {
            merged.push(p);
        }
    };

    if let Ok(guard) = login_paths_store().read() {
        for p in guard.iter() {
            push_unique(p.clone());
        }
    }

    if let Some(current) = std::env::var_os("PATH") {
        for p in std::env::split_paths(&current) {
            push_unique(p);
        }
    }

    for p in collect_seed_bin_dirs() {
        push_unique(p);
    }

    std::env::join_paths(merged).unwrap_or_else(|_| std::env::var_os("PATH").unwrap_or_default())
}

/// String form of [`hydrated_path_os`] for environments requiring UTF-8 `PATH`.
pub fn hydrated_path() -> String {
    hydrated_path_os().to_string_lossy().into_owned()
}

/// Prepends `resolved_bin`'s parent directory onto [`hydrated_path_os`] so shebang scripts
/// (`#!/usr/bin/env node`, `#!/usr/bin/env python3`) always locate their sibling interpreter.
pub fn with_cli_runtime_on_path(resolved_bin: &Path) -> OsString {
    let base = hydrated_path_os();
    let Some(parent) = resolved_bin.parent().filter(|p| !p.as_os_str().is_empty()) else {
        return base;
    };
    let mut paths = vec![parent.to_path_buf()];
    for p in std::env::split_paths(&base) {
        if p != parent {
            paths.push(p);
        }
    }
    std::env::join_paths(paths).unwrap_or(base)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hydrated_path_is_non_empty_and_prepends_cli_parent() {
        let path = hydrated_path();
        assert!(!path.is_empty());
        let fake_bin = Path::new("/tmp/custos_fake_nvm_node/bin/claude");
        let runtime_path = with_cli_runtime_on_path(fake_bin);
        let first = std::env::split_paths(&runtime_path).next().unwrap();
        assert_eq!(first, PathBuf::from("/tmp/custos_fake_nvm_node/bin"));
    }
}
