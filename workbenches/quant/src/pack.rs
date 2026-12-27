//! Custos Quant Finance Domain Pack (On-Demand Installable Workbench)
//!
//! Zero-Mock Pack: all tools execute against the live injected `QuantPort` (SQLite WAL)
//! and optional `PublicMarketFeedPort`.

use crate::contracts::QuantPort;
use crate::jobs;
use crate::ports::PublicMarketFeedPort;
use crate::roles;
use crate::verifiers;
use async_trait::async_trait;
use custos_contracts::oi::ExecutionTopology;
use custos_contracts::session::WorkbenchLens;
use custos_contracts::DomainError;
use custos_engine::contracts::pack::{
    DomainPack, DomainPackManifest, PackProfile, PackVerifier, WorkbenchJob, WorkerRole,
};
use std::sync::Arc;

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct QuantPackDescriptor {
    pub name: String,
    pub version: String,
    pub features: Vec<String>,
}

pub fn get_descriptor() -> QuantPackDescriptor {
    QuantPackDescriptor {
        name: "custos-pack-quant".to_string(),
        version: "0.2.0".to_string(),
        features: vec![
            "Alpha Signal Discovery & Factor DSL (BH-FDR)".to_string(),
            "Zero-Lookahead Next-Bar Backtesting Engine".to_string(),
            "Deflated Sharpe Ratio, PBO CSCV & Evidence Quality Gate".to_string(),
            "Governed Order Routing, Exit Immunity & FIFO Review".to_string(),
        ],
    }
}

pub struct QuantPack {
    port: Option<Arc<dyn QuantPort>>,
    market_feed: Option<Arc<dyn PublicMarketFeedPort>>,
}

impl QuantPack {
    pub fn new() -> Self {
        Self {
            port: None,
            market_feed: None,
        }
    }

    /// Construct a live QuantPack bound to the daemon's lazily activated `QuantPort`.
    pub fn with_port(port: Arc<dyn QuantPort>) -> Self {
        Self {
            port: Some(port),
            market_feed: None,
        }
    }

    /// Construct a live QuantPack bound to both `QuantPort` and `PublicMarketFeedPort`.
    pub fn with_ports(
        port: Arc<dyn QuantPort>,
        market_feed: Arc<dyn PublicMarketFeedPort>,
    ) -> Self {
        Self {
            port: Some(port),
            market_feed: Some(market_feed),
        }
    }
}

impl Default for QuantPack {
    fn default() -> Self {
        Self::new()
    }
}

#[async_trait]
impl DomainPack for QuantPack {
    fn manifest(&self) -> DomainPackManifest {
        DomainPackManifest {
            id: "quant".into(),
            name: "Quant Finance Pack".into(),
            version: "0.2.0".into(),
            lens: WorkbenchLens::Quant,
            description: "Alpha signal discovery, zero-lookahead backtesting, risk auditing, \
                          and governed execution planning for quantitative agents"
                .into(),
            supported_jobs: self.jobs().into_iter().map(|j| j.job_id).collect(),
            supported_roles: self.roles().into_iter().map(|r| r.role_id).collect(),
            required_capabilities: vec![],
        }
    }

    fn profile(&self) -> PackProfile {
        PackProfile::new(
            "quant",
            "Quant Finance Pack",
            ExecutionTopology::T2StagedPipeline,
            vec![
                ExecutionTopology::T0Direct,
                ExecutionTopology::T1SingleWorker,
                ExecutionTopology::T2StagedPipeline,
            ],
            "deflated_sharpe_verifier",
            40_000,
            false,
        )
    }

    fn roles(&self) -> Vec<WorkerRole> {
        roles::quant_roles()
    }

    fn jobs(&self) -> Vec<WorkbenchJob> {
        jobs::quant_jobs()
    }

    fn verifiers(&self) -> Vec<Arc<dyn PackVerifier>> {
        vec![
            Arc::new(verifiers::deflated_sharpe::DeflatedSharpeVerifier),
            Arc::new(verifiers::lookahead_bias::LookaheadBiasChecker),
            Arc::new(verifiers::pbo_cscv::PboOverfittingVerifier),
            Arc::new(verifiers::QuantEvidenceQualityVerifier),
            Arc::new(verifiers::PricingNoArbitrageVerifier),
            Arc::new(verifiers::RiskTailVerifier),
            Arc::new(verifiers::ExecutionAlmgrenChrissVerifier),
            Arc::new(verifiers::EconometricsStationarityVerifier),
        ]
    }

    async fn initialize(&self) -> Result<(), DomainError> {
        tracing::info!(
            pack = "quant",
            live_port = self.port.is_some(),
            live_feed = self.market_feed.is_some(),
            "Quant Finance Pack initialized"
        );
        Ok(())
    }

    fn lane_policy(&self) -> custos_contracts::LanePolicy {
        custos_contracts::LanePolicy::quant_batch(2)
    }

    fn supervision_profile(&self) -> Option<custos_contracts::supervision::SupervisionProfile> {
        Some(crate::supervision::quant_supervision_profile())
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
            self.port.as_deref(),
            self.market_feed.as_deref(),
            tool_name,
            params,
        )
        .await
    }

    async fn compile_domain_context(
        &self,
        _workspace_id: Option<&str>,
        task_id: &str,
    ) -> Option<String> {
        let port = self.port.as_deref()?;
        let strategies = port.list_strategies().await.unwrap_or_default();
        let positions = port
            .list_positions(None, Some(task_id))
            .await
            .unwrap_or_default();
        let draft_orders = port
            .list_order_tickets(None, Some(task_id))
            .await
            .map(|list| list.into_iter().filter(|o| o.permit_id.is_none()).count())
            .unwrap_or(0);
        // Scope active strategy to the task's positions/orders when available instead of
        // blindly picking the most recently updated strategy across all tasks.
        let task_strategy_id = positions
            .first()
            .map(|p| p.strategy_id.as_str())
            .filter(|id| !id.is_empty());
        let active = task_strategy_id
            .and_then(|sid| strategies.iter().find(|s| s.id == sid))
            .map(|s| {
                let sharpe = s
                    .latest_sharpe
                    .map(|v| format!("{v:.2}"))
                    .unwrap_or_else(|| "N/A".to_string());
                format!("{} ({}, sharpe={})", s.name, s.symbol, sharpe)
            });
        let summary = format!(
            "[Quant Domain Context] strategies={} active_for_task={} | open_positions={} | awaiting_permit_orders={}",
            strategies.len(),
            active.unwrap_or_else(|| "none".to_string()),
            positions.len(),
            draft_orders,
        );
        Some(summary.chars().take(512).collect())
    }
}
