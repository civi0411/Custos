//! Custos Quantitative Trading Workbench (`custos-workbench-quant`)
//!
//! Autonomous alpha discovery, backtesting simulations, risk auditing,
//! and execution planning for algo finance agents.

pub mod application;
pub mod contracts;
pub mod domain;
pub mod execution;
pub mod jobs;
pub mod pack;
mod pack_tools;
pub mod ports;
pub mod repository;
pub mod roles;
pub mod services;
pub mod skills;
pub mod supervision;
pub mod verifiers;

pub use contracts::QuantPort;
pub use domain::*;
pub use execution::*;
pub use jobs::*;
pub use pack::{get_descriptor, QuantPack, QuantPackDescriptor};
pub use ports::{is_crypto_market_symbol, PublicMarketFeedBatch, PublicMarketFeedPort};
pub use repository::QuantRepository;
pub use roles::*;
pub use services::{BacktestService, MarketService, OrderExecutionService, SweepService};
pub use skills::*;
pub use verifiers::*;

use custos_engine::contracts::pack::{DomainPack, WorkbenchModule};
use custos_engine::contracts::skill::SkillSink;
use std::sync::Arc;

/// Sovereign Workbench Module descriptor for Custos Quantitative Trading
#[derive(Default, Clone)]
pub struct QuantModule;

impl QuantModule {
    pub fn new() -> Self {
        Self
    }
}

impl WorkbenchModule for QuantModule {
    fn id(&self) -> &'static str {
        "quant"
    }

    fn pack(&self) -> Arc<dyn DomainPack> {
        Arc::new(QuantPack::new())
    }

    fn register_skills(&self, registry: &mut dyn SkillSink) {
        skills::register_quant_skills(registry);
    }

    fn migrations(&self) -> &'static [&'static str] {
        &[
            include_str!("../migrations/0042_quant_live_pipeline.sql"),
            include_str!("../migrations/0043_quant_production_schema.sql"),
            include_str!("../migrations/0044_quant_position_task_scope.sql"),
            include_str!("../migrations/0045_quant_pit_universe_and_fenced_ledger.sql"),
            include_str!("../migrations/0046_quant_study_family_ledger.sql"),
        ]
    }

    fn artifact_domains(&self) -> &'static [&'static str] {
        &["quant.tearsheet", "quant.formula", "quant.backtest_csv"]
    }

    fn artifact_author_guidance(&self) -> Option<&'static str> {
        Some(
            "In Quant, publish strategy tearsheets and interactive parameter sandboxes as 'quant.tearsheet' (react/html), mathematical factor specs as 'quant.formula' (react/markdown), and backtest/risk matrices as 'quant.backtest_csv' (csv/markdown). Keep heavy series in Quant datasets and pass source_urr + concise digest.",
        )
    }

    fn storage_manifest(&self) -> custos_contracts::pipeline::WorkbenchStorageManifest {
        use custos_contracts::pipeline::{
            DataModality, StorageArchetype, WorkbenchStorageManifest,
        };
        WorkbenchStorageManifest {
            workbench_id: "quant".to_string(),
            modality: DataModality::Market,
            archetypes: vec![
                StorageArchetype::RelationalSqlite,
                StorageArchetype::ColumnarDataset,
                StorageArchetype::DerivedRebuildableIndex,
                StorageArchetype::ImmutableCasProof,
            ],
            isolated_sqlite_file: Some("wb_quant.sqlite".to_string()),
            indexes_rebuildable: true,
            default_quota_bytes: 4 * 1024 * 1024 * 1024,
            preserve_data_on_uninstall: true,
        }
    }
}
