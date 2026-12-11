//! Custos Assistant Domain Pack
//!
//! Authoritative mapping to Custos SADE Master Specification Part 12.
//! Covers personal productivity, inbox triage, safe draft generation, calendar scheduling,
//! and governed external mutations across the Copilot / Assistant Workbench Lens.

pub mod domain;
pub mod fixtures;
pub mod ports;
pub mod profile;
pub mod repository;
pub mod skills;
pub mod supervision;
pub mod verifiers;

pub use domain::{AssistantDraft, AssistantDraftPort, GovernedOutboxInvariant};
pub use fixtures::*;
pub use ports::{AssistantContextSummary, AssistantDomainPort};
pub use profile::*;
pub use repository::*;
pub use skills::*;
pub use verifiers::*;

use async_trait::async_trait;
use custos_contracts::oi::ExecutionTopology;
use custos_contracts::session::WorkbenchLens;
use custos_contracts::DomainError;
use std::sync::Arc;

use custos_engine::contracts::pack::{
    DomainPack, DomainPackManifest, PackProfile, PackVerifier, WorkbenchJob, WorkbenchModule,
    WorkerRole,
};

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct AssistantPackDescriptor {
    pub name: String,
    pub version: String,
    pub features: Vec<String>,
}

pub fn get_descriptor() -> AssistantPackDescriptor {
    AssistantPackDescriptor {
        name: "custos-pack-assistant".to_string(),
        version: "0.1.0".to_string(),
        features: vec![
            "Workspace Inbox Triage & Summarization".to_string(),
            "Safe Draft Reply Generation (Zero Phantom Send)".to_string(),
            "Meeting & Calendar Action Item Scheduling".to_string(),
            "Governed Outbox Execution with User Acceptance".to_string(),
            "Recurring Automation with Revocable Grants".to_string(),
        ],
    }
}

#[derive(Clone, Default)]
pub struct AssistantPack {
    grant_store: Option<Arc<custos_engine::authority::GrantStore>>,
    domain_port: Option<Arc<dyn AssistantDomainPort>>,
}

impl AssistantPack {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn with_grant_store(grant_store: Arc<custos_engine::authority::GrantStore>) -> Self {
        Self {
            grant_store: Some(grant_store),
            domain_port: None,
        }
    }

    pub fn with_ports(
        grant_store: Option<Arc<custos_engine::authority::GrantStore>>,
        domain_port: Arc<dyn AssistantDomainPort>,
    ) -> Self {
        Self {
            grant_store,
            domain_port: Some(domain_port),
        }
    }
}

#[derive(Default, Clone)]
pub struct AssistantModule {
    grant_store: Option<Arc<custos_engine::authority::GrantStore>>,
}

impl AssistantModule {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn with_grant_store(grant_store: Arc<custos_engine::authority::GrantStore>) -> Self {
        Self {
            grant_store: Some(grant_store),
        }
    }
}

impl WorkbenchModule for AssistantModule {
    fn id(&self) -> &'static str {
        "assistant"
    }

    fn aliases(&self) -> &'static [&'static str] {
        &["copilot"]
    }

    fn pack(&self) -> Arc<dyn DomainPack> {
        match &self.grant_store {
            Some(store) => Arc::new(AssistantPack::with_grant_store(store.clone())),
            None => Arc::new(AssistantPack::new()),
        }
    }

    fn register_skills(&self, registry: &mut dyn custos_engine::contracts::skill::SkillSink) {
        skills::register_assistant_skills(registry);
    }

    fn migrations(&self) -> &'static [&'static str] {
        &[include_str!("../migrations/assistant_schema.sql")]
    }

    fn artifact_domains(&self) -> &'static [&'static str] {
        &["assistant.draft", "assistant.brief", "assistant.schedule"]
    }

    fn artifact_author_guidance(&self) -> Option<&'static str> {
        Some(
            "In Assistant, publish interactive briefs as 'assistant.brief' (html/react), reviewable outreach drafts as 'assistant.draft' (markdown), and automation/schedule diagrams as 'assistant.schedule' (mermaid/markdown).",
        )
    }

    fn storage_manifest(&self) -> custos_contracts::pipeline::WorkbenchStorageManifest {
        use custos_contracts::pipeline::{
            DataModality, StorageArchetype, WorkbenchStorageManifest,
        };
        WorkbenchStorageManifest {
            workbench_id: "assistant".to_string(),
            modality: DataModality::Agent,
            archetypes: vec![
                StorageArchetype::RelationalSqlite,
                StorageArchetype::DerivedRebuildableIndex,
                StorageArchetype::ImmutableCasProof,
            ],
            isolated_sqlite_file: None,
            indexes_rebuildable: true,
            default_quota_bytes: 256 * 1024 * 1024,
            preserve_data_on_uninstall: true,
        }
    }
}

#[async_trait]
impl DomainPack for AssistantPack {
    fn manifest(&self) -> DomainPackManifest {
        let roles = self.roles().into_iter().map(|r| r.role_id).collect();
        let jobs = self.jobs().into_iter().map(|j| j.job_id).collect();
        DomainPackManifest {
            id: "assistant".to_string(),
            name: "Assistant Pack".to_string(),
            version: "0.1.0".to_string(),
            lens: WorkbenchLens::Assistant,
            description: "Personal task assistance, inbox triage, draft generation, and governed side-effects".to_string(),
            supported_jobs: jobs,
            supported_roles: roles,
            required_capabilities: vec![],
        }
    }

    fn profile(&self) -> PackProfile {
        profile::assistant_profile()
    }

    fn roles(&self) -> Vec<WorkerRole> {
        vec![
            WorkerRole::new(
                "triage_worker",
                "assistant",
                "Triage Worker",
                "Inbox and notification priority classifier that extracts action items without mutating email state",
                "You are an executive triage assistant. Analyze incoming emails, messages, and task feeds. Summarize key requests, detect urgency tiers, and highlight required decisions without deleting or sending messages.",
                5_000,
                &["contact_resolve", "file_read"],
                true,
            ),
            WorkerRole::new(
                "draft_worker",
                "assistant",
                "Draft Worker",
                "Safe communication composer creating draft responses and delegation proposals with locked payloads",
                "You are a careful communications drafter. Formulate clear, concise email drafts and meeting invites. You are strictly restricted to draft generation; you never initiate network transmission.",
                8_000,
                &["payload_lock", "contact_resolve", "file_read"],
                false, // Can write draft entities locally
            ),
            WorkerRole::new(
                "schedule_worker",
                "assistant",
                "Schedule Worker",
                "Calendar availability optimizer that resolves IANA timezones and daylight savings constraints",
                "You are a calendar and schedule coordinator. Inspect availability slots across multiple participants, resolve timezones correctly, and propose non-conflicting meeting proposals.",
                5_000,
                &["contact_resolve", "file_read"],
                true,
            ),
            WorkerRole::new(
                "outbox_dispatcher",
                "assistant",
                "Outbox Dispatcher",
                "Governed effect executor that dispatches approved payloads via connector and logs immutable receipts",
                "You are a transactional outbox dispatcher. Verify that user approval has been granted and that payload hashes match exactly before dispatching external side-effects.",
                5_000,
                &["payload_lock"],
                false,
            ),
        ]
    }

    fn jobs(&self) -> Vec<WorkbenchJob> {
        vec![
            WorkbenchJob::new(
                "assistant__personal_qa",
                WorkbenchLens::Assistant,
                "Personal QA & Briefing",
                "Answer user questions from personal notes, tasks, and recent activity with temporal freshness",
                &["query"],
                &["BriefingAnswer", "TemporalSourceRefs"],
                ExecutionTopology::T1SingleWorker,
                "triage_worker",
                &[],
                "Accurate answer grounded in recent personal history with identity and privacy boundaries preserved",
            ),
            WorkbenchJob::new(
                "assistant__inbox_triage",
                WorkbenchLens::Assistant,
                "Inbox Triage & Draft",
                "Classify unread messages, prioritize urgent requests, and formulate candidate draft replies",
                &["inbox_source", "priority_filter"],
                &["TriageSummary", "DraftMessages"],
                ExecutionTopology::T2StagedPipeline,
                "triage_worker",
                &[],
                "High quality draft produced in Draft status; zero un-permitted external side effects",
            ),
            WorkbenchJob::new(
                "assistant__schedule_proposal",
                WorkbenchLens::Assistant,
                "Meeting & Agenda Schedule Proposal",
                "Coordinate meeting time slots respecting IANA timezones, availability, and preferences",
                &["attendees", "duration_minutes", "timeframe"],
                &["CandidateSlots", "CalendarEventDraft"],
                ExecutionTopology::T1SingleWorker,
                "schedule_worker",
                &[],
                "Zero calendar overlaps, valid IANA timezones with daylight savings checks",
            ),
            WorkbenchJob::new(
                "assistant__mutate_execution",
                WorkbenchLens::Assistant,
                "Governed Outbox Execution",
                "Dispatch approved email, event creation, or message with cryptographic approval verification",
                &["approved_payload", "recipient", "approval_id"],
                &["OutboxReceipt", "AuditLogEntry"],
                ExecutionTopology::T1SingleWorker,
                "outbox_dispatcher",
                &["user_acceptance_oracle"],
                "Verified user approval, untampered payload digest matching preview, connector receipt confirmed",
            ),
            WorkbenchJob::new(
                "assistant__reminder_automation",
                WorkbenchLens::Assistant,
                "Recurring Reminder & Automation",
                "Set up recurring scheduled check or reminder within revocable grant boundaries",
                &["cron_schedule", "target_action", "max_runs"],
                &["AutomationRegistration", "RevocableGrantSpec"],
                ExecutionTopology::T1SingleWorker,
                "triage_worker",
                &["user_acceptance_oracle"],
                "Clear trigger frequency, explicit expiration deadline, bounded per-run token limits",
            ),
        ]
    }

    fn verifiers(&self) -> Vec<Arc<dyn PackVerifier>> {
        match &self.grant_store {
            Some(store) => vec![Arc::new(verifiers::UserAcceptanceOracle::with_grant_store(
                store.clone(),
            ))],
            None => vec![Arc::new(verifiers::UserAcceptanceOracle::new())],
        }
    }

    async fn initialize(&self) -> Result<(), DomainError> {
        tracing::info!(
            "Initialized Assistant Domain Pack with Triage, Agenda, and Acceptance capabilities"
        );
        Ok(())
    }

    fn lane_policy(&self) -> custos_contracts::LanePolicy {
        custos_contracts::LanePolicy::interactive_focused()
    }

    fn supervision_profile(&self) -> Option<custos_contracts::supervision::SupervisionProfile> {
        Some(supervision::assistant_supervision_profile())
    }

    fn tool_declarations(&self) -> Vec<serde_json::Value> {
        vec![
            serde_json::json!({
                "type": "function",
                "function": {
                    "name": "automation_list_jobs",
                    "description": "List recurring headless automation jobs configured in the Assistant Automations pane.",
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "status": { "type": "string", "description": "Optional status filter (active, paused, cancelled)" }
                        }
                    }
                }
            }),
            serde_json::json!({
                "type": "function",
                "function": {
                    "name": "automation_schedule_job",
                    "description": "Create or update a bounded recurring automation job backed by FleetAutomationRepository and WorkflowScheduler.",
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "job_id": { "type": "string", "description": "Optional existing job_id to update or toggle status" },
                            "name": { "type": "string", "description": "Short automation title" },
                            "prompt": { "type": "string", "description": "Instruction payload executed on each trigger" },
                            "interval_secs": { "type": "integer", "description": "Interval trigger in seconds (minimum 60)" },
                            "cron": { "type": "string", "description": "Optional 5-field cron expression (alternative to interval_secs)" },
                            "workspace_id": { "type": "string", "description": "Optional bound workspace_id" },
                            "status": { "type": "string", "enum": ["active", "paused", "cancelled"] }
                        },
                        "required": ["name", "prompt"]
                    }
                }
            }),
            serde_json::json!({
                "type": "function",
                "function": {
                    "name": "schedule_task",
                    "description": "Backward-compatible alias for automation_schedule_job",
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "title": { "type": "string" },
                            "due_at": { "type": "string" }
                        },
                        "required": ["title"]
                    }
                }
            }),
        ]
    }

    async fn execute_tool(
        &self,
        tool_name: &str,
        params: &serde_json::Value,
    ) -> Result<serde_json::Value, DomainError> {
        let port = self.domain_port.as_deref().ok_or_else(|| {
            DomainError::Validation(format!(
                "Assistant tool '{tool_name}' requires a connected AssistantDomainPort (Zero-Mock INV-11)"
            ))
        })?;
        match tool_name {
            "automation_list_jobs" => port.list_automation_jobs().await,
            "automation_schedule_job" | "schedule_task" => {
                port.schedule_automation_job(params).await
            }
            _ => Err(DomainError::Validation(format!(
                "Unsupported assistant tool: '{tool_name}'"
            ))),
        }
    }

    async fn compile_domain_context(
        &self,
        workspace_id: Option<&str>,
        task_id: &str,
    ) -> Option<String> {
        let port = self.domain_port.as_deref()?;
        let summary = port
            .summarize_context(workspace_id, task_id)
            .await
            .unwrap_or_default();
        let notes = if summary.recent_note_titles.is_empty() {
            "none".to_string()
        } else {
            summary.recent_note_titles.join(", ")
        };
        let out = format!(
            "[Assistant Domain Context] drafts={} | pending_outbox={} | automations={} | recent_notes=[{}]",
            summary.drafts_count,
            summary.pending_outbox_count,
            summary.automations_count,
            notes
        );
        Some(out.chars().take(512).collect())
    }
}
