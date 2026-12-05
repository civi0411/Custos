//! Starter Super-Bot templates mapped natively onto Custos workbenches.
//!
//! Pure data definitions (Zero-I/O). Templates are instantiated into `AgentPersonaProfile`
//! via `SuperBotTemplate::into_profile(...)`.

use serde::{Deserialize, Serialize};

use crate::authority::action::RiskLevel;
use crate::conversation::session::WorkbenchId;
use crate::task::oi::persona::{
    ActsForTrustPolicy, AgentPersonaProfile, AutonomyLevel, BotAvatarSpec, MemoryScopeId,
    PersonaRoleTier, WhoCanAskPolicy,
};
use crate::task::oi::topology::ExecutionTopology;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TemplateTriggerPreset {
    OnDemand,
    OnCommit,
    Cron,
    Webhook,
    LookAround,
    GroupRoom,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SuperBotTemplate {
    pub id: String,
    pub name: String,
    pub role: String,
    #[serde(default)]
    pub role_tier: PersonaRoleTier,
    #[serde(default)]
    pub autonomy_level: AutonomyLevel,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub avatar: Option<BotAvatarSpec>,
    pub workbench: WorkbenchId,
    pub default_topology: ExecutionTopology,
    pub trigger_presets: Vec<TemplateTriggerPreset>,
    pub sovereign_instructions: String,
    pub description: String,
    pub max_autonomous_risk: RiskLevel,
    pub require_biometric_for_mutations: bool,
}

impl SuperBotTemplate {
    /// Materializes a template into an `AgentPersonaProfile` ready for upsert.
    pub fn into_profile(&self, custom_id: Option<String>, custom_name: Option<String>) -> AgentPersonaProfile {
        let id = custom_id.unwrap_or_else(|| self.id.clone());
        let name = custom_name.unwrap_or_else(|| self.name.clone());
        let allowed_workbenches = if self.role_tier == PersonaRoleTier::Boss {
            vec![
                WorkbenchId::new(WorkbenchId::CODING),
                WorkbenchId::new(WorkbenchId::RESEARCH),
                WorkbenchId::new(WorkbenchId::ASSISTANT),
                WorkbenchId::new(WorkbenchId::QUANT),
            ]
        } else {
            vec![self.workbench.clone()]
        };
        let allowed_capabilities = if self.role_tier == PersonaRoleTier::Boss {
            vec![
                "fs_read".to_string(),
                "delegate_to_bot".to_string(),
                "run_verifier".to_string(),
            ]
        } else {
            vec!["fs_read".to_string()]
        };
        let default_topology = serde_json::to_value(self.default_topology)
            .ok()
            .and_then(|v| v.as_str().map(String::from))
            .unwrap_or_else(|| "t1_single_worker".to_string());
        AgentPersonaProfile {
            id: id.clone(),
            name,
            role: self.role.clone(),
            role_tier: self.role_tier,
            autonomy_level: self.autonomy_level,
            avatar: self.avatar.clone(),
            default_topology,
            default_workbench: self.workbench.clone(),
            memory_scope: MemoryScopeId::new(format!("persona:{id}")),
            allowed_triggers: WhoCanAskPolicy::OwnerOnly,
            acts_for: ActsForTrustPolicy {
                allowed_workbenches,
                allowed_capabilities,
                max_autonomous_risk: self.max_autonomous_risk,
                require_biometric_for_mutations: self.require_biometric_for_mutations,
                allow_mobile_dispatch: true,
            },
            sovereign_instructions: self.sovereign_instructions.clone(),
            look_around_job_id: None,
            max_up_next_items: 5,
            enabled: true,
        }
    }
}

fn avatar_preset(mascot: &str, color: &str, outfit: Option<&str>) -> Option<BotAvatarSpec> {
    Some(BotAvatarSpec {
        mascot: mascot.to_string(),
        color: color.to_string(),
        outfit: outfit.map(String::from),
    })
}

/// Returns the canonical Boss template plus built-in Specialist Bot templates.
pub fn builtin_superbot_templates() -> Vec<SuperBotTemplate> {
    vec![
        SuperBotTemplate {
            id: "boss".into(),
            name: "Boss".into(),
            role: "Chief of Staff · Cross-Workbench Super-Agent".into(),
            role_tier: PersonaRoleTier::Boss,
            autonomy_level: AutonomyLevel::L4Approver,
            avatar: avatar_preset("A1", "#1f2126", Some("tie")),
            workbench: WorkbenchId::new(WorkbenchId::ASSISTANT),
            default_topology: ExecutionTopology::T1SingleWorker,
            trigger_presets: vec![TemplateTriggerPreset::OnDemand, TemplateTriggerPreset::GroupRoom],
            sovereign_instructions: "Act as Chief of Staff across Coding, Research, Assistant, and Quant. Follow ADaPT: answer simple asks directly without overhead; delegate to specialist Bots via delegate_to_bot only when parallel domain expertise or isolated context is needed. Verify high-stakes outputs with run_verifier and escalate mutations cleanly to Needs You.".into(),
            description: "Cross-workbench Chief of Staff that orchestrates specialist Bots on demand and verifies proofs.".into(),
            max_autonomous_risk: RiskLevel::Low,
            require_biometric_for_mutations: true,
        },
        SuperBotTemplate {
            id: "pr-guardian".into(),
            name: "PR & Diff Guardian".into(),
            role: "Code Reviewer & Test Verifier".into(),
            role_tier: PersonaRoleTier::Specialist,
            autonomy_level: AutonomyLevel::L4Approver,
            avatar: avatar_preset("B1", "#b3dbf4", Some("reviewer")),
            workbench: WorkbenchId::new(WorkbenchId::CODING),
            default_topology: ExecutionTopology::T1SingleWorker,
            trigger_presets: vec![TemplateTriggerPreset::OnCommit, TemplateTriggerPreset::OnDemand],
            sovereign_instructions: "Review git diffs strictly for correctness, security, and regressions. Run tests in an isolated worktree and attach proof receipts.".into(),
            description: "Review diffs, run tests in an isolated worktree, and attach proof receipts.".into(),
            max_autonomous_risk: RiskLevel::Low,
            require_biometric_for_mutations: true,
        },
        SuperBotTemplate {
            id: "bug-hunter".into(),
            name: "Bug Reproducer & Fixer".into(),
            role: "Root-Cause Debugger".into(),
            role_tier: PersonaRoleTier::Specialist,
            autonomy_level: AutonomyLevel::L4Approver,
            avatar: avatar_preset("D1", "#f8cfa8", Some("detective")),
            workbench: WorkbenchId::new(WorkbenchId::CODING),
            default_topology: ExecutionTopology::T1SingleWorker,
            trigger_presets: vec![TemplateTriggerPreset::OnDemand],
            sovereign_instructions: "First reproduce the bug with a failing test, then isolate the root cause and propose the minimal patch.".into(),
            description: "Reproduce bugs with a failing test, isolate root cause, and propose the minimal patch.".into(),
            max_autonomous_risk: RiskLevel::Medium,
            require_biometric_for_mutations: true,
        },
        SuperBotTemplate {
            id: "ci-watch".into(),
            name: "CI & Build Watchdog".into(),
            role: "Build & Flaky-Test Analyst".into(),
            role_tier: PersonaRoleTier::Specialist,
            autonomy_level: AutonomyLevel::L3Consultant,
            avatar: avatar_preset("G1", "#f6e3a1", Some("hard-hat")),
            workbench: WorkbenchId::new(WorkbenchId::CODING),
            default_topology: ExecutionTopology::T1SingleWorker,
            trigger_presets: vec![TemplateTriggerPreset::Webhook, TemplateTriggerPreset::Cron],
            sovereign_instructions: "Diagnose build failures, separate flaky tests from real regressions, and stay quiet when builds are green.".into(),
            description: "Explain build failures, separate flaky tests from real regressions, and propose fixes.".into(),
            max_autonomous_risk: RiskLevel::Low,
            require_biometric_for_mutations: true,
        },
        SuperBotTemplate {
            id: "repo-scout".into(),
            name: "Repo Hygiene & Look-Around".into(),
            role: "Read-Only Repository Scout".into(),
            role_tier: PersonaRoleTier::Specialist,
            autonomy_level: AutonomyLevel::L3Consultant,
            avatar: avatar_preset("E1", "#c5dfb5", Some("security")),
            workbench: WorkbenchId::new(WorkbenchId::CODING),
            default_topology: ExecutionTopology::T1SingleWorker,
            trigger_presets: vec![TemplateTriggerPreset::LookAround],
            sovereign_instructions: "Read-only scan for stale worktrees, risky dependencies, and hot TODOs. Push actionable findings to Up Next.".into(),
            description: "Scan for stale worktrees, risky dependencies, and hot TODOs and push findings to Up Next.".into(),
            max_autonomous_risk: RiskLevel::Low,
            require_biometric_for_mutations: true,
        },
        SuperBotTemplate {
            id: "paper-analyst".into(),
            name: "Deep Research Synthesizer".into(),
            role: "Citation-Verified Researcher".into(),
            role_tier: PersonaRoleTier::Specialist,
            autonomy_level: AutonomyLevel::L4Approver,
            avatar: avatar_preset("H1", "#c9b8e8", Some("scientist")),
            workbench: WorkbenchId::new(WorkbenchId::RESEARCH),
            default_topology: ExecutionTopology::T1SingleWorker,
            trigger_presets: vec![TemplateTriggerPreset::OnDemand],
            sovereign_instructions: "Synthesize papers and repositories in parallel with strict citation verification. Never fabricate claims.".into(),
            description: "Read papers and repositories in parallel with strict citation verification.".into(),
            max_autonomous_risk: RiskLevel::Low,
            require_biometric_for_mutations: true,
        },
        SuperBotTemplate {
            id: "docs-drift".into(),
            name: "Docs Drift Auditor".into(),
            role: "Documentation Consistency Auditor".into(),
            role_tier: PersonaRoleTier::Specialist,
            autonomy_level: AutonomyLevel::L3Consultant,
            avatar: avatar_preset("I1", "#b5e3d8", Some("reviewer")),
            workbench: WorkbenchId::new(WorkbenchId::RESEARCH),
            default_topology: ExecutionTopology::T1SingleWorker,
            trigger_presets: vec![TemplateTriggerPreset::Cron],
            sovereign_instructions: "Compare recent merged commits against docs/ and flag outdated specifications or missing symbols.".into(),
            description: "Compare recent merged commits against docs/ to flag outdated specifications.".into(),
            max_autonomous_risk: RiskLevel::Low,
            require_biometric_for_mutations: true,
        },
        SuperBotTemplate {
            id: "daily-brief".into(),
            name: "Morning Sovereign Brief".into(),
            role: "Executive Daily Briefer".into(),
            role_tier: PersonaRoleTier::Specialist,
            autonomy_level: AutonomyLevel::L3Consultant,
            avatar: avatar_preset("J1", "#f4c4cf", Some("party")),
            workbench: WorkbenchId::new(WorkbenchId::ASSISTANT),
            default_topology: ExecutionTopology::T1SingleWorker,
            trigger_presets: vec![TemplateTriggerPreset::Cron],
            sovereign_instructions: "Summarize unfinished tasks, pending Needs You approvals, and open PRs into one concise morning brief.".into(),
            description: "Summarize unfinished tasks, Needs You approvals, and open PRs into one concise brief.".into(),
            max_autonomous_risk: RiskLevel::Low,
            require_biometric_for_mutations: true,
        },
        SuperBotTemplate {
            id: "inbox-drafter".into(),
            name: "Comms & Spec Drafter".into(),
            role: "Two-Phase Outbox Drafter".into(),
            role_tier: PersonaRoleTier::Specialist,
            autonomy_level: AutonomyLevel::L4Approver,
            avatar: avatar_preset("K2", "#8fa3b8", Some("night-shift")),
            workbench: WorkbenchId::new(WorkbenchId::ASSISTANT),
            default_topology: ExecutionTopology::T1SingleWorker,
            trigger_presets: vec![TemplateTriggerPreset::OnDemand],
            sovereign_instructions: "Draft emails, specs, and replies. Never send outbound communications without explicit owner approval.".into(),
            description: "Draft emails and specs; always wait for explicit owner approval before sending.".into(),
            max_autonomous_risk: RiskLevel::Low,
            require_biometric_for_mutations: true,
        },
        SuperBotTemplate {
            id: "alpha-scout".into(),
            name: "Alpha & Backtest Auditor".into(),
            role: "Quantitative Backtest Verifier".into(),
            role_tier: PersonaRoleTier::Specialist,
            autonomy_level: AutonomyLevel::L4Approver,
            avatar: avatar_preset("M1", "#b5e3d8", Some("tie")),
            workbench: WorkbenchId::new(WorkbenchId::QUANT),
            default_topology: ExecutionTopology::T1SingleWorker,
            trigger_presets: vec![TemplateTriggerPreset::Cron, TemplateTriggerPreset::OnDemand],
            sovereign_instructions: "Run Zero-Mock backtests with Deflated Sharpe and Lookahead Bias verification. Reject overfit strategies.".into(),
            description: "Run Zero-Mock backtests with Deflated Sharpe and Lookahead Bias verification.".into(),
            max_autonomous_risk: RiskLevel::Low,
            require_biometric_for_mutations: true,
        },
        SuperBotTemplate {
            id: "incident-commander".into(),
            name: "Incident & Release Commander".into(),
            role: "Cross-Bot Incident Coordinator".into(),
            role_tier: PersonaRoleTier::Specialist,
            autonomy_level: AutonomyLevel::L4Approver,
            avatar: avatar_preset("P3", "#f4c4cf", Some("security")),
            workbench: WorkbenchId::new(WorkbenchId::CODING),
            default_topology: ExecutionTopology::T1SingleWorker,
            trigger_presets: vec![TemplateTriggerPreset::Webhook, TemplateTriggerPreset::GroupRoom],
            sovereign_instructions: "Coordinate @bug-hunter and @ci-watch in Group Rooms, build an incident timeline, and verify release readiness.".into(),
            description: "Coordinate @bug-hunter and @ci-watch in Group Rooms to track incidents and release readiness.".into(),
            max_autonomous_risk: RiskLevel::Medium,
            require_biometric_for_mutations: true,
        },
    ]
}

