//! Custos Sovereign Research Workbench (`custos-workbench-research`)
//!
//! Autonomous academic literature analysis, claim verification,
//! note-taking, notebooks, and reproducible experiment execution.

pub mod application;
pub mod contracts;
pub mod domain;
pub mod fixtures;
pub mod jobs;
pub mod lookup;
pub mod pack;
mod pack_tools;
pub mod profile;
pub mod repository;
pub mod roles;
pub mod services;
pub mod skills;
pub mod supervision;
pub mod verifiers;

// Contracts re-exports (canonical ownership lives in platform/core & platform/domain)
pub use contracts::research_ingress::{
    claim_draft, experiment_draft, passage_draft, source_draft, source_draft_with_bytes,
};
pub use custos_engine::contracts::notebook::{
    NotebookDriverPort, NotebookStoragePort, NotebookWorkerResponse, NotebookWorkerSession,
};

pub use pack::ResearchPort;
pub use repository::ResearchRepository;
pub use services::{PreparedCodingHandoff, SynthesisService};

// Domain re-exports
pub use custos_contracts::{
    CellExecutionStatus, ExecuteCellParams, ExecuteCellResult, FrozenTrainingRecipe, KernelStatus,
    ModelEvaluationReport, ModelEvaluationSpec, NotebookCell, NotebookCellType, NotebookDocument,
    NotebookKernelBinding, NotebookKernelState, TrainingExecutionReceipt, TrainingStepTelemetry,
};
pub use domain::claim::*;
pub use domain::note::{NoteRecord, NoteVersionRecord};
pub use domain::pipeline_invariant::EvidenceGroundingInvariant;
pub use domain::synthesis::*;

pub use fixtures::*;
pub use jobs::*;
pub use lookup::{HttpLiteratureLookupAdapter, LiteratureLookupPort, LiteratureMetadata};
pub use pack::{get_descriptor, ResearchPack, ResearchPackDescriptor};
pub use profile::research_profile;
pub use roles::research_roles;
pub use skills::*;
pub use verifiers::*;

use custos_engine::contracts::pack::{DomainPack, WorkbenchModule};
use custos_engine::contracts::skill::SkillSink;
use std::sync::Arc;

/// Sovereign Workbench Module descriptor for Custos Research
#[derive(Default, Clone)]
pub struct ResearchModule;

impl ResearchModule {
    pub fn new() -> Self {
        Self
    }
}

impl WorkbenchModule for ResearchModule {
    fn id(&self) -> &'static str {
        "research"
    }

    fn pack(&self) -> Arc<dyn DomainPack> {
        Arc::new(ResearchPack::new())
    }

    fn register_skills(&self, registry: &mut dyn SkillSink) {
        skills::register_research_skills(registry);
    }

    fn migrations(&self) -> &'static [&'static str] {
        &[include_str!("../migrations/research_schema.sql")]
    }

    fn artifact_domains(&self) -> &'static [&'static str] {
        &[
            "research.evidence_table",
            "research.chart",
            "research.synthesis",
            "research.claim",
        ]
    }

    fn artifact_author_guidance(&self) -> Option<&'static str> {
        Some(
            "In Research, publish cited evidence tables as 'research.evidence_table' (csv/markdown), interactive charts or method visuals as 'research.chart' (react/svg/mermaid), topic syntheses as 'research.synthesis' (markdown), and verified claims as 'research.claim'.",
        )
    }

    fn storage_manifest(&self) -> custos_contracts::pipeline::WorkbenchStorageManifest {
        use custos_contracts::pipeline::{
            DataModality, StorageArchetype, WorkbenchStorageManifest,
        };
        WorkbenchStorageManifest {
            workbench_id: "research".to_string(),
            modality: DataModality::Science,
            archetypes: vec![
                StorageArchetype::RelationalSqlite,
                StorageArchetype::ColumnarDataset,
                StorageArchetype::DerivedRebuildableIndex,
                StorageArchetype::ImmutableCasProof,
            ],
            isolated_sqlite_file: Some("wb_research.sqlite".to_string()),
            indexes_rebuildable: true,
            default_quota_bytes: 2 * 1024 * 1024 * 1024,
            preserve_data_on_uninstall: true,
        }
    }
}
