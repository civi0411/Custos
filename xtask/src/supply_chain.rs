//! Zero-dependency supply-chain & launcher AV-heuristic audit gate (`cargo xtask check-supply-chain`).

use anyhow::Result;
use std::path::Path;

/// Audits `Cargo.lock` for unpinned git references and launcher scripts for AV-triggering shapes.
pub fn run_supply_chain_audit(root: &Path) -> Result<()> {
    let mut violations: Vec<String> = Vec::new();

    // 1. Audit Cargo.lock for unpinned git sources lacking a 40-char commit SHA.
    let cargo_lock = root.join("Cargo.lock");
    if let Ok(content) = std::fs::read_to_string(&cargo_lock) {
        for (idx, line) in content.lines().enumerate() {
            let trimmed = line.trim();
            if trimmed.starts_with("source = \"git+") && !trimmed.contains('#') {
                violations.push(format!(
                    "Cargo.lock:{}: unpinned git dependency source: {trimmed}",
                    idx + 1
                ));
            }
        }
    }

    // 2. Audit root PowerShell / CMD launchers for heuristic AV/Smart App Control triggers.
    let forbidden_shapes = [
        concat!("-", "Encoded", "Command"),
        concat!("Virtual", "Alloc"),
        concat!("Invoke-", "Expression"),
    ];
    for rel in ["custos.ps1", "custos.cmd"] {
        let p = root.join(rel);
        if let Ok(content) = std::fs::read_to_string(&p) {
            for shape in forbidden_shapes {
                if content.contains(shape) {
                    violations.push(format!(
                        "{rel}: forbidden AV-heuristic pattern '{shape}' detected"
                    ));
                }
            }
        }
    }

    if !violations.is_empty() {
        anyhow::bail!(
            "Supply-chain audit failed ({} violation(s)):\n  - {}",
            violations.len(),
            violations.join("\n  - ")
        );
    }

    println!("  [OK] Supply-chain & launcher AV-heuristic audit passed.");
    Ok(())
}
