use crate::errors::ProviderError;
use custos_contracts::LoadedModelInstance;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::process::{Child, Command};
use tokio::sync::Mutex;
use tracing::info;

use super::launch_plan::{
    active_sidecar_requests, apply_launch_rung_args, build_launch_rungs_with_options,
    ensure_sidecar_api_key_file, ephemeral_sidecar_api_key, SidecarLaunchSpec,
};

struct LaunchedSidecar {
    child: Child,
    port: u16,
    context_size: usize,
    gpu_layers: Option<u32>,
    api_key_file: Option<PathBuf>,
}
use super::types::{
    find_llama_server_binary, get_manager, get_sidecar_port, is_sidecar_healthy, ActiveSidecar,
    SIDECAR_PORT,
};

fn allocate_loopback_port() -> Result<u16, ProviderError> {
    let listener =
        std::net::TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0)).map_err(|e| {
            ProviderError::ExecutionError(format!("Failed to allocate a loopback port: {e}"))
        })?;
    let port = listener
        .local_addr()
        .map_err(|e| {
            ProviderError::ExecutionError(format!("Failed to inspect loopback port: {e}"))
        })?
        .port();
    Ok(port)
}

async fn try_spawn_rung(
    binary: &Path,
    model_name: &str,
    spec: &SidecarLaunchSpec<'_>,
) -> Result<Child, ProviderError> {
    let port = spec.port;
    let model_path = spec.model_path;
    let mut cmd = Command::new(binary);
    apply_launch_rung_args(&mut cmd, spec);
    cmd.stdout(std::process::Stdio::piped());
    cmd.stderr(std::process::Stdio::piped());

    let mut child = cmd.spawn().map_err(|e| {
        ProviderError::ExecutionError(format!("Failed to spawn llama-server sidecar: {e}"))
    })?;

    let stderr_buffer = Arc::new(Mutex::new(std::collections::VecDeque::<String>::new()));
    if let Some(stdout) = child.stdout.take() {
        tokio::spawn(drain_diagnostics(stdout, "stdout", None));
    }
    if let Some(stderr) = child.stderr.take() {
        tokio::spawn(drain_diagnostics(
            stderr,
            "stderr",
            Some(stderr_buffer.clone()),
        ));
    }

    let start_wait = Instant::now();
    let max_wait = Duration::from_secs(60);
    let health_url = format!("http://127.0.0.1:{port}/health");
    let client = reqwest::Client::builder()
        .timeout(Duration::from_millis(1500))
        .build()
        .unwrap_or_default();

    while start_wait.elapsed() < max_wait {
        tokio::time::sleep(Duration::from_millis(350)).await;
        if let Ok(Some(status)) = child.try_wait() {
            let last_errors: Vec<String> = stderr_buffer.lock().await.iter().cloned().collect();
            let details = if last_errors.is_empty() {
                "No stderr output recorded from llama-server process.".to_string()
            } else {
                last_errors.join("\n")
            };
            return Err(ProviderError::ExecutionError(format!(
                "llama-server exited during model load with status {status}. Engine diagnostics:\n{details}"
            )));
        }
        if let Ok(res) = client
            .get(&health_url)
            .bearer_auth(ephemeral_sidecar_api_key())
            .send()
            .await
        {
            if res.status().is_success() {
                let models_url = format!("http://127.0.0.1:{port}/v1/models");
                if let Ok(models_res) = client
                    .get(&models_url)
                    .bearer_auth(ephemeral_sidecar_api_key())
                    .send()
                    .await
                {
                    if let Ok(json) = models_res.json::<serde_json::Value>().await {
                        if let Some(data) = json.get("data").and_then(|d| d.as_array()) {
                            let matches_model = data.iter().any(|item| {
                                let id = item.get("id").and_then(|v| v.as_str()).unwrap_or("");
                                id.eq_ignore_ascii_case(model_name)
                                    || model_path.to_string_lossy().contains(id)
                                    || id.contains(model_name)
                            });
                            if matches_model || !data.is_empty() {
                                return Ok(child);
                            }
                        }
                    }
                }
            }
        }
    }

    let _ = child.kill().await;
    let last_errors: Vec<String> = stderr_buffer.lock().await.iter().cloned().collect();
    let details = if last_errors.is_empty() {
        "No stderr recorded.".to_string()
    } else {
        last_errors.join("\n")
    };
    Err(ProviderError::ExecutionError(format!(
        "llama-server timed out after {}s waiting for model to load. Last engine diagnostics:\n{}",
        max_wait.as_secs(),
        details
    )))
}

/// Spawns a dedicated `llama-server` process for the specified model using a 10-rung fallback ladder.
/// A healthy existing process is replaced only after the candidate is healthy.
pub async fn start_sidecar(
    model_path: &Path,
    profile: &custos_contracts::LocalModelLoadProfile,
) -> Result<LoadedModelInstance, ProviderError> {
    let context_size = usize::try_from(profile.context_size).map_err(|_| {
        ProviderError::ExecutionError("Local model context size exceeds this platform".to_string())
    })?;
    let gpu_layers = match profile.gpu_mode.as_str() {
        "auto" => None,
        "max" => Some(u32::MAX),
        "off" => Some(0),
        "manual" => profile.gpu_layers,
        other => {
            return Err(ProviderError::ExecutionError(format!(
                "Unsupported GPU mode: {other}"
            )))
        }
    };
    let binary = find_llama_server_binary().ok_or_else(|| {
        ProviderError::ExecutionError(
            "llama-server was not found. Install it from AI Setup or set CUSTOS_LLAMA_SERVER."
                .to_string(),
        )
    })?;

    if !model_path.exists() {
        return Err(ProviderError::ExecutionError(format!(
            "Model file not found at: {}",
            model_path.display()
        )));
    }

    let model_name = model_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("local-model")
        .to_string();
    let mmproj_path = if profile.vision_enabled.unwrap_or(true) {
        crate::local_inference::discovery::folder_scanner::find_paired_mmproj(model_path)
    } else {
        None
    };

    let ot_flags = compute_sidecar_ot_flags(model_path, context_size, profile);
    let manager = get_manager();
    let mut guard = manager.lock().await;
    let rungs = build_launch_rungs_with_options(
        context_size,
        gpu_layers,
        profile.flash_attention,
        profile.eval_batch_size,
        !profile.mmap,
        profile.kv_cache_quant.as_deref(),
        !matches!(profile.speculative_mode.as_deref(), Some("off")),
    );

    let start_wait = Instant::now();
    let mut last_err: Option<ProviderError> = None;
    let mut launched: Option<LaunchedSidecar> = None;

    for (rung_idx, rung) in rungs.iter().enumerate() {
        let port = allocate_loopback_port()?;
        let api_key_file = ensure_sidecar_api_key_file(port);
        let spec = SidecarLaunchSpec {
            model_path,
            port,
            rung,
            cpu_threads: profile.cpu_threads,
            mlock: profile.mlock,
            api_key_file: api_key_file.as_deref(),
            mmproj_path: mmproj_path.as_deref(),
            ot_flags: &ot_flags,
        };
        info!(
            model = %model_name,
            rung = rung_idx,
            port = port,
            context_size = rung.context_size,
            gpu_layers = ?rung.gpu_layers,
            parallel_slots = rung.parallel_slots,
            "Spawning managed llama-server sidecar"
        );
        match try_spawn_rung(&binary, &model_name, &spec).await {
            Ok(child) => {
                launched = Some(LaunchedSidecar {
                    child,
                    port,
                    context_size: rung.context_size,
                    gpu_layers: rung.gpu_layers,
                    api_key_file,
                });
                break;
            }
            Err(err) => {
                if let Some(ref kp) = api_key_file {
                    let _ = std::fs::remove_file(kp);
                }
                tracing::warn!(rung = rung_idx, error = %err, "Sidecar launch rung failed, stepping down ladder");
                last_err = Some(err);
            }
        }
    }

    let LaunchedSidecar {
        child,
        port,
        context_size: effective_ctx,
        gpu_layers: effective_ngl,
        api_key_file,
    } = match launched {
        Some(v) => v,
        None => {
            return Err(last_err.unwrap_or_else(|| {
                ProviderError::ExecutionError("All sidecar launch rungs failed".to_string())
            }))
        }
    };

    let loaded_at = chrono::Utc::now().timestamp_millis();
    let instance_id = format!(
        "sidecar_{}",
        &custos_contracts::digest(model_name.as_bytes())[..12]
    );

    let reported_gpu_layers = if matches!(profile.gpu_mode.as_str(), "manual" | "off") {
        effective_ngl
    } else {
        None
    };
    let instance = LoadedModelInstance {
        instance_id,
        model_name: model_name.clone(),
        model_path: model_path.to_string_lossy().to_string(),
        backend_id: "llama-server-sidecar".to_string(),
        context_limit: effective_ctx as u64,
        memory_used_bytes: 0,
        loaded_at,
        profile_revision: profile.revision,
        effective_gpu_layers: reported_gpu_layers,
        generation_verified: false,
    };

    // Only replace the active instance after the candidate has proved healthy.
    if let Some(mut existing) = guard.take() {
        info!(previous = %existing.model_name, "Replacing healthy llama-server sidecar");
        let _ = existing.child.kill().await;
        let _ = existing.child.wait().await;
        if let Some(kp) = existing.api_key_file {
            let _ = std::fs::remove_file(kp);
        }
    }
    SIDECAR_PORT.store(port, Ordering::Relaxed);

    *guard = Some(ActiveSidecar {
        child,
        model_path: model_path.to_path_buf(),
        model_name,
        port,
        context_size: effective_ctx,
        loaded_at,
        last_used_at: Instant::now(),
        gpu_layers: reported_gpu_layers,
        profile_revision: profile.revision,
        generation_verified: false,
        api_key_file,
    });

    info!(
        model = %instance.model_name,
        elapsed_ms = start_wait.elapsed().as_millis(),
        "llama-server sidecar successfully initialized and healthy"
    );

    Ok(instance)
}

async fn drain_diagnostics<R>(
    reader: R,
    stream: &'static str,
    buffer: Option<Arc<Mutex<std::collections::VecDeque<String>>>>,
) where
    R: tokio::io::AsyncRead + Unpin,
{
    use tokio::io::{AsyncBufReadExt, BufReader};
    let mut lines = BufReader::new(reader).lines();
    // Drain continuously until process EOF; dropping the pipe early kills llama-server with SIGPIPE.
    while let Ok(Some(line)) = lines.next_line().await {
        let truncated: String = line.chars().take(2048).collect();
        tracing::debug!(sidecar_stream = stream, message = %truncated, "llama-server diagnostic");
        if let Some(buf) = &buffer {
            let mut b = buf.lock().await;
            if b.len() >= 30 {
                b.pop_front();
            }
            b.push_back(truncated);
        }
    }
}

/// Marks the resident sidecar model generation as verified after first token output.
pub async fn set_sidecar_generation_verified(verified: bool) {
    let manager = get_manager();
    let mut guard = manager.lock().await;
    if let Some(active) = guard.as_mut() {
        active.generation_verified = verified;
    }
}

/// Runs a fast generation probe against the active sidecar to verify tensor compatibility
/// and optionally execute a custom live test prompt.
pub async fn verify_sidecar_generation_with_prompt(
    model_name: &str,
    prompt: Option<&str>,
    max_tokens: Option<u32>,
) -> Result<(String, Option<usize>), ProviderError> {
    let port = get_sidecar_port();
    if port == 0 || !is_sidecar_healthy().await {
        return Err(ProviderError::ExecutionError(
            "No active sidecar instance is healthy".to_string(),
        ));
    }
    let url = format!("http://127.0.0.1:{port}/v1/chat/completions");
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(if prompt.is_some() { 45 } else { 15 }))
        .build()
        .unwrap_or_default();
    let user_content = prompt
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("ping");
    let tok_limit = max_tokens.unwrap_or(if prompt.is_some() { 256 } else { 2 });
    let body = serde_json::json!({
        "model": model_name,
        "messages": [{ "role": "user", "content": user_content }],
        "max_tokens": tok_limit,
        "stream": false
    });
    let res = client
        .post(&url)
        .bearer_auth(ephemeral_sidecar_api_key())
        .json(&body)
        .send()
        .await
        .map_err(|e| {
            ProviderError::ExecutionError(format!(
                "Failed to connect to sidecar for verification: {e}"
            ))
        })?;
    let status = res.status();
    if !status.is_success() {
        let err_text = res.text().await.unwrap_or_default();
        return Err(ProviderError::ExecutionError(format!(
            "Sidecar verification probe failed (HTTP {status}): {err_text}"
        )));
    }
    let json = res.json::<serde_json::Value>().await.map_err(|e| {
        ProviderError::ExecutionError(format!(
            "Failed to parse sidecar verification response: {e}"
        ))
    })?;
    let content = json
        .pointer("/choices/0/message/content")
        .and_then(|v| v.as_str())
        .unwrap_or("ok")
        .to_string();
    let completion_tokens = json
        .pointer("/usage/completion_tokens")
        .and_then(|v| v.as_u64())
        .and_then(|v| usize::try_from(v).ok());

    set_sidecar_generation_verified(true).await;
    Ok((content, completion_tokens))
}

/// Runs a fast single-token generation probe to verify tensor compatibility and prompt templates.
pub async fn verify_sidecar_generation(model_name: &str) -> Result<String, ProviderError> {
    verify_sidecar_generation_with_prompt(model_name, None, None)
        .await
        .map(|(text, _)| text)
}

/// Updates the resident sidecar's last activity timestamp to prevent premature idle eviction.
pub async fn touch_sidecar_activity() {
    let manager = get_manager();
    let mut guard = manager.lock().await;
    if let Some(active) = guard.as_mut() {
        active.last_used_at = Instant::now();
    }
}

/// Evicts the resident sidecar if it has been idle for at least `max_idle` and has no active requests.
pub async fn evict_idle_sidecar(max_idle: Duration) -> bool {
    if active_sidecar_requests() > 0 {
        return false;
    }
    let manager = get_manager();
    let mut guard = manager.lock().await;
    let should_evict = active_sidecar_requests() == 0
        && guard
            .as_ref()
            .is_some_and(|active| active.last_used_at.elapsed() >= max_idle);
    if !should_evict {
        return false;
    }
    if let Some(mut active) = guard.take() {
        info!(
            model = %active.model_name,
            idle_secs = active.last_used_at.elapsed().as_secs(),
            "Evicting idle llama-server sidecar process to reclaim VRAM"
        );
        let _ = active.child.kill().await;
        let _ = active.child.wait().await;
        if let Some(kp) = active.api_key_file {
            let _ = std::fs::remove_file(kp);
        }
        SIDECAR_PORT.store(0, Ordering::Relaxed);
        true
    } else {
        false
    }
}

fn compute_sidecar_ot_flags(
    model_path: &Path,
    context_size: usize,
    profile: &custos_contracts::LocalModelLoadProfile,
) -> Vec<String> {
    if profile.gpu_mode == "off" {
        return Vec::new();
    }
    let kv = profile.kv_cache_quant.as_deref().or(Some("q8_0"));
    crate::models::local::local_inference::planning::OffloadPlacementPlanner::estimate_from_path(
        model_path,
        context_size,
        4,
        kv,
    )
    .recommended_ot_flags
}

/// Terminates the active sidecar process and completely frees GPU VRAM.
pub async fn stop_sidecar() -> Result<bool, ProviderError> {
    let manager = get_manager();
    let mut guard = manager.lock().await;

    if let Some(mut active) = guard.take() {
        info!(model = %active.model_name, "Stopping llama-server sidecar process");
        let _ = active.child.kill().await;
        let _ = active.child.wait().await;
        if let Some(kp) = active.api_key_file {
            let _ = std::fs::remove_file(kp);
        }
        tokio::time::sleep(Duration::from_millis(300)).await;
        SIDECAR_PORT.store(0, Ordering::Relaxed);
        Ok(true)
    } else {
        Ok(false)
    }
}
