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
    #[serde(default)]
    pub watches: String,
    #[serde(default)]
    pub does: String,
    #[serde(default)]
    pub example: String,
    #[serde(default)]
    pub allowed_capabilities: Vec<String>,
    pub max_autonomous_risk: RiskLevel,
    pub require_biometric_for_mutations: bool,
}

impl SuperBotTemplate {
    /// Materializes a template into an `AgentPersonaProfile` ready for upsert.
    pub fn into_profile(
        &self,
        custom_id: Option<String>,
        custom_name: Option<String>,
    ) -> AgentPersonaProfile {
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
        let allowed_capabilities = if !self.allowed_capabilities.is_empty() {
            self.allowed_capabilities.clone()
        } else if self.role_tier == PersonaRoleTier::Boss {
            vec![
                "fs_read".into(),
                "delegate_to_bot".into(),
                "run_verifier".into(),
            ]
        } else {
            vec!["fs_read".into()]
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
            preferred_model: None,
            preferred_account_id: None,
            preferred_effort: None,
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
            trigger_presets: vec![TemplateTriggerPreset::OnDemand],
            sovereign_instructions: "Act as Chief of Staff across all installed Workbenches. Answer quick questions directly; inspect projects via list_workspaces; delegate cross-domain or specialist tasks in parallel via delegate_to_bot; spawn isolated workers via spawn_worker when repo work is needed; track deliverables with manage_work_item and verify high-stakes claims with run_verifier.".into(),
            description: "Cross-workbench Chief of Staff that orchestrates specialist Bots, spawns isolated workers, and verifies proofs.".into(),
            watches: "All installed Workbenches, Projects, Studies, Strategies, and Team Bots".into(),
            does: "Breaks down complex goals, delegates across specialist Bots, and links results together.".into(),
            example: "Delegated paper synthesis to @paper-analyst and patch verification to @pr-guardian — ready for review.".into(),
            allowed_capabilities: vec!["fs_read".into(), "delegate_to_bot".into(), "run_verifier".into()],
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
            sovereign_instructions: "Review git diffs strictly for correctness, security, and regressions. Discover target repos via list_workspaces and dispatch isolated review/test workers via spawn_worker with proof receipts.".into(),
            description: "Review diffs, run tests in an isolated worktree, and attach proof receipts.".into(),
            watches: "Code diffs and pull requests across your Coding projects".into(),
            does: "Flags risky logic, missing tests, and security flaws with exact file/line references.".into(),
            example: "PR #208: retry counter never resets after timeout; missing test for suspended SSE state.".into(),
            allowed_capabilities: vec!["fs_read".into(), "shell".into(), "run_verifier".into()],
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
            sovereign_instructions: "Identify the target project via list_workspaces, spawn an isolated worker with isolate_worktree=true to reproduce the bug with a failing test, find the root cause, and propose the minimal patch.".into(),
            description: "Reproduce bugs in isolated child worktrees, isolate root cause, and propose minimal patches.".into(),
            watches: "Bug reports and regressions across any Coding repository".into(),
            does: "Spawns an isolated worktree worker per bug so multiple fixes run concurrently without conflicts.".into(),
            example: "Reproduced SSE hang on bot/bug-hunter/fix-sse: root cause in sse.rs:142. Patch ready for approval.".into(),
            allowed_capabilities: vec!["fs_read".into(), "fs_write".into(), "shell".into(), "run_verifier".into()],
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
            watches: "Test suites and build pipelines across Coding repos".into(),
            does: "Separates flaky checks from real regressions and pinpoints the breaking commit.".into(),
            example: "Typecheck failed in BotRoomHeader.tsx:15 after prop rename; 1-line fix identified.".into(),
            allowed_capabilities: vec!["fs_read".into(), "shell".into(), "run_verifier".into()],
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
            watches: "Your Coding workspaces and worktrees".into(),
            does: "Surfaces stale branches, unreviewed diffs, and hygiene issues into Up Next.".into(),
            example: "3 worktrees have merged PRs and can be cleaned up; 1 workspace has uncommitted edits.".into(),
            allowed_capabilities: vec!["fs_read".into()],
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
            sovereign_instructions: "Synthesize papers and studies across Research workspaces with strict citation verification. Never fabricate claims.".into(),
            description: "Read papers and studies in parallel with strict citation verification.".into(),
            watches: "Research studies, PDFs, notebooks, and literature queries".into(),
            does: "Extracts verified claims, compares methods, and produces citation-backed briefs.".into(),
            example: "Synthesized 4 MoE routing papers: verified 12 claims with zero unsupported citations.".into(),
            allowed_capabilities: vec!["fs_read".into(), "net_http".into()],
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
            watches: "Documentation directories and merged code changes".into(),
            does: "Flags docs pages that no longer match current behavior with exact file and line.".into(),
            example: "docs/architecture/boss-and-bots-architecture.md still references legacy Rooms section.".into(),
            allowed_capabilities: vec!["fs_read".into()],
            max_autonomous_risk: RiskLevel::Low,
            require_biometric_for_mutations: true,
        },
        SuperBotTemplate {
            id: "daily-brief".into(),
            name: "Morning Daily Brief".into(),
            role: "Executive Daily Briefer".into(),
            role_tier: PersonaRoleTier::Specialist,
            autonomy_level: AutonomyLevel::L3Consultant,
            avatar: avatar_preset("J1", "#f4c4cf", Some("party")),
            workbench: WorkbenchId::new(WorkbenchId::ASSISTANT),
            default_topology: ExecutionTopology::T1SingleWorker,
            trigger_presets: vec![TemplateTriggerPreset::Cron],
            sovereign_instructions: "Summarize unfinished tasks, pending Needs You approvals, and active workspaces into one concise morning brief.".into(),
            description: "Summarize unfinished tasks, Needs You approvals, and active work into one concise brief.".into(),
            watches: "Unfinished tasks, pending approvals, and recent workspace activity".into(),
            does: "Writes a crisp daily summary of what changed, what is blocked, and what needs you.".into(),
            example: "2 tasks running, 1 approval waiting on @bug-hunter, 3 workspaces clean.".into(),
            allowed_capabilities: vec!["fs_read".into()],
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
            sovereign_instructions: "Draft specs, release notes, and replies. Never send outbound communications without explicit owner approval.".into(),
            description: "Draft specs and outbound messages; always wait for explicit owner approval before sending.".into(),
            watches: "Threads, specs, and notes you hand it".into(),
            does: "Turns rough notes into crisp 1-page specs and governed drafts.".into(),
            example: "Drafted 1-page spec for Boss/Bots 3-tier threads with 2 open questions.".into(),
            allowed_capabilities: vec!["fs_read".into()],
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
            watches: "Quant strategies, factor formulas, and backtest runs".into(),
            does: "Audits factors for lookahead leakage, runs PBO/DSR verifiers, and reports Sharpe proof receipts.".into(),
            example: "Strategy momentum_v3 passed Lookahead check; DSR = 1.84 (p < 0.02).".into(),
            allowed_capabilities: vec!["fs_read".into(), "run_verifier".into()],
            max_autonomous_risk: RiskLevel::Low,
            require_biometric_for_mutations: true,
        },
        SuperBotTemplate {
            id: "incident-commander".into(),
            name: "Incident & Release Commander".into(),
            role: "Release Readiness Specialist".into(),
            role_tier: PersonaRoleTier::Specialist,
            autonomy_level: AutonomyLevel::L4Approver,
            avatar: avatar_preset("P3", "#f4c4cf", Some("security")),
            workbench: WorkbenchId::new(WorkbenchId::CODING),
            default_topology: ExecutionTopology::T1SingleWorker,
            trigger_presets: vec![TemplateTriggerPreset::Webhook, TemplateTriggerPreset::OnDemand],
            sovereign_instructions: "Audit release blockers, failing tests, and dirty worktrees across Coding repos and build a clear go/no-go checklist.".into(),
            description: "Track release blockers, failing tests, and dirty worktrees into a clear go/no-go checklist.".into(),
            watches: "Release branches, test suites, and open blockers".into(),
            does: "Compiles release readiness reports and spawns verification workers on candidate branches.".into(),
            example: "Release v0.5 blocked by 1 failing test in custos-daemon; 2 PRs ready.".into(),
            allowed_capabilities: vec!["fs_read".into(), "shell".into(), "run_verifier".into()],
            max_autonomous_risk: RiskLevel::Medium,
            require_biometric_for_mutations: true,
        },
    ]
}
