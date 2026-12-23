use super::fixtures::setup_quant_env;
use crate::api::*;

#[tokio::test]
async fn test_quant_backtest_submit_and_tearsheet_get() {
    let (dispatcher, task_id) = setup_quant_env().await;

    let req = ApiRequest {
        id: "backtest_submit".into(),
        method: METHOD_QUANT_BACKTEST_SUBMIT.into(),
        params: serde_json::json!({
            "strategy_id": "strat_momentum_1",
            "task_id": task_id,
            "formula": "ts_rank(close / delay(close, 5), 20)",
            "annualized_sharpe": 1.85,
            "max_drawdown": 0.12,
            "total_return": 0.35,
            "trials_count": 25,
            "sample_length": 252,
            "volatility": 0.16,
            "win_rate": 0.58,
        }),
    };

    let resp = dispatcher.handle_request(req).await;
    assert!(resp.is_success(), "{:?}", resp.error);
    let sheet = resp.result.unwrap();

    assert_eq!(sheet["strategy_id"], "strat_momentum_1");
    assert_eq!(sheet["annualized_sharpe"], 1.85);
    assert!(sheet["deflated_sharpe"].as_f64().unwrap() > 0.0);
    assert!((sheet["calmar_ratio"].as_f64().unwrap() - (0.35 / 0.12)).abs() < 1e-4);

    // Retrieve tearsheet via GET endpoint
    let get_req = ApiRequest {
        id: "tearsheet_get".into(),
        method: METHOD_QUANT_TEARSHEET_GET.into(),
        params: serde_json::json!({
            "strategy_id": "strat_momentum_1",
            "task_id": task_id,
        }),
    };

    let get_resp = dispatcher.handle_request(get_req).await;
    assert!(get_resp.is_success(), "{:?}", get_resp.error);
    let fetched = get_resp.result.unwrap();
    assert_eq!(fetched["strategy_id"], "strat_momentum_1");
    assert_eq!(fetched["annualized_sharpe"], 1.85);
    assert!(
        (fetched["deflated_sharpe"].as_f64().unwrap() - sheet["deflated_sharpe"].as_f64().unwrap())
            .abs()
            < 1e-12
    );
}

#[tokio::test]
async fn test_quant_backtest_lookahead_bias_rejection() {
    let (dispatcher, task_id) = setup_quant_env().await;

    let req = ApiRequest {
        id: "backtest_submit_leak".into(),
        method: METHOD_QUANT_BACKTEST_SUBMIT.into(),
        params: serde_json::json!({
            "strategy_id": "strat_leaky",
            "task_id": task_id,
            "formula": "close.shift(-1) / close",
            "annualized_sharpe": 3.5,
            "max_drawdown": 0.02,
            "total_return": 1.5,
        }),
    };

    let resp = dispatcher.handle_request(req).await;
    assert!(
        !resp.is_success(),
        "Must reject formulas with lookahead bias"
    );
    assert!(resp.error.unwrap().contains("Lookahead bias check failed"));
}

#[tokio::test]
async fn test_quant_pbo_compute_rpc() {
    let (dispatcher, _) = setup_quant_env().await;

    let score_matrix = vec![
        vec![1.5, 2.0, 1.8, 1.2, 0.9, 1.4],
        vec![2.5, 2.2, 2.9, -1.0, -0.5, -0.8],
        vec![0.5, 0.6, 0.4, 0.5, 0.7, 0.6],
        vec![1.2, 1.1, 1.3, 1.4, 1.2, 1.3],
    ];

    let req = ApiRequest {
        id: "pbo_test".into(),
        method: METHOD_QUANT_PBO_COMPUTE.into(),
        params: serde_json::json!({
            "score_matrix": score_matrix,
            "max_combinations": 500,
        }),
    };

    let resp = dispatcher.handle_request(req).await;
    assert!(resp.is_success(), "{:?}", resp.error);
    let res = resp.result.unwrap();

    assert_eq!(res["available"], true);
    assert_eq!(res["samples"], 20);
    let prob = res["probability"].as_f64().unwrap();
    assert!((0.0..=1.0).contains(&prob));
    assert!(!res["logits"].as_array().unwrap().is_empty());
}

#[tokio::test]
async fn pinned_quant_sweep_rejects_changed_candidate_or_market_snapshot() {
    let (dispatcher, _) = setup_quant_env().await;
    let bars = (0..48)
        .map(|i| {
            let close = 100.0 + i as f64 * 0.4 + (i as f64 * 0.35).sin() * 2.5;
            serde_json::json!({
                "timestamp": 1_700_000_000_i64 + i as i64 * 86_400,
                "open": close - 0.5,
                "high": close + 1.2,
                "low": close - 1.0,
                "close": close,
                "volume": 1000.0,
            })
        })
        .collect::<Vec<_>>();
    let ingest = dispatcher
        .handle_request(ApiRequest::new(
            "bars-ingest",
            METHOD_QUANT_MARKET_BARS_INGEST,
            serde_json::json!({"symbol":"PINNED","timeframe":"1d","bars":bars}),
        ))
        .await;
    assert!(ingest.is_success(), "{:?}", ingest.error);

    let base_params = serde_json::json!({
        "strategy_id":"pinned-candidate",
        "symbol":"PINNED",
        "timeframe":"1d",
        "fast_periods":[3,5],
        "slow_periods":[8,12],
        "walk_forward_split":0.7,
        "cost_multipliers":[1.0,2.0]
    });
    let preview = dispatcher
        .handle_request(ApiRequest::new(
            "sweep-preview",
            METHOD_QUANT_SWEEP_RUN,
            base_params.clone(),
        ))
        .await;
    assert!(preview.is_success(), "{:?}", preview.error);
    let preview = preview.result.unwrap();
    for revision in ["dataset_revision", "candidate_revision", "split_revision"] {
        assert!(preview[revision]
            .as_str()
            .is_some_and(|value| value.starts_with("sha256:")));
    }

    let mut pinned = base_params.clone();
    pinned["expected_dataset_revision"] = preview["dataset_revision"].clone();
    pinned["expected_candidate_revision"] = preview["candidate_revision"].clone();
    pinned["expected_split_revision"] = preview["split_revision"].clone();
    let evaluated = dispatcher
        .handle_request(ApiRequest::new(
            "pinned-evaluate",
            METHOD_QUANT_SWEEP_EVALUATE,
            pinned.clone(),
        ))
        .await;
    assert!(evaluated.is_success(), "{:?}", evaluated.error);
    assert_eq!(
        evaluated.result.unwrap()["dataset_revision"],
        preview["dataset_revision"]
    );

    let mut changed_candidate = pinned.clone();
    changed_candidate["fast_periods"] = serde_json::json!([2, 4]);
    let rejected_candidate = dispatcher
        .handle_request(ApiRequest::new(
            "changed-candidate",
            METHOD_QUANT_SWEEP_EVALUATE,
            changed_candidate,
        ))
        .await;
    assert!(rejected_candidate
        .error
        .as_deref()
        .is_some_and(|error| error.contains("candidate revision changed")));

    let mut revised_bars = bars.clone();
    revised_bars[20]["close"] = serde_json::json!(250.0);
    let ingest = dispatcher
        .handle_request(ApiRequest::new(
            "bars-revision",
            METHOD_QUANT_MARKET_BARS_INGEST,
            serde_json::json!({"symbol":"PINNED","timeframe":"1d","bars":revised_bars}),
        ))
        .await;
    assert!(ingest.is_success(), "{:?}", ingest.error);
    let rejected_dataset = dispatcher
        .handle_request(ApiRequest::new(
            "changed-dataset",
            METHOD_QUANT_SWEEP_EVALUATE,
            pinned.clone(),
        ))
        .await;
    assert!(rejected_dataset
        .error
        .as_deref()
        .is_some_and(|error| error.contains("dataset revision changed")));

    let mut holdout_only_revision = bars;
    holdout_only_revision[47]["close"] = serde_json::json!(250.0);
    let ingest = dispatcher
        .handle_request(ApiRequest::new(
            "holdout-only-bars-revision",
            METHOD_QUANT_MARKET_BARS_INGEST,
            serde_json::json!({"symbol":"PINNED","timeframe":"1d","bars":holdout_only_revision}),
        ))
        .await;
    assert!(ingest.is_success(), "{:?}", ingest.error);
    let holdout_isolated = dispatcher
        .handle_request(ApiRequest::new(
            "holdout-remains-private",
            METHOD_QUANT_SWEEP_EVALUATE,
            pinned,
        ))
        .await;
    assert!(
        holdout_isolated.is_success(),
        "{:?}",
        holdout_isolated.error
    );
    assert_eq!(
        holdout_isolated.result.unwrap()["dataset_revision"],
        preview["dataset_revision"]
    );
}
