//! Persona Action Queue (Triage Items), 1-Tap Ask Cards, and Multi-Persona Rooms.

use serde::{Deserialize, Serialize};

use crate::conversation::session::WorkbenchId;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PersonaItemBucket {
    NeedsYou,
    Working,
    UpNext,
    Handled,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PersonaItemKind {
    PermitApproval,
    HookPermission,
    MemoryProposal,
    LookAroundFinding,
    TaskResult,
    Deliverable,
}

/// Canonical Home Chat room ID for a persona (`dm:<persona_id>`).
pub fn persona_home_room_id(persona_id: &str) -> String {
    format!("dm:{persona_id}")
}

/// Canonical Topic Thread room ID owned by a persona (`thread:<persona_id>:<suffix>`).
pub fn persona_thread_room_id(persona_id: &str, suffix: &str) -> String {
    format!("thread:{persona_id}:{suffix}")
}

/// Returns the owning `persona_id` if `room_id` is a Home Chat (`dm:<id>`) or Topic Thread (`thread:<id>:<suffix>`).
pub fn parse_persona_thread_owner(room_id: &str) -> Option<&str> {
    if let Some(pid) = room_id.strip_prefix("dm:") {
        return (!pid.is_empty()).then_some(pid);
    }
    if let Some(rest) = room_id.strip_prefix("thread:") {
        let (pid, suffix) = rest.split_once(':')?;
        return (!pid.is_empty() && !suffix.is_empty()).then_some(pid);
    }
    None
}

/// Optional pointer to an external source-of-truth table (`outbox_entries`, `memory_fact_proposals`, etc.)
/// so `persona_items` never duplicates authoritative approval state.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PersonaItemSource {
    pub source_kind: String,
    pub source_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PersonaAskOption {
    pub id: String,
    pub label: String,
    #[serde(default)]
    pub recommended: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PersonaAskQuestion {
    pub id: String,
    pub prompt: String,
    #[serde(default)]
    pub multi_select: bool,
    pub options: Vec<PersonaAskOption>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PersonaItem {
    pub id: String,
    pub persona_id: String,
    pub bucket: PersonaItemBucket,
    pub kind: PersonaItemKind,
    pub title: String,
    pub summary: String,
    #[serde(default)]
    pub ask_questions: Vec<PersonaAskQuestion>,
    #[serde(default)]
    pub source_ref: Option<PersonaItemSource>,
    #[serde(default)]
    pub task_id: Option<String>,
    #[serde(default)]
    pub run_id: Option<String>,
    #[serde(default)]
    pub priority: i32,
    #[serde(default)]
    pub payload_json: serde_json::Value,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default)]
    pub resolved_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PersonaRoom {
    pub id: String,
    pub title: String,
    pub member_persona_ids: Vec<String>,
    #[serde(default)]
    pub default_workbench: Option<WorkbenchId>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub workspace_id: Option<String>,
    /// Soft reference to an active streaming session; room lifetime is independent of `sessions`.
    #[serde(default)]
    pub active_session_id: Option<String>,
    /// Opt-in bounded bot-to-bot `@mention` handoff inside this room (default false).
    #[serde(default)]
    pub allow_bot_handoff: bool,
    /// Maximum bot-to-bot handoff hops per root request (default 3, clamped 1..=4).
    #[serde(default = "default_room_handoff_depth")]
    pub max_handoff_depth: u8,
    pub created_at: String,
    pub updated_at: String,
}

fn default_room_handoff_depth() -> u8 {
    3
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PersonaRoomSenderKind {
    Owner,
    Persona,
    System,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PersonaRoomMessage {
    pub id: String,
    pub room_id: String,
    pub sender: String,
    pub sender_kind: PersonaRoomSenderKind,
    #[serde(default)]
    pub target_persona_id: Option<String>,
    #[serde(default)]
    pub root_request_id: Option<String>,
    pub content: String,
    #[serde(default)]
    pub task_id: Option<String>,
    #[serde(default)]
    pub run_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub metadata: Option<serde_json::Value>,
    pub created_at: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TicketChannelKind {
    Direct,
    Room,
    Cron,
    Webhook,
    GitCommit,
    LookAround,
}

impl TicketChannelKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Direct => "direct",
            Self::Room => "room",
            Self::Cron => "cron",
            Self::Webhook => "webhook",
            Self::GitCommit => "git_commit",
            Self::LookAround => "look_around",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TicketBindingStatus {
    PendingApproval,
    Running,
    Waiting,
    Completed,
    Failed,
    Stopped,
}

impl TicketBindingStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::PendingApproval => "pending_approval",
            Self::Running => "running",
            Self::Waiting => "waiting",
            Self::Completed => "completed",
            Self::Failed => "failed",
            Self::Stopped => "stopped",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PersonaTicketBinding {
    pub id: String,
    pub persona_id: String,
    pub channel_kind: TicketChannelKind,
    pub thread_key: String,
    pub root_request_id: String,
    pub task_id: String,
    #[serde(default)]
    pub revision_id: Option<String>,
    #[serde(default)]
    pub active_run_id: Option<String>,
    pub depth: u8,
    pub status: TicketBindingStatus,
    pub send_key: String,
    pub created_at: String,
    pub updated_at: String,
}

/// Frozen dispatch payload stored alongside a `PermitApproval` item so
/// `v1.personas.items.resolve(Accept)` can resume the exact compiled plan (fix G3).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PendingDispatchPayload {
    pub item_id: String,
    pub revision_id: String,
    pub prompt_snapshot: String,
    pub persona_id: String,
    #[serde(default)]
    pub workspace_id: Option<String>,
    pub created_at: String,
}

