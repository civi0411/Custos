//! Starter Super-Bot templates mapped natively onto Custos workbenches.
//!
//! Pure data definitions (Zero-I/O). Templates are instantiated into `AgentPersonaProfile`
//! via `SuperBotTemplate::into_profile(...)`.

use serde::{Deserialize, Serialize};

use crate::authority::action::RiskLevel;
use crate::conversation::session::WorkbenchId;
use crate::task::oi::persona::{
    ActsForTrustPolicy, AgentPersonaProfile, MemoryScopeId, WhoCanAskPolicy,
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
        AgentPersonaProfile {
            id: id.clone(),
            name,
            role: self.role.clone(),
            default_workbench: self.workbench.clone(),
            memory_scope: MemoryScopeId::new(format!("persona:{id}")),
            allowed_triggers: WhoCanAskPolicy::OwnerOnly,
            acts_for: ActsForTrustPolicy {
                allowed_workbenches: vec![self.workbench.clone()],
                allowed_capabilities: vec!["fs_read".to_string()],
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

/// Returns the 10 built-in Custos-native Super-Bot starter templates.
pub fn builtin_superbot_templates() -> Vec<SuperBotTemplate> {
    vec![
        SuperBotTemplate {
            id: "pr-guardian".into(),
            name: "PR & Diff Guardian".into(),
            role: "Code Reviewer & Test Verifier".into(),
            workbench: WorkbenchId::new(WorkbenchId::CODING),
            default_topology: ExecutionTopology::T2StagedPipeline,
            trigger_presets: vec![TemplateTriggerPreset::OnCommit, TemplateTriggerPreset::OnDemand],
            sovereign_instructions: "Review git diffs strictly for correctness, security, and regressions. Run tests in an isolated worktree and attach proof receipts.".into(),
            description: "Review diff, chạy test trong worktree, báo cáo bằng Proof Receipt.".into(),
            max_autonomous_risk: RiskLevel::Low,
            require_biometric_for_mutations: true,
        },
        SuperBotTemplate {
            id: "bug-hunter".into(),
            name: "Bug Reproducer & Fixer".into(),
            role: "Root-Cause Debugger".into(),
            workbench: WorkbenchId::new(WorkbenchId::CODING),
            default_topology: ExecutionTopology::T5LeadWorker,
            trigger_presets: vec![TemplateTriggerPreset::OnDemand],
            sovereign_instructions: "First reproduce the bug with a failing test, then isolate the root cause and propose the minimal patch.".into(),
            description: "Nhánh 1 tái hiện lỗi bằng test, nhánh 2 tìm root cause & đề xuất patch.".into(),
            max_autonomous_risk: RiskLevel::Medium,
            require_biometric_for_mutations: true,
        },
        SuperBotTemplate {
            id: "ci-watch".into(),
            name: "CI & Build Watchdog".into(),
            role: "Build & Flaky-Test Analyst".into(),
            workbench: WorkbenchId::new(WorkbenchId::CODING),
            default_topology: ExecutionTopology::T1SingleWorker,
            trigger_presets: vec![TemplateTriggerPreset::Webhook, TemplateTriggerPreset::Cron],
            sovereign_instructions: "Diagnose build failures, separate flaky tests from real regressions, and stay quiet when builds are green.".into(),
            description: "Giải thích nguyên nhân fail build, lọc flaky test, đề xuất sửa.".into(),
            max_autonomous_risk: RiskLevel::Low,
            require_biometric_for_mutations: true,
        },
        SuperBotTemplate {
            id: "repo-scout".into(),
            name: "Repo Hygiene & Look-Around".into(),
            role: "Read-Only Repository Scout".into(),
            workbench: WorkbenchId::new(WorkbenchId::CODING),
            default_topology: ExecutionTopology::T1SingleWorker,
            trigger_presets: vec![TemplateTriggerPreset::LookAround],
            sovereign_instructions: "Read-only scan for stale worktrees, risky dependencies, and hot TODOs. Push actionable findings to Up Next.".into(),
            description: "Tìm worktree bỏ hoang, TODO nóng, dependency rủi ro → đẩy Up Next.".into(),
            max_autonomous_risk: RiskLevel::Low,
            require_biometric_for_mutations: true,
        },
        SuperBotTemplate {
            id: "paper-analyst".into(),
            name: "Deep Research Synthesizer".into(),
            role: "Citation-Verified Researcher".into(),
            workbench: WorkbenchId::new(WorkbenchId::RESEARCH),
            default_topology: ExecutionTopology::T5LeadWorker,
            trigger_presets: vec![TemplateTriggerPreset::OnDemand],
            sovereign_instructions: "Synthesize papers and repositories in parallel with strict citation verification. Never fabricate claims.".into(),
            description: "Đọc tài liệu/repo song song, kiểm chứng trích dẫn nghiêm ngặt.".into(),
            max_autonomous_risk: RiskLevel::Low,
            require_biometric_for_mutations: true,
        },
        SuperBotTemplate {
            id: "docs-drift".into(),
            name: "Docs Drift Auditor".into(),
            role: "Documentation Consistency Auditor".into(),
            workbench: WorkbenchId::new(WorkbenchId::RESEARCH),
            default_topology: ExecutionTopology::T1SingleWorker,
            trigger_presets: vec![TemplateTriggerPreset::Cron],
            sovereign_instructions: "Compare recent merged commits against docs/ and flag outdated specifications or missing symbols.".into(),
            description: "Đối chiếu docs/ với code mới merge để phát hiện tài liệu lỗi thời.".into(),
            max_autonomous_risk: RiskLevel::Low,
            require_biometric_for_mutations: true,
        },
        SuperBotTemplate {
            id: "daily-brief".into(),
            name: "Morning Sovereign Brief".into(),
            role: "Executive Daily Briefer".into(),
            workbench: WorkbenchId::new(WorkbenchId::ASSISTANT),
            default_topology: ExecutionTopology::T1SingleWorker,
            trigger_presets: vec![TemplateTriggerPreset::Cron],
            sovereign_instructions: "Summarize unfinished tasks, pending Needs You approvals, and open PRs into one concise morning brief.".into(),
            description: "Tổng hợp việc dở, thẻ Needs You, PR chờ duyệt thành 1 bản tin gọn.".into(),
            max_autonomous_risk: RiskLevel::Low,
            require_biometric_for_mutations: true,
        },
        SuperBotTemplate {
            id: "inbox-drafter".into(),
            name: "Comms & Spec Drafter".into(),
            role: "Two-Phase Outbox Drafter".into(),
            workbench: WorkbenchId::new(WorkbenchId::ASSISTANT),
            default_topology: ExecutionTopology::T1SingleWorker,
            trigger_presets: vec![TemplateTriggerPreset::OnDemand],
            sovereign_instructions: "Draft emails, specs, and replies. Never send outbound communications without explicit owner approval.".into(),
            description: "Soạn thảo bản nháp email/spec; tuyệt đối chờ duyệt mới gửi.".into(),
            max_autonomous_risk: RiskLevel::Low,
            require_biometric_for_mutations: true,
        },
        SuperBotTemplate {
            id: "alpha-scout".into(),
            name: "Alpha & Backtest Auditor".into(),
            role: "Quantitative Backtest Verifier".into(),
            workbench: WorkbenchId::new(WorkbenchId::QUANT),
            default_topology: ExecutionTopology::T2StagedPipeline,
            trigger_presets: vec![TemplateTriggerPreset::Cron, TemplateTriggerPreset::OnDemand],
            sovereign_instructions: "Run Zero-Mock backtests with Deflated Sharpe and Lookahead Bias verification. Reject overfit strategies.".into(),
            description: "Chạy backtest Zero-Mock kèm kiểm định Deflated Sharpe & Lookahead Bias.".into(),
            max_autonomous_risk: RiskLevel::Low,
            require_biometric_for_mutations: true,
        },
        SuperBotTemplate {
            id: "incident-commander".into(),
            name: "Incident & Release Commander".into(),
            role: "Cross-Bot Incident Coordinator".into(),
            workbench: WorkbenchId::new(WorkbenchId::CODING),
            default_topology: ExecutionTopology::T5LeadWorker,
            trigger_presets: vec![TemplateTriggerPreset::Webhook, TemplateTriggerPreset::GroupRoom],
            sovereign_instructions: "Coordinate @bug-hunter and @ci-watch in Group Rooms, build an incident timeline, and verify release readiness.".into(),
            description: "Điều phối @BugHunter + @CiWatch gom timeline sự cố & kiểm tra release readiness.".into(),
            max_autonomous_risk: RiskLevel::Medium,
            require_biometric_for_mutations: true,
        },
    ]
}

