//! Zero-I/O Continuity Manifest, Uncommitted Deltas, Grounded Token Refs & Inference Tiers.

use super::ids::GitOid;
use super::path::SafeRelPath;
use crate::evidence::causal_blame::CanonicalPodId;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub const MAX_INLINE_CHUNK_BYTES: usize = 256 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "tier", rename_all = "snake_case")]
pub enum InferenceTier {
    Local {
        model: String,
        context_window: usize,
    },
    Tee {
        provider: String,
        endpoint: String,
        policy_hash: String,
    },
    TrustedPartner {
        partner: String,
        no_train: bool,
        no_retain: bool,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum GroundedTokenRef {
    Run {
        id: String,
    },
    Artifact {
        id: String,
        version: Option<u32>,
    },
    Claim {
        id: String,
    },
    File {
        path: SafeRelPath,
        line: Option<u32>,
    },
    Metric {
        strategy_id: String,
        key: String,
    },
    Entity {
        id: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InlineChunk {
    pub path: SafeRelPath,
    #[serde(with = "serde_bytes")]
    pub blake3: [u8; 32],
    #[serde(with = "serde_bytes")]
    pub plaintext: Vec<u8>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct XetRef {
    pub path: SafeRelPath,
    #[serde(with = "serde_bytes")]
    pub plaintext_blake3: [u8; 32],
    #[serde(with = "serde_bytes")]
    pub ciphertext_blake3: [u8; 32],
    pub plaintext_len: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UncommittedDelta {
    pub path: SafeRelPath,
    pub edit_ops: String,
    #[serde(default)]
    pub deleted: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ContinuityManifest {
    pub schema_version: u32,
    pub workspace_id: String,
    pub workbench: CanonicalPodId,
    pub session_id: Option<String>,
    pub created_at_ms: i64,
    pub head_oid: Option<GitOid>,
    pub uncommitted_deltas: Vec<UncommittedDelta>,
    pub inline_chunks: Vec<InlineChunk>,
    pub xet_refs: Vec<XetRef>,
    pub grounded_facts: Vec<GroundedTokenRef>,
    pub redaction_receipts: Vec<String>,
    pub inference_tier: Option<InferenceTier>,
    #[serde(flatten)]
    pub unknown_fields: BTreeMap<String, serde_json::Value>,
}
