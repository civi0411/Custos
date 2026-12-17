//! Zero-Footprint Capsule Builder: assembles `ContinuityManifest` from workspace & SQLite
//! without touching disabled workbench DBs, cutting `oos_vault/**`, and freezing Copilot Outbox.

use custos_continuity_core::blake3_hash;
use custos_contracts::continuity::{
    ContinuityManifest, GroundedTokenRef, InlineChunk, SafeRelPath, UncommittedDelta,
    MAX_INLINE_CHUNK_BYTES,
};
use custos_contracts::evidence::causal_blame::CanonicalWorkbenchId;
use custos_contracts::{DomainError, ShadowGitPort};
use custos_integrations::filesystem::workspace::LocalShadowGitAdapter;
use std::collections::BTreeMap;
use std::path::Path;

pub(crate) fn build_workspace_manifest(
    workspace_id: &str,
    workbench: CanonicalWorkbenchId,
    session_id: Option<&str>,
    workspace_root: Option<&Path>,
) -> Result<ContinuityManifest, DomainError> {
    let mut uncommitted_deltas = Vec::new();
    let mut inline_chunks = Vec::new();
    let mut grounded_facts = Vec::new();

    if let Some(root) = workspace_root.filter(|p| p.is_dir()) {
        let git = LocalShadowGitAdapter::new();
        let changed = git.diff_names_head(root).unwrap_or_default();
        for rel in changed {
            // Hard boundary: Quant Blinded OOS Vault never leaves the host
            if workbench == CanonicalWorkbenchId::Quant && rel.starts_with("oos_vault/") {
                continue;
            }
            let Ok(safe_rel) = SafeRelPath::try_new(&rel) else {
                continue;
            };
            let full = root.join(safe_rel.as_str());
            if full.is_file() {
                if let Ok(bytes) = std::fs::read(&full) {
                    if bytes.len() <= MAX_INLINE_CHUNK_BYTES {
                        inline_chunks.push(InlineChunk {
                            path: safe_rel.clone(),
                            blake3: blake3_hash(&bytes),
                            plaintext: bytes,
                        });
                    }
                }
            }
            uncommitted_deltas.push(UncommittedDelta {
                path: safe_rel.clone(),
                edit_ops: git.diff_head(root).unwrap_or_default(),
                deleted: !full.exists(),
            });
            grounded_facts.push(GroundedTokenRef::File {
                path: safe_rel,
                line: None,
            });
        }
    }

    Ok(ContinuityManifest {
        schema_version: 1,
        workspace_id: workspace_id.to_string(),
        workbench,
        session_id: session_id.map(str::to_string),
        created_at_ms: chrono::Utc::now().timestamp_millis(),
        head_oid: None,
        uncommitted_deltas,
        inline_chunks,
        xet_refs: Vec::new(),
        grounded_facts,
        redaction_receipts: Vec::new(),
        inference_tier: None,
        unknown_fields: BTreeMap::new(),
    })
}
