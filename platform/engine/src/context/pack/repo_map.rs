//! Hexagonal Repository Structural Map Compiler
//!
//! Compiles a deterministic, token-bounded (`<= 1,800` chars) `[Repository Structural Map]`
//! strictly through [`WorkspaceFilesPort`] and [`ExecutionWorkspace`] with zero direct `std::fs` I/O.
//! Designed for injection into the KV-cached system prompt prefix.

use super::structural::StructuralExtractor;
use custos_contracts::contracts::workspace_files::WorkspaceFilesPort;
use custos_contracts::{DomainError, ExecutionWorkspace, WorkspaceFileEntry};

#[derive(Debug, Clone)]
pub struct RepoMapCompiler {
    max_tree_depth: usize,
    max_files: usize,
    max_file_bytes: usize,
    max_output_chars: usize,
}

impl Default for RepoMapCompiler {
    fn default() -> Self {
        Self::new()
    }
}

impl RepoMapCompiler {
    pub fn new() -> Self {
        Self {
            max_tree_depth: 3,
            max_files: 12,
            max_file_bytes: 24_576,
            max_output_chars: 1_800,
        }
    }

    pub fn with_max_output_chars(mut self, max_chars: usize) -> Self {
        self.max_output_chars = max_chars.max(64);
        self
    }

    /// Compiles a deterministic `[Repository Structural Map]` capped at `self.max_output_chars`.
    pub async fn compile(
        &self,
        files_port: &dyn WorkspaceFilesPort,
        workspace: &ExecutionWorkspace,
        focus_query: &str,
    ) -> Result<String, DomainError> {
        let tree = files_port
            .get_file_tree(workspace, None, Some(self.max_tree_depth))
            .await?;
        let source_entries: Vec<&WorkspaceFileEntry> = tree
            .entries
            .iter()
            .filter(|e| !e.is_dir && is_supported_source(&e.path) && !is_vendor_or_lock(&e.path))
            .collect();
        if source_entries.is_empty() {
            return Ok(String::new());
        }

        let large_tree = source_entries.len() > self.max_files;
        let focus_lower = focus_query.trim().to_ascii_lowercase();
        let focus_tokens: Vec<String> = focus_lower
            .split(|c: char| !c.is_ascii_alphanumeric() && c != '_' && c != '.')
            .filter(|t| t.len() >= 3)
            .map(str::to_string)
            .collect();

        let mut ranked: Vec<(i32, &WorkspaceFileEntry)> = source_entries
            .into_iter()
            .filter(|e| {
                !large_tree
                    || !is_test_path(&e.path, &e.name)
                    || is_mentioned_in_focus(e, &focus_lower, &focus_tokens)
            })
            .map(|e| (score_entry(e, &focus_lower, &focus_tokens), e))
            .collect();
        ranked.sort_by(|(sa, ea), (sb, eb)| sb.cmp(sa).then_with(|| ea.path.cmp(&eb.path)));
        ranked.truncate(self.max_files);

        let header = "[Repository Structural Map]";
        let mut rendered = String::from(header);
        let mut used_chars = header.chars().count();

        for (_, entry) in ranked {
            let Ok(file) = files_port
                .read_file(workspace, &entry.path, Some(self.max_file_bytes))
                .await
            else {
                continue;
            };
            if file.is_binary {
                continue;
            }
            let mut sigs = extract_signatures_cached(&entry.path, &file.content);
            sigs.truncate(6);

            let line = if sigs.is_empty() {
                format!("\n- {}", entry.path)
            } else {
                format!("\n- {}: {}", entry.path, sigs.join("; "))
            };
            let line_chars = line.chars().count();
            if used_chars + line_chars <= self.max_output_chars {
                rendered.push_str(&line);
                used_chars += line_chars;
            } else {
                let remaining = self.max_output_chars.saturating_sub(used_chars);
                if remaining > entry.path.chars().count() + 8 {
                    let clipped: String = line.chars().take(remaining.saturating_sub(3)).collect();
                    rendered.push_str(&clipped);
                    rendered.push_str("...");
                }
                break;
            }
        }

        if rendered == header {
            return Ok(String::new());
        }
        Ok(rendered)
    }
}

const VENDOR_DIRS: &[&str] = &[
    "node_modules/",
    "target/",
    "dist/",
    "vendor/",
    ".git/",
    "__pycache__/",
    ".next/",
];
const TEST_SUFFIXES: &[&str] = &[
    "_test.rs",
    "_tests.rs",
    "_test.go",
    ".test.ts",
    ".test.tsx",
    ".spec.ts",
    ".spec.tsx",
    ".test.js",
    ".spec.js",
];
const TS_PREFIXES: &[&str] = &[
    "export async function ",
    "export function ",
    "export class ",
    "export abstract class ",
    "export interface ",
    "export type ",
    "export const ",
    "export enum ",
];

fn is_supported_source(path: &str) -> bool {
    [".rs", ".ts", ".tsx", ".py", ".go", ".js"]
        .iter()
        .any(|ext| path.ends_with(ext))
        && !path.ends_with(".min.js")
        && !path.ends_with(".d.ts")
}

fn is_vendor_or_lock(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    VENDOR_DIRS
        .iter()
        .any(|seg| lower.starts_with(seg) || lower.contains(&format!("/{seg}")))
        || lower.ends_with(".lock")
        || lower.ends_with("lock.json")
}

fn is_test_path(path: &str, name: &str) -> bool {
    let p = path.to_ascii_lowercase();
    let n = name.to_ascii_lowercase();
    p.starts_with("tests/")
        || p.contains("/tests/")
        || p.contains("/__tests__/")
        || n.starts_with("test_")
        || TEST_SUFFIXES.iter().any(|suf| n.ends_with(suf))
}

fn is_mentioned_in_focus(
    entry: &WorkspaceFileEntry,
    focus_lower: &str,
    focus_tokens: &[String],
) -> bool {
    if focus_lower.is_empty() {
        return false;
    }
    let name_lower = entry.name.to_ascii_lowercase();
    if name_lower.len() >= 4 && focus_lower.contains(&name_lower) {
        return true;
    }
    let stem = name_lower.split('.').next().unwrap_or("");
    stem.len() >= 3
        && !matches!(stem, "mod" | "lib" | "index" | "main")
        && focus_tokens.iter().any(|t| t == stem)
}

fn score_entry(entry: &WorkspaceFileEntry, focus_lower: &str, focus_tokens: &[String]) -> i32 {
    let mut score = 100i32;
    score += match entry.name.as_str() {
        "lib.rs" | "main.rs" | "ports.rs" | "App.tsx" | "daemon_client.ts" => 75,
        "index.ts" | "mod.rs" => 55,
        _ => 0,
    };
    if is_mentioned_in_focus(entry, focus_lower, focus_tokens) {
        score += 180;
    } else if !focus_tokens.is_empty() {
        let path_lower = entry.path.to_ascii_lowercase();
        if path_lower
            .split('/')
            .filter(|seg| seg.len() >= 3 && !matches!(*seg, "src" | "lib" | "app" | "apps"))
            .any(|seg| focus_tokens.iter().any(|t| t == seg))
        {
            score += 45;
        }
    }
    let depth = entry.path.matches('/').count() as i32;
    score - depth * 12
}

fn extract_signatures_cached(path: &str, content: &str) -> Vec<String> {
    use std::num::NonZeroUsize;
    use std::sync::{Mutex, OnceLock};

    static BLOB_SIG_CACHE: OnceLock<Mutex<lru::LruCache<blake3::Hash, Vec<String>>>> =
        OnceLock::new();
    let cache_mutex = BLOB_SIG_CACHE.get_or_init(|| {
        let cap = NonZeroUsize::new(4_096).unwrap_or(NonZeroUsize::MIN);
        Mutex::new(lru::LruCache::new(cap))
    });
    let hash = blake3::hash(content.as_bytes());
    if let Ok(mut guard) = cache_mutex.lock() {
        if let Some(cached) = guard.get(&hash) {
            return cached.clone();
        }
    }
    let extracted = extract_signatures(path, content);
    if let Ok(mut guard) = cache_mutex.lock() {
        guard.put(hash, extracted.clone());
    }
    extracted
}

fn extract_signatures(path: &str, content: &str) -> Vec<String> {
    if path.ends_with(".rs") {
        return StructuralExtractor::extract_rust_declarations(content);
    }
    let prefixes: &[&str] =
        if path.ends_with(".ts") || path.ends_with(".tsx") || path.ends_with(".js") {
            TS_PREFIXES
        } else if path.ends_with(".py") {
            &["async def ", "def ", "class "]
        } else if path.ends_with(".go") {
            &["func ", "type "]
        } else {
            return Vec::new();
        };

    content
        .lines()
        .map(str::trim)
        .filter(|line| prefixes.iter().any(|p| line.starts_with(p)))
        .filter_map(clean_prefix_signature)
        .collect()
}

fn clean_prefix_signature(line: &str) -> Option<String> {
    let without_body = line.split('{').next().unwrap_or(line);
    let without_rhs = if line.starts_with("export const ") || line.starts_with("export type ") {
        without_body.split('=').next().unwrap_or(without_body)
    } else {
        without_body
    };
    let head = without_rhs.trim_end_matches([':', ';']).trim();
    if head.is_empty() {
        return None;
    }
    let compact = head.split_whitespace().collect::<Vec<_>>().join(" ");
    Some(if compact.chars().count() > 88 {
        let prefix: String = compact.chars().take(85).collect();
        format!("{prefix}...")
    } else {
        compact
    })
}
