//! Pure data policies for multi-bot Group Room anti-loop protection.
//!
//! Zero-I/O domain types enforced by `RoomGuard` in `custos-engine`.

use serde::{Deserialize, Serialize};

/// Default maximum handoff chain depth across bots in a room before forcing a stop.
pub const DEFAULT_MAX_HANDOFF_DEPTH: u8 = 4;

/// Silent return marker: if a passive-triggered bot emits this marker, the router
/// suppresses room/push output to avoid noisy spam.
pub const CUSTOS_QUIET_MARKER: &str = "[[CUSTOS_QUIET]]";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RoomGuardPolicy {
    pub room_id: String,
    pub max_depth: u8,
    pub quiet_marker: String,
    pub ban_everyone_mention: bool,
}

impl RoomGuardPolicy {
    pub fn for_room(room_id: impl Into<String>) -> Self {
        Self {
            room_id: room_id.into(),
            max_depth: DEFAULT_MAX_HANDOFF_DEPTH,
            quiet_marker: CUSTOS_QUIET_MARKER.to_string(),
            ban_everyone_mention: true,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RoomGuardState {
    pub room_id: String,
    pub stopped_through_seq: i64,
    pub last_seq: i64,
    pub updated_at: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HandoffDedupStatus {
    Open,
    Resolved,
    Stopped,
}

impl HandoffDedupStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Open => "open",
            Self::Resolved => "resolved",
            Self::Stopped => "stopped",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HandoffDedupEntry {
    pub send_key: String,
    pub room_id: Option<String>,
    pub root_request_id: String,
    pub status: HandoffDedupStatus,
    pub created_at: String,
}

