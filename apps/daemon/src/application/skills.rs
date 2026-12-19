//! First-class `SKILL.md` AgentSkills Registry (`v1.skills.*`), CommonMark-safe `@skill-name`
//! mention extraction, and `O_NOFOLLOW`-guarded workspace `AGENTS.md` loader.

use crate::api::{ApiRequest, ApiResponse, LocalApiDispatcher};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

pub const MAX_SKILL_INJECT_BYTES: usize = 32 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentSkillDescriptor {
    pub id: String,
    pub name: String,
    pub description: String,
    pub source: String,
    pub path: String,
    pub enabled: bool,
}

impl LocalApiDispatcher {
    pub(crate) async fn handle_skills(&self, req: ApiRequest) -> ApiResponse {
        match req.method.as_str() {
            "v1.skills.list" => self.handle_skills_list(req).await,
            "v1.skills.read" => self.handle_skills_read(req).await,
            "v1.skills.save" => self.handle_skills_save(req).await,
            "v1.skills.toggle" => self.handle_skills_toggle(req).await,
            _ => ApiResponse::error(req.id, format!("Unknown skills method: {}", req.method)),
        }
    }

    async fn handle_skills_list(&self, req: ApiRequest) -> ApiResponse {
        let workspace_root = req
            .params
            .get("workspace_root")
            .and_then(|v| v.as_str())
            .map(PathBuf::from);
        let overrides = self
            .kernel
            .sqlite_store
            .as_ref()
            .and_then(|s| s.gateway_keys().list_skill_overrides().ok())
            .unwrap_or_default();
        let skills = discover_agent_skills(workspace_root.as_deref(), &overrides);
        ApiResponse::success(req.id, serde_json::json!({ "skills": skills }))
    }

    async fn handle_skills_read(&self, req: ApiRequest) -> ApiResponse {
        let Some(skill_id) = req
            .params
            .get("skill_id")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| is_valid_skill_id(s))
        else {
            return ApiResponse::error(req.id, "Valid 'skill_id' is required");
        };
        let workspace_root = req
            .params
            .get("workspace_root")
            .and_then(|v| v.as_str())
            .map(PathBuf::from);
        let overrides = self
            .kernel
            .sqlite_store
            .as_ref()
            .and_then(|s| s.gateway_keys().list_skill_overrides().ok())
            .unwrap_or_default();
        let Some(desc) = discover_agent_skills(workspace_root.as_deref(), &overrides)
            .into_iter()
            .find(|s| s.id == skill_id)
        else {
            return ApiResponse::error(req.id, format!("Skill '{skill_id}' not found"));
        };
        match read_regular_file_bounded(Path::new(&desc.path), MAX_SKILL_INJECT_BYTES) {
            Ok(content) => ApiResponse::success(
                req.id,
                serde_json::json!({ "skill": desc, "content": content }),
            ),
            Err(err) => ApiResponse::error(req.id, err),
        }
    }

    async fn handle_skills_save(&self, req: ApiRequest) -> ApiResponse {
        let Some(skill_id) = req
            .params
            .get("skill_id")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| is_valid_skill_id(s))
        else {
            return ApiResponse::error(req.id, "Valid slug 'skill_id' ([a-z0-9-]) is required");
        };
        let Some(content) = req.params.get("content").and_then(|v| v.as_str()) else {
            return ApiResponse::error(req.id, "'content' is required");
        };
        if content.len() > MAX_SKILL_INJECT_BYTES {
            return ApiResponse::error(
                req.id,
                format!("Skill content exceeds {MAX_SKILL_INJECT_BYTES} bytes"),
            );
        }
        let dir = custos_protocol::profile::custos_home_dir()
            .join("skills")
            .join(skill_id);
        if let Err(err) = std::fs::create_dir_all(&dir) {
            return ApiResponse::error(req.id, format!("Failed to create skill directory: {err}"));
        }
        let path = dir.join("SKILL.md");
        if let Err(err) = std::fs::write(&path, content) {
            return ApiResponse::error(req.id, format!("Failed to write SKILL.md: {err}"));
        }
        ApiResponse::success(
            req.id,
            serde_json::json!({
                "ok": true,
                "skill_id": skill_id,
                "path": path.to_string_lossy(),
            }),
        )
    }

    async fn handle_skills_toggle(&self, req: ApiRequest) -> ApiResponse {
        let Some(skill_id) = req
            .params
            .get("skill_id")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| is_valid_skill_id(s))
        else {
            return ApiResponse::error(req.id, "Valid 'skill_id' is required");
        };
        let enabled = req
            .params
            .get("enabled")
            .and_then(|v| v.as_bool())
            .unwrap_or(true);
        let Some(store) = self.kernel.sqlite_store.as_ref() else {
            return ApiResponse::error(req.id, "SQLite store unavailable");
        };
        match store.gateway_keys().set_skill_enabled(skill_id, enabled) {
            Ok(()) => ApiResponse::success(
                req.id,
                serde_json::json!({ "ok": true, "skill_id": skill_id, "enabled": enabled }),
            ),
            Err(err) => ApiResponse::error(req.id, err.to_string()),
        }
    }
}

pub fn is_valid_skill_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        && !id.starts_with('-')
        && !id.ends_with('-')
}

/// Discovers `SKILL.md` manifests across `~/.custos/skills`, `~/.agents/skills`, and `<workspace>/skills`.
pub fn discover_agent_skills(
    workspace_root: Option<&Path>,
    overrides: &std::collections::HashMap<String, bool>,
) -> Vec<AgentSkillDescriptor> {
    let mut roots: Vec<(&'static str, PathBuf)> = Vec::new();
    roots.push((
        "custos",
        custos_protocol::profile::custos_home_dir().join("skills"),
    ));
    if let Some(home) = dirs::home_dir() {
        roots.push(("agents", home.join(".agents").join("skills")));
    }
    if let Some(ws) = workspace_root {
        roots.push(("workspace", ws.join("skills")));
        roots.push(("workspace", ws.join(".agents").join("skills")));
    }

    let mut by_id: BTreeMap<String, AgentSkillDescriptor> = BTreeMap::new();
    for (source, root) in roots {
        let Ok(entries) = std::fs::read_dir(&root) else {
            continue;
        };
        for entry in entries.flatten() {
            let dir_path = entry.path();
            if !dir_path.is_dir() {
                continue;
            }
            let Some(dir_name) = dir_path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            if !is_valid_skill_id(dir_name) {
                continue;
            }
            let skill_file = dir_path.join("SKILL.md");
            let Ok(text) = read_regular_file_bounded(&skill_file, MAX_SKILL_INJECT_BYTES) else {
                continue;
            };
            let (name, description) = parse_skill_frontmatter(&text, dir_name);
            let enabled = overrides.get(dir_name).copied().unwrap_or(true);
            by_id.insert(
                dir_name.to_string(),
                AgentSkillDescriptor {
                    id: dir_name.to_string(),
                    name,
                    description,
                    source: source.to_string(),
                    path: skill_file.to_string_lossy().to_string(),
                    enabled,
                },
            );
        }
    }
    by_id.into_values().collect()
}

const BUILTIN_SLASH_COMMANDS: &[&str] = &[
    "plan", "draft", "note", "automate", "promote", "coding", "research", "quant",
];

/// Extracts `@skill-id` and `/skill-id` mentions outside CommonMark fenced code blocks, inline backticks, and Unix paths.
pub fn extract_skill_mentions(prompt: &str) -> Vec<String> {
    let mut found = Vec::new();
    let mut in_fence = false;
    for line in prompt.lines() {
        let trimmed = line.trim_start();
        if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            in_fence = !in_fence;
            continue;
        }
        if in_fence || trimmed.starts_with('>') {
            continue;
        }
        let mut in_backticks = false;
        let mut token = String::new();
        let mut reading_prefix: Option<char> = None;
        let mut prev_char: Option<char> = None;
        for ch in line.chars() {
            if ch == '`' {
                in_backticks = !in_backticks;
                reading_prefix = None;
                token.clear();
                prev_char = Some(ch);
                continue;
            }
            if in_backticks {
                prev_char = Some(ch);
                continue;
            }
            if let Some(prefix) = reading_prefix {
                if ch.is_ascii_lowercase() || ch.is_ascii_digit() || ch == '-' {
                    token.push(ch);
                } else {
                    let is_unix_path = prefix == '/' && ch == '/';
                    let is_builtin =
                        prefix == '/' && BUILTIN_SLASH_COMMANDS.contains(&token.as_str());
                    if !is_unix_path
                        && !is_builtin
                        && is_valid_skill_id(&token)
                        && !found.contains(&token)
                    {
                        found.push(token.clone());
                    }
                    token.clear();
                    reading_prefix = None;
                }
            } else if ch == '@' || (ch == '/' && prev_char.map_or(true, |p| p.is_whitespace())) {
                reading_prefix = Some(ch);
                token.clear();
            }
            prev_char = Some(ch);
        }
        if let Some(prefix) = reading_prefix {
            let is_builtin = prefix == '/' && BUILTIN_SLASH_COMMANDS.contains(&token.as_str());
            if !is_builtin && is_valid_skill_id(&token) && !found.contains(&token) {
                found.push(token);
            }
        }
    }
    found
}

/// Loads `<workspace_root>/AGENTS.md` (fallback `CLAUDE.md`) safely: rejects symlinks & hardlinks.
pub fn load_workspace_agents_md(workspace_root: &Path) -> Option<String> {
    for filename in ["AGENTS.md", "CLAUDE.md"] {
        let candidate = workspace_root.join(filename);
        if let Ok(content) = read_regular_file_bounded(&candidate, MAX_SKILL_INJECT_BYTES) {
            if !content.trim().is_empty() {
                return Some(content);
            }
        }
    }
    None
}

/// Resolves workspace `AGENTS.md` + any `@skill-name` mentions in `prompt` within bounded size.
pub(crate) fn resolve_skill_and_agents_overlay(
    store: Option<&custos_storage::SqliteTaskStore>,
    prompt: Option<&str>,
    workspace_root: Option<&str>,
) -> Option<String> {
    let mut sections: Vec<String> = Vec::new();
    let ws_path = workspace_root.map(Path::new);
    if let Some(root) = ws_path {
        if let Some(agents_md) = load_workspace_agents_md(root) {
            sections.push(format!(
                "<workspace_instructions>\n{agents_md}\n</workspace_instructions>"
            ));
        }
    }
    if let Some(text) = prompt {
        let mentions = extract_skill_mentions(text);
        if !mentions.is_empty() {
            let overrides = store
                .and_then(|s| s.gateway_keys().list_skill_overrides().ok())
                .unwrap_or_default();
            let discovered = discover_agent_skills(ws_path, &overrides);
            let mut total_bytes = 0usize;
            for sid in mentions {
                let Some(skill) = discovered.iter().find(|s| s.id == sid && s.enabled) else {
                    continue;
                };
                if let Ok(body) =
                    read_regular_file_bounded(Path::new(&skill.path), MAX_SKILL_INJECT_BYTES)
                {
                    if total_bytes + body.len() > MAX_SKILL_INJECT_BYTES {
                        break;
                    }
                    total_bytes += body.len();
                    sections.push(format!(
                        "<agent_skill id=\"{}\" name=\"{}\">\n{}\n</agent_skill>",
                        skill.id, skill.name, body
                    ));
                }
            }
        }
    }
    if sections.is_empty() {
        None
    } else {
        Some(sections.join("\n\n"))
    }
}

pub(crate) fn prepend_skill_and_agents_overlay(
    store: Option<&custos_storage::SqliteTaskStore>,
    prompt: Option<&str>,
    workspace_root: Option<&str>,
    target: &mut Option<String>,
) {
    if let Some(overlay) = resolve_skill_and_agents_overlay(store, prompt, workspace_root) {
        *target = Some(match target.take() {
            Some(prev) => format!("{overlay}\n\n{prev}"),
            None => overlay,
        });
    }
}

fn read_regular_file_bounded(path: &Path, max_bytes: usize) -> Result<String, String> {
    let meta = std::fs::symlink_metadata(path).map_err(|e| e.to_string())?;
    if !meta.file_type().is_file() {
        return Err("Refusing non-regular file or symlink".into());
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if meta.nlink() > 1 {
            return Err("Refusing hard-linked file for security".into());
        }
    }
    if meta.len() as usize > max_bytes {
        return Err(format!("File exceeds {max_bytes} byte safety bound"));
    }
    std::fs::read_to_string(path).map_err(|e| e.to_string())
}

fn parse_skill_frontmatter(text: &str, fallback_name: &str) -> (String, String) {
    let mut name = fallback_name.to_string();
    let mut desc = String::new();
    let mut lines = text.lines();
    if lines.next().map(str::trim) == Some("---") {
        for line in lines {
            if line.trim() == "---" {
                break;
            }
            if let Some((k, v)) = line.split_once(':') {
                let val = v.trim().trim_matches('"').trim_matches('\'');
                match k.trim() {
                    "name" if !val.is_empty() => name = val.to_string(),
                    "description" => desc = val.to_string(),
                    _ => {}
                }
            }
        }
    }
    (name, desc)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extract_skill_mentions_ignores_code_fences_and_quotes() {
        let msg = "Please run @code-review now.\n```md\n@ignored-fence\n/ignored-slash\n```\n> @ignored-quote\nInline `@ignored-inline` `/ignored-slash-inline`, path /tmp/foo.rs and /plan vs /audit-sql and @backtest-audit!";
        assert_eq!(
            extract_skill_mentions(msg),
            vec!["code-review", "audit-sql", "backtest-audit"]
        );
    }
}
