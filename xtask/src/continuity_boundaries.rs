//! Transitive Cargo boundary checks for Custos Continuity (`custos-continuity-core`, `custos-cloud`, `custos-app-cli`).

use anyhow::{bail, Context, Result};
use cargo_metadata::{Metadata, MetadataCommand, PackageId};
use std::collections::{HashMap, HashSet, VecDeque};
use std::fs;
use std::path::Path;

const CONTINUITY_CORE_FORBIDDEN: &[&str] = &[
    "rusqlite",
    "sqlx",
    "tokio",
    "reqwest",
    "axum",
    "hyper",
    "tauri",
    "custos-daemon",
    "custos-app-cli",
    "custos-workbench-quant",
    "custos-workbench-research",
    "custos-workbench-coding",
    "custos-workbench-assistant",
];

const CLOUD_RELAY_FORBIDDEN: &[&str] = &[
    "custos-continuity-core",
    "chacha20poly1305",
    "xchacha20poly1305",
    "aes-gcm",
    "x25519-dalek",
    "argon2",
    "hkdf",
    "scrypt",
    "pbkdf2",
    "age",
    "custos-storage",
];

fn transitive_closure<'a>(
    start: &PackageId,
    nodes: &'a HashMap<PackageId, &'a cargo_metadata::Node>,
    names: &'a HashMap<PackageId, &'a str>,
) -> HashSet<&'a str> {
    let mut visited = HashSet::new();
    let mut out = HashSet::new();
    let mut q = VecDeque::new();
    q.push_back(start.clone());
    while let Some(cur) = q.pop_front() {
        if !visited.insert(cur.clone()) {
            continue;
        }
        if let Some(name) = names.get(&cur) {
            out.insert(*name);
        }
        if let Some(node) = nodes.get(&cur) {
            for dep in &node.deps {
                q.push_back(dep.pkg.clone());
            }
        }
    }
    out
}

fn check_no_signing_key_in_cloud(repo_root: &Path) -> Result<()> {
    let cloud_src = repo_root.join("apps/cloud/src");
    let mut stack = vec![cloud_src];
    while let Some(dir) = stack.pop() {
        for entry in fs::read_dir(&dir)? {
            let path = entry?.path();
            if path.is_dir() {
                stack.push(path);
            } else if path.extension().and_then(|e| e.to_str()) == Some("rs") {
                let raw = fs::read_to_string(&path)?;
                let prod_part = raw.split("#[cfg(test)]").next().unwrap_or(&raw);
                if prod_part.contains("SigningKey") {
                    bail!(
                        "Forbidden `SigningKey` in non-test cloud source: {}",
                        path.display()
                    );
                }
            }
        }
    }
    Ok(())
}

fn check_ed25519_no_default_features(meta: &Metadata) -> Result<()> {
    if let Some(cloud) = meta
        .workspace_packages()
        .into_iter()
        .find(|p| p.name == "custos-cloud")
    {
        for dep in &cloud.dependencies {
            if dep.name == "ed25519-dalek" && dep.uses_default_features {
                bail!("custos-cloud must depend on ed25519-dalek with default-features = false");
            }
        }
    }
    Ok(())
}

pub fn run(repo_root: &Path) -> Result<()> {
    println!("Checking Continuity Transitive Crate Boundaries...");
    let meta = MetadataCommand::new()
        .manifest_path(repo_root.join("Cargo.toml"))
        .other_options(["--offline".to_string()])
        .exec()
        .context("Failed to execute cargo metadata --offline")?;

    let names: HashMap<PackageId, &str> = meta
        .packages
        .iter()
        .map(|p| (p.id.clone(), p.name.as_str()))
        .collect();
    let resolve = meta
        .resolve
        .as_ref()
        .context("cargo metadata missing resolve graph")?;
    let nodes: HashMap<PackageId, &cargo_metadata::Node> =
        resolve.nodes.iter().map(|n| (n.id.clone(), n)).collect();

    for pkg in meta.workspace_packages() {
        if pkg.name == "custos-continuity-core" {
            let deps = transitive_closure(&pkg.id, &nodes, &names);
            for bad in CONTINUITY_CORE_FORBIDDEN {
                if deps.contains(bad) {
                    bail!("custos-continuity-core transitively depends on forbidden crate `{bad}`");
                }
            }
        }
    }

    // Verify pure relay mode (`--no-default-features`) of custos-cloud has zero decrypt/KDF crates
    let relay_meta = MetadataCommand::new()
        .manifest_path(repo_root.join("apps/cloud/Cargo.toml"))
        .other_options(["--offline".to_string(), "--no-default-features".to_string()])
        .exec()
        .context("Failed to execute cargo metadata for custos-cloud --no-default-features")?;
    let relay_names: HashMap<PackageId, &str> = relay_meta
        .packages
        .iter()
        .map(|p| (p.id.clone(), p.name.as_str()))
        .collect();
    let relay_nodes: HashMap<PackageId, &cargo_metadata::Node> = relay_meta
        .resolve
        .as_ref()
        .context("relay metadata missing resolve graph")?
        .nodes
        .iter()
        .map(|n| (n.id.clone(), n))
        .collect();
    if let Some(cloud_pkg) = relay_meta
        .workspace_packages()
        .into_iter()
        .find(|p| p.name == "custos-cloud")
    {
        let deps = transitive_closure(&cloud_pkg.id, &relay_nodes, &relay_names);
        for bad in CLOUD_RELAY_FORBIDDEN {
            if deps.contains(bad) {
                bail!("custos-cloud (--no-default-features) transitively depends on forbidden crate `{bad}`");
            }
        }
    }

    check_ed25519_no_default_features(&meta)?;
    check_no_signing_key_in_cloud(repo_root)?;
    println!("  ✓ Continuity Zero-I/O & Zero-Knowledge Relay boundaries verified.");
    Ok(())
}
