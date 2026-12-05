//! Client-side daemon connection helpers and re-exported `ProfileResolver` from `custos-protocol`.

use crate::local_api::LocalApiClient;
pub use custos_protocol::profile::{DaemonLifecycleState, ProfileResolver};
use std::sync::Arc;

pub fn spawn_daemon_process() {
    spawn_daemon_process_with_profile(None);
}

pub fn spawn_daemon_process_with_profile(profile: Option<&ProfileResolver>) {
    let daemon_bin =
        std::env::var("CUSTOS_DAEMON_BIN").unwrap_or_else(|_| "custos-daemon".to_string());
    let mut cmd = std::process::Command::new(&daemon_bin);

    if let Ok(current_exe) = std::env::current_exe() {
        if let Some(parent) = current_exe.parent() {
            let candidate = parent.join("custos-daemon");
            let candidate_exe = parent.join("custos-daemon.exe");
            if candidate_exe.exists() {
                cmd = std::process::Command::new(candidate_exe);
            } else if candidate.exists() {
                cmd = std::process::Command::new(candidate);
            }
        }
    }

    if let Some(p) = profile {
        cmd.env("CUSTOS_PROFILE", p.profile_id());
        cmd.env("CUSTOS_PROFILE_DIR", p.profile_dir());
    }

    cmd.stdin(std::process::Stdio::null());
    cmd.stdout(std::process::Stdio::null());
    cmd.stderr(std::process::Stdio::inherit());

    match cmd.spawn() {
        Ok(mut child) => {
            // Reap in a lightweight background thread if it exits immediately (e.g. lock contention)
            // so the parent process never accumulates `<defunct>` zombies.
            std::thread::spawn(move || {
                let _ = child.wait();
            });
            eprintln!("[Client] Spawned background custos-daemon process");
        }
        Err(e) => eprintln!("[Client] Notice: unable to spawn daemon binary directly: {e}"),
    }
}

pub async fn ensure_daemon_client_async(
    profile: &ProfileResolver,
) -> Result<Arc<LocalApiClient>, String> {
    if let Some(port) = profile.read_port() {
        let client = LocalApiClient::from_port(port);
        if client.ping().await.is_ok() {
            return Ok(Arc::new(client));
        }
    }

    spawn_daemon_process_with_profile(Some(profile));

    let start = tokio::time::Instant::now();
    while start.elapsed() < std::time::Duration::from_secs(30) {
        if let Some(port) = profile.read_port() {
            let client = LocalApiClient::from_port(port);
            if client.ping().await.is_ok() {
                return Ok(Arc::new(client));
            }
        }
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    }

    Err(format!(
        "Failed to connect to custos-daemon for profile '{}' (port {:?})",
        profile.profile_id(),
        profile.read_port()
    ))
}

pub fn ensure_daemon_client(profile: &ProfileResolver) -> Result<Arc<LocalApiClient>, String> {
    if let Ok(handle) = tokio::runtime::Handle::try_current() {
        if handle.runtime_flavor() == tokio::runtime::RuntimeFlavor::MultiThread {
            return tokio::task::block_in_place(|| {
                handle.block_on(ensure_daemon_client_async(profile))
            });
        }
        let profile_clone = profile.clone();
        return std::thread::spawn(move || {
            let rt = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .map_err(|e| e.to_string())?;
            rt.block_on(ensure_daemon_client_async(&profile_clone))
        })
        .join()
        .map_err(|_| "Daemon bootstrap helper thread panicked".to_string())?;
    }
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|e| e.to_string())?;
    rt.block_on(ensure_daemon_client_async(profile))
}
