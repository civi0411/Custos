//! Custos Engineering Domain Pack
//!
//! Authoritative mapping to Custos SADE Master Specification Part 10.
//! Covers autonomous software engineering, codebase intelligence, Git patch operations,
//! and regression testing across the Coding Workbench Lens.

pub mod application;
pub mod fixtures;
pub mod pipeline_invariant;
pub mod ports;
pub mod profile;
pub mod recipe;
pub mod review_units;
pub mod skills;
pub mod supervision;
pub mod symbol_index;
pub mod verifiers;

pub use application::*;
pub use fixtures::*;
pub use pipeline_invariant::{detect_test_tampering, AstSyntaxInvariant};
pub use ports::{CodingContextSummary, CodingInsightPort};
pub use profile::*;
pub use recipe::*;
pub use review_units::build_semantic_review_units;
pub use skills::*;
pub use symbol_index::{BlobSymbolEntry, CodeSymbolIndex, CodingSymbolPod};
pub use verifiers::*;
pub use EngineeringPack as CodingPack;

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
pub struct EngineeringPackDescriptor {
    pub name: String,
    pub version: String,
    pub features: Vec<String>,
}

pub fn get_descriptor() -> EngineeringPackDescriptor {
    EngineeringPackDescriptor {
        name: "custos-pack-engineering".to_string(),
        version: "0.1.0".to_string(),
        features: vec![
            "AST Codebase Indexing".to_string(),
            "Autonomous Git Patching".to_string(),
            "Test Suite Runner & Fixer".to_string(),
            "Lint & Code Quality Enforcement".to_string(),
        ],
    }
}

pub struct EngineeringPack {
    insight_port: Option<Arc<dyn CodingInsightPort>>,
}

impl EngineeringPack {
    pub fn new() -> Self {
        Self { insight_port: None }
    }

    pub fn with_insight_port(insight_port: Arc<dyn CodingInsightPort>) -> Self {
        Self {
            insight_port: Some(insight_port),
        }
    }
}

impl Default for EngineeringPack {
    fn default() -> Self {
        Self::new()
    }
}

#[derive(Default, Clone)]
pub struct CodingModule;

impl CodingModule {
    pub fn new() -> Self {
        Self
    }
}

impl WorkbenchModule for CodingModule {
    fn id(&self) -> &'static str {
        "coding"
    }

    fn aliases(&self) -> &'static [&'static str] {
        &["engineering"]
    }

    fn pack(&self) -> Arc<dyn DomainPack> {
        Arc::new(EngineeringPack::new())
    }

    fn register_skills(&self, registry: &mut dyn custos_engine::contracts::skill::SkillSink) {
        skills::register_engineering_skills(registry);
    }

    fn migrations(&self) -> &'static [&'static str] {
        &[include_str!("../migrations/001_initial_coding.sql")]
    }

    fn artifact_domains(&self) -> &'static [&'static str] {
        &[
            "coding.component",
            "coding.patch",
            "coding.contract",
            "coding.diagram",
        ]
    }

    fn artifact_author_guidance(&self) -> Option<&'static str> {
        Some(
            "In Coding, publish live UI prototypes as 'coding.component' (react/html), multi-hunk patches as 'coding.patch' (diff), API contracts as 'coding.contract' (markdown/code), and architecture diagrams as 'coding.diagram' (mermaid).",
        )
    }

    fn storage_manifest(&self) -> custos_contracts::pipeline::WorkbenchStorageManifest {
        use custos_contracts::pipeline::{
            DataModality, StorageArchetype, WorkbenchStorageManifest,
        };
        WorkbenchStorageManifest {
            workbench_id: "coding".to_string(),
            modality: DataModality::Code,
            archetypes: vec![
                StorageArchetype::RelationalSqlite,
                StorageArchetype::DerivedRebuildableIndex,
                StorageArchetype::ImmutableCasProof,
            ],
            isolated_sqlite_file: Some("wb_coding.sqlite".to_string()),
            indexes_rebuildable: true,
            default_quota_bytes: 512 * 1024 * 1024,
            preserve_data_on_uninstall: true,
        }
    }
}

#[async_trait]
impl DomainPack for EngineeringPack {
    fn manifest(&self) -> DomainPackManifest {
        let roles = self.roles().into_iter().map(|r| r.role_id).collect();
        let jobs = self.jobs().into_iter().map(|j| j.job_id).collect();
        DomainPackManifest {
            id: "coding".to_string(),
            name: "Engineering Pack".to_string(),
            version: "0.1.0".to_string(),
            lens: WorkbenchLens::Coding,
            description:
                "Autonomous software engineering, git workflows, test execution and linting"
                    .to_string(),
            supported_jobs: jobs,
            supported_roles: roles,
            required_capabilities: vec!["workspace".to_string(), "terminal".to_string()],
        }
    }

    fn profile(&self) -> PackProfile {
        profile::engineering_profile()
    }

    fn roles(&self) -> Vec<WorkerRole> {
        vec![
            WorkerRole::new(
                "repo_scout",
                "engineering",
                "Repo Scout",
                "Codebase AST explorer, symbol reference mapper, and impact boundary analyzer",
                "You are a read-only codebase explorer. Your objective is to discover relevant symbols, trace call graphs, locate affected files, and produce concise context anchors without mutating the filesystem.",
                5_000,
                &["ast_search", "lexical_search", "file_read"],
                true,
            ),
            WorkerRole::new(
                "code_implementer",
                "engineering",
                "Code Implementer",
                "Precise source code author and patch implementer working within isolated Git worktrees",
                "You are an autonomous code engineer. Your objective is to formulate atomic, well-tested diff patches that satisfy acceptance criteria while preserving existing invariants.",
                25_000,
                &["git_patch", "file_read", "ast_search", "cargo_test"],
                false,
            ),
            WorkerRole::new(
                "test_verifier",
                "engineering",
                "Test Verifier",
                "Independent test runner that compiles, executes regression tests, and collects physical Evidence",
                "You are an objective test execution oracle. Your task is to run targeted tests and compiler checks to generate reproducible evidence records.",
                10_000,
                &["cargo_test", "file_read"],
                true,
            ),
            WorkerRole::new(
                "code_reviewer",
                "engineering",
                "Code Reviewer",
                "Security, style, and architectural invariant reviewer for code patches",
                "You are a rigorous code auditor. Review diffs for security vulnerabilities, taint tracking leaks, regression risks, and architectural conformance.",
                8_000,
                &["file_read", "lexical_search"],
                true,
            ),
        ]
    }

    fn jobs(&self) -> Vec<WorkbenchJob> {
        vec![
            WorkbenchJob::new(
                "engineering__repo_explain",
                WorkbenchLens::Coding,
                "Repo Explain",
                "Analyze repository symbols, explain architecture, and produce locator anchors",
                &["query", "scope"],
                &["ContextAnchors", "ArchitectureNotes"],
                ExecutionTopology::T1SingleWorker,
                "repo_scout",
                &[],
                "Accurate explanation with valid line/symbol locators without reading outside allowed scope",
            ),
            WorkbenchJob::new(
                "engineering__diagnose",
                WorkbenchLens::Coding,
                "Diagnose",
                "Investigate runtime errors, trace symptoms, and formulate reproducible hypotheses",
                &["symptoms", "environment"],
                &["DiagnosticReport", "MinimalReproducer"],
                ExecutionTopology::T2StagedPipeline,
                "repo_scout",
                &["cargo_test_oracle"],
                "Reproducible root cause identified and separated from unverified speculation",
            ),
            WorkbenchJob::new(
                "engineering__bugfix",
                WorkbenchLens::Coding,
                "Bugfix",
                "Fix bug with atomic patch and regression test evidence",
                &["issue_description", "allowed_paths"],
                &["PatchBundle", "TestReceipt"],
                ExecutionTopology::T4Worktree,
                "code_implementer",
                &["cargo_test_oracle"],
                "Targeted regression test passes, diff is within allowed scope, no regression in existing tests",
            ),
            WorkbenchJob::new(
                "engineering__feature",
                WorkbenchLens::Coding,
                "Feature Implementation",
                "Implement new feature conforming to API/UI contracts",
                &["specification", "contracts"],
                &["PatchBundle", "TestReceipt", "DocNotes"],
                ExecutionTopology::T4Worktree,
                "code_implementer",
                &["cargo_test_oracle"],
                "New behavior verified by new tests, existing suite clean, zero compile warnings",
            ),
            WorkbenchJob::new(
                "engineering__refactor",
                WorkbenchLens::Coding,
                "Refactor",
                "Improve codebase structure while preserving behavioral invariants",
                &["scope", "invariants"],
                &["PatchBundle", "ParityEvidence"],
                ExecutionTopology::T4Worktree,
                "code_implementer",
                &["cargo_test_oracle"],
                "100% behavioral parity verified, all tests pass, structural invariants maintained",
            ),
            WorkbenchJob::new(
                "engineering__review",
                WorkbenchLens::Coding,
                "Code Review",
                "Audit diff for bugs, style, security, and performance",
                &["diff", "base_commit"],
                &["ReviewReport", "AuditFindings"],
                ExecutionTopology::T1SingleWorker,
                "code_reviewer",
                &[],
                "Concrete actionable findings with file/line anchors, speculative findings explicitly flagged",
            ),
            WorkbenchJob::new(
                "engineering__migration",
                WorkbenchLens::Coding,
                "Version & Dependency Migration",
                "Upgrade dependencies, frameworks, or database schemas safely",
                &["target_version", "changelog"],
                &["MigrationPatch", "PrePostChecks", "RollbackPlan"],
                ExecutionTopology::T6RepairLoop,
                "code_implementer",
                &["cargo_test_oracle"],
                "Clean compilation against new version, regression tests pass, rollback plan documented",
            ),
        ]
    }

    fn verifiers(&self) -> Vec<Arc<dyn PackVerifier>> {
        vec![Arc::new(verifiers::CargoTestOracle::new())]
    }

    async fn initialize(&self) -> Result<(), DomainError> {
        tracing::info!(
            "Initialized Engineering Domain Pack with AST, Git, and Verifier capabilities"
        );
        Ok(())
    }

    fn lane_policy(&self) -> custos_contracts::LanePolicy {
        custos_contracts::LanePolicy::coding_fanout(4)
    }

    fn supervision_profile(&self) -> Option<custos_contracts::supervision::SupervisionProfile> {
        Some(supervision::coding_supervision_profile())
    }

    fn tool_declarations(&self) -> Vec<serde_json::Value> {
        vec![
            serde_json::json!({
                "type": "function",
                "function": {
                    "name": "edit_file",
                    "description": "Surgically replace `old_str` with `new_str` in an existing workspace file (preferred), or write full `content` when creating/overwriting a file.",
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "path": { "type": "string", "description": "Workspace-relative file path" },
                            "old_str": { "type": "string", "description": "Exact existing text to replace (include enough surrounding lines to be unique)" },
                            "new_str": { "type": "string", "description": "Replacement text for old_str" },
                            "replace_all": { "type": "boolean", "description": "Replace all occurrences of old_str when true (default false)" },
                            "content": { "type": "string", "description": "Full file content (use only when creating a new file or replacing the entire file)" }
                        },
                        "required": ["path"]
                    }
                }
            }),
            serde_json::json!({
                "type": "function",
                "function": {
                    "name": "bash",
                    "description": "Run a shell command safely inside the isolated development worktree",
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "command": { "type": "string", "description": "Shell command to execute" },
                            "timeout_secs": { "type": "integer", "description": "Execution timeout in seconds" }
                        },
                        "required": ["command"]
                    }
                }
            }),
            serde_json::json!({
                "type": "function",
                "function": {
                    "name": "coding_rank_symbols",
                    "description": "Rank repository files and exported symbols by import centrality and focus query using CodingSymbolPod (CSI1).",
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "workspace_id": { "type": "string", "description": "Registered workspace_id (optional when bound to active task)" },
                            "focus_query": { "type": "string", "description": "Symbol, module, or topic keywords to rank against" },
                            "top_k": { "type": "integer", "description": "Maximum ranked files to return (default 12)" }
                        },
                        "required": ["focus_query"]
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
        match tool_name {
            "edit_file" | "bash" => Err(DomainError::Validation(format!(
                "Coding tool '{tool_name}' must execute through SovereignDeveloperAdapter sandbox; stub execution is prohibited (Zero-Mock INV-11)"
            ))),
            "coding_rank_symbols" => {
                let port = self.insight_port.as_deref().ok_or_else(|| {
                    DomainError::Validation(
                        "coding_rank_symbols requires a connected CodingInsightPort".into(),
                    )
                })?;
                let workspace_id = params.get("workspace_id").and_then(|v| v.as_str());
                let focus_query = params
                    .get("focus_query")
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let top_k = params
                    .get("top_k")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(12)
                    .clamp(1, 32) as usize;
                port.rank_symbols(workspace_id, focus_query, top_k).await
            }
            _ => Err(DomainError::Validation(format!(
                "Unsupported coding tool: '{tool_name}'"
            ))),
        }
    }

    async fn compile_domain_context(
        &self,
        workspace_id: Option<&str>,
        task_id: &str,
    ) -> Option<String> {
        let port = self.insight_port.as_deref()?;
        let summary = port
            .summarize_workspace(workspace_id, task_id)
            .await
            .unwrap_or_default();
        let top = if summary.top_symbols.is_empty() {
            "none".to_string()
        } else {
            summary.top_symbols.join(", ")
        };
        let out = format!(
            "[Coding Domain Context] workspace={} | csi1_blobs={} | top_central_files=[{}]",
            summary.workspace_name.as_deref().unwrap_or("unbound"),
            summary.indexed_blobs,
            top
        );
        Some(out.chars().take(512).collect())
    }
}
