//! Zero-I/O Microkernel Data Pod Contracts:
//! - [`ScopeEnvelope`] & [`VisibilityScope`] ("Chung – Riêng" boundary envelope)
//! - [`HandoffCapsule`] (self-contained cross-pod pointer that remains readable when source pods hibernate)
//! - [`WorkbenchDataPod`] (uniform lifecycle trait for specialized per-workbench data clusters)

use async_trait::async_trait;
use serde::{Deserialize, Serialize};

use crate::error::DomainError;
use crate::identity::UniversalResourceRef;

/// Visibility tier separating private workspace work from shared reference data.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum VisibilityScope {
    /// Default: isolated to the active Workspace.
    #[default]
    Workspace,
    /// Shared across workspaces belonging to the same Project.
    Project,
    /// Explicitly promoted immutable reference (e.g. public OHLCV bars, shared PDF library).
    ProfileShared,
}

/// Canonical "Chung – Riêng" execution and query scope carried by every Data Pod call.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct ScopeEnvelope {
    pub profile_id: String,
    pub project_id: Option<String>,
    pub workspace_id: Option<String>,
    pub worktree_id: Option<String>,
    pub persona_id: Option<String>,
    pub room_id: Option<String>,
    pub task_id: Option<String>,
    pub session_id: Option<String>,
}

/// Maximum summary length embedded inside a self-contained [`HandoffCapsule`].
pub const MAX_CAPSULE_SUMMARY_CHARS: usize = 1_024;

/// Self-contained cross-pod deliverable pointer exchanged via `blackboard_artifacts`.
///
/// Consumers (`Boss`, `Copilot`, `Mobile`, or another Workbench Pod) can read `summary_markdown`,
/// verify `verifier_seal`, or fetch `cas_preview_hash` even when the producing workbench pod is
/// hibernated (`0 RAM`) or uninstalled.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HandoffCapsule {
    pub urr: UniversalResourceRef,
    pub producer_workbench: String,
    pub kind: String,
    pub title: String,
    pub summary_markdown: String,
    pub visibility: VisibilityScope,
    pub workspace_id: Option<String>,
    pub verifier_seal: Option<String>,
    pub cas_preview_hash: Option<String>,
    pub created_at: i64,
}

impl HandoffCapsule {
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        urr: UniversalResourceRef,
        producer_workbench: impl Into<String>,
        kind: impl Into<String>,
        title: impl Into<String>,
        summary_markdown: impl Into<String>,
        visibility: VisibilityScope,
        workspace_id: Option<String>,
        verifier_seal: Option<String>,
        cas_preview_hash: Option<String>,
        created_at: i64,
    ) -> Result<Self, DomainError> {
        if urr.sha256.trim().is_empty() {
            return Err(DomainError::Validation(
                "HandoffCapsule URR must include a non-empty SHA-256 digest".into(),
            ));
        }
        let title = title.into().trim().to_string();
        if title.is_empty() {
            return Err(DomainError::Validation(
                "HandoffCapsule requires a non-empty title".into(),
            ));
        }
        let summary_markdown: String = summary_markdown
            .into()
            .trim()
            .chars()
            .take(MAX_CAPSULE_SUMMARY_CHARS)
            .collect();
        Ok(Self {
            urr,
            producer_workbench: producer_workbench.into(),
            kind: kind.into(),
            title,
            summary_markdown,
            visibility,
            workspace_id,
            verifier_seal,
            cas_preview_hash,
            created_at,
        })
    }
}

/// Accurate storage footprint reported by a [`WorkbenchDataPod`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct PodFootprint {
    pub sqlite_bytes: u64,
    pub bulk_bytes: u64,
    pub index_bytes: u64,
    pub quota_bytes: u64,
}

impl PodFootprint {
    pub const fn total_bytes(&self) -> u64 {
        self.sqlite_bytes
            .saturating_add(self.bulk_bytes)
            .saturating_add(self.index_bytes)
    }
}

/// Lifecycle deletion notification broadcast from the Thin Spine to installed Data Pods.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ScopeDeletedEvent {
    TaskDeleted { task_id: String },
    SessionDeleted { session_id: String },
    WorkspaceDeleted { workspace_id: String },
    RoomDeleted { room_id: String },
}

/// Uniform Zero-Coupling Data Pod lifecycle interface implemented by each specialized Workbench.
#[async_trait]
pub trait WorkbenchDataPod: Send + Sync {
    fn workbench_id(&self) -> &'static str;

    /// Drops in-memory caches/mmaps and checkpoints any local WAL to `0` idle RAM.
    async fn hibernate(&self) -> Result<(), DomainError>;

    /// Reports live disk footprint across transactional, bulk, and rebuildable index tiers.
    fn footprint(&self) -> PodFootprint;

    /// Deletes rebuildable index artifacts first under quota pressure, returning freed bytes.
    async fn reclaim_rebuildable_indexes(&self, target_free_bytes: u64)
        -> Result<u64, DomainError>;

    /// Cleans pod-owned records for a deleted Spine scope, returning unpinned CAS SHA-256 hashes.
    async fn on_scope_deleted(&self, event: &ScopeDeletedEvent)
        -> Result<Vec<String>, DomainError>;

    /// Resolves a pod-owned URR into a self-contained [`HandoffCapsule`] enforcing `caller` scope.
    async fn resolve_capsule(
        &self,
        urr: &UniversalResourceRef,
        caller: &ScopeEnvelope,
    ) -> Result<Option<HandoffCapsule>, DomainError>;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn handoff_capsule_truncates_summary_and_requires_digest() {
        let urr = UniversalResourceRef::new("quant", "tearsheet", "ts_1", "abc123");
        let long = "x".repeat(2_000);
        let cap = HandoffCapsule::new(
            urr,
            "quant",
            "test_verdict",
            "BTC Backtest",
            long,
            VisibilityScope::Workspace,
            Some("ws_1".into()),
            Some("dsr_pass".into()),
            None,
            1_700_000_000,
        )
        .unwrap();
        assert_eq!(cap.summary_markdown.len(), MAX_CAPSULE_SUMMARY_CHARS);
        assert_eq!(cap.visibility, VisibilityScope::Workspace);
    }
}
