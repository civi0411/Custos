//! Orchestration Intelligence (OI) Domain Models (RFC 003 / RFC 004 / RFC 005)
//!
//! Pure, deterministic, zero-I/O vocabulary for deliberation, topology selection,
//! candidate admissibility, work packets, and replanning.

pub mod candidate;
pub mod evaluation;
pub mod explain;
pub mod persona;
pub mod persona_triage;
pub mod placement;
pub mod proposal;
pub mod record;
pub mod replan;
pub mod room_guard_policy;
pub mod snapshot;
pub mod superbot_template;
pub mod topology;
pub mod work_packet;

pub use candidate::{Candidate, RejectionReason};
pub use evaluation::{
    ComparisonMarginConfig, OptimizationClaimOutcome, OptimizationEvaluationReport,
    OptimizationEvaluator, TaskExecutionMetrics,
};
pub use explain::{CandidateExplanation, ExplainReport};
pub use persona::{
    ActsForTrustPolicy, AgentPersonaProfile, AutonomyLevel, BotAvatarSpec, CallerIdentity,
    MemoryScopeId, PersonaRoleTier, WhoCanAskPolicy,
};
pub use persona_triage::{
    parse_persona_thread_owner, persona_home_room_id, persona_thread_room_id,
    PendingDispatchPayload, PersonaAskOption, PersonaAskQuestion, PersonaItem, PersonaItemBucket,
    PersonaItemKind, PersonaItemSource, PersonaRoom, PersonaRoomMessage, PersonaRoomSenderKind,
    PersonaTicketBinding, TicketBindingStatus, TicketChannelKind,
};
pub use placement::NodePlacement;
pub use proposal::StrategyProposal;
pub use record::DecisionRecord;
pub use replan::{Assumption, ReplanBrief, ReplanRecord, ReplanTrigger};
pub use room_guard_policy::{
    HandoffDedupEntry, HandoffDedupStatus, RoomGuardPolicy, RoomGuardState, CUSTOS_QUIET_MARKER,
    DEFAULT_MAX_HANDOFF_DEPTH,
};
pub use snapshot::DecisionSnapshot;
pub use superbot_template::{builtin_superbot_templates, SuperBotTemplate, TemplateTriggerPreset};
pub use topology::ExecutionTopology;
pub use work_packet::{WorkPacket, WorkerResult, WorkerStatus};
