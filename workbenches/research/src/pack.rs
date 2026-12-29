//! Custos Research Domain Pack
//!
//! Authoritative mapping to Custos SADE Master Specification Part 11.
//! Covers academic literature integration, citation verification, dataset auditing,
//! and experiment execution across the Research Workbench Lens.

use async_trait::async_trait;
use custos_contracts::session::WorkbenchLens;
use custos_contracts::DomainError;
use custos_engine::contracts::pack::{
    DomainPack, DomainPackManifest, PackProfile, PackVerifier, WorkbenchJob, WorkerRole,
};
use std::sync::Arc;

use crate::jobs;
use crate::profile;
use crate::roles;
use crate::verifiers;

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct ResearchPackDescriptor {
    pub name: String,
    pub version: String,
    pub features: Vec<String>,
}

pub fn get_descriptor() -> ResearchPackDescriptor {
    ResearchPackDescriptor {
        name: "custos-pack-research".to_string(),
        version: "0.1.0".to_string(),
        features: vec![
            "Academic Literature Search & Fetch".to_string(),
            "Claim & Fact Extraction".to_string(),
            "Cross-Reference Citation Verifier".to_string(),
            "ReadingCard Synthesis with Evidence Anchors".to_string(),
            "Dataset & Experiment Provenance".to_string(),
        ],
    }
}

pub trait ResearchPort: Send + Sync {
    fn list_sources(&self) -> Result<Vec<crate::SourceRecord>, DomainError>;
    fn count_sources(&self) -> Result<usize, DomainError> {
        Ok(self.list_sources()?.len())
    }
    fn list_claims(&self) -> Result<Vec<crate::ResearchClaim>, DomainError>;
    fn as_repository(&self) -> Option<&crate::ResearchRepository>;
}

impl ResearchPort for crate::ResearchRepository {
    fn list_sources(&self) -> Result<Vec<crate::SourceRecord>, DomainError> {
        crate::ResearchRepository::list_sources(self)
    }

    fn count_sources(&self) -> Result<usize, DomainError> {
        crate::ResearchRepository::count_sources(self, None)
    }

    fn list_claims(&self) -> Result<Vec<crate::ResearchClaim>, DomainError> {
        crate::ResearchRepository::list_claims(self)
    }

    fn as_repository(&self) -> Option<&crate::ResearchRepository> {
        Some(self)
    }
}

pub struct ResearchPack {
    repo: Option<Arc<dyn ResearchPort>>,
    lookup: Option<Arc<dyn crate::LiteratureLookupPort>>,
}

impl ResearchPack {
    pub fn new() -> Self {
        Self {
            repo: None,
            lookup: None,
        }
    }

    pub fn with_ports(
        repo: Arc<dyn ResearchPort>,
        lookup: Arc<dyn crate::LiteratureLookupPort>,
    ) -> Self {
        Self {
            repo: Some(repo),
            lookup: Some(lookup),
        }
    }
}

impl Default for ResearchPack {
    fn default() -> Self {
        Self::new()
    }
}

#[async_trait]
impl DomainPack for ResearchPack {
    fn manifest(&self) -> DomainPackManifest {
        let roles = self.roles().into_iter().map(|r| r.role_id).collect();
        let jobs = self.jobs().into_iter().map(|j| j.job_id).collect();
        DomainPackManifest {
            id: "research".to_string(),
            name: "Research Pack".to_string(),
            version: "0.1.0".to_string(),
            lens: WorkbenchLens::Research,
            description: "Academic literature search, fact extraction, citation verification, and reproducible experimentation".to_string(),
            supported_jobs: jobs,
            supported_roles: roles,
            required_capabilities: vec!["notebook".to_string(), "documents".to_string()],
        }
    }

    fn profile(&self) -> PackProfile {
        profile::research_profile()
    }

    fn roles(&self) -> Vec<WorkerRole> {
        roles::research_roles()
    }

    fn jobs(&self) -> Vec<WorkbenchJob> {
        jobs::research_jobs()
    }

    fn verifiers(&self) -> Vec<Arc<dyn PackVerifier>> {
        vec![
            Arc::new(verifiers::CitationCoverageOracle::new()),
            Arc::new(verifiers::AlceEntailmentEngine::new()),
        ]
    }

    async fn initialize(&self) -> Result<(), DomainError> {
        tracing::info!("Initialized Research Domain Pack with Literature & Citation Verifiers");
        Ok(())
    }

    fn lane_policy(&self) -> custos_contracts::LanePolicy {
        custos_contracts::LanePolicy::research_fanout(8)
    }

    fn supervision_profile(&self) -> Option<custos_contracts::supervision::SupervisionProfile> {
        Some(crate::supervision::research_supervision_profile())
    }

    fn tool_declarations(&self) -> Vec<serde_json::Value> {
        crate::pack_tools::tool_declarations()
    }

    async fn execute_tool(
        &self,
        tool_name: &str,
        params: &serde_json::Value,
    ) -> Result<serde_json::Value, DomainError> {
        crate::pack_tools::execute_tool(
            self.repo.as_deref().and_then(|r| r.as_repository()),
            self.lookup.as_deref(),
            tool_name,
            params,
        )
        .await
    }

    async fn compile_domain_context(
        &self,
        _workspace_id: Option<&str>,
        _task_id: &str,
    ) -> Option<String> {
        let repo = self.repo.as_deref()?;
        let sources_count = repo.count_sources().unwrap_or(0);
        let claims = repo.list_claims().unwrap_or_default();
        let (mut l0, mut l1, mut l2, mut l3) = (0usize, 0usize, 0usize, 0usize);
        for c in &claims {
            match c.level {
                crate::ClaimGroundingLevel::L0Ungrounded => l0 += 1,
                crate::ClaimGroundingLevel::L1Cited => l1 += 1,
                crate::ClaimGroundingLevel::L2Verified => l2 += 1,
                crate::ClaimGroundingLevel::L3Sealed => l3 += 1,
            }
        }
        let summary = format!(
            "[Research Domain Context] sources={} | claims={} (L0={}, L1={}, L2={}, L3={})",
            sources_count,
            claims.len(),
            l0,
            l1,
            l2,
            l3
        );
        Some(summary.chars().take(512).collect())
    }
}
