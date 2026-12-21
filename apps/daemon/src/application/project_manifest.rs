//! `.custos/manifest.toml` project-level policy & workbench defaults loader.

use custos_contracts::DomainError;
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub(crate) struct CustosProjectManifest {
    #[serde(default)]
    pub default_workbench: Option<String>,
    #[serde(default)]
    pub quant_profile: Option<String>,
    #[serde(default)]
    pub frozen_control_globs: Vec<String>,
    #[serde(default)]
    pub keep_retention_bytes: Option<u64>,
}

fn parse_manifest_toml(raw: &str) -> Result<CustosProjectManifest, DomainError> {
    let mut out = CustosProjectManifest::default();
    for line in raw.lines() {
        let trimmed = line.split('#').next().unwrap_or("").trim();
        if trimmed.is_empty() || trimmed.starts_with('[') {
            continue;
        }
        let Some((k, v)) = trimmed.split_once('=') else {
            continue;
        };
        let key = k.trim();
        let val = v.trim();
        let unquote = |s: &str| s.trim_matches('"').trim_matches('\'').to_string();
        match key {
            "default_workbench" => out.default_workbench = Some(unquote(val)),
            "quant_profile" => out.quant_profile = Some(unquote(val)),
            "keep_retention_bytes" => {
                out.keep_retention_bytes = Some(val.parse::<u64>().map_err(|e| {
                    DomainError::Validation(format!("Invalid keep_retention_bytes: {e}"))
                })?);
            }
            "frozen_control_globs" => {
                let inner = val.trim_start_matches('[').trim_end_matches(']');
                out.frozen_control_globs = inner
                    .split(',')
                    .map(|item| unquote(item.trim()))
                    .filter(|s| !s.is_empty())
                    .collect();
            }
            _ => {}
        }
    }
    Ok(out)
}

pub(crate) fn load_project_manifest(
    workspace_root: &Path,
) -> Result<Option<CustosProjectManifest>, DomainError> {
    let manifest_path = workspace_root.join(".custos").join("manifest.toml");
    if !manifest_path.is_file() {
        return Ok(None);
    }
    let raw = std::fs::read_to_string(&manifest_path).map_err(|e| {
        DomainError::Validation(format!("Failed reading .custos/manifest.toml: {e}"))
    })?;
    Ok(Some(parse_manifest_toml(&raw)?))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_project_manifest_when_present() {
        let tmp = tempfile::tempdir().unwrap();
        assert_eq!(load_project_manifest(tmp.path()).unwrap(), None);

        std::fs::create_dir_all(tmp.path().join(".custos")).unwrap();
        std::fs::write(
            tmp.path().join(".custos").join("manifest.toml"),
            r#"
default_workbench = "quant"
quant_profile = "risk"
frozen_control_globs = ["eval/**", "oos_vault/**"]
keep_retention_bytes = 1048576
"#,
        )
        .unwrap();
        let loaded = load_project_manifest(tmp.path()).unwrap().unwrap();
        assert_eq!(loaded.default_workbench.as_deref(), Some("quant"));
        assert_eq!(loaded.quant_profile.as_deref(), Some("risk"));
        assert_eq!(loaded.frozen_control_globs.len(), 2);
        assert_eq!(loaded.keep_retention_bytes, Some(1048576));
    }
}
