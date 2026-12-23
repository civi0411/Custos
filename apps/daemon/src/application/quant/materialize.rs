//! Quant Data Pod — `QTS2` Shard Persistence & Point-in-Time (`PIT`) Factor Frame Materializer
//!
//! Joins `quant_universe_snapshots` (as-of `T`), `.qts2` monthly OHLCV columnar shards
//! (with 28-byte zone-map skip), recursive-descent `FactorExpr` AST signals, and bi-temporal
//! `quant_fundamental_snapshots` (`available_at <= bar_ts`) into a sealed `CCF1` `DatasetHandle`.

use std::collections::BTreeMap;
use std::path::Path;

use chrono::{Datelike, TimeZone, Utc};
use custos_contracts::pipeline::{
    BiTemporalWindow, ColumnData, ColumnarFrame, FixedDecimal, NamedColumn, PipelineStage,
    FIXED_DECIMAL_SCALE,
};
use custos_storage::ArtifactLineageEdgeRow;
use custos_workbench_quant::services::{GetMarketBarsRequest, MarketService, OhlcvBarDto};
use custos_workbench_quant::{
    FactorExpr, InstrumentKey, OhlcvBar, Qts2Shard, VenueMarketKind, QTS2_COL_ALL,
};

use crate::api::*;

fn normalize_ts_ms(ts: i64) -> i64 {
    if ts.abs() < 100_000_000_000 {
        ts.saturating_mul(1_000)
    } else {
        ts
    }
}

fn f64_to_fixed(v: f64) -> FixedDecimal {
    if !v.is_finite() {
        return FixedDecimal::ZERO;
    }
    FixedDecimal::from_scaled((v * (FIXED_DECIMAL_SCALE as f64)).round() as i128)
}

fn fixed_to_f64(raw_scaled: i128) -> f64 {
    (raw_scaled as f64) / (FIXED_DECIMAL_SCALE as f64)
}

fn yyyy_mm_for_ms(ts_ms: i64) -> String {
    Utc.timestamp_millis_opt(ts_ms)
        .single()
        .map(|dt| format!("{:04}-{:02}", dt.year(), dt.month()))
        .unwrap_or_else(|| "1970-01".to_string())
}

/// Appends/upserts OHLCV bars into monthly `<pod_dir>/market_series/<venue>/<symbol>/<tf>/<YYYY-MM>.qts2` strips.
pub(crate) fn persist_qts2_bars(
    pod_dir: &Path,
    venue: &str,
    symbol: &str,
    timeframe: &str,
    bars: &[OhlcvBarDto],
) -> Result<usize, String> {
    let mut by_month: BTreeMap<String, Vec<&OhlcvBarDto>> = BTreeMap::new();
    for bar in bars {
        let ym = yyyy_mm_for_ms(normalize_ts_ms(bar.timestamp));
        by_month.entry(ym).or_default().push(bar);
    }
    let mut shards_written = 0usize;
    for (ym, mut month_bars) in by_month {
        month_bars.sort_by_key(|b| normalize_ts_ms(b.timestamp));
        let rel = Qts2Shard::partition_rel_path(venue, symbol, timeframe, &ym);
        let full_path = pod_dir.join(rel);
        if let Some(parent) = full_path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let mut merged: BTreeMap<
            i64,
            (
                FixedDecimal,
                FixedDecimal,
                FixedDecimal,
                FixedDecimal,
                FixedDecimal,
            ),
        > = BTreeMap::new();
        if full_path.is_file() {
            if let Ok(bytes) = std::fs::read(&full_path) {
                if let Ok(Some(existing)) = Qts2Shard::decode_projected(&bytes, None, QTS2_COL_ALL)
                {
                    for i in 0..existing.ts_ms.len() {
                        merged.insert(
                            existing.ts_ms[i],
                            (
                                FixedDecimal::from_scaled(existing.open[i]),
                                FixedDecimal::from_scaled(existing.high[i]),
                                FixedDecimal::from_scaled(existing.low[i]),
                                FixedDecimal::from_scaled(existing.close[i]),
                                FixedDecimal::from_scaled(existing.volume[i]),
                            ),
                        );
                    }
                }
            }
        }
        for b in month_bars {
            merged.insert(
                normalize_ts_ms(b.timestamp),
                (
                    f64_to_fixed(b.open),
                    f64_to_fixed(b.high),
                    f64_to_fixed(b.low),
                    f64_to_fixed(b.close),
                    f64_to_fixed(b.volume),
                ),
            );
        }
        let mut shard = Qts2Shard::default();
        for (ts_ms, (o, h, l, c, v)) in merged {
            shard
                .append_bar(ts_ms, o, h, l, c, v)
                .map_err(|e| e.to_string())?;
        }
        let tmp = full_path.with_extension("qts2.tmp");
        std::fs::write(&tmp, shard.encode_qts2()).map_err(|e| e.to_string())?;
        std::fs::rename(&tmp, &full_path).map_err(|e| e.to_string())?;
        shards_written += 1;
    }
    Ok(shards_written)
}

/// Scans monthly `.qts2` shards using 28-byte zone-map pruning, returning `(bars, scanned_shards, skipped_shards)`.
pub(crate) fn scan_qts2_bars(
    pod_dir: &Path,
    venue: &str,
    symbol: &str,
    timeframe: &str,
    range_ms: Option<(i64, i64)>,
) -> (Vec<OhlcvBar>, usize, usize) {
    let sample_rel = Qts2Shard::partition_rel_path(venue, symbol, timeframe, "1970-01");
    let Some(dir_rel) = Path::new(&sample_rel).parent() else {
        return (Vec::new(), 0, 0);
    };
    let shard_dir = pod_dir.join(dir_rel);
    let Ok(entries) = std::fs::read_dir(&shard_dir) else {
        return (Vec::new(), 0, 0);
    };
    let mut files: Vec<_> = entries
        .filter_map(Result::ok)
        .map(|e| e.path())
        .filter(|p| p.extension().and_then(|s| s.to_str()) == Some("qts2"))
        .collect();
    files.sort();

    let mut out = Vec::new();
    let mut scanned = 0usize;
    let mut skipped = 0usize;
    for path in files {
        let Ok(bytes) = std::fs::read(&path) else {
            continue;
        };
        if let Some((s, e)) = range_ms {
            if let Ok(zm) = Qts2Shard::inspect_zone_map(&bytes) {
                if !zm.overlaps(s, e) {
                    skipped += 1;
                    continue;
                }
            }
        }
        if let Ok(Some(shard)) = Qts2Shard::decode_projected(&bytes, range_ms, QTS2_COL_ALL) {
            scanned += 1;
            for i in 0..shard.ts_ms.len() {
                let ts_ms = shard.ts_ms[i];
                if let Some((s, e)) = range_ms {
                    if ts_ms < s || ts_ms > e {
                        continue;
                    }
                }
                out.push(OhlcvBar::new(
                    ts_ms / 1_000,
                    fixed_to_f64(shard.open[i]),
                    fixed_to_f64(shard.high[i]),
                    fixed_to_f64(shard.low[i]),
                    fixed_to_f64(shard.close[i]),
                    fixed_to_f64(shard.volume[i]),
                ));
            }
        }
    }
    (out, scanned, skipped)
}

impl LocalApiDispatcher {
    pub(crate) async fn handle_quant_materialize(&self, req: ApiRequest) -> ApiResponse {
        let repo = match self.open_quant_pit_repo() {
            Ok(r) => r,
            Err(e) => return ApiResponse::error(req.id, e),
        };
        let ds_store = match self.open_dataset_store_for("quant") {
            Ok(s) => s,
            Err(e) => return ApiResponse::error(req.id, e.to_string()),
        };

        let formula = req
            .params
            .get("formula")
            .and_then(|v| v.as_str())
            .unwrap_or("close / delay(close, 2) - 1");
        let factor_expr = match FactorExpr::parse(formula) {
            Ok(f) => f,
            Err(e) => return ApiResponse::error(req.id, e.to_string()),
        };
        let as_of_ts = req
            .params
            .get("as_of_ts")
            .and_then(|v| v.as_i64())
            .unwrap_or_else(|| Utc::now().timestamp());
        let start_ts = req
            .params
            .get("start_ts")
            .and_then(|v| v.as_i64())
            .unwrap_or(0);
        let venue = req
            .params
            .get("venue")
            .and_then(|v| v.as_str())
            .unwrap_or("NASDAQ");
        let timeframe = req
            .params
            .get("timeframe")
            .and_then(|v| v.as_str())
            .unwrap_or("1d");
        let kind_str = req
            .params
            .get("market_kind")
            .or_else(|| req.params.get("market"))
            .and_then(|v| v.as_str())
            .unwrap_or("us_equity");
        let market_kind =
            VenueMarketKind::from_str_strict(kind_str).unwrap_or(VenueMarketKind::UsEquity);
        let asset_class = req
            .params
            .get("asset_class")
            .and_then(|v| v.as_str())
            .unwrap_or("equity");

        let mut symbols: Vec<String> = Vec::new();
        if let Some(code) = req.params.get("universe_code").and_then(|v| v.as_str()) {
            if let Ok(Some(u)) = repo.get_universe_as_of(code, as_of_ts) {
                symbols = u.symbols;
            }
        }
        if symbols.is_empty() {
            if let Some(arr) = req.params.get("symbols").and_then(|v| v.as_array()) {
                symbols = arr
                    .iter()
                    .filter_map(|v| v.as_str().map(str::to_string))
                    .collect();
            }
        }
        if symbols.is_empty() {
            return ApiResponse::error(
                req.id,
                "No symbols resolved from universe_code or symbols parameter",
            );
        }

        let range_ms = Some((normalize_ts_ms(start_ts), normalize_ts_ms(as_of_ts)));
        let mut col_ts = Vec::new();
        let mut col_sym = Vec::new();
        let mut col_close = Vec::new();
        let mut col_factor = Vec::new();
        let mut col_rev = Vec::new();
        let mut total_scanned = 0usize;
        let mut total_skipped = 0usize;

        for sym in &symbols {
            let (mut bars, scanned, skipped) =
                scan_qts2_bars(ds_store.pod_dir(), venue, sym, timeframe, range_ms);
            total_scanned += scanned;
            total_skipped += skipped;

            if bars.is_empty() {
                if let Some(quant_arc) = self.quant_port() {
                    if let Ok(dtos) = MarketService::get_market_bars(
                        GetMarketBarsRequest {
                            symbol: sym.clone(),
                            timeframe: timeframe.to_string(),
                            limit: 5_000,
                        },
                        quant_arc.as_ref(),
                    )
                    .await
                    {
                        bars = dtos
                            .into_iter()
                            .map(|d| {
                                let ts_sec = normalize_ts_ms(d.timestamp) / 1_000;
                                OhlcvBar::new(ts_sec, d.open, d.high, d.low, d.close, d.volume)
                            })
                            .filter(|b| b.timestamp >= start_ts && b.timestamp <= as_of_ts)
                            .collect();
                    }
                }
            }
            bars.sort_by_key(|b| b.timestamp);

            let inst = InstrumentKey::new(venue, market_kind, asset_class, sym, sym).ok();
            let pit_funds = inst
                .as_ref()
                .and_then(|ik| repo.list_fundamentals_pit(ik, as_of_ts).ok())
                .unwrap_or_default();

            for idx in 0..bars.len() {
                let bar_ts = bars[idx].timestamp;
                let score = factor_expr.eval_at(idx, &bars).unwrap_or(0.0);
                // Strict Point-in-Time as-of join: latest fundamental disclosed on or before `bar_ts`!
                let latest_rev = pit_funds
                    .iter()
                    .filter(|f| f.window.available_at <= bar_ts)
                    .max_by_key(|f| (f.window.available_at, f.window.valid_at))
                    .and_then(|f| f.revenue)
                    .map(|fd| fixed_to_f64(fd.raw_scaled()))
                    .unwrap_or(0.0);

                col_ts.push(bar_ts);
                col_sym.push(sym.clone());
                col_close.push(bars[idx].close);
                col_factor.push(score);
                col_rev.push(latest_rev);
            }
        }

        let frame = match ColumnarFrame::new(vec![
            NamedColumn {
                name: "timestamp".into(),
                data: ColumnData::Int64(col_ts),
            },
            NamedColumn {
                name: "symbol".into(),
                data: ColumnData::Text(col_sym),
            },
            NamedColumn {
                name: "close".into(),
                data: ColumnData::Float64(col_close),
            },
            NamedColumn {
                name: "factor_score".into(),
                data: ColumnData::Float64(col_factor),
            },
            NamedColumn {
                name: "pit_revenue".into(),
                data: ColumnData::Float64(col_rev),
            },
        ]) {
            Ok(f) => f,
            Err(e) => return ApiResponse::error(req.id, e.to_string()),
        };

        let ds_id = req
            .params
            .get("dataset_id")
            .and_then(|v| v.as_str())
            .filter(|s| !s.trim().is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| custos_contracts::new_id("pit_frame"));
        let window = BiTemporalWindow::try_new(start_ts, as_of_ts).ok();
        let handle =
            match ds_store.write_columnar_frame(&ds_id, PipelineStage::Gold, window, &frame) {
                Ok(h) => h,
                Err(e) => return ApiResponse::error(req.id, e.to_string()),
            };

        if let Some(ref store) = self.kernel.sqlite_store {
            let child_urr = handle.urr.to_uri();
            let parent_urr = format!(
                "urr://quant/qts2/{}_{}#pit_{}",
                venue.to_ascii_lowercase(),
                timeframe,
                as_of_ts
            );
            let _ = store
                .sovereign_spine()
                .record_lineage_edge(&ArtifactLineageEdgeRow {
                    id: custos_contracts::new_id("lin"),
                    child_urr,
                    parent_urr,
                    run_id: req
                        .params
                        .get("run_id")
                        .and_then(|v| v.as_str())
                        .map(str::to_string),
                    workbench_id: Some("quant".into()),
                    workspace_id: req
                        .params
                        .get("workspace_id")
                        .and_then(|v| v.as_str())
                        .map(str::to_string),
                    edge_kind: "pit_factor_materialized".into(),
                    created_at: Utc::now().timestamp(),
                });
        }

        ApiResponse::success(
            req.id,
            serde_json::json!({
                "urr": handle.urr.to_uri(),
                "dataset_handle": handle,
                "row_count": frame.row_count,
                "qts2_shards_scanned": total_scanned,
                "qts2_shards_skipped": total_skipped,
            }),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_wave_p3_p4_qts2_pit_materialize_conv_archive_and_hot_backup() {
        let temp = tempfile::tempdir().unwrap();
        let db_path = temp.path().join("custos.db");
        let store = std::sync::Arc::new(
            custos_storage::SqliteTaskStore::new(db_path.to_str().unwrap()).unwrap(),
        );
        store
            .packages()
            .commit_installed("quant", "0.1.0", "any", None, "packages/quant/0.1.0")
            .unwrap();
        let service = std::sync::Arc::new(custos_engine::TaskService::new(store.clone()));
        let sessions = std::sync::Arc::new(custos_engine::session::SessionManager::with_store(
            store.clone(),
        ));
        let bridge = std::sync::Arc::new(custos_engine::bridge::BridgeService::new(
            sessions.clone(),
            service.clone(),
        ));
        let dispatcher =
            LocalApiDispatcher::new(service, sessions, bridge).with_sqlite_store(store);
        dispatcher.activate_workbench_resources("quant").unwrap();

        let jan_ts = 1_704_067_200_i64; // 2024-01-01
        let mar_ts = 1_709_251_200_i64; // 2024-03-01
        let ingest = dispatcher
            .handle_request(ApiRequest::new(
                "qts2_ing",
                METHOD_QUANT_MARKET_BARS_INGEST,
                serde_json::json!({
                    "symbol": "AAPL",
                    "timeframe": "1d",
                    "venue": "NASDAQ",
                    "bars": [
                        { "timestamp": jan_ts, "open": 180.0, "high": 182.0, "low": 179.0, "close": 181.0, "volume": 1000.0 },
                        { "timestamp": jan_ts + 86400, "open": 181.0, "high": 184.0, "low": 180.0, "close": 183.0, "volume": 1100.0 },
                        { "timestamp": mar_ts, "open": 190.0, "high": 192.0, "low": 189.0, "close": 191.0, "volume": 1200.0 }
                    ]
                }),
            ))
            .await;
        assert!(ingest.is_success(), "{:?}", ingest.error);
        assert_eq!(ingest.result.unwrap()["qts2_shards"], 2);

        let _ = dispatcher
            .handle_request(ApiRequest::new(
                "u1",
                "v1.quant.universe.save",
                serde_json::json!({
                    "universe_code": "US_TECH",
                    "market": "USStock",
                    "snapshot_ts": jan_ts,
                    "symbols": ["AAPL"]
                }),
            ))
            .await;
        let _ = dispatcher
            .handle_request(ApiRequest::new(
                "f1",
                "v1.quant.fundamentals.save",
                serde_json::json!({
                    "venue": "NASDAQ",
                    "market_kind": "us_equity",
                    "symbol": "AAPL",
                    "period_end": jan_ts,
                    "available_at": mar_ts,
                    "revenue": "95000000000"
                }),
            ))
            .await;

        let mat = dispatcher
            .handle_request(ApiRequest::new(
                "mat1",
                "v1.quant.pit.materialize_factor_frame",
                serde_json::json!({
                    "universe_code": "US_TECH",
                    "venue": "NASDAQ",
                    "timeframe": "1d",
                    "formula": "close - delay(close, 1)",
                    "start_ts": jan_ts,
                    "as_of_ts": jan_ts + 5 * 86400
                }),
            ))
            .await;
        assert!(mat.is_success(), "{:?}", mat.error);
        let mat_res = mat.result.unwrap();
        assert_eq!(mat_res["row_count"], 2);
        assert_eq!(mat_res["qts2_shards_scanned"], 1);
        assert_eq!(mat_res["qts2_shards_skipped"], 1);
        let urr = mat_res["urr"].as_str().unwrap();
        assert!(urr.starts_with("urr://quant/dataset/"));
        let edges = dispatcher
            .kernel
            .sqlite_store
            .as_ref()
            .unwrap()
            .sovereign_spine()
            .list_lineage_edges_for_urr(urr)
            .unwrap();
        assert_eq!(edges.len(), 1);

        let sess = dispatcher
            .handle_request(ApiRequest::new(
                "s_new",
                "v1.sessions.create",
                serde_json::json!({ "mode": "assisted" }),
            ))
            .await
            .result
            .unwrap();
        let sid = sess["id"].as_str().unwrap();
        let _ = dispatcher
            .handle_request(ApiRequest::new(
                "s_msg",
                "v1.sessions.message",
                serde_json::json!({
                    "session_id": sid,
                    "role": "user",
                    "content": "Deploy sovereign_qts2_shard_canary_token for latency benchmark"
                }),
            ))
            .await;
        let recalled = dispatcher
            .kernel
            .sqlite_store
            .as_ref()
            .unwrap()
            .conv_archive()
            .search_live_branch(sid, "sovereign_qts2_shard_canary_token", None, 5)
            .unwrap();
        assert_eq!(recalled.len(), 1);

        let backup_dir = temp.path().join("hot_backup_snap");
        let bkp = dispatcher
            .handle_request(ApiRequest::new(
                "bkp1",
                "v1.system.backup.export",
                serde_json::json!({ "destination_dir": backup_dir.to_string_lossy() }),
            ))
            .await;
        assert!(bkp.is_success(), "{:?}", bkp.error);
        assert!(backup_dir.join("custos.db").is_file());
        assert!(backup_dir.join("manifest.json").is_file());
    }
}
