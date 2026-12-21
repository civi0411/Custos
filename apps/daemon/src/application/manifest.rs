//! Zero-Config Workspace Manifest Detection, `.custos/manifest.toml` Parser,
//! and Real Git Projection Helpers (`Custos-*` Trailers & `refs/notes/custos`).

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::Path;
use std::process::Command;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkspaceManifest {
    pub schema_version: u32,
    pub linked_caches: Vec<String>,
    pub frozen_control_globs: Vec<String>,
    pub pre_projection_checks: Vec<String>,
    pub emit_git_notes: bool,
    pub policy_mode: String,
}

impl Default for WorkspaceManifest {
    fn default() -> Self {
        Self {
            schema_version: 1,
            linked_caches: Vec::new(),
            frozen_control_globs: vec!["tests/**".into(), "eval/**".into(), ".github/**".into()],
            pre_projection_checks: Vec::new(),
            emit_git_notes: true,
            policy_mode: "safe".into(),
        }
    }
}

fn parse_toml_string_list(raw: &str) -> Vec<String> {
    let trimmed = raw.trim().trim_start_matches('[').trim_end_matches(']');
    trimmed
        .split(',')
        .map(|s| s.trim().trim_matches('"').trim_matches('\'').trim())
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .collect()
}

pub fn detect_workspace_manifest(root: &Path) -> WorkspaceManifest {
    let mut manifest = WorkspaceManifest::default();
    if root.join("Cargo.toml").is_file() {
        manifest.linked_caches.push("target".into());
        manifest
            .pre_projection_checks
            .push("cargo check --workspace".into());
    }
    if root.join("pyproject.toml").is_file() || root.join("requirements.txt").is_file() {
        manifest.linked_caches.push(".venv".into());
    }
    if root.join("package.json").is_file() {
        manifest.linked_caches.push("node_modules".into());
    }

    let toml_path = root.join(".custos/manifest.toml");
    if let Ok(raw) = std::fs::read_to_string(toml_path) {
        for line in raw.lines() {
            let line = line.trim();
            if line.is_empty() || line.starts_with('#') || line.starts_with('[') {
                continue;
            }
            if let Some((k, v)) = line.split_once('=') {
                let key = k.trim();
                let val = v.trim();
                match key {
                    "linked" => manifest.linked_caches = parse_toml_string_list(val),
                    "frozen_control_globs" => {
                        manifest.frozen_control_globs = parse_toml_string_list(val)
                    }
                    "pre_projection_checks" => {
                        manifest.pre_projection_checks = parse_toml_string_list(val)
                    }
                    "emit_git_notes" => manifest.emit_git_notes = val == "true",
                    "mode" => {
                        manifest.policy_mode = val.trim_matches('"').trim_matches('\'').to_string()
                    }
                    _ => {}
                }
            }
        }
    }
    manifest
}

pub fn compute_staged_evidence_digest(root: &Path) -> Option<String> {
    let out = Command::new("git")
        .current_dir(root)
        .args(["diff", "--cached"])
        .output()
        .ok()?;
    if !out.status.success() || out.stdout.is_empty() {
        return None;
    }
    let mut hasher = Sha256::new();
    hasher.update(&out.stdout);
    let hex: String = hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    Some(format!("sha256:{hex}"))
}

pub fn attach_custos_git_note(root: &Path, rev: &str, note_json: &str) -> Result<(), String> {
    let out = Command::new("git")
        .current_dir(root)
        .args(["notes", "--ref=custos", "add", "-f", "-m", note_json, rev])
        .output()
        .map_err(|e| e.to_string())?;
    if out.status.success() {
        Ok(())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn zero_config_detects_cargo_and_parses_optional_manifest() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("Cargo.toml"), "[package]\nname=\"demo\"\n").unwrap();
        let m1 = detect_workspace_manifest(dir.path());
        assert!(m1.linked_caches.contains(&"target".to_string()));
        assert!(m1
            .pre_projection_checks
            .contains(&"cargo check --workspace".to_string()));

        std::fs::create_dir_all(dir.path().join(".custos")).unwrap();
        std::fs::write(
            dir.path().join(".custos/manifest.toml"),
            "mode = \"strict\"\nemit_git_notes = false\nfrozen_control_globs = [\"eval/**\"]\n",
        )
        .unwrap();
        let m2 = detect_workspace_manifest(dir.path());
        assert_eq!(m2.policy_mode, "strict");
        assert!(!m2.emit_git_notes);
        assert_eq!(m2.frozen_control_globs, vec!["eval/**"]);
    }
}
