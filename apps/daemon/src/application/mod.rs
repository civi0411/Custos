pub(crate) mod archive_sealer;
#[cfg(feature = "custos-workbench-assistant")]
mod assistant;
mod authority;
pub(crate) mod blame_ingestor;
pub mod blocks;
pub mod capabilities;
mod compute;
pub(crate) mod continuity;
mod dataset_curator;
mod environment;
mod evaluator_registry;
pub(crate) mod evidence_resolver;
mod execution;
mod experiment_closure;
pub(crate) mod file_history_diff;
mod gateway_keys;
pub(crate) mod git_projection;
pub(crate) mod git_rebuild;
mod governance;
mod integrations;
pub(crate) mod manifest;
pub mod mcp_registry;
pub mod mobile_bundle;
mod oi;
pub(crate) mod packs;
pub mod pairing;
pub mod pairing_lan;
pub mod pairing_qr;
pub(crate) mod personas;
mod pipeline;
pub(crate) mod project_manifest;
pub(crate) mod providers;
pub(crate) mod pty_blame;
#[cfg(feature = "custos-workbench-quant")]
mod quant;
#[cfg(feature = "custos-workbench-research")]
mod research;
pub(crate) mod review_anchor;
mod review_anchor_resolvers;
pub(crate) mod review_subthread;
pub(crate) mod review_subthread_apply;
pub(crate) mod session_rewind;
mod sessions;
mod shared_capabilities;
pub(crate) mod signal_folder;
pub mod skills;
mod system;
mod system_decide;
mod tasks;
pub(crate) mod turn_committer;
mod workflow;
pub(crate) mod workspace_write_lock;
mod workspaces;

pub(crate) use crate::api::{ApiRequest, ApiResponse, LocalApiDispatcher};
pub(crate) use crate::custos_local_api::*;
pub use blocks::*;
pub(crate) use custos_contracts::*;
pub(crate) use custos_engine::contracts::TerminalPort;
pub(crate) use custos_engine::*;

impl LocalApiDispatcher {
    pub(crate) async fn dispatch_application(&self, req: ApiRequest) -> ApiResponse {
        // Legacy UI routes annotations through v1.research.annotations.*, which is Ring 2.
        if matches!(
            req.method.as_str(),
            "v1.research.annotations.list" | "v1.research.annotations.save"
        ) {
            return self.handle_shared_artifacts(req).await;
        }
        if matches!(
            req.method.as_str(),
            "v1.sessions.file_history.list"
                | "v1.sessions.file_history.diff"
                | "v1.sessions.rewind"
        ) {
            return self.handle_session_file_history(req).await;
        }
        if req.method == "v1.evidence.resolve_batch" {
            return self.handle_evidence_resolve_batch(req).await;
        }
        if req.method.starts_with("v1.review.") {
            return self.handle_review_and_subthread(req).await;
        }
        if req.method == "v1.system.decide" {
            return self.handle_system_decide(req).await;
        }
        if matches!(
            req.method.as_str(),
            "v1.datasets.curate_from_runs" | "v1.datasets.validate_recipe" | "v1.import.external"
        ) {
            return self.handle_dataset_curation(req).await;
        }
        if matches!(
            req.method.as_str(),
            "v1.datasets.evaluators.register" | "v1.datasets.evaluators.list"
        ) {
            return self.handle_evaluator_registry(req).await;
        }
        let parts: Vec<&str> = req.method.split('.').collect();
        let domain_prefix = match parts.as_slice() {
            ["v1" | "custos", domain, ..] => *domain,
            [domain, ..] => *domain,
            [] => "",
        };
        match domain_prefix {
            // Group: Tasks — Task lifecycle & spans
            "tasks" => self.handle_tasks(req).await,

            // Group: Workflow — Workflow execution & runs
            "workflow" => self.handle_workflow(req).await,

            // Group: Omni-Intelligence — Orchestration explanations & planning
            "oi" => self.handle_oi(req).await,

            // Group: Sessions & Bridge — Interactive session management & external harness bridge
            "sessions" | "session" | "bridge" => self.handle_sessions(req).await,

            // Group: Workspaces & Git — Workspace filesystem, worktree leasing, git changes, github integration
            "workspaces" | "workspace" | "github" => self.handle_workspaces(req).await,
            "continuity" => self.handle_continuity(req).await,
            "git" => self.handle_git_projection(req).await,

            // Group: Environment — Sovereign Agent Execution Environment (AEE)
            "environment" => self.handle_environment(req).await,

            // Group: Quantitative Trading — Backtests, tearsheets, risk audits & execution order tickets
            #[cfg(feature = "custos-workbench-quant")]
            "quant" => self.handle_quant(req).await,
            #[cfg(not(feature = "custos-workbench-quant"))]
            "quant" => ApiResponse::error(
                req.id,
                "pack_disabled: Domain 'quant' is not installed or disabled under lite profile",
            ),

            // Group: Ring 2 Shared Capabilities — Cross-workbench notebook kernels, reviews, artifacts & notes
            "notebook" | "reviews" | "artifacts" | "notes" => {
                self.handle_shared_capabilities(req).await
            }

            // Group: Research — Scientific research pipeline, claims, recipes & synthesis
            #[cfg(feature = "custos-workbench-research")]
            "research" | "synthesis" => self.handle_research(req).await,
            #[cfg(not(feature = "custos-workbench-research"))]
            "research" | "synthesis" => ApiResponse::error(
                req.id,
                "pack_disabled: Domain 'research' is not installed or disabled under lite profile",
            ),

            // Group: Compute & Experiments — Remote compute targets, GPU leasing, experiment execution
            "compute" | "experiment" => self.handle_compute(req).await,

            // Group: Assistant & Outbox — Personal assistant drafts, outbox approvals and messaging
            #[cfg(feature = "custos-workbench-assistant")]
            "assistant" => self.handle_assistant(req).await,
            #[cfg(not(feature = "custos-workbench-assistant"))]
            "assistant" => ApiResponse::error(
                req.id,
                "pack_disabled: Domain 'assistant' is not installed or disabled under lite profile",
            ),

            // Group: Providers & Models — LLM provider accounts, credentials, catalog, local inference
            "providers" | "models" | "local_models" | "oauth" | "keys" | "llm" => {
                self.handle_providers(req).await
            }

            // Group: Execution & PTY — PTY terminals and agent harness runners
            "terminal" | "harness" | "harnesses" => self.handle_execution(req).await,

            // Group: Integrations — Browser/emulator automation, fleet SSH orchestration
            "browser" | "emulator" | "fleet" | "automation" => self.handle_integrations(req).await,

            // Group: Domain Packs & Clusters — Domain-specific pack manifests, jobs, packages inventory, clusters
            "packs" | "packages" | "clusters" => self.handle_packs(req).await,

            // Group: Pipeline & Datasets — Universal sovereign data pipeline (Bronze/Silver/Gold) & URR DatasetHandles
            "pipeline" | "datasets" => self.handle_pipeline(req).await,

            // Group: System & Diagnostic — System settings, diagnostic capabilities, ping & health
            "settings" | "system" | "capabilities" | "resources" | "ping" | "health" | "stats" => {
                self.handle_system(req).await
            }

            // Group: Supervision & Watchdog — Aliased to workflow telemetry
            "supervision" => self.handle_workflow(req).await,

            // Group: MCP Federation & Memory Governance
            "mcp" => self.handle_mcp(req).await,
            "memory" => self.handle_memory(req).await,
            // Group: Authority & Grants
            "authority" => self.handle_authority(req).await,
            // Group: Zero-Polling Governance Snapshot
            "governance" => self.handle_governance(req).await,
            // Group: Typed Multi-Agent Artifact Blackboard
            "blackboard" => self.handle_blackboard(req).await,
            // Group: Held Permission Hooks (Claude Code / CLI)
            "hooks" => self.handle_hooks(req).await,
            // Group: Sovereign Personas ("Digital Colleagues")
            "personas" => self.handle_personas(req).await,
            // Group: Mobile QR Pairing & Device Registry
            "pairing" => self.handle_pairing(req).await,
            // Group: Host-Served Mobile Web Bundle
            "mobile" => self.handle_mobile_bundle(req).await,
            // Group: AgentSkills SKILL.md Registry
            "skills" => self.handle_skills(req).await,
            // Group: Local/Hybrid AI Gateway & Hardware-Fit Planner
            "gateway" => self.handle_gateway(req).await,
            _ => ApiResponse::error(req.id.clone(), format!("Unknown method: {}", req.method)),
        }
    }
}
