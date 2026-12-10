//! 10-Rung Sidecar Launch Plan, Ephemeral API Key File, KV Slots & In-Flight Guard

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::OnceLock;
use tokio::process::Command;

static SIDECAR_IN_FLIGHT: AtomicUsize = AtomicUsize::new(0);
static SIDECAR_API_KEY: OnceLock<String> = OnceLock::new();

/// RAII guard preventing idle eviction while any local inference request is active.
pub struct SidecarRequestGuard;

impl SidecarRequestGuard {
    pub fn acquire() -> Self {
        SIDECAR_IN_FLIGHT.fetch_add(1, Ordering::SeqCst);
        Self
    }
}

impl Drop for SidecarRequestGuard {
    fn drop(&mut self) {
        SIDECAR_IN_FLIGHT.fetch_sub(1, Ordering::SeqCst);
    }
}

pub fn active_sidecar_requests() -> usize {
    SIDECAR_IN_FLIGHT.load(Ordering::SeqCst)
}

/// Returns a process-scoped ephemeral bearer key for authenticating local sidecar loopback HTTP calls.
pub fn ephemeral_sidecar_api_key() -> &'static str {
    SIDECAR_API_KEY.get_or_init(|| custos_contracts::new_id("custos_sidecar"))
}

fn resolve_custos_home() -> Option<PathBuf> {
    if let Some(custom) = std::env::var_os("CUSTOS_HOME").filter(|s| !s.is_empty()) {
        return Some(PathBuf::from(custom));
    }
    let home = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)?;
    Some(home.join(".custos"))
}

fn resolve_profile_runtime_dir() -> Option<PathBuf> {
    if let Some(custom) = std::env::var_os("CUSTOS_PROFILE_DIR").filter(|s| !s.is_empty()) {
        return Some(PathBuf::from(custom).join("runtime"));
    }
    let profile = std::env::var("CUSTOS_PROFILE")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "default".to_string());
    Some(
        resolve_custos_home()?
            .join("profiles")
            .join(profile)
            .join("runtime"),
    )
}

pub fn default_kv_slots_dir() -> Option<PathBuf> {
    let dir = resolve_profile_runtime_dir()?.join("kv-slots");
    let _ = std::fs::create_dir_all(&dir);
    Some(dir)
}

/// Writes an ephemeral API key file restricted to `0600` on POSIX hosts.
pub fn ensure_sidecar_api_key_file(port: u16) -> Option<PathBuf> {
    let dir = resolve_profile_runtime_dir()?;
    std::fs::create_dir_all(&dir).ok()?;
    let path = dir.join(format!("sidecar-{port}.key"));
    std::fs::write(&path, ephemeral_sidecar_api_key()).ok()?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let perms = std::fs::Permissions::from_mode(0o600);
        let _ = std::fs::set_permissions(&path, perms);
    }
    Some(path)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SidecarLaunchOptions {
    pub context_size: usize,
    pub gpu_layers: Option<u32>,
    pub parallel_slots: u32,
    pub kv_unified: bool,
    pub flash_attention: Option<bool>,
    pub kv_cache_type: Option<&'static str>,
    pub spec_ngram: bool,
    pub force_no_mmap: bool,
    pub batch_size: Option<u32>,
}

/// Builds a 10-rung crash-fallback schedule for `llama-server`, relaxing aggressive flags progressively.
pub fn build_launch_rungs(
    base_context: usize,
    base_gpu_layers: Option<u32>,
    base_flash_attention: Option<bool>,
    base_batch_size: Option<u32>,
    force_no_mmap: bool,
) -> Vec<SidecarLaunchOptions> {
    build_launch_rungs_with_options(
        base_context,
        base_gpu_layers,
        base_flash_attention,
        base_batch_size,
        force_no_mmap,
        None,
        true,
    )
}

/// Builds a 10-rung crash-fallback schedule respecting preferred KV cache quant and speculative decode.
pub fn build_launch_rungs_with_options(
    base_context: usize,
    base_gpu_layers: Option<u32>,
    base_flash_attention: Option<bool>,
    base_batch_size: Option<u32>,
    force_no_mmap: bool,
    kv_cache_quant: Option<&str>,
    enable_spec_ngram: bool,
) -> Vec<SidecarLaunchOptions> {
    let fa_on = base_flash_attention.unwrap_or(true);
    let preferred_kv: Option<&'static str> = if !fa_on {
        None
    } else {
        match kv_cache_quant
            .map(|s| s.trim().to_ascii_lowercase())
            .as_deref()
        {
            Some("f16") => Some("f16"),
            Some("q4_0") => Some("q4_0"),
            _ => Some("q8_0"),
        }
    };
    let halved_ctx = (base_context / 2).max(2048);
    let min_ctx = 2048usize.min(base_context.max(1024));
    let half_ngl = base_gpu_layers.map(|n| if n == u32::MAX { 24 } else { (n / 2).max(1) });
    let low_ngl = base_gpu_layers.map(|n| n.min(8));

    vec![
        // Rung 0: Full modern sidecar config (parallel 4 + KV unified + FA + preferred KV + optional ngram-mod)
        SidecarLaunchOptions {
            context_size: base_context,
            gpu_layers: base_gpu_layers,
            parallel_slots: 4,
            kv_unified: true,
            flash_attention: Some(fa_on),
            kv_cache_type: preferred_kv,
            spec_ngram: enable_spec_ngram,
            force_no_mmap,
            batch_size: base_batch_size,
        },
        // Rung 1: Drop speculative ngram-mod (some architectures/builds reject --spec-type)
        SidecarLaunchOptions {
            context_size: base_context,
            gpu_layers: base_gpu_layers,
            parallel_slots: 4,
            kv_unified: true,
            flash_attention: Some(fa_on),
            kv_cache_type: preferred_kv,
            spec_ngram: false,
            force_no_mmap,
            batch_size: base_batch_size,
        },
        // Rung 2: Drop quantized KV cache (-ctk/-ctv)
        SidecarLaunchOptions {
            context_size: base_context,
            gpu_layers: base_gpu_layers,
            parallel_slots: 4,
            kv_unified: true,
            flash_attention: Some(fa_on),
            kv_cache_type: None,
            spec_ngram: false,
            force_no_mmap,
            batch_size: base_batch_size,
        },
        // Rung 3: Disable Flash Attention
        SidecarLaunchOptions {
            context_size: base_context,
            gpu_layers: base_gpu_layers,
            parallel_slots: 4,
            kv_unified: true,
            flash_attention: Some(false),
            kv_cache_type: None,
            spec_ngram: false,
            force_no_mmap,
            batch_size: base_batch_size,
        },
        // Rung 4: Drop --kv-unified and reduce parallel slots to 1
        SidecarLaunchOptions {
            context_size: base_context,
            gpu_layers: base_gpu_layers,
            parallel_slots: 1,
            kv_unified: false,
            flash_attention: Some(false),
            kv_cache_type: None,
            spec_ngram: false,
            force_no_mmap,
            batch_size: base_batch_size,
        },
        // Rung 5: Force --no-mmap
        SidecarLaunchOptions {
            context_size: base_context,
            gpu_layers: base_gpu_layers,
            parallel_slots: 1,
            kv_unified: false,
            flash_attention: None,
            kv_cache_type: None,
            spec_ngram: false,
            force_no_mmap: true,
            batch_size: base_batch_size,
        },
        // Rung 6: Halve context length
        SidecarLaunchOptions {
            context_size: halved_ctx,
            gpu_layers: base_gpu_layers,
            parallel_slots: 1,
            kv_unified: false,
            flash_attention: None,
            kv_cache_type: None,
            spec_ngram: false,
            force_no_mmap: true,
            batch_size: base_batch_size,
        },
        // Rung 7: Split GPU offload layers
        SidecarLaunchOptions {
            context_size: halved_ctx,
            gpu_layers: half_ngl,
            parallel_slots: 1,
            kv_unified: false,
            flash_attention: None,
            kv_cache_type: None,
            spec_ngram: false,
            force_no_mmap: true,
            batch_size: Some(256),
        },
        // Rung 8: Minimal GPU offload + 2k ctx
        SidecarLaunchOptions {
            context_size: min_ctx,
            gpu_layers: low_ngl,
            parallel_slots: 1,
            kv_unified: false,
            flash_attention: None,
            kv_cache_type: None,
            spec_ngram: false,
            force_no_mmap: true,
            batch_size: Some(256),
        },
        // Rung 9: Pure CPU rescue mode
        SidecarLaunchOptions {
            context_size: min_ctx,
            gpu_layers: Some(0),
            parallel_slots: 1,
            kv_unified: false,
            flash_attention: None,
            kv_cache_type: None,
            spec_ngram: false,
            force_no_mmap: true,
            batch_size: Some(256),
        },
    ]
}

/// Borrowed launch configuration for applying a single fallback rung to `llama-server`.
pub struct SidecarLaunchSpec<'a> {
    pub model_path: &'a Path,
    pub port: u16,
    pub rung: &'a SidecarLaunchOptions,
    pub cpu_threads: Option<u32>,
    pub mlock: bool,
    pub api_key_file: Option<&'a Path>,
    pub mmproj_path: Option<&'a Path>,
    pub ot_flags: &'a [String],
}

/// Applies a launch rung's flags onto a `llama-server` `Command`.
pub fn apply_launch_rung_args(cmd: &mut Command, spec: &SidecarLaunchSpec<'_>) {
    let rung = spec.rung;
    cmd.arg("-m")
        .arg(spec.model_path)
        .arg("-c")
        .arg(rung.context_size.to_string())
        .arg("--port")
        .arg(spec.port.to_string())
        .arg("--host")
        .arg("127.0.0.1")
        .arg("-np")
        .arg(rung.parallel_slots.to_string())
        .kill_on_drop(true);
    if rung.kv_unified {
        cmd.arg("--kv-unified");
    }
    if let Some(layers) = rung.gpu_layers {
        cmd.arg("-ngl").arg(if layers == u32::MAX {
            "999".to_string()
        } else {
            layers.to_string()
        });
    }
    if let Some(batch) = rung.batch_size {
        cmd.arg("-b").arg(batch.to_string());
    }
    if let Some(threads) = spec.cpu_threads {
        cmd.arg("-t").arg(threads.to_string());
    }
    if let Some(fa) = rung.flash_attention {
        cmd.arg("-fa").arg(if fa { "on" } else { "off" });
    }
    if let Some(kv) = rung.kv_cache_type {
        cmd.arg("-ctk").arg(kv).arg("-ctv").arg(kv);
    }
    if rung.spec_ngram {
        cmd.arg("--spec-type").arg("ngram-mod");
    }
    if rung.force_no_mmap {
        cmd.arg("--no-mmap");
    }
    if spec.mlock {
        cmd.arg("--mlock");
    }
    if let Some(slots_dir) = default_kv_slots_dir() {
        cmd.arg("--slot-save-path")
            .arg(slots_dir)
            .arg("--slot-prompt-similarity")
            .arg("0.50");
    }
    if let Some(key_path) = spec.api_key_file {
        cmd.arg("--api-key-file").arg(key_path);
    }
    if let Some(mmproj) = spec.mmproj_path {
        cmd.arg("--mmproj").arg(mmproj);
    }
    for ot in spec.ot_flags {
        cmd.arg("-ot").arg(ot);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ten_rung_ladder_degrades_gracefully_to_cpu_rescue() {
        let rungs = build_launch_rungs(16384, Some(99), Some(true), Some(512), false);
        assert_eq!(rungs.len(), 10);
        assert!(
            rungs[0].kv_unified && rungs[0].spec_ngram && rungs[0].kv_cache_type == Some("q8_0")
        );
        assert!(!rungs[1].spec_ngram);
        assert_eq!(rungs[2].kv_cache_type, None);
        assert_eq!(rungs[3].flash_attention, Some(false));
        assert_eq!(rungs[4].parallel_slots, 1);
        assert!(rungs[5].force_no_mmap);
        assert_eq!(rungs[6].context_size, 8192);
        assert_eq!(rungs[9].gpu_layers, Some(0));

        let custom = build_launch_rungs_with_options(
            16384,
            Some(99),
            Some(true),
            Some(512),
            false,
            Some("q4_0"),
            false,
        );
        assert_eq!(custom[0].kv_cache_type, Some("q4_0"));
        assert!(!custom[0].spec_ngram);
    }

    #[test]
    fn request_guard_tracks_in_flight_refcount() {
        let baseline = active_sidecar_requests();
        let g = SidecarRequestGuard::acquire();
        assert_eq!(active_sidecar_requests(), baseline + 1);
        drop(g);
        assert_eq!(active_sidecar_requests(), baseline);
    }
}
