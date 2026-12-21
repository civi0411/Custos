use super::fixtures::setup_quant_env;
use crate::api::*;

#[tokio::test]
async fn test_pipeline_status_rpc() {
    let (dispatcher, _) = setup_quant_env().await;

    let req = ApiRequest {
        id: "pipe_status".into(),
        method: METHOD_PIPELINE_STATUS.into(),
        params: serde_json::json!({}),
    };
    let resp = dispatcher.handle_request(req).await;
    assert!(resp.is_success(), "{:?}", resp.error);
    let status = resp.result.unwrap();
    assert_eq!(status["status"], "active");
    assert_eq!(status["stages"]["bronze"]["status"], "ingesting");
    assert_eq!(status["stages"]["silver"]["status"], "verified");
    assert_eq!(status["stages"]["gold"]["status"], "point_in_time");
    assert_eq!(
        status["modalities"]["market"]["lookahead_prevention"],
        "closed_bar_invariant"
    );
}

#[tokio::test]
async fn test_pipeline_structure_detect_rpc() {
    let (dispatcher, _) = setup_quant_env().await;

    let csv_content = "BANNER HEADER: UNSTRUCTURED PATIENT REPORT\nPID,Test_Code,Result_Value,Is_Abnormal\nP001,GLUCOSE,5.4,false\nP002,CHOLESTEROL,6.2,true\nP003,TRIGLYCERIDE,1.8,false";

    let req = ApiRequest {
        id: "detect_csv".into(),
        method: METHOD_PIPELINE_STRUCTURE_DETECT.into(),
        params: serde_json::json!({
            "content": csv_content,
        }),
    };
    let resp = dispatcher.handle_request(req).await;
    assert!(resp.is_success(), "{:?}", resp.error);
    let detected = resp.result.unwrap();
    assert_eq!(detected["delimiter"], ",");
    assert_eq!(detected["header_row_index"], 1);
    assert_eq!(detected["headers"].as_array().unwrap().len(), 4);
    assert!(detected["quality_score"].as_f64().unwrap() > 0.9);
}

#[tokio::test]
async fn test_pipeline_run_rpc() {
    let (dispatcher, _) = setup_quant_env().await;

    let csv_content = "PID,Test_Code,Result_Value\nP001,GLUCOSE,5.4\nP002,CHOLESTEROL,6.2";

    let req = ApiRequest {
        id: "run_pipe".into(),
        method: METHOD_PIPELINE_RUN.into(),
        params: serde_json::json!({
            "content": csv_content,
            "modality": "Science",
            "salt": "custos_secret_salt_123",
        }),
    };
    let resp = dispatcher.handle_request(req).await;
    assert!(resp.is_success(), "{:?}", resp.error);
    let result = resp.result.unwrap();
    assert_eq!(result["status"], "success");
    assert_eq!(result["stage_reached"], "Gold");
    assert_eq!(result["modality"], "Science");
    assert_eq!(result["rows_ingested"], 2);
    assert_eq!(result["headers"].as_array().unwrap().len(), 3);
    assert!(result["anonymization_salt_applied"].as_bool().unwrap());
    assert_eq!(result["anonymized_columns"].as_array().unwrap()[0], "PID");
    assert!(result["content_hash"].as_str().unwrap().len() > 10);
}

#[tokio::test]
async fn test_quant_pack_dynamic_admission_after_disable_and_enable() {
    let (dispatcher, task_id) = setup_quant_env().await;

    // 1. Initial execution call succeeds because quant is enabled
    let backtest_req = ApiRequest {
        id: "backtest_initial".into(),
        method: METHOD_QUANT_BACKTEST_SUBMIT.into(),
        params: serde_json::json!({
            "strategy_id": "strat_mom",
            "task_id": task_id,
            "formula": "ts_rank(close, 10)",
        }),
    };
    let resp1 = dispatcher.handle_request(backtest_req.clone()).await;
    assert!(resp1.is_success(), "{:?}", resp1.error);

    // 2. Disable quant pack via packages.disable RPC
    let disable_req = ApiRequest {
        id: "disable_quant".into(),
        method: "packages.disable".into(),
        params: serde_json::json!({ "component_id": "quant" }),
    };
    let disable_resp = dispatcher.handle_request(disable_req).await;
    assert!(disable_resp.is_success(), "{:?}", disable_resp.error);
    assert!(
        !dispatcher.has_quant(),
        "Disabling quant must release in-memory quant repo"
    );

    assert!(custos_engine::get_manifest_for_pack("quant").is_some());
    assert!(custos_engine::create_default_pack_registry().has_pack("quant"));

    // 3. Subsequent execution call must be dynamically rejected without restart
    let resp2 = dispatcher.handle_request(backtest_req.clone()).await;
    assert!(!resp2.is_success());
    assert!(resp2.error.unwrap().contains("pack_disabled"));

    // 4. Re-enable quant pack via packages.enable RPC
    let enable_req = ApiRequest {
        id: "enable_quant".into(),
        method: "packages.enable".into(),
        params: serde_json::json!({ "component_id": "quant" }),
    };
    let enable_resp = dispatcher.handle_request(enable_req).await;
    assert!(enable_resp.is_success(), "{:?}", enable_resp.error);
    assert!(
        dispatcher.has_quant(),
        "Enabling quant must lazily reattach quant repo"
    );

    // 5. Execution call succeeds again
    let resp3 = dispatcher.handle_request(backtest_req).await;
    assert!(resp3.is_success(), "{:?}", resp3.error);
}

#[tokio::test]
async fn test_wave5_columnar_dataset_blackboard_handoff_and_quant_pit_rpcs() {
    let temp = tempfile::tempdir().unwrap();
    let db_path = temp.path().join("custos.db");
    let store = std::sync::Arc::new(
        custos_storage::SqliteTaskStore::new(db_path.to_str().unwrap()).unwrap(),
    );
    store
        .packages()
        .commit_installed("research", "0.1.0", "any", None, "packages/research/0.1.0")
        .unwrap();
    store
        .packages()
        .commit_installed("quant", "0.1.0", "any", None, "packages/quant/0.1.0")
        .unwrap();

    let service = std::sync::Arc::new(custos_engine::TaskService::new(store.clone()));
    let sessions = std::sync::Arc::new(custos_engine::session::SessionManager::new());
    let bridge = std::sync::Arc::new(custos_engine::bridge::BridgeService::new(
        sessions.clone(),
        service.clone(),
    ));
    let dispatcher = LocalApiDispatcher::new(service, sessions, bridge).with_sqlite_store(store);

    // 1. Publish a CCF1 columnar dataset into Quant and hand off its DatasetHandle URR on Blackboard
    let frame = custos_contracts::pipeline::ColumnarFrame::new(vec![
        custos_contracts::pipeline::NamedColumn {
            name: "close".into(),
            data: custos_contracts::pipeline::ColumnData::Float64(vec![
                100.0, 102.0, 105.0, 103.0, 108.0, 112.0,
            ]),
        },
        custos_contracts::pipeline::NamedColumn {
            name: "signal".into(),
            data: custos_contracts::pipeline::ColumnData::Float64(vec![
                1.0, 1.0, -0.5, 1.0, 1.0, 1.0,
            ]),
        },
    ])
    .unwrap();

    let pub_ds = dispatcher
        .handle_request(ApiRequest {
            id: "pub_ccf1".into(),
            method: "v1.datasets.publish_columnar".into(),
            params: serde_json::json!({
                "workbench_id": "quant",
                "dataset_id": "alpha_bars_v1",
                "frame": frame,
                "valid_at": 1_700_000_000,
                "available_at": 1_700_003_600,
            }),
        })
        .await;
    assert!(pub_ds.is_success(), "{:?}", pub_ds.error);
    let ds_json = pub_ds.result.unwrap();
    let urr_str = ds_json["urr"].as_str().unwrap().to_string();
    assert!(urr_str.starts_with("urr://quant/dataset/alpha_bars_v1#"));

    // 2. Publish zero-payload DatasetHandle URR onto shared Blackboard ('dataset_handle' kind)
    let bb_resp = dispatcher
        .handle_request(ApiRequest {
            id: "bb_ds".into(),
            method: "v1.blackboard.artifacts.publish".into(),
            params: serde_json::json!({
                "kind": "dataset_handle",
                "title": "Momentum Alpha Columnar Bars",
                "summary": "6-bar Gold stage CCF1 dataset",
                "content": serde_json::to_string(&ds_json["dataset"]).unwrap(),
            }),
        })
        .await;
    assert!(bb_resp.is_success(), "{:?}", bb_resp.error);

    // 3. Execute vectorized columnar scan over dataset_id (runs via sidecar worker or verified fallback)
    let scan_resp = dispatcher
        .handle_request(ApiRequest {
            id: "scan_ccf1".into(),
            method: "v1.quant.worker.columnar_scan".into(),
            params: serde_json::json!({ "dataset_id": urr_str }),
        })
        .await;
    assert!(scan_resp.is_success(), "{:?}", scan_resp.error);
    let scan_out = scan_resp.result.unwrap();
    assert_eq!(scan_out["summary"]["row_count"], 6);
    assert!(scan_out["summary"]["total_return"].as_f64().unwrap() > 0.0);

    // 4. Verify Quant PIT Fundamentals & Fenced Paper/Live Ledger RPCs
    let fund_save = dispatcher
        .handle_request(ApiRequest {
            id: "f_save".into(),
            method: "v1.quant.fundamentals.save".into(),
            params: serde_json::json!({
                "venue": "nasdaq",
                "market_kind": "us_equity",
                "symbol": "NVDA",
                "period_end": 1_710_000_000,
                "available_at": 1_712_000_000,
                "revenue": "26044000000.0",
            }),
        })
        .await;
    assert!(fund_save.is_success(), "{:?}", fund_save.error);

    let pit_before = dispatcher
        .handle_request(ApiRequest {
            id: "f_pit_before".into(),
            method: "v1.quant.fundamentals.list_pit".into(),
            params: serde_json::json!({
                "venue": "nasdaq",
                "market_kind": "us_equity",
                "symbol": "NVDA",
                "as_of_ts": 1_711_000_000,
            }),
        })
        .await
        .result
        .unwrap();
    assert_eq!(pit_before["fundamentals"].as_array().unwrap().len(), 0);

    let ledger_append = dispatcher
        .handle_request(ApiRequest {
            id: "l_app".into(),
            method: "v1.quant.ledger.append_fenced".into(),
            params: serde_json::json!({
                "venue": "binance",
                "market_kind": "perp_swap",
                "asset_class": "crypto",
                "symbol": "BTC/USDT",
                "account_mode": "paper",
                "client_order_id": "ord_wave5_1",
                "fencing_epoch": 3,
                "side": "buy",
                "price": "69100.25",
                "quantity": "0.5",
                "fee": "17.2750625",
                "fee_currency": "USDT",
            }),
        })
        .await;
    assert!(ledger_append.is_success(), "{:?}", ledger_append.error);

    let counts = dispatcher
        .handle_request(ApiRequest {
            id: "l_cnt".into(),
            method: "v1.quant.ledger.count_fenced".into(),
            params: serde_json::json!({ "venue": "binance" }),
        })
        .await
        .result
        .unwrap();
    assert_eq!(counts["paper_count"], 1);
    assert_eq!(counts["live_count"], 0);

    // 5. Quant OrderedPriceLevelIndex O(log N + K) register + match_tick + clear
    let reg = dispatcher
        .handle_request(ApiRequest {
            id: "lvl_reg".into(),
            method: "v1.quant.levels.register".into(),
            params: serde_json::json!({
                "venue": "binance",
                "market_kind": "perp_swap",
                "asset_class": "crypto",
                "symbol": "BTC/USDT",
                "trigger_id": "tp_btcusdt_72k",
                "strategy_id": "strat_grid_1",
                "kind": "take_profit",
                "trigger_price": "72000.0",
                "quantity": "0.25",
                "fencing_epoch": 3,
            }),
        })
        .await;
    assert!(reg.is_success(), "{:?}", reg.error);
    assert_eq!(reg.result.unwrap()["total_levels"], 1);

    let tick = dispatcher
        .handle_request(ApiRequest {
            id: "lvl_tick".into(),
            method: "v1.quant.levels.match_tick".into(),
            params: serde_json::json!({
                "venue": "binance",
                "market_kind": "perp_swap",
                "asset_class": "crypto",
                "symbol": "BTC/USDT",
                "prev_price": "70500.0",
                "next_price": "72500.0",
            }),
        })
        .await;
    assert!(tick.is_success(), "{:?}", tick.error);
    let tick_res = tick.result.unwrap();
    assert_eq!(tick_res["fired"].as_array().unwrap().len(), 1);
    assert_eq!(tick_res["fired"][0]["trigger_id"], "tp_btcusdt_72k");
    assert_eq!(tick_res["remaining_levels"], 0);

    // 6. Research rebuildable CVI1 vector index upsert -> search -> clear_indexes
    for (id, method, comp) in [
        ("ins_r", "packages.install", "research"),
        ("en_r", "packages.enable", "research"),
        ("ins_c", "packages.install", "coding"),
        ("en_c", "packages.enable", "coding"),
    ] {
        let r = dispatcher
            .handle_request(ApiRequest {
                id: id.into(),
                method: method.into(),
                params: serde_json::json!({ "component_id": comp, "version": "0.1.0" }),
            })
            .await;
        assert!(r.is_success(), "{method}({comp}): {:?}", r.error);
    }

    let upsert = dispatcher
        .handle_request(ApiRequest {
            id: "vec_up".into(),
            method: "v1.research.index.upsert_vectors".into(),
            params: serde_json::json!({
                "index_id": "passages_v1",
                "entries": [
                    { "id": "p_attention", "vector": [1.0, 0.0, 0.0] },
                    { "id": "p_rlhf", "vector": [0.0, 1.0, 0.0] },
                ],
            }),
        })
        .await;
    assert!(upsert.is_success(), "{:?}", upsert.error);
    assert_eq!(upsert.result.unwrap()["total_vectors"], 2);

    let search = dispatcher
        .handle_request(ApiRequest {
            id: "vec_q".into(),
            method: "v1.research.index.search_vectors".into(),
            params: serde_json::json!({
                "index_id": "passages_v1",
                "query": [0.95, 0.05, 0.0],
                "top_k": 1,
            }),
        })
        .await;
    assert!(search.is_success(), "{:?}", search.error);
    let hits = search.result.unwrap()["hits"].as_array().unwrap().clone();
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0]["id"], "p_attention");

    let clear_idx = dispatcher
        .handle_request(ApiRequest {
            id: "vec_clr".into(),
            method: "v1.datasets.clear_indexes".into(),
            params: serde_json::json!({ "workbench_id": "research" }),
        })
        .await;
    assert!(clear_idx.is_success(), "{:?}", clear_idx.error);
    assert!(
        clear_idx.result.unwrap()["reclaimed_bytes"]
            .as_u64()
            .unwrap()
            > 0
    );

    // 6b. Research deterministic rebuild_from_sources restores rebuildable CVI1 index offline
    let save_src = dispatcher
        .handle_request(ApiRequest {
            id: "src_1".into(),
            method: "v1.research.sources.save".into(),
            params: serde_json::json!({
                "id": "src_attn_1",
                "title": "Attention Is All You Need",
                "source_type": "paper",
                "authors": ["Vaswani et al."],
                "content_hash": "attn_hash_1",
                "verified": false,
                "created_at": 1_700_000_000,
                "abstract_text": "Transformer self-attention architecture eliminates recurrence.",
            }),
        })
        .await;
    assert!(save_src.is_success(), "{:?}", save_src.error);
    let rebuild = dispatcher
        .handle_request(ApiRequest {
            id: "vec_reb".into(),
            method: "v1.research.index.rebuild_from_sources".into(),
            params: serde_json::json!({ "index_id": "passages_v1" }),
        })
        .await;
    assert!(rebuild.is_success(), "{:?}", rebuild.error);
    let reb_out = rebuild.result.unwrap();
    assert!(reb_out["total_vectors"].as_u64().unwrap() >= 1);
    assert!(reb_out["bytes"].as_u64().unwrap() > 0);

    // 6c. Package inventory reports 4-tier storage breakdown (sqlite_bytes, dataset_bytes, index_bytes, quota_bytes)
    let inv = dispatcher
        .handle_request(ApiRequest {
            id: "inv_4tier".into(),
            method: "packages.list_inventory".into(),
            params: serde_json::json!({}),
        })
        .await;
    assert!(inv.is_success(), "{:?}", inv.error);
    let research_item = inv.result.unwrap()["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|it| it["component_id"] == "research")
        .cloned()
        .expect("research item in inventory");
    assert!(research_item["index_bytes"].as_u64().unwrap() > 0);
    assert!(research_item["quota_bytes"].as_u64().unwrap() > 0);

    // 7. Coding isolated wb_coding.sqlite created on enable and purged to 0 bytes on uninstall
    assert!(
        temp.path().join("workbenches/wb_coding.sqlite").is_file(),
        "Enabling coding must initialize isolated wb_coding.sqlite"
    );
    let purge_c = dispatcher
        .handle_request(ApiRequest {
            id: "un_c".into(),
            method: "packages.uninstall".into(),
            params: serde_json::json!({ "component_id": "coding", "purge_data": true }),
        })
        .await;
    assert!(purge_c.is_success(), "{:?}", purge_c.error);
    assert!(
        !temp.path().join("workbenches/wb_coding.sqlite").exists(),
        "Purging coding must completely remove wb_coding.sqlite"
    );
}
