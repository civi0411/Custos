//! Turn-Boundary & Tool-Boundary Causal Blame Ingestion (`causal_blame_hunks`).
//!
//! Computes rebase-resistant hunks from `(before_text, after_text)` across
//! System Two tools, Tier 2 CLI turns, Bash effects, and Human edits.

use custos_contracts::{extract_blame_hunks, BlameExtractInput, DomainError};
use custos_storage::SqliteTaskStore;
use std::collections::HashMap;
use std::path::Path;

const MAX_BLAME_FILE_BYTES: u64 = 512 * 1024;
const SKIP_DIRS: &[&str] = &[".git", "target", "node_modules", ".venv"];

#[derive(Debug, Clone, Copy)]
pub enum BlameActorKind {
    SystemTwoTool,
    Tier2CliTurn,
    BashEffect,
    HumanEdit,
}

impl BlameActorKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::SystemTwoTool => "system_two",
            Self::Tier2CliTurn => "tier2_cli",
            Self::BashEffect => "bash_effect",
            Self::HumanEdit => "human_edit",
        }
    }
}

pub struct BlameIngestRequest<'a> {
    pub session_id: &'a str,
    pub turn_id: &'a str,
    pub tool_call_id: Option<&'a str>,
    pub actor_kind: BlameActorKind,
    pub permit_id: Option<&'a str>,
    pub author_model: Option<&'a str>,
    pub author_persona_id: Option<&'a str>,
    pub rel_path: &'a str,
    pub before_text: &'a str,
    pub after_text: &'a str,
    pub prompt_snippet: &'a str,
}

pub fn ingest_file_blame(
    store: &SqliteTaskStore,
    req: &BlameIngestRequest<'_>,
) -> Result<usize, DomainError> {
    if req.before_text == req.after_text || req.rel_path.trim().is_empty() {
        return Ok(0);
    }
    let created_at = chrono::Utc::now().timestamp();
    let hunks = extract_blame_hunks(&BlameExtractInput {
        session_id: req.session_id,
        turn_id: req.turn_id,
        tool_call_id: req.tool_call_id,
        author_model: req.author_model,
        author_persona_id: req.author_persona_id,
        rel_path: req.rel_path,
        before_text: req.before_text,
        after_text: req.after_text,
        prompt_snippet: req.prompt_snippet,
        created_at,
    });
    let count = hunks.len();
    if count > 0 {
        store.file_snapshots().save_blame_hunks_with_custody(
            &hunks,
            req.actor_kind.as_str(),
            req.permit_id,
        )?;
    }
    Ok(count)
}

#[derive(Debug, Clone)]
pub struct CachedFileState {
    pub len: u64,
    pub mtime_ms: i64,
    pub text: String,
}

fn walk_text_files(
    root: &Path,
    dir: &Path,
    out: &mut HashMap<String, CachedFileState>,
) -> Result<(), DomainError> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Ok(());
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if path.is_dir() {
            if SKIP_DIRS.contains(&name_str.as_ref()) {
                continue;
            }
            walk_text_files(root, &path, out)?;
        } else if let Ok(meta) = entry.metadata() {
            if !meta.is_file() || meta.len() > MAX_BLAME_FILE_BYTES {
                continue;
            }
            let Ok(bytes) = std::fs::read(&path) else {
                continue;
            };
            if bytes.iter().take(8192).any(|&b| b == 0) {
                continue;
            }
            let Ok(text) = String::from_utf8(bytes) else {
                continue;
            };
            let mtime_ms = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as i64)
                .unwrap_or(0);
            if let Ok(rel) = path.strip_prefix(root) {
                out.insert(
                    rel.to_string_lossy().replace('\\', "/"),
                    CachedFileState {
                        len: meta.len(),
                        mtime_ms,
                        text,
                    },
                );
            }
        }
    }
    Ok(())
}

pub fn capture_workspace_stat_cache(root: &Path) -> HashMap<String, CachedFileState> {
    let mut out = HashMap::new();
    let _ = walk_text_files(root, root, &mut out);
    out
}

pub struct BoundaryDiffContext<'a> {
    pub session_id: &'a str,
    pub turn_id: &'a str,
    pub tool_call_id: Option<&'a str>,
    pub actor_kind: BlameActorKind,
    pub permit_id: Option<&'a str>,
    pub prompt_snippet: &'a str,
}

pub fn ingest_boundary_diff(
    store: &SqliteTaskStore,
    root: &Path,
    before_cache: &HashMap<String, CachedFileState>,
    context: BoundaryDiffContext<'_>,
) -> Result<usize, DomainError> {
    let after_cache = capture_workspace_stat_cache(root);
    let mut total = 0usize;
    for (rel_path, after_state) in &after_cache {
        let before_text = match before_cache.get(rel_path) {
            Some(prev)
                if prev.len == after_state.len
                    && prev.mtime_ms == after_state.mtime_ms
                    && prev.text == after_state.text =>
            {
                continue;
            }
            Some(prev) => prev.text.as_str(),
            None => "",
        };
        total += ingest_file_blame(
            store,
            &BlameIngestRequest {
                session_id: context.session_id,
                turn_id: context.turn_id,
                tool_call_id: context.tool_call_id,
                actor_kind: context.actor_kind,
                permit_id: context.permit_id,
                author_model: None,
                author_persona_id: None,
                rel_path,
                before_text,
                after_text: &after_state.text,
                prompt_snippet: context.prompt_snippet,
            },
        )?;
    }
    Ok(total)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ingests_and_supersedes_overlapping_blame_hunks() {
        let store = SqliteTaskStore::new_in_memory().unwrap();
        let count1 = ingest_file_blame(
            &store,
            &BlameIngestRequest {
                session_id: "s1",
                turn_id: "t1",
                tool_call_id: Some("tc1"),
                actor_kind: BlameActorKind::SystemTwoTool,
                permit_id: Some("perm_1"),
                author_model: Some("claude"),
                author_persona_id: Some("coder"),
                rel_path: "src/lib.rs",
                before_text: "pub fn a() {}\n",
                after_text: "pub fn a() {}\npub fn b() -> i32 { 1 }\n",
                prompt_snippet: "Add fn b",
            },
        )
        .unwrap();
        assert!(count1 >= 1);

        let count2 = ingest_file_blame(
            &store,
            &BlameIngestRequest {
                session_id: "s1",
                turn_id: "t2",
                tool_call_id: Some("tc2"),
                actor_kind: BlameActorKind::HumanEdit,
                permit_id: None,
                author_model: None,
                author_persona_id: None,
                rel_path: "src/lib.rs",
                before_text: "pub fn a() {}\npub fn b() -> i32 { 1 }\n",
                after_text: "pub fn a() {}\npub fn b() -> i32 { 42 }\n",
                prompt_snippet: "Human fix",
            },
        )
        .unwrap();
        assert!(count2 >= 1);

        let active = store
            .file_snapshots()
            .list_blame_hunks_for_path("src/lib.rs")
            .unwrap();
        assert_eq!(active.len(), 1);
        assert_eq!(active[0].turn_id, "t2");

        let chain = store
            .file_snapshots()
            .list_blame_chain_for_path("src/lib.rs")
            .unwrap();
        assert_eq!(chain.len(), 2);
    }
}
