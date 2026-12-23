use anyhow::{bail, Result};
use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};

fn walk_files(dir: &Path, exts: &[&str], out: &mut Vec<PathBuf>) -> Result<()> {
    if !dir.is_dir() {
        return Ok(());
    }
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();
        if path.is_dir() {
            let name = path.file_name().and_then(|s| s.to_str()).unwrap_or("");
            if matches!(name, "target" | "node_modules" | "dist" | ".git" | "tests") {
                continue;
            }
            walk_files(&path, exts, out)?;
        } else if let Some(ext) = path.extension().and_then(|s| s.to_str()) {
            if exts.contains(&ext) {
                out.push(path);
            }
        }
    }
    Ok(())
}

fn prod_rust_body(raw: &str) -> String {
    let cutoff = raw.find("#[cfg(test)]").unwrap_or(raw.len());
    raw[..cutoff]
        .lines()
        .filter(|l| !l.trim_start().starts_with("//"))
        .collect::<Vec<_>>()
        .join("\n")
}

fn check_sqlite_table_reachability(root: &Path, prod_rs_corpus: &str) -> Result<()> {
    let mut sql_files = Vec::new();
    walk_files(
        &root.join("platform/storage/migrations"),
        &["sql"],
        &mut sql_files,
    )?;
    sql_files.sort();
    let mut tables = BTreeSet::new();
    for sql_path in sql_files {
        let text = fs::read_to_string(sql_path)?;
        for line in text.lines() {
            let trimmed = line.trim();
            if let Some(rest) = trimmed
                .strip_prefix("CREATE TABLE IF NOT EXISTS ")
                .or_else(|| trimmed.strip_prefix("CREATE TABLE "))
            {
                let name = rest
                    .split(|c: char| !c.is_ascii_alphanumeric() && c != '_')
                    .next()
                    .unwrap_or("");
                if !name.is_empty()
                    && !name.starts_with("sqlite_")
                    && name != "schema_migrations"
                    && !name.contains("_fts")
                {
                    tables.insert(name.to_string());
                }
            } else if let Some(rest) = trimmed
                .strip_prefix("DROP TABLE IF EXISTS ")
                .or_else(|| trimmed.strip_prefix("DROP TABLE "))
            {
                let name = rest
                    .split(|c: char| !c.is_ascii_alphanumeric() && c != '_')
                    .next()
                    .unwrap_or("");
                if !name.is_empty() {
                    tables.remove(name);
                }
            } else if let Some(rest) = trimmed.strip_prefix("ALTER TABLE ") {
                if let Some((old, new_rest)) = rest.split_once(" RENAME TO ") {
                    let old_name = old.trim();
                    let new_name = new_rest
                        .split(|c: char| !c.is_ascii_alphanumeric() && c != '_')
                        .next()
                        .unwrap_or("");
                    if !old_name.is_empty() {
                        tables.remove(old_name);
                    }
                    if !new_name.is_empty() {
                        tables.insert(new_name.to_string());
                    }
                }
            }
        }
    }
    let unreferenced: Vec<String> = tables
        .into_iter()
        .filter(|t| !prod_rs_corpus.contains(t.as_str()))
        .collect();
    if !unreferenced.is_empty() {
        bail!(
            "Unreachable SQLite table(s) in production Rust: {:?}",
            unreferenced
        );
    }
    Ok(())
}

fn check_ui_gates(root: &Path) -> Result<()> {
    let ui_src = root.join("apps/desktop/ui/src");
    let mut ts_files = Vec::new();
    walk_files(&ui_src, &["ts", "tsx"], &mut ts_files)?;

    let mut confirm_count = 0usize;
    let mut raw_custos_event_count = 0usize;
    let mut all_ui_corpus = String::new();
    for p in &ts_files {
        let body = fs::read_to_string(p)?;
        confirm_count += body.matches("window.confirm(").count();
        raw_custos_event_count += body.matches("new CustomEvent('custos:").count();
        all_ui_corpus.push_str(&body);
        all_ui_corpus.push('\n');
    }

    if confirm_count > 0 {
        bail!("window.confirm ratchet exceeded: {confirm_count} > 0 (use ConfirmModal / confirmDialog)");
    }
    if raw_custos_event_count > 68 {
        bail!("raw CustomEvent('custos: ratchet exceeded: {raw_custos_event_count} > 68");
    }

    let sandbox_docs =
        fs::read_to_string(ui_src.join("components/chat/artifacts/artifactSandboxDocs.ts"))?;
    for banned in ["cdn.tailwindcss.com", "esm.sh", "cdn.jsdelivr.net"] {
        if sandbox_docs.contains(banned) {
            bail!("Offline Sovereign Gate violated in artifactSandboxDocs.ts: found '{banned}'");
        }
    }

    let commit_bar = fs::read_to_string(
        ui_src.join("components/workbenches/coding/FilesChangesPane/FilesCommitBar.tsx"),
    )?;
    if commit_bar.contains("Custos-Evidence-Digest") && commit_bar.contains("workspaceId.slice") {
        bail!("Anti-Fake Gate violated: synthetic Custos-Evidence-Digest in FilesCommitBar.tsx");
    }

    let reg = fs::read_to_string(ui_src.join("architecture/workbenchRegistry.ts"))?;
    let router = fs::read_to_string(ui_src.join("components/workbenches/assistant/router.tsx"))?;
    for orphan in ["'connections'", "'contacts'"] {
        if reg.contains(orphan) && !router.contains(orphan) {
            bail!("UI Registry <-> Router parity violated for {orphan}");
        }
    }

    let util_baseline: [&str; 0] = [];
    for sub in ["lib", "api"] {
        let mut utils = Vec::new();
        walk_files(&ui_src.join(sub), &["ts"], &mut utils)?;
        for u in utils {
            let fname = u.file_name().and_then(|s| s.to_str()).unwrap_or("");
            let stem = u.file_stem().and_then(|s| s.to_str()).unwrap_or("");
            if util_baseline.contains(&fname) || stem == "index" {
                continue;
            }
            if !all_ui_corpus.contains(stem) {
                bail!("Zero-importer utility detected: {sub}/{fname}");
            }
        }
    }
    Ok(())
}

pub fn run(root: &Path) -> Result<()> {
    println!("\nChecking Anti-Cosmetic & Anti-Fake Gates...");
    let mut rs_files = Vec::new();
    for dir in ["apps", "platform", "workbenches"] {
        walk_files(&root.join(dir), &["rs"], &mut rs_files)?;
    }
    let mut prod_rs_corpus = String::new();
    for p in rs_files {
        let body = prod_rust_body(&fs::read_to_string(&p)?);
        if body.contains("\"tree_sitter_verified\"") {
            bail!(
                "Anti-Fake Gate violated: hardcoded tree_sitter_verified in {}",
                p.display()
            );
        }
        prod_rs_corpus.push_str(&body);
        prod_rs_corpus.push('\n');
    }

    check_sqlite_table_reachability(root, &prod_rs_corpus)?;
    check_ui_gates(root)?;
    println!("  ✓ All 5 Anti-Cosmetic & Anti-Fake gates passed cleanly.");
    Ok(())
}
