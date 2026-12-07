//! Binary resolution and availability probing across hydrated login-shell PATH and version managers.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{OnceLock, RwLock};
use std::time::{Duration, Instant};

const HIT_TTL: Duration = Duration::from_secs(30);
const MISS_TTL: Duration = Duration::from_secs(5);

type CacheEntry = (Option<PathBuf>, Instant);
static BINARY_CACHE: OnceLock<RwLock<HashMap<String, CacheEntry>>> = OnceLock::new();

fn cache() -> &'static RwLock<HashMap<String, CacheEntry>> {
    BINARY_CACHE.get_or_init(|| RwLock::new(HashMap::new()))
}

/// Clears cached binary lookups (e.g. after async login-shell PATH hydration completes).
pub fn invalidate_binary_cache() {
    if let Ok(mut guard) = cache().write() {
        guard.clear();
    }
}

pub fn is_executable_file(path: &Path) -> bool {
    let Ok(meta) = std::fs::metadata(path) else {
        return false;
    };
    if !meta.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        meta.permissions().mode() & 0o111 != 0
    }
    #[cfg(not(unix))]
    {
        true
    }
}

fn resolve_uncached(binary_name: &str) -> Option<PathBuf> {
    let hydrated = crate::host::hydrated_path_os();
    let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("/"));

    for sub in binary_name.split([',', '|']).map(str::trim) {
        if sub.is_empty() {
            continue;
        }
        let bin_name = sub.split_whitespace().next().unwrap_or(sub);
        let bin_path = Path::new(bin_name);

        // Only treat bare names as explicit paths when they contain a path separator;
        // prevents matching a local directory named e.g. `codex` or `claude` in CWD.
        if (bin_name.contains('/') || bin_name.contains('\\')) && is_executable_file(bin_path) {
            return Some(bin_path.to_path_buf());
        }

        if let Ok(found) = which::which_in(bin_name, Some(hydrated.clone()), &cwd) {
            if is_executable_file(&found) {
                return Some(found);
            }
        }
    }
    None
}

pub fn resolve_binary_path(binary_name: &str) -> Option<PathBuf> {
    if binary_name == "internal" || binary_name.trim().is_empty() {
        return None;
    }

    let now = Instant::now();
    if let Ok(guard) = cache().read() {
        if let Some((cached, ts)) = guard.get(binary_name) {
            let ttl = if cached.is_some() { HIT_TTL } else { MISS_TTL };
            if now.duration_since(*ts) < ttl
                && cached.as_ref().is_none_or(|p| is_executable_file(p))
            {
                return cached.clone();
            }
        }
    }

    let resolved = resolve_uncached(binary_name);
    if let Ok(mut guard) = cache().write() {
        guard.insert(binary_name.to_string(), (resolved.clone(), now));
    }
    resolved
}

pub fn probe_binary_available(binary_name: &str) -> bool {
    binary_name == "internal"
        || binary_name.is_empty()
        || resolve_binary_path(binary_name).is_some()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn directory_in_cwd_is_not_mistaken_for_binary() {
        let tmp = tempfile::tempdir().unwrap();
        let fake_dir = tmp.path().join("codex_fake_dir_test");
        std::fs::create_dir_all(&fake_dir).unwrap();
        assert!(!is_executable_file(&fake_dir));
        assert!(resolve_binary_path(fake_dir.to_str().unwrap()).is_none());
    }
}
