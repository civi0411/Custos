//! Context Compiler Engine (Custos.md §6.4)
//!
//! Executes the deterministic 8-step Context Compilation Pipeline:
//! 1. Scope Resolution: Ensures all read files are contained within PathSandbox.
//! 2. Structural Extraction: Extracts structural code declarations and docs.
//! 3. Anchor Retrieval: Ranks relevant excerpts against task goals.
//! 4. Taint Tagging: Flags untrusted inputs with is_tainted to block system role pollution.
//! 5. Hash Deduplication: Removes duplicate chunks by SHA-256 digest.
//! 6. Progressive Compaction: Compacts comments/whitespace/prunes when exceeding token budget.
//! 7. Secret Redaction: Masks API keys and high-entropy secrets.
//! 8. Sealing & Digest: Computes immutable context_digest for semantic cache & CAS.

pub mod anchor;
pub mod compaction;
pub mod dedup;
pub mod redaction;
pub mod repo_map;
pub mod structural;

pub use anchor::AnchorRetriever;
pub use compaction::ProgressiveCompactor;
pub use dedup::HashDeduplicator;
pub use redaction::SecretRedactor;
pub use repo_map::RepoMapCompiler;
pub use structural::StructuralExtractor;

use crate::authority::PathSandbox;
use custos_contracts::contracts::workspace_files::WorkspaceFilesPort;
use custos_contracts::{digest, new_id, ContextItem, ContextPack, DomainError, ExecutionWorkspace};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;

/// Request configuration for compiling a context pack
#[derive(Debug, Clone)]
pub struct CompileContextRequest {
    pub task_id: String,
    pub task_goal: String,
    pub candidate_files: Vec<String>,
    pub max_tokens: usize,
    pub untrusted_sources: Vec<String>,
}

pub struct ContextCompiler {
    sandbox: PathSandbox,
    workspace: Option<ExecutionWorkspace>,
    files_port: Option<Arc<dyn WorkspaceFilesPort>>,
    memory_files: HashMap<String, String>,
}

impl ContextCompiler {
    pub fn new(workspace_root: impl Into<PathBuf>) -> Result<Self, DomainError> {
        let sandbox = PathSandbox::new(workspace_root)?;
        Ok(Self {
            sandbox,
            workspace: None,
            files_port: None,
            memory_files: HashMap::new(),
        })
    }

    pub fn with_sandbox(sandbox: PathSandbox) -> Self {
        Self {
            sandbox,
            workspace: None,
            files_port: None,
            memory_files: HashMap::new(),
        }
    }

    pub fn with_files_port(
        sandbox: PathSandbox,
        workspace: ExecutionWorkspace,
        files_port: Arc<dyn WorkspaceFilesPort>,
    ) -> Self {
        Self {
            sandbox,
            workspace: Some(workspace),
            files_port: Some(files_port),
            memory_files: HashMap::new(),
        }
    }

    pub fn with_memory_files(
        workspace_root: impl Into<PathBuf>,
        files: HashMap<String, String>,
    ) -> Result<Self, DomainError> {
        let sandbox = PathSandbox::new(workspace_root)?;
        Ok(Self {
            sandbox,
            workspace: None,
            files_port: None,
            memory_files: files,
        })
    }

    /// Compiles raw candidate files into a sealed, redacted, compact ContextPack.
    pub async fn compile(&self, req: &CompileContextRequest) -> Result<ContextPack, DomainError> {
        // Step 1: Scope Resolution (Chặn đứng Path Traversal)
        let mut valid_rel_paths = Vec::new();
        for rel_path in &req.candidate_files {
            match self.sandbox.resolve_and_contain(rel_path) {
                Ok(_resolved_abs) => {
                    valid_rel_paths.push(rel_path.clone());
                }
                Err(err) => {
                    tracing::warn!(
                        "Scope resolution rejected candidate path '{}': {}",
                        rel_path,
                        err
                    );
                    // Strictly skip out-of-scope files
                }
            }
        }

        // Step 2 & 3: Structural Extraction & Anchor Retrieval
        let mut raw_items = Vec::new();
        for rel_path in valid_rel_paths {
            let raw_content = if let (Some(port), Some(ws)) = (&self.files_port, &self.workspace) {
                match port.read_file(ws, &rel_path, None).await {
                    Ok(file_content) => file_content.content,
                    Err(_) => continue,
                }
            } else if let Some(content) = self.memory_files.get(&rel_path) {
                content.clone()
            } else {
                continue;
            };

            // Step 2: Structural outline extraction
            let structural_content = StructuralExtractor::extract_outline(&raw_content, &rel_path);

            // Step 3: Anchor retrieval
            let focused_content =
                AnchorRetriever::retrieve_anchors(&structural_content, &req.task_goal, 4);

            // Calculate relevance score against task goal
            let score = Self::calculate_relevance(&focused_content, &req.task_goal);
            let tokens = ProgressiveCompactor::estimate_tokens(&focused_content);

            raw_items.push(ContextItem {
                id: new_id("ctx"),
                source: rel_path,
                content: focused_content,
                score,
                tokens,
                provenance_hash: None,
                is_tainted: false,
            });
        }

        // Step 4: Taint Tagging (Gắn nhãn Provenance và Tainted nếu nguồn chưa tin cậy)
        for item in &mut raw_items {
            let is_untrusted = req
                .untrusted_sources
                .iter()
                .any(|u| item.source.contains(u));
            item.is_tainted = is_untrusted;
            let prov_hash = format!("sha256:{}", digest(item.content.as_bytes()));
            item.provenance_hash = Some(prov_hash);
        }

        // Step 5: Hash Deduplication (Khử trùng lặp qua SHA-256)
        let deduped_items = HashDeduplicator::deduplicate(raw_items);

        // Step 6: Progressive Compaction (Nén ngữ cảnh theo Token Budget)
        let mut compacted_items = ProgressiveCompactor::compact(deduped_items, req.max_tokens);

        // Step 7: Secret Redaction (Quét entropy và lọc sạch API Key/Token)
        for item in &mut compacted_items {
            item.content = SecretRedactor::redact(&item.content);
            item.tokens = ProgressiveCompactor::estimate_tokens(&item.content);
        }

        // Step 8: Sealing & Digest (Đóng gói ContextPack và tính Digest cố định)
        let total_tokens = compacted_items.iter().map(|it| it.tokens).sum();
        let pack_id = new_id("ctxpack");

        // Compute deterministic context_digest
        let mut digest_payload = String::new();
        for it in &compacted_items {
            digest_payload.push_str(&it.source);
            digest_payload.push(':');
            digest_payload.push_str(&it.content);
            digest_payload.push('\n');
        }
        let context_digest = format!("sha256:{}", digest(digest_payload.as_bytes()));

        Ok(ContextPack::new(
            pack_id,
            compacted_items,
            total_tokens,
            context_digest,
        ))
    }

    fn calculate_relevance(content: &str, goal: &str) -> f32 {
        let goal_keywords: Vec<&str> = goal
            .split_whitespace()
            .map(|w| w.trim_matches(|c: char| !c.is_alphanumeric()))
            .filter(|w| !w.is_empty())
            .collect();

        if goal_keywords.is_empty() {
            return 0.5;
        }

        let mut matches = 0;
        let content_lower = content.to_lowercase();
        for kw in &goal_keywords {
            if content_lower.contains(&kw.to_lowercase()) {
                matches += 1;
            }
        }

        (matches as f32) / (goal_keywords.len() as f32)
    }
}

#[cfg(test)]
mod tests;
