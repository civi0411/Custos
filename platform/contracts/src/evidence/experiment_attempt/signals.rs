//! Pure domain contracts for experiment environment receipts, progress signals, and tripwire flags.
//! Zero I/O.

use crate::ids::new_id;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// Reproducibility environment receipt captured at attempt launch.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EnvReceipt {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub python_version: Option<String>,
    pub lockfile_digest: String,
    pub package_count: usize,
    pub captured_at: i64,
}

/// Structured progress/metric line emitted by an experiment payload (`::custos:: {...}`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ProgressSignal {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub phase: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub step: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub total: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unit: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub elapsed_secs: Option<f64>,
    #[serde(default)]
    pub metrics: BTreeMap<String, serde_json::Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub spend_usd: Option<f64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AttentionFlagKind {
    NonFinite,
    OomOrCrash,
    SilentStall,
    RegressedVsParent,
    ContactLost,
}

/// Deduplicated deterministic tripwire / attention flag raised on an attempt.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AttentionFlag {
    pub id: String,
    pub attempt_id: String,
    pub kind: AttentionFlagKind,
    pub fingerprint: String,
    pub summary: String,
    pub detail: String,
    pub created_at: i64,
}

impl AttentionFlag {
    pub fn new(
        attempt_id: impl Into<String>,
        kind: AttentionFlagKind,
        fingerprint: impl Into<String>,
        summary: impl Into<String>,
        detail: impl Into<String>,
        created_at: i64,
    ) -> Self {
        Self {
            id: new_id("flag"),
            attempt_id: attempt_id.into(),
            kind,
            fingerprint: fingerprint.into(),
            summary: summary.into(),
            detail: detail.into(),
            created_at,
        }
    }
}
