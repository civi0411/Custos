//! Zero-Copy 6-Source Local Model Discovery (HF Cache, Ollama Blobs, LM Studio, oMLX, Exports, Custom)

use super::gguf_inspector::inspect_gguf_file;
use custos_contracts::{LocalHardwareProfile, LocalModelDescriptor, LocalModelFolder};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

/// Returns well-known zero-copy local model cache roots for this host OS.
pub fn default_zero_copy_roots(home: &Path) -> Vec<(&'static str, PathBuf)> {
    let custos_root = std::env::var_os("CUSTOS_HOME")
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| home.join(".custos"));
    vec![
        (
            "src-hf",
            home.join(".cache").join("huggingface").join("hub"),
        ),
        (
            "src-lmstudio-cache",
            home.join(".cache").join("lm-studio").join("models"),
        ),
        ("src-lmstudio", home.join(".lmstudio").join("models")),
        ("src-omlx", home.join(".cache").join("omlx")),
        ("src-custos", custos_root.join("models")),
        ("src-custos-exports", custos_root.join("exports")),
    ]
}

/// Scans all 6 zero-copy sources without duplicating model weights, deduplicating by canonical path.
pub fn scan_all_zero_copy_sources(
    user_folders: &[LocalModelFolder],
    hardware: &LocalHardwareProfile,
) -> Vec<LocalModelDescriptor> {
    let mut seen_paths = HashSet::<PathBuf>::new();
    let mut results = Vec::new();

    // 1. Explicit user-configured folders take priority for folder_id attribution
    for folder in user_folders.iter().filter(|f| f.is_active) {
        for item in super::folder_scanner::scan_folder_for_models(folder, hardware) {
            push_unique(&mut seen_paths, &mut results, item);
        }
    }

    // 2. Host zero-copy caches (HF snapshots, LM Studio, oMLX, Custos exports)
    if let Some(home) = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
    {
        for (source_id, root) in default_zero_copy_roots(&home) {
            if !root.is_dir() {
                continue;
            }
            let virtual_folder = LocalModelFolder {
                id: source_id.to_string(),
                folder_path: root.to_string_lossy().into_owned(),
                label: Some(source_id.to_string()),
                is_active: true,
                auto_scan: true,
                created_at: 0,
                updated_at: 0,
            };
            for item in super::folder_scanner::scan_folder_for_models(&virtual_folder, hardware) {
                push_unique(&mut seen_paths, &mut results, item);
            }
        }

        // 3. Ollama manifests -> sha256 blobs zero-copy resolution
        let ollama_root = home.join(".ollama").join("models");
        for item in scan_ollama_blobs_in_root(&ollama_root, hardware) {
            push_unique(&mut seen_paths, &mut results, item);
        }
    }

    results
}

fn push_unique(
    seen: &mut HashSet<PathBuf>,
    acc: &mut Vec<LocalModelDescriptor>,
    item: LocalModelDescriptor,
) {
    let canonical =
        fs::canonicalize(&item.file_path).unwrap_or_else(|_| PathBuf::from(&item.file_path));
    if seen.insert(canonical) {
        acc.push(item);
    }
}

/// Parses Ollama manifest JSONs to discover GGUF model blobs directly on disk zero-copy.
pub fn scan_ollama_blobs_in_root(
    ollama_models_root: &Path,
    hardware: &LocalHardwareProfile,
) -> Vec<LocalModelDescriptor> {
    let manifests_dir = ollama_models_root.join("manifests");
    let blobs_dir = ollama_models_root.join("blobs");
    if !manifests_dir.is_dir() || !blobs_dir.is_dir() {
        return Vec::new();
    }

    let mut manifest_files = Vec::new();
    collect_files_recursive(&manifests_dir, 0, 8, &mut manifest_files);

    let mut discovered = Vec::new();
    for mpath in manifest_files {
        let Ok(raw) = fs::read_to_string(&mpath) else {
            continue;
        };
        let Ok(json) = serde_json::from_str::<serde_json::Value>(&raw) else {
            continue;
        };
        let Some(layers) = json.get("layers").and_then(|v| v.as_array()) else {
            continue;
        };
        let Some(model_layer) = layers.iter().find(|l| {
            l.get("mediaType")
                .and_then(|m| m.as_str())
                .is_some_and(|m| m == "application/vnd.ollama.image.model")
        }) else {
            continue;
        };
        let Some(digest) = model_layer.get("digest").and_then(|d| d.as_str()) else {
            continue;
        };
        let blob_path = blobs_dir.join(digest.replace(':', "-"));
        if !blob_path.is_file() {
            continue;
        }
        if let Ok(mut desc) = inspect_gguf_file(&blob_path, "src-ollama", hardware) {
            if let Ok(rel) = mpath.strip_prefix(&manifests_dir) {
                let parts: Vec<String> = rel
                    .components()
                    .map(|c| c.as_os_str().to_string_lossy().into_owned())
                    .collect();
                if let Some((tag, repo_parts)) = parts.split_last() {
                    let repo = repo_parts.last().map(String::as_str).unwrap_or("ollama");
                    desc.model_name = format!("ollama:{repo}:{tag}");
                }
            }
            discovered.push(desc);
        }
    }
    discovered
}

fn collect_files_recursive(dir: &Path, depth: usize, max_depth: usize, out: &mut Vec<PathBuf>) {
    if depth > max_depth {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_dir() {
            collect_files_recursive(&p, depth + 1, max_depth, out);
        } else if p.is_file() {
            out.push(p);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_ollama_manifest_digest_to_gguf_blob() {
        let tmp = tempfile::tempdir().unwrap();
        let blobs = tmp.path().join("blobs");
        let man_dir = tmp
            .path()
            .join("manifests/registry.ollama.ai/library/qwen3");
        fs::create_dir_all(&blobs).unwrap();
        fs::create_dir_all(&man_dir).unwrap();

        let digest = "sha256:deadbeef1234";
        let blob_file = blobs.join("sha256-deadbeef1234");
        let mut header = b"GGUF".to_vec();
        header.extend_from_slice(&3_u32.to_le_bytes());
        header.extend_from_slice(&1_u64.to_le_bytes());
        header.extend_from_slice(&0_u64.to_le_bytes());
        fs::write(&blob_file, header).unwrap();

        let manifest = serde_json::json!({
            "schemaVersion": 2,
            "layers": [{
                "mediaType": "application/vnd.ollama.image.model",
                "digest": digest
            }]
        });
        fs::write(man_dir.join("8b"), manifest.to_string()).unwrap();

        let hw = LocalHardwareProfile {
            total_ram_bytes: 32 * 1024 * 1024 * 1024,
            metal_vram_limit_bytes: 24 * 1024 * 1024 * 1024,
            free_ram_bytes: 16 * 1024 * 1024 * 1024,
            is_apple_silicon: false,
            chip_name: "Test GPU".into(),
        };
        let found = scan_ollama_blobs_in_root(tmp.path(), &hw);
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].model_name, "ollama:qwen3:8b");
    }
}
