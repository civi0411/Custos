//! Static harness catalog defining all standard native and discovered CLI agents.

use once_cell::sync::Lazy;

use super::spec::HarnessSpec;

pub static SPECS: Lazy<Vec<HarnessSpec>> = Lazy::new(|| {
    serde_json::from_str(include_str!("../../../data/harnesses.json"))
        .expect("bundled harnesses.json catalog must be valid")
});

pub fn find_spec(id: &str) -> Option<&'static HarnessSpec> {
    SPECS.iter().find(|s| s.id == id)
}

/// Loads dynamic [`HarnessSpec`] overrides/additions from `*.json` files in `dir`
/// (e.g. `~/.custos/harnesses/`), allowing new Tier 2 CLIs without recompiling Rust.
pub fn load_external_specs_from_dir(dir: &std::path::Path) -> Vec<HarnessSpec> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("json") {
            continue;
        }
        if let Ok(raw) = std::fs::read_to_string(&path) {
            if let Ok(spec) = serde_json::from_str::<HarnessSpec>(&raw) {
                out.push(spec);
            } else if let Ok(list) = serde_json::from_str::<Vec<HarnessSpec>>(&raw) {
                out.extend(list);
            }
        }
    }
    out
}

#[cfg(test)]
mod tests;
