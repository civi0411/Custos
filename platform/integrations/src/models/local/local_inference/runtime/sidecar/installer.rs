//! Prebuilt `llama-server` Binary Probe & Official Release Installer

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use tokio::process::Command;

use super::types::find_llama_server_binary;
use crate::errors::ProviderError;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalEngineStatus {
    pub installed: bool,
    pub binary_path: Option<String>,
    pub source: String,
    pub version: Option<String>,
    pub platform_target: String,
    pub managed_install_dir: Option<String>,
}

pub fn platform_asset_hint() -> &'static str {
    #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
    {
        "macos-arm64"
    }
    #[cfg(all(target_os = "macos", target_arch = "x86_64"))]
    {
        "macos-x64"
    }
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    {
        "ubuntu-x64"
    }
    #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
    {
        "win-cpu-x64"
    }
    #[cfg(not(any(
        all(target_os = "macos", target_arch = "aarch64"),
        all(target_os = "macos", target_arch = "x86_64"),
        all(target_os = "linux", target_arch = "x86_64"),
        all(target_os = "windows", target_arch = "x86_64")
    )))]
    {
        "unsupported"
    }
}

pub fn managed_bin_dir() -> Option<PathBuf> {
    if let Some(custom) = std::env::var_os("CUSTOS_HOME").filter(|s| !s.is_empty()) {
        return Some(PathBuf::from(custom).join("bin"));
    }
    let home = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)?;
    Some(home.join(".custos").join("bin"))
}

pub async fn probe_local_engine_status() -> LocalEngineStatus {
    let managed_dir = managed_bin_dir().map(|p| p.to_string_lossy().into_owned());
    let bin = find_llama_server_binary();
    let Some(path) = bin else {
        return LocalEngineStatus {
            installed: false,
            binary_path: None,
            source: "not_installed".to_string(),
            version: None,
            platform_target: platform_asset_hint().to_string(),
            managed_install_dir: managed_dir,
        };
    };

    let source = if path.to_string_lossy().contains(".custos") {
        "custos_managed"
    } else if path.starts_with("/opt/homebrew") {
        "homebrew"
    } else if std::env::var_os("CUSTOS_LLAMA_SERVER").is_some() {
        "env_override"
    } else {
        "system_path"
    };

    let version = Command::new(&path)
        .arg("--version")
        .output()
        .await
        .ok()
        .and_then(|out| {
            let txt = String::from_utf8_lossy(&out.stdout).to_string()
                + &String::from_utf8_lossy(&out.stderr);
            txt.lines()
                .find(|l| !l.trim().is_empty())
                .map(|s| s.trim().to_string())
        });

    LocalEngineStatus {
        installed: true,
        binary_path: Some(path.to_string_lossy().into_owned()),
        source: source.to_string(),
        version,
        platform_target: platform_asset_hint().to_string(),
        managed_install_dir: managed_dir,
    }
}

/// Downloads and installs an official prebuilt `llama-server` release from `ggml-org/llama.cpp`
/// into `~/.custos/bin/`, making sidecar inference work zero-setup on fresh systems.
pub async fn install_prebuilt_llama_server() -> Result<LocalEngineStatus, ProviderError> {
    let hint = platform_asset_hint();
    if hint == "unsupported" {
        return Err(ProviderError::ExecutionError(
            "No official prebuilt llama-server archive for this OS/architecture; set CUSTOS_LLAMA_SERVER.".to_string(),
        ));
    }
    let bin_dir = managed_bin_dir().ok_or_else(|| {
        ProviderError::ExecutionError(
            "Cannot determine home directory for ~/.custos/bin".to_string(),
        )
    })?;
    tokio::fs::create_dir_all(&bin_dir)
        .await
        .map_err(|e| ProviderError::ExecutionError(format!("Failed creating bin dir: {e}")))?;

    let client = reqwest::Client::builder()
        .user_agent("Custos-LocalEngine-Installer/1.0")
        .build()
        .map_err(|e| ProviderError::ExecutionError(e.to_string()))?;

    let release: serde_json::Value = client
        .get("https://api.github.com/repos/ggml-org/llama.cpp/releases/latest")
        .send()
        .await
        .map_err(|e| ProviderError::ExecutionError(format!("GitHub release lookup failed: {e}")))?
        .error_for_status()
        .map_err(|e| ProviderError::ExecutionError(format!("GitHub release HTTP error: {e}")))?
        .json()
        .await
        .map_err(|e| ProviderError::ExecutionError(format!("Invalid GitHub release JSON: {e}")))?;

    let assets = release
        .get("assets")
        .and_then(|v| v.as_array())
        .ok_or_else(|| ProviderError::ExecutionError("No release assets published".to_string()))?;

    let asset = assets
        .iter()
        .find(|a| {
            let name = a.get("name").and_then(|n| n.as_str()).unwrap_or("");
            name.contains(hint) && (name.ends_with(".tar.gz") || name.ends_with(".zip"))
        })
        .ok_or_else(|| {
            ProviderError::ExecutionError(format!(
                "No llama.cpp asset matching target '{hint}' in latest release"
            ))
        })?;

    let url = asset
        .get("browser_download_url")
        .and_then(|u| u.as_str())
        .ok_or_else(|| ProviderError::ExecutionError("Missing asset download URL".to_string()))?;
    let asset_name = asset
        .get("name")
        .and_then(|n| n.as_str())
        .unwrap_or("llama-server.archive");

    let archive_path = bin_dir.join(asset_name);
    let bytes = client
        .get(url)
        .send()
        .await
        .map_err(|e| ProviderError::ExecutionError(format!("Asset download failed: {e}")))?
        .error_for_status()
        .map_err(|e| ProviderError::ExecutionError(format!("Asset HTTP error: {e}")))?
        .bytes()
        .await
        .map_err(|e| ProviderError::ExecutionError(format!("Archive read failed: {e}")))?;

    tokio::fs::write(&archive_path, &bytes)
        .await
        .map_err(|e| ProviderError::ExecutionError(format!("Failed writing archive: {e}")))?;

    extract_llama_server_archive(&archive_path, &bin_dir).await?;
    let _ = tokio::fs::remove_file(&archive_path).await;
    Ok(probe_local_engine_status().await)
}

async fn extract_llama_server_archive(archive: &Path, bin_dir: &Path) -> Result<(), ProviderError> {
    let name = archive.file_name().and_then(|s| s.to_str()).unwrap_or("");
    let status = if name.ends_with(".tar.gz") {
        Command::new("tar")
            .arg("-xzf")
            .arg(archive)
            .arg("-C")
            .arg(bin_dir)
            .status()
            .await
    } else {
        #[cfg(target_os = "windows")]
        {
            Command::new("powershell")
                .args([
                    "-NoProfile",
                    "-Command",
                    &format!(
                        "Expand-Archive -Path '{}' -DestinationPath '{}' -Force",
                        archive.display(),
                        bin_dir.display()
                    ),
                ])
                .status()
                .await
        }
        #[cfg(not(target_os = "windows"))]
        {
            Command::new("unzip")
                .arg("-o")
                .arg(archive)
                .arg("-d")
                .arg(bin_dir)
                .status()
                .await
        }
    }
    .map_err(|e| ProviderError::ExecutionError(format!("Failed extracting archive: {e}")))?;

    if !status.success() {
        return Err(ProviderError::ExecutionError(format!(
            "Archive extractor failed with status {status}"
        )));
    }

    // Flatten nested bin/ directory if tar extracted build/bin/llama-server
    promote_binary_from_subdirs(bin_dir).await;
    Ok(())
}

async fn promote_binary_from_subdirs(bin_dir: &Path) {
    let exe_name = if cfg!(target_os = "windows") {
        "llama-server.exe"
    } else {
        "llama-server"
    };
    let target = bin_dir.join(exe_name);
    if target.is_file() {
        set_executable(&target);
        return;
    }
    let mut stack = vec![bin_dir.to_path_buf()];
    while let Some(dir) = stack.pop() {
        if let Ok(mut rd) = tokio::fs::read_dir(&dir).await {
            while let Ok(Some(entry)) = rd.next_entry().await {
                let p = entry.path();
                if p.is_dir() {
                    stack.push(p);
                } else if p.file_name().and_then(|s| s.to_str()) == Some(exe_name) {
                    if let Some(parent) = p.parent() {
                        // Copy companion dylibs/so/dll alongside binary so dynamic linking works cleanly
                        if let Ok(siblings) = std::fs::read_dir(parent) {
                            for sib in siblings.flatten() {
                                let sp = sib.path();
                                if sp.is_file() {
                                    if let Some(fname) = sp.file_name() {
                                        let dest = bin_dir.join(fname);
                                        let _ = std::fs::copy(&sp, &dest);
                                        set_executable(&dest);
                                    }
                                }
                            }
                        }
                    }
                    return;
                }
            }
        }
    }
}

fn set_executable(path: &Path) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Ok(meta) = std::fs::metadata(path) {
            let mut perms = meta.permissions();
            perms.set_mode(0o755);
            let _ = std::fs::set_permissions(path, perms);
        }
    }
    #[cfg(not(unix))]
    let _ = path;
}
