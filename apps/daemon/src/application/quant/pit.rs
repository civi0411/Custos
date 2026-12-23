//! Point-in-Time Universe, Bi-Temporal Fundamentals, Fenced Ledger & Sidecar Columnar Scan RPCs

use std::str::FromStr;
use std::sync::Arc;
use std::time::Duration;

use crate::api::*;
use custos_contracts::pipeline::FixedDecimal;
use custos_protocol::worker::{WorkerBudget, WorkerOperation};
use custos_workbench_quant::{
    FencedExecutionEvent, FundamentalSnapshot, InstrumentKey, LiveMode, OrderSide, PaperMode,
    QuantRepository, UniverseSnapshot, VenueMarketKind,
};

impl LocalApiDispatcher {
    pub(super) fn open_quant_pit_repo(&self) -> Result<Arc<QuantRepository>, String> {
        if let Ok(guard) = self.workbenches.quant_repo.read() {
            if let Some(repo) = guard.as_ref() {
                return Ok(repo.clone());
            }
        }
        self.activate_workbench_resources("quant")
            .map_err(|error| error.to_string())?;
        if let Ok(guard) = self.workbenches.quant_repo.read() {
            if let Some(repo) = guard.as_ref() {
                return Ok(repo.clone());
            }
        }
        Err("Quant repository is not initialized; ensure SqliteTaskStore is configured".to_string())
    }

    pub(crate) async fn handle_quant_pit(&self, req: ApiRequest) -> ApiResponse {
        match req.method.as_str() {
            "v1.quant.universe.save" => {
                let repo = match self.open_quant_pit_repo() {
                    Ok(r) => r,
                    Err(e) => return ApiResponse::error(req.id, e),
                };
                let code = req
                    .params
                    .get("universe_code")
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let market = req
                    .params
                    .get("market")
                    .and_then(|v| v.as_str())
                    .unwrap_or("USStock");
                let snapshot_ts = req
                    .params
                    .get("snapshot_ts")
                    .and_then(|v| v.as_i64())
                    .unwrap_or(0);
                let symbols: Vec<String> = req
                    .params
                    .get("symbols")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|s| s.as_str().map(String::from))
                            .collect()
                    })
                    .unwrap_or_default();
                let source = req
                    .params
                    .get("source")
                    .and_then(|v| v.as_str())
                    .unwrap_or("public_snapshot");
                let snap = match UniverseSnapshot::new(code, market, snapshot_ts, symbols, source) {
                    Ok(s) => s,
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                };
                match repo.save_universe_snapshot(&snap) {
                    Ok(()) => ApiResponse::success(req.id, serde_json::json!({ "universe": snap })),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.quant.universe.get_as_of" => {
                let repo = match self.open_quant_pit_repo() {
                    Ok(r) => r,
                    Err(e) => return ApiResponse::error(req.id, e),
                };
                let code = req
                    .params
                    .get("universe_code")
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let as_of_ts = req
                    .params
                    .get("as_of_ts")
                    .and_then(|v| v.as_i64())
                    .unwrap_or_else(|| chrono::Utc::now().timestamp());
                match repo.get_universe_as_of(code, as_of_ts) {
                    Ok(universe) => {
                        ApiResponse::success(req.id, serde_json::json!({ "universe": universe }))
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.quant.fundamentals.save" => {
                let repo = match self.open_quant_pit_repo() {
                    Ok(r) => r,
                    Err(e) => return ApiResponse::error(req.id, e),
                };
                let inst = match parse_instrument_from_params(&req.params) {
                    Ok(i) => i,
                    Err(e) => return ApiResponse::error(req.id, e),
                };
                let period_end = req
                    .params
                    .get("period_end")
                    .and_then(|v| v.as_i64())
                    .unwrap_or(0);
                let available_at = req
                    .params
                    .get("available_at")
                    .and_then(|v| v.as_i64())
                    .unwrap_or(-1);
                let parse_dec_field = |name: &str| -> Result<Option<FixedDecimal>, String> {
                    match req.params.get(name).and_then(|v| v.as_str()) {
                        Some(s) if !s.trim().is_empty() => FixedDecimal::from_str(s)
                            .map(Some)
                            .map_err(|e| e.to_string()),
                        _ => Ok(None),
                    }
                };
                let (rev, net, bv, mcap) = match (
                    parse_dec_field("revenue"),
                    parse_dec_field("net_income"),
                    parse_dec_field("book_value"),
                    parse_dec_field("market_cap"),
                ) {
                    (Ok(a), Ok(b), Ok(c), Ok(d)) => (a, b, c, d),
                    (Err(e), _, _, _)
                    | (_, Err(e), _, _)
                    | (_, _, Err(e), _)
                    | (_, _, _, Err(e)) => return ApiResponse::error(req.id, e),
                };
                let source = req
                    .params
                    .get("source")
                    .and_then(|v| v.as_str())
                    .unwrap_or("sec_edgar");
                let meta = req
                    .params
                    .get("metadata_json")
                    .and_then(|v| v.as_str())
                    .unwrap_or("{}");
                let snap = match FundamentalSnapshot::new(
                    inst,
                    period_end,
                    available_at,
                    rev,
                    net,
                    bv,
                    mcap,
                    source,
                    meta,
                ) {
                    Ok(s) => s,
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                };
                match repo.save_fundamental_snapshot(&snap) {
                    Ok(()) => {
                        ApiResponse::success(req.id, serde_json::json!({ "fundamental": snap }))
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.quant.fundamentals.list_pit" => {
                let repo = match self.open_quant_pit_repo() {
                    Ok(r) => r,
                    Err(e) => return ApiResponse::error(req.id, e),
                };
                let inst = match parse_instrument_from_params(&req.params) {
                    Ok(i) => i,
                    Err(e) => return ApiResponse::error(req.id, e),
                };
                let as_of_ts = req
                    .params
                    .get("as_of_ts")
                    .and_then(|v| v.as_i64())
                    .unwrap_or_else(|| chrono::Utc::now().timestamp());
                match repo.list_fundamentals_pit(&inst, as_of_ts) {
                    Ok(items) => {
                        ApiResponse::success(req.id, serde_json::json!({ "fundamentals": items }))
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.quant.ledger.append_fenced" => {
                let repo = match self.open_quant_pit_repo() {
                    Ok(r) => r,
                    Err(e) => return ApiResponse::error(req.id, e),
                };
                let inst = match parse_instrument_from_params(&req.params) {
                    Ok(i) => i,
                    Err(e) => return ApiResponse::error(req.id, e),
                };
                let mode = req
                    .params
                    .get("account_mode")
                    .and_then(|v| v.as_str())
                    .unwrap_or("paper");
                let event_key = req
                    .params
                    .get("event_key")
                    .and_then(|v| v.as_str())
                    .map(String::from)
                    .unwrap_or_else(|| custos_contracts::new_id("qev"));
                let client_order_id = req
                    .params
                    .get("client_order_id")
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let fencing_epoch = req
                    .params
                    .get("fencing_epoch")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(0);
                let side = match req.params.get("side").and_then(|v| v.as_str()) {
                    Some("sell") => OrderSide::Sell,
                    _ => OrderSide::Buy,
                };
                let parse_req_dec = |field: &str| -> Result<FixedDecimal, String> {
                    let s = req
                        .params
                        .get(field)
                        .and_then(|v| v.as_str())
                        .ok_or_else(|| format!("Missing exact decimal string '{field}'"))?;
                    FixedDecimal::from_str(s).map_err(|e| e.to_string())
                };
                let (price, qty, fee) = match (
                    parse_req_dec("price"),
                    parse_req_dec("quantity"),
                    parse_req_dec("fee"),
                ) {
                    (Ok(p), Ok(q), Ok(f)) => (p, q, f),
                    (Err(e), _, _) | (_, Err(e), _) | (_, _, Err(e)) => {
                        return ApiResponse::error(req.id, e);
                    }
                };
                let fee_ccy = req
                    .params
                    .get("fee_currency")
                    .and_then(|v| v.as_str())
                    .unwrap_or("USD");
                let occurred_at = req
                    .params
                    .get("occurred_at")
                    .and_then(|v| v.as_i64())
                    .unwrap_or_else(|| chrono::Utc::now().timestamp());

                let res = if mode.eq_ignore_ascii_case("live") {
                    FencedExecutionEvent::<LiveMode>::new(
                        event_key,
                        inst,
                        client_order_id,
                        fencing_epoch,
                        side,
                        price,
                        qty,
                        fee,
                        fee_ccy,
                        occurred_at,
                    )
                    .and_then(|ev| repo.append_fenced_execution_event(&ev))
                } else {
                    FencedExecutionEvent::<PaperMode>::new(
                        event_key,
                        inst,
                        client_order_id,
                        fencing_epoch,
                        side,
                        price,
                        qty,
                        fee,
                        fee_ccy,
                        occurred_at,
                    )
                    .and_then(|ev| repo.append_fenced_execution_event(&ev))
                };
                match res {
                    Ok(()) => ApiResponse::success(
                        req.id,
                        serde_json::json!({ "status": "recorded", "account_mode": mode }),
                    ),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.quant.ledger.count_fenced" => {
                let repo = match self.open_quant_pit_repo() {
                    Ok(r) => r,
                    Err(e) => return ApiResponse::error(req.id, e),
                };
                let venue = req
                    .params
                    .get("venue")
                    .and_then(|v| v.as_str())
                    .unwrap_or("binance");
                let paper = repo
                    .count_fenced_execution_events::<PaperMode>(venue)
                    .unwrap_or(0);
                let live = repo
                    .count_fenced_execution_events::<LiveMode>(venue)
                    .unwrap_or(0);
                ApiResponse::success(
                    req.id,
                    serde_json::json!({ "venue": venue, "paper_count": paper, "live_count": live }),
                )
            }
            "v1.quant.worker.columnar_scan" => {
                use base64::Engine as _;
                let close_col = req
                    .params
                    .get("close_column")
                    .and_then(|v| v.as_str())
                    .unwrap_or("close");
                let signal_col = req
                    .params
                    .get("signal_column")
                    .and_then(|v| v.as_str())
                    .unwrap_or("signal");
                let ppy = req
                    .params
                    .get("periods_per_year")
                    .and_then(|v| v.as_f64())
                    .unwrap_or(252.0);

                let (ccf1_bytes, ccf1_path) = if let Some(dataset_id) =
                    req.params.get("dataset_id").and_then(|v| v.as_str())
                {
                    let ds_store = match self.open_dataset_store_for("quant") {
                        Ok(s) => s,
                        Err(e) => return ApiResponse::error(req.id, e.to_string()),
                    };
                    use custos_contracts::pipeline::WorkbenchDataPort;
                    let handle = match ds_store.inspect_dataset(dataset_id).await {
                        Ok(Some(h)) => h,
                        Ok(None) => {
                            return ApiResponse::error(
                                req.id,
                                format!("Dataset '{dataset_id}' not found"),
                            );
                        }
                        Err(e) => return ApiResponse::error(req.id, e.to_string()),
                    };
                    let path = ds_store
                        .dataset_file_path(dataset_id)
                        .ok()
                        .flatten()
                        .map(|p| p.to_string_lossy().to_string());
                    // Zero-copy handoff: when path is available on disk, pass path directly to worker
                    // instead of reading and hashing the entire file a second time in daemon RAM.
                    let bytes = if path.is_some() {
                        Vec::new()
                    } else {
                        match ds_store.read_verified_bytes(&handle) {
                            Ok(b) => b,
                            Err(e) => return ApiResponse::error(req.id, e.to_string()),
                        }
                    };
                    (bytes, path)
                } else if let Some(frame_val) = req.params.get("frame") {
                    match serde_json::from_value::<custos_contracts::pipeline::ColumnarFrame>(
                        frame_val.clone(),
                    ) {
                        Ok(f) => (f.encode_ccf1(), None),
                        Err(e) => return ApiResponse::error(req.id, format!("Invalid frame: {e}")),
                    }
                } else {
                    return ApiResponse::error(req.id, "Missing 'dataset_id' or 'frame'");
                };

                let payload = if let Some(ref p) = ccf1_path {
                    serde_json::json!({
                        "ccf1_path": p,
                        "close_column": close_col,
                        "signal_column": signal_col,
                        "periods_per_year": ppy,
                    })
                } else {
                    serde_json::json!({
                        "ccf1_base64": base64::engine::general_purpose::STANDARD.encode(&ccf1_bytes),
                        "close_column": close_col,
                        "signal_column": signal_col,
                        "periods_per_year": ppy,
                    })
                };
                let op = WorkerOperation::new(
                    custos_contracts::new_id("wop"),
                    "quant",
                    "0.1.0",
                    "quant.columnar_backtest_scan",
                    payload,
                    WorkerBudget::default(),
                );
                let pkg_dir = self.kernel.sqlite_store.as_deref().and_then(|s| {
                    crate::application::packs::WorkbenchWorkerSupervisor::resolve_installed_package_dir(
                        s, "quant",
                    )
                });

                if let Ok(obs) = self
                    .workbenches
                    .worker_supervisor
                    .invoke(op, pkg_dir.as_deref(), Duration::from_secs(15))
                    .await
                {
                    if obs.success {
                        return ApiResponse::success(
                            req.id,
                            serde_json::json!({
                                "executed_in": "sidecar_worker",
                                "wall_ms": obs.resource_usage.wall_ms,
                                "summary": obs.output,
                            }),
                        );
                    }
                    return ApiResponse::error(
                        req.id,
                        obs.error.unwrap_or_else(|| "Worker scan failed".into()),
                    );
                }

                // Fallback when sidecar binary is absent in unit-test environments
                let fallback_bytes = if ccf1_bytes.is_empty() {
                    match ccf1_path
                        .as_deref()
                        .ok_or_else(|| {
                            std::io::Error::new(std::io::ErrorKind::NotFound, "missing ccf1 path")
                        })
                        .and_then(std::fs::read)
                    {
                        Ok(b) => b,
                        Err(e) => return ApiResponse::error(req.id, e.to_string()),
                    }
                } else {
                    ccf1_bytes
                };
                match custos_contracts::pipeline::ColumnarFrame::decode_ccf1(&fallback_bytes)
                    .and_then(|f| f.vectorized_backtest_and_ic(close_col, signal_col, ppy))
                {
                    Ok(summary) => ApiResponse::success(
                        req.id,
                        serde_json::json!({
                            "executed_in": "in_process_fallback",
                            "summary": summary,
                        }),
                    ),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            other => ApiResponse::error(req.id, format!("Unknown quant PIT method: {other}")),
        }
    }
}

pub(super) fn parse_instrument_from_params(
    params: &serde_json::Value,
) -> Result<InstrumentKey, String> {
    let venue = params
        .get("venue")
        .and_then(|v| v.as_str())
        .unwrap_or("nasdaq");
    let kind_str = params
        .get("market_kind")
        .and_then(|v| v.as_str())
        .unwrap_or("us_equity");
    let kind = VenueMarketKind::from_str_strict(kind_str).map_err(|e| e.to_string())?;
    let asset_class = params
        .get("asset_class")
        .and_then(|v| v.as_str())
        .unwrap_or("equity");
    let symbol = params
        .get("symbol")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Missing 'symbol' parameter".to_string())?;
    let venue_id = params
        .get("venue_instrument_id")
        .and_then(|v| v.as_str())
        .unwrap_or(symbol);
    InstrumentKey::new(venue, kind, asset_class, venue_id, symbol).map_err(|e| e.to_string())
}
