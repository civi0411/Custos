//! On-demand workbench bundle packager (`cargo xtask package [workbench]`).
//!
//! Stages strictly deployable runtime assets (`manifest/manifest.json`, `migrations/`,
//! optional `recipes/` & `schemas/`, and the compiled `custos-worker` sidecar binary for
//! specialist workbenches) without shipping raw Rust source trees (`src/*.rs`).

use std::fs;
use std::path::{Path, PathBuf};

use anyhow::Result;
use xshell::{cmd, Shell};

pub fn package_workbench(target: Option<String>) -> Result<()> {
    crate::validate_packs()?;
    let root = Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .ok_or_else(|| anyhow::anyhow!("Cannot find repo root"))?;
    let sh = Shell::new()?;
    let _dir = sh.push_dir(root);

    let workbenches: Vec<&str> = match target.as_deref() {
        Some(id) => {
            if !["assistant", "coding", "research", "quant"].contains(&id) {
                anyhow::bail!("Unknown workbench: {id}");
            }
            vec![id]
        }
        None => vec!["assistant", "coding", "research", "quant"],
    };

    let needs_worker = workbenches.iter().any(|wb| *wb != "assistant");
    let worker_bin = if needs_worker {
        resolve_or_build_worker_binary(&sh, root)?
    } else {
        None
    };

    let dist = root.join("dist/workbenches");
    fs::create_dir_all(&dist)?;

    for wb in workbenches {
        let wb_dir = root.join(format!("workbenches/{wb}"));
        let manifest_path = wb_dir.join("manifest/manifest.json");
        let manifest_content = fs::read_to_string(&manifest_path)?;
        let manifest: serde_json::Value = serde_json::from_str(&manifest_content)?;
        let version = manifest
            .get("version")
            .and_then(|v| v.as_str())
            .unwrap_or("0.1.0");

        let staging = tempfile::tempdir()?;
        let stage_root = staging.path();

        // 1. Copy manifest + SQL migrations + optional declarative assets (never raw src/*.rs)
        let stage_manifest_dir = stage_root.join("manifest");
        fs::create_dir_all(&stage_manifest_dir)?;
        fs::copy(&manifest_path, stage_manifest_dir.join("manifest.json"))?;

        for asset_dir in ["migrations", "recipes", "schemas", "assets"] {
            let src_dir = wb_dir.join(asset_dir);
            if src_dir.is_dir() {
                copy_dir_recursive(&src_dir, &stage_root.join(asset_dir))?;
            }
        }

        // 2. Bundle compiled sidecar worker binary for specialist workbenches
        if wb != "assistant" {
            if let Some(ref bin_path) = worker_bin {
                let bin_dir = stage_root.join("bin");
                fs::create_dir_all(&bin_dir)?;
                let target_name = if cfg!(windows) {
                    "custos-worker.exe"
                } else {
                    "custos-worker"
                };
                fs::copy(bin_path, bin_dir.join(target_name))?;
            }
        }

        let out_archive = dist.join(format!("{wb}-{version}.tar.gz"));
        let out_manifest = dist.join(format!("{wb}-{version}-manifest.json"));
        fs::copy(&manifest_path, &out_manifest)?;

        cmd!(sh, "tar -czf {out_archive} -C {stage_root} .").run()?;

        let sha_file = dist.join(format!("{wb}-{version}.sha256"));
        let sh_cmd = format!(
            "shasum -a 256 {} > {}",
            out_archive.display(),
            sha_file.display()
        );
        cmd!(sh, "sh -c {sh_cmd}").run()?;

        let metadata = fs::metadata(&out_archive)?;
        println!(
            "  ✓ Packaged runtime workbench '{}' v{} ({} bytes, worker={}) -> {}",
            wb,
            version,
            metadata.len(),
            wb != "assistant" && worker_bin.is_some(),
            out_archive.display()
        );
    }
    Ok(())
}

fn resolve_or_build_worker_binary(sh: &Shell, root: &Path) -> Result<Option<PathBuf>> {
    let bin_name = if cfg!(windows) {
        "custos-worker.exe"
    } else {
        "custos-worker"
    };
    let release_candidate = root.join("target/release").join(bin_name);
    let debug_candidate = root.join("target/debug").join(bin_name);
    // Avoid recursive cargo lock contention when invoked from inside `cargo test -p xtask`
    if cfg!(test) {
        return Ok(debug_candidate.is_file().then_some(debug_candidate));
    }
    println!("  Building lightweight sidecar binary `custos-worker` (cluster-core feature)...");
    cmd!(
        sh,
        "cargo build -p custos-daemon --bin custos-worker --no-default-features --features cluster-core --offline"
    )
    .run()?;
    if debug_candidate.is_file() {
        Ok(Some(debug_candidate))
    } else if release_candidate.is_file() {
        Ok(Some(release_candidate))
    } else {
        anyhow::bail!(
            "Expected built custos-worker binary at {}",
            debug_candidate.display()
        );
    }
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> Result<()> {
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let path = entry.path();
        let target = dst.join(entry.file_name());
        if path.is_dir() {
            copy_dir_recursive(&path, &target)?;
        } else if path.is_file() {
            fs::copy(&path, &target)?;
        }
    }
    Ok(())
}
