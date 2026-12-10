//! Universal Polymorphic Workbench OOP & Data Conformance Suite (Layer 4 Guarantee)
//!
//! Every sovereign `WorkbenchModule` (`assistant`, `coding`, `research`, `quant`, and future packs)
//! MUST pass `assert_workbench_module_conformance` to guarantee symmetrical OOP contracts,
//! isolated storage manifests, tamper-evident datasets, and strict domain invariants.

use std::str::FromStr;
use std::sync::Arc;

use custos_contracts::contributions::pack::WorkbenchModule;
use custos_contracts::pipeline::{
    BiTemporalWindow, ColumnData, ColumnarFrame, DataModality, DatasetFormat, DenseVectorIndex,
    FixedDecimal, InferredColumn, InferredDataType, NamedColumn, PipelineStage, StorageArchetype,
    WorkbenchDataPort,
};
use custos_storage::WorkbenchDatasetStore;
use custos_workbench_assistant::AssistantModule;
use custos_workbench_coding::CodingModule;
use custos_workbench_quant::{
    FencedExecutionEvent, FundamentalSnapshot, InstrumentKey, LiveMode, OrderSide, PaperMode,
    QuantModule, QuantRepository, UniverseSnapshot, VenueMarketKind,
};
use custos_workbench_research::ResearchModule;

/// Polymorphic conformance oracle that every registered `WorkbenchModule` must satisfy.
async fn assert_workbench_module_conformance(module: Arc<dyn WorkbenchModule>) {
    let id = module.id();
    assert!(
        !id.trim().is_empty(),
        "WorkbenchModule id must be non-empty"
    );

    let pack = module.pack();
    let pack_manifest = pack.manifest();
    assert!(
        !pack_manifest.name.trim().is_empty(),
        "Workbench '{id}' pack name must be non-empty"
    );
    assert!(
        !pack.roles().is_empty(),
        "Workbench '{id}' must declare at least one WorkerRole"
    );
    assert!(
        !pack.jobs().is_empty(),
        "Workbench '{id}' must declare at least one WorkbenchJob"
    );
    assert!(
        !pack.verifiers().is_empty(),
        "Workbench '{id}' must declare at least one PackVerifier"
    );

    let storage = module.storage_manifest();
    assert_eq!(storage.workbench_id, id);
    assert!(
        storage.uses_archetype(StorageArchetype::RelationalSqlite),
        "Workbench '{id}' must declare RelationalSqlite archetype"
    );
    assert!(
        storage.uses_archetype(StorageArchetype::ImmutableCasProof),
        "Workbench '{id}' must declare ImmutableCasProof archetype"
    );
    assert!(
        storage.default_quota_bytes >= 64 * 1024 * 1024,
        "Workbench '{id}' quota must be realistic (>= 64 MiB)"
    );
    assert!(
        storage.preserve_data_on_uninstall,
        "Workbench '{id}' must preserve user data on default uninstall (purge is explicit)"
    );

    if id == "assistant" {
        assert_eq!(
            storage.isolated_sqlite_file, None,
            "Built-in core 'assistant' shares canonical custos.db"
        );
    } else {
        let expected_db = format!("wb_{id}.sqlite");
        assert_eq!(
            storage.isolated_sqlite_file.as_deref(),
            Some(expected_db.as_str()),
            "Specialist workbench '{id}' must isolate schemas into '{expected_db}'"
        );
        assert!(
            !module.migrations().is_empty(),
            "Specialist workbench '{id}' must declare isolated SQL migrations"
        );
    }

    assert!(pack.initialize().await.is_ok());
}

#[tokio::test]
async fn all_four_workbenches_satisfy_polymorphic_oop_conformance() {
    let modules: Vec<Arc<dyn WorkbenchModule>> = vec![
        Arc::new(AssistantModule::new()),
        Arc::new(CodingModule::new()),
        Arc::new(ResearchModule::new()),
        Arc::new(QuantModule::new()),
    ];

    for module in modules {
        assert_workbench_module_conformance(module).await;
    }
}

#[tokio::test]
async fn dataset_store_seals_urr_sha256_detects_tampering_and_purges_cleanly() {
    let temp = tempfile::tempdir().unwrap();
    let store = WorkbenchDatasetStore::new(temp.path(), "research", DataModality::Science).unwrap();

    // Uninstalled / unused store creates 0 directories on disk
    assert!(!store.datasets_dir().exists());
    assert!(!store.indexes_dir().exists());

    let payload = b"{\"experiment\":\"momentum_crash\",\"ic\":0.084}\n";
    let cols = vec![
        InferredColumn {
            name: "experiment".into(),
            data_type: InferredDataType::Text,
            null_ratio: 0.0,
        },
        InferredColumn {
            name: "ic".into(),
            data_type: InferredDataType::Float,
            null_ratio: 0.0,
        },
    ];
    let pit = BiTemporalWindow::try_new(1_700_000_000, 1_700_086_400).unwrap();
    let handle = store
        .write_immutable_dataset(
            "alpha_study_v1",
            PipelineStage::Gold,
            DatasetFormat::ZstdJsonLines,
            cols,
            Some(pit),
            1,
            payload,
        )
        .unwrap();

    assert!(handle
        .urr
        .to_uri()
        .starts_with("urr://research/dataset/alpha_study_v1#"));
    assert!(!handle.is_visible_at(1_700_050_000));
    assert!(handle.is_visible_at(1_700_086_400));

    // Read via polymorphic WorkbenchDataPort succeeds and verifies SHA-256
    let listed = store.list_datasets().await.unwrap();
    assert_eq!(listed.len(), 1);
    let inspected = store
        .inspect_dataset(&handle.urr.to_uri())
        .await
        .unwrap()
        .expect("handle exists");
    assert_eq!(inspected.urr.sha256, handle.urr.sha256);
    assert_eq!(store.read_verified_bytes(&handle).unwrap(), payload);

    // Silent byte tampering on disk MUST be caught mechanically by SHA-256 verification
    let raw_file = store.datasets_dir().join("alpha_study_v1.dat");
    std::fs::write(&raw_file, b"{\"experiment\":\"tampered\",\"ic\":0.999}\n").unwrap();
    let tamper_err = store.read_verified_bytes(&handle).unwrap_err().to_string();
    assert!(
        tamper_err.contains("integrity_mismatch"),
        "Expected integrity_mismatch error, got: {tamper_err}"
    );

    // Derived rebuildable index wipe preserves datasets, while purge removes everything
    std::fs::create_dir_all(store.indexes_dir()).unwrap();
    std::fs::write(store.indexes_dir().join("hnsw.idx"), vec![1u8; 256]).unwrap();
    assert_eq!(store.clear_rebuildable_indexes().unwrap(), 256);
    assert!(raw_file.exists());

    let purged = store.purge_all_files().unwrap();
    assert!(purged > 0);
    assert!(!store.datasets_dir().exists());
}

#[test]
fn quant_pit_fundamentals_survivorship_universe_and_fenced_decimal_ledger_invariants() {
    let temp = tempfile::tempdir().unwrap();
    let core_db_path = temp.path().join("custos.db");
    let task_store = custos_storage::SqliteTaskStore::new(core_db_path.to_str().unwrap()).unwrap();

    // Activate isolated wb_quant.sqlite
    let (wb_conn, _) = task_store.db().open_workbench_writer("quant").unwrap();
    let repo = QuantRepository::try_new(wb_conn).unwrap();

    // 1. 5-part InstrumentKey keeps Spot and PerpSwap strictly isolated
    let btc_spot = InstrumentKey::new(
        "binance",
        VenueMarketKind::Spot,
        "crypto",
        "BTCUSDT",
        "BTC/USDT",
    )
    .unwrap();
    let btc_perp = InstrumentKey::new(
        "binance",
        VenueMarketKind::PerpSwap,
        "crypto",
        "BTCUSDT",
        "BTC/USDT",
    )
    .unwrap();
    assert_ne!(btc_spot.canonical_id(), btc_perp.canonical_id());

    // 2. Survivorship-free UniverseSnapshot resolves exact historical constituency as of T
    let snap_2021 = UniverseSnapshot::new(
        "sp500_top",
        "USStock",
        1_609_459_200,
        vec!["AAPL".into(), "SIVB".into()],
        "public_snapshot",
    )
    .unwrap();
    let snap_2024 = UniverseSnapshot::new(
        "sp500_top",
        "USStock",
        1_704_067_200,
        vec!["AAPL".into(), "NVDA".into()],
        "public_snapshot",
    )
    .unwrap();
    repo.save_universe_snapshot(&snap_2021).unwrap();
    repo.save_universe_snapshot(&snap_2024).unwrap();

    let u_2022 = repo
        .get_universe_as_of("sp500_top", 1_650_000_000)
        .unwrap()
        .unwrap();
    assert_eq!(u_2022.symbols, vec!["AAPL".to_string(), "SIVB".to_string()]);
    let u_2025 = repo
        .get_universe_as_of("sp500_top", 1_735_689_600)
        .unwrap()
        .unwrap();
    assert_eq!(u_2025.symbols, vec!["AAPL".to_string(), "NVDA".to_string()]);

    // 3. Bi-temporal FundamentalSnapshot hides Q1 filing until public available_at date
    let aapl = InstrumentKey::new(
        "nasdaq",
        VenueMarketKind::UsEquity,
        "equity",
        "AAPL",
        "AAPL",
    )
    .unwrap();
    let q1_period_end = 1_711_843_200; // Mar 31
    let q1_filing_date = 1_714_694_400; // May 03
    let fund = FundamentalSnapshot::new(
        aapl.clone(),
        q1_period_end,
        q1_filing_date,
        Some(FixedDecimal::from_str("90753000000.0").unwrap()),
        Some(FixedDecimal::from_str("23636000000.0").unwrap()),
        None,
        None,
        "sec_edgar",
        "{}",
    )
    .unwrap();
    repo.save_fundamental_snapshot(&fund).unwrap();

    // Querying on Apr 15 MUST return 0 rows (preventing lookahead bias!)
    assert!(repo
        .list_fundamentals_pit(&aapl, 1_713_139_200)
        .unwrap()
        .is_empty());
    // Querying on May 03 returns the exact FixedDecimal filing
    let visible = repo.list_fundamentals_pit(&aapl, q1_filing_date).unwrap();
    assert_eq!(visible.len(), 1);
    assert_eq!(
        visible[0].revenue.unwrap().to_canonical_string(),
        "90753000000.0"
    );

    // 4. PaperMode vs LiveMode Phantom-Typed Fenced Execution Ledger + Stale Fencing & Idempotency
    let paper_fill = FencedExecutionEvent::<PaperMode>::new(
        "ev_paper_1",
        btc_perp.clone(),
        "cid_001",
        2,
        OrderSide::Buy,
        FixedDecimal::from_str("68420.55").unwrap(),
        FixedDecimal::from_str("0.25").unwrap(),
        FixedDecimal::from_str("6.842055").unwrap(),
        "USDT",
        1_720_000_000,
    )
    .unwrap();
    repo.append_fenced_execution_event(&paper_fill).unwrap();
    assert_eq!(
        repo.count_fenced_execution_events::<PaperMode>("binance")
            .unwrap(),
        1
    );
    assert_eq!(
        repo.count_fenced_execution_events::<LiveMode>("binance")
            .unwrap(),
        0,
        "Paper execution must never contaminate Live ledger"
    );

    // Duplicate client_order_id rejected by SQLite UNIQUE constraint
    let dup_fill = FencedExecutionEvent::<PaperMode>::new(
        "ev_paper_2",
        btc_perp.clone(),
        "cid_001",
        2,
        OrderSide::Buy,
        FixedDecimal::from_str("68420.55").unwrap(),
        FixedDecimal::from_str("0.25").unwrap(),
        FixedDecimal::from_str("6.842055").unwrap(),
        "USDT",
        1_720_000_001,
    )
    .unwrap();
    assert!(repo.append_fenced_execution_event(&dup_fill).is_err());

    // Stale fencing_epoch (< 2) from a zombie worker rejected immediately
    let zombie_fill = FencedExecutionEvent::<PaperMode>::new(
        "ev_paper_zombie",
        btc_perp,
        "cid_002",
        1,
        OrderSide::Sell,
        FixedDecimal::from_str("68500.0").unwrap(),
        FixedDecimal::from_str("0.25").unwrap(),
        FixedDecimal::from_str("6.85").unwrap(),
        "USDT",
        1_720_000_002,
    )
    .unwrap();
    let stale_err = repo
        .append_fenced_execution_event(&zombie_fill)
        .unwrap_err()
        .to_string();
    assert!(stale_err.contains("stale_fencing_epoch"));
}

#[test]
fn wave5_columnar_100k_bar_scan_and_rebuildable_dense_vector_index_roundtrip() {
    let temp = tempfile::tempdir().unwrap();
    let quant_ds = WorkbenchDatasetStore::new(temp.path(), "quant", DataModality::Market).unwrap();

    // 1. Build a 100,000-row contiguous columnar market bar + alpha signal dataset
    let rows = 100_000usize;
    let mut ts = Vec::with_capacity(rows);
    let mut closes = Vec::with_capacity(rows);
    let mut signals = Vec::with_capacity(rows);
    let mut price = 100.0_f64;
    for i in 0..rows {
        ts.push(1_700_000_000 + (i as i64) * 60);
        let sig = if (i / 25) % 2 == 0 { 0.8 } else { -0.6 };
        signals.push(sig);
        price *= 1.0 + sig * 0.0002;
        closes.push(price);
    }

    let frame = ColumnarFrame::new(vec![
        NamedColumn {
            name: "timestamp".into(),
            data: ColumnData::Int64(ts),
        },
        NamedColumn {
            name: "close".into(),
            data: ColumnData::Float64(closes),
        },
        NamedColumn {
            name: "signal".into(),
            data: ColumnData::Float64(signals),
        },
    ])
    .unwrap();

    let handle = quant_ds
        .write_columnar_frame("btc_1m_100k", PipelineStage::Gold, None, &frame)
        .unwrap();
    assert_eq!(handle.format, DatasetFormat::NativeColumnarCcf1);
    assert_eq!(handle.row_count, 100_000);

    let decoded = quant_ds.read_columnar_frame(&handle).unwrap();
    let summary = decoded
        .vectorized_backtest_and_ic("close", "signal", 252.0)
        .unwrap();
    assert_eq!(summary.row_count, 100_000);
    assert!(summary.annualized_sharpe > 1.0);
    assert!(summary.signal_ic > 0.5);
    assert!(summary.total_return > 0.0);

    // 2. Build a rebuildable CVI1 dense vector index for Research, search top-K, wipe, and verify clean absence
    let research_ds =
        WorkbenchDatasetStore::new(temp.path(), "research", DataModality::Science).unwrap();
    let mut vec_idx = DenseVectorIndex::new(4).unwrap();
    vec_idx
        .upsert("passage_momentum_crash", &[0.95, 0.10, 0.0, 0.0])
        .unwrap();
    vec_idx
        .upsert("passage_protein_folding", &[0.0, 0.05, 0.98, 0.1])
        .unwrap();
    vec_idx
        .upsert("passage_sharpe_deflation", &[0.85, 0.45, 0.0, 0.0])
        .unwrap();

    research_ds
        .write_rebuildable_vector_index("claims_hnsw", &vec_idx)
        .unwrap();
    let loaded = research_ds
        .read_rebuildable_vector_index("claims_hnsw")
        .unwrap()
        .expect("vector index exists");
    let hits = loaded.search_top_k(&[1.0, 0.15, 0.0, 0.0], 2).unwrap();
    assert_eq!(hits.len(), 2);
    assert_eq!(hits[0].id, "passage_momentum_crash");
    assert_eq!(hits[1].id, "passage_sharpe_deflation");

    // Wiping rebuildable indexes reclaims disk without affecting immutable datasets
    let freed = research_ds.clear_rebuildable_indexes().unwrap();
    assert!(freed > 0);
    assert!(research_ds
        .read_rebuildable_vector_index("claims_hnsw")
        .unwrap()
        .is_none());
}
