//! Host-served Mobile Web Bundle (`v1.mobile.bundle.*`) with SHA-256 verification.

use super::*;
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use sha2::{Digest, Sha256};
use std::path::{Component, Path, PathBuf};

pub(crate) fn resolve_bundle_root() -> PathBuf {
    if let Ok(dir) = std::env::var("CUSTOS_MOBILE_WEB_DIR") {
        let p = PathBuf::from(dir.trim());
        if p.is_dir() {
            return p;
        }
    }
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let candidates = [
        PathBuf::from("apps/mobile/ui/dist"),
        PathBuf::from("../mobile/ui/dist"),
        PathBuf::from("../mobile/dist"),
        PathBuf::from("apps/desktop/ui/dist-mobile-web"),
        manifest_dir.join("../mobile/ui/dist"),
        manifest_dir.join("../desktop/ui/dist-mobile-web"),
    ];
    for c in candidates {
        if c.is_dir() {
            return c;
        }
    }
    manifest_dir.join("../mobile/ui/dist")
}

fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    format!("{:x}", hasher.finalize())
}

fn collect_bundle_files(root: &Path, dir: &Path, out: &mut Vec<serde_json::Value>) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect_bundle_files(root, &path, out);
        } else if let Ok(bytes) = std::fs::read(&path) {
            if let Ok(rel) = path.strip_prefix(root) {
                let rel_str = rel.to_string_lossy().replace('\\', "/");
                out.push(serde_json::json!({
                    "path": rel_str,
                    "size": bytes.len(),
                    "sha256": sha256_hex(&bytes),
                }));
            }
        }
    }
}

pub(crate) fn safe_relative_path(raw: &str) -> Option<PathBuf> {
    let p = Path::new(raw);
    if p.is_absolute() {
        return None;
    }
    let mut clean = PathBuf::new();
    for comp in p.components() {
        match comp {
            Component::Normal(s) => clean.push(s),
            _ => return None,
        }
    }
    (!clean.as_os_str().is_empty()).then_some(clean)
}

impl LocalApiDispatcher {
    pub(crate) async fn handle_mobile_bundle(&self, req: ApiRequest) -> ApiResponse {
        let root = resolve_bundle_root();
        match req.method.as_str() {
            "v1.mobile.bundle.manifest" => {
                if !root.is_dir() {
                    return ApiResponse::error(
                        req.id,
                        format!("Mobile web bundle directory not found: {}", root.display()),
                    );
                }
                let mut files = Vec::new();
                collect_bundle_files(&root, &root, &mut files);
                let build_id = sha256_hex(files.len().to_string().as_bytes());
                ApiResponse::success(
                    req.id,
                    serde_json::json!({
                        "build_id": &build_id[..12],
                        "files": files,
                    }),
                )
            }
            "v1.mobile.bundle.chunk" => {
                let Some(raw_path) = req.params.get("path").and_then(|v| v.as_str()) else {
                    return ApiResponse::error(req.id, "Missing bundle file path");
                };
                let Some(rel) = safe_relative_path(raw_path) else {
                    return ApiResponse::error(req.id, "Invalid bundle file path");
                };
                let full = root.join(&rel);
                match std::fs::read(&full) {
                    Ok(bytes) => ApiResponse::success(
                        req.id,
                        serde_json::json!({
                            "path": raw_path,
                            "size": bytes.len(),
                            "sha256": sha256_hex(&bytes),
                            "content_base64": B64.encode(&bytes),
                        }),
                    ),
                    Err(e) => {
                        ApiResponse::error(req.id, format!("Failed to read bundle file: {e}"))
                    }
                }
            }
            _ => ApiResponse::error(
                req.id,
                format!("Unknown mobile bundle method: {}", req.method),
            ),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn safe_relative_path_blocks_traversal() {
        assert!(safe_relative_path("index.html").is_some());
        assert!(safe_relative_path("assets/app.js").is_some());
        assert!(safe_relative_path("../secret").is_none());
        assert!(safe_relative_path("/etc/passwd").is_none());
    }
}
