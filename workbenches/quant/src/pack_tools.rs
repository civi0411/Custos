//! Quant Domain Pack tool declarations & governed tool execution (`<= 600` LOC guard).

use std::str::FromStr;

use crate::contracts::QuantPort;
use crate::domain::{
    calculate_dsr, calculate_pbo_cscv, detect_lookahead_bias, FundamentalSnapshot, InstrumentKey,
    UniverseSnapshot, VenueMarketKind,
};
use crate::ports::{is_crypto_market_symbol, PublicMarketFeedPort};
use crate::services::dto::*;
use crate::services::{BacktestService, MarketService, OrderExecutionService, SweepService};
use custos_contracts::pipeline::FixedDecimal;
use custos_contracts::DomainError;
use serde_json::json;

fn tool_schema(
    name: &str,
    description: &str,
    properties: serde_json::Value,
    required: &[&str],
) -> serde_json::Value {
    json!({ "type": "function", "function": { "name": name, "description": description,
        "parameters": { "type": "object", "properties": properties, "required": required } } })
}

pub(crate) fn tool_declarations() -> Vec<serde_json::Value> {
    vec![
        tool_schema(
            "quant_market_fetch_public",
            "Fetch public historical OHLCV bars for any ticker and timeframe and persist them into local Quant storage before running backtests or factor discovery.",
            json!({
                "symbol": { "type": "string", "description": "Ticker or crypto pair (e.g. SPY, NVDA, BTC-USD, ETHUSDT)" },
                "timeframe": { "type": "string", "default": "1d" },
                "limit": { "type": "integer", "default": 252 }
            }),
            &["symbol"],
        ),
        tool_schema(
            "quant_pit_universe_save",
            "Save a Point-in-Time universe membership snapshot for survivorship-bias-free research.",
            json!({
                "universe_code": { "type": "string" },
                "market": { "type": "string", "default": "USStock" },
                "snapshot_ts": { "type": "integer" },
                "symbols": { "type": "array", "items": { "type": "string" } },
                "source": { "type": "string", "default": "agent_curation" }
            }),
            &["universe_code", "symbols"],
        ),
        tool_schema(
            "quant_pit_fundamentals_save",
            "Save a bi-temporal Point-in-Time fundamental snapshot (period_end & available_at) for an equity.",
            json!({
                "symbol": { "type": "string" },
                "period_end": { "type": "integer" },
                "available_at": { "type": "integer" },
                "revenue": { "type": "string" },
                "net_income": { "type": "string" },
                "book_value": { "type": "string" },
                "market_cap": { "type": "string" },
                "source": { "type": "string", "default": "sec_edgar" }
            }),
            &["symbol", "period_end", "available_at"],
        ),
        tool_schema(
            "quant_bars_read",
            "Read closed historical OHLCV bars from the local Quant SQLite store",
            json!({
                "task_id": { "type": "string" },
                "symbol": { "type": "string" },
                "timeframe": { "type": "string", "default": "1d" },
                "limit": { "type": "integer", "default": 200 }
            }),
            &["symbol"],
        ),
        tool_schema(
            "quant_indicators_compute",
            "Compute zero-lookahead SMA, EMA, Wilder RSI(14), Wilder ATR(14), MACD, Bollinger Bands, and VWAP on ingested bars",
            json!({
                "symbol": { "type": "string" },
                "timeframe": { "type": "string", "default": "1d" },
                "limit": { "type": "integer", "default": 200 }
            }),
            &["symbol"],
        ),
        tool_schema(
            "quant_lookahead_audit",
            "Audit an alpha factor or strategy formula for lookahead bias / future-data leakage",
            json!({ "formula": { "type": "string" } }),
            &["formula"],
        ),
        tool_schema(
            "quant_dsr_calculate",
            "Calculate Deflated Sharpe Ratio (DSR) correcting for multiple testing",
            json!({
                "sharpe": { "type": "number" },
                "trials_count": { "type": "integer", "default": 1 },
                "sample_length": { "type": "integer", "default": 252 }
            }),
            &["sharpe"],
        ),
        tool_schema(
            "quant_pbo_evaluate",
            "Compute CSCV Probability of Backtest Overfitting (PBO) from a trial returns matrix",
            json!({
                "score_matrix": { "type": "array" },
                "max_combinations": { "type": "integer", "default": 500 }
            }),
            &["score_matrix"],
        ),
        tool_schema(
            "quant_strategy_sweep",
            "Run walk-forward & 1x/2x/3x cost-stress parameter sweep on real OHLCV bars and compute CSCV PBO & Deflated Sharpe",
            json!({
                "symbol": { "type": "string" },
                "timeframe": { "type": "string", "default": "1d" },
                "formulas": { "type": "array" },
                "fast_periods": { "type": "array" },
                "slow_periods": { "type": "array" },
                "walk_forward_split": { "type": "number", "default": 0.7 },
                "expected_candidate_revision": { "type": "string" },
                "expected_dataset_revision": { "type": "string" },
                "expected_split_revision": { "type": "string" }
            }),
            &["symbol"],
        ),
        tool_schema(
            "quant_evidence_assess",
            "Assess market evidence Coverage, Freshness, and Cross-Source Conflict (<=2%) before trade decisions",
            json!({
                "symbol": { "type": "string" },
                "market": { "type": "string", "default": "USStock" },
                "required_metrics": { "type": "array" },
                "observations": { "type": "array" }
            }),
            &["task_id", "symbol", "observations"],
        ),
        tool_schema(
            "quant_factors_discover",
            "Evaluate factor DSL expressions on real ingested OHLCV bars with Benjamini-Hochberg FDR control",
            json!({
                "symbol": { "type": "string" },
                "timeframe": { "type": "string", "default": "1d" },
                "formulas": { "type": "array" }
            }),
            &["symbol"],
        ),
        tool_schema(
            "run_backtest",
            "Run deterministic next-bar-open backtest simulation on real ingested OHLCV bars and persist tearsheet & fills",
            json!({
                "strategy_id": { "type": "string" },
                "symbol": { "type": "string" },
                "timeframe": { "type": "string", "default": "1d" },
                "formula": { "type": "string" },
                "task_id": { "type": "string" }
            }),
            &["strategy_id", "symbol"],
        ),
        tool_schema(
            "quant_positions_read",
            "List active persisted positions and historical fills for a Task and strategy",
            json!({ "task_id": { "type": "string" }, "strategy_id": { "type": "string" } }),
            &["task_id"],
        ),
        tool_schema(
            "quant_review_analyze",
            "Compute post-trade FIFO net PnL, holding cohorts, and exit reason diagnostics from real persisted fills",
            json!({
                "strategy_id": { "type": "string" },
                "task_id": { "type": "string" },
                "symbol": { "type": "string", "default": "ALL" }
            }),
            &["strategy_id", "task_id"],
        ),
        tool_schema(
            "quant_order_propose",
            "Evaluate Pre-Trade Decision Gate and draft a governed OrderTicket awaiting human permit approval (never routes directly)",
            json!({
                "strategy_id": { "type": "string" },
                "task_id": { "type": "string" },
                "symbol": { "type": "string" },
                "direction": { "type": "string" },
                "quantity": { "type": "number" },
                "limit_price": { "type": "number" },
                "target_weight": { "type": "number", "default": 0.05 }
            }),
            &["strategy_id", "symbol", "direction", "quantity"],
        ),
        tool_schema(
            "quant_emergency_kill_switch",
            "Cancel all draft, awaiting-permit, approved, and routed order tickets immediately",
            json!({ "reason": { "type": "string" } }),
            &["reason"],
        ),
    ]
}

fn require_port(port: Option<&dyn QuantPort>) -> Result<&dyn QuantPort, DomainError> {
    port.ok_or_else(|| {
        DomainError::Validation(
            "Quant persistence port is not attached; enable the 'quant' workbench package first"
                .into(),
        )
    })
}

pub(crate) async fn execute_tool(
    port: Option<&dyn QuantPort>,
    market_feed: Option<&dyn PublicMarketFeedPort>,
    tool_name: &str,
    params: &serde_json::Value,
) -> Result<serde_json::Value, DomainError> {
    match tool_name {
        "quant_market_fetch_public" => {
            let port = require_port(port)?;
            let feed = market_feed.ok_or_else(|| {
                DomainError::Validation("PublicMarketFeedPort is not attached to QuantPack".into())
            })?;
            let symbol = params
                .get("symbol")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| DomainError::Validation("Missing or empty 'symbol'".into()))?
                .to_uppercase();
            let timeframe = params
                .get("timeframe")
                .and_then(|v| v.as_str())
                .unwrap_or("1d");
            let limit = params
                .get("limit")
                .and_then(|v| v.as_u64())
                .unwrap_or(252)
                .clamp(20, 500) as usize;
            let batch = feed.fetch_public_bars(&symbol, timeframe, limit).await?;
            let market = if is_crypto_market_symbol(&batch.symbol) {
                "Crypto".to_string()
            } else {
                "USStock".to_string()
            };
            let source = batch.source.clone();
            let sym_out = batch.symbol.clone();
            let tf_out = batch.timeframe.clone();
            let stored_bars = MarketService::ingest_market_bars(
                IngestMarketBarsRequest {
                    symbol: batch.symbol,
                    timeframe: batch.timeframe,
                    market,
                    venue: batch.source,
                    bars: batch.bars,
                },
                port,
            )
            .await?;
            Ok(json!({
                "symbol": sym_out,
                "timeframe": tf_out,
                "source": source,
                "stored_bars": stored_bars,
            }))
        }
        "quant_pit_universe_save" => {
            let port = require_port(port)?;
            let code = params
                .get("universe_code")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let market = params
                .get("market")
                .and_then(|v| v.as_str())
                .unwrap_or("USStock");
            let snapshot_ts = params
                .get("snapshot_ts")
                .and_then(|v| v.as_i64())
                .unwrap_or_else(|| chrono::Utc::now().timestamp());
            let symbols: Vec<String> = params
                .get("symbols")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|v| v.as_str().map(String::from))
                        .collect()
                })
                .unwrap_or_default();
            let source = params
                .get("source")
                .and_then(|v| v.as_str())
                .unwrap_or("agent_curation");
            let snap = UniverseSnapshot::new(code, market, snapshot_ts, symbols, source)?;
            port.save_universe_snapshot(&snap).await?;
            Ok(json!({ "saved": true, "universe": snap }))
        }
        "quant_pit_fundamentals_save" => {
            let port = require_port(port)?;
            let symbol = params
                .get("symbol")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
                .ok_or_else(|| DomainError::Validation("Missing 'symbol'".into()))?;
            let venue = params
                .get("venue")
                .and_then(|v| v.as_str())
                .unwrap_or("nasdaq");
            let kind = VenueMarketKind::from_str_strict(
                params
                    .get("market_kind")
                    .and_then(|v| v.as_str())
                    .unwrap_or("us_equity"),
            )?;
            let inst = InstrumentKey::new(venue, kind, "equity", symbol, symbol)?;
            let period_end = params
                .get("period_end")
                .and_then(|v| v.as_i64())
                .ok_or_else(|| DomainError::Validation("Missing 'period_end'".into()))?;
            let available_at = params
                .get("available_at")
                .and_then(|v| v.as_i64())
                .ok_or_else(|| DomainError::Validation("Missing 'available_at'".into()))?;
            let parse_dec = |key: &str| -> Result<Option<FixedDecimal>, DomainError> {
                match params.get(key).and_then(|v| v.as_str()) {
                    Some(s) if !s.trim().is_empty() => FixedDecimal::from_str(s).map(Some),
                    _ => Ok(None),
                }
            };
            let snap = FundamentalSnapshot::new(
                inst,
                period_end,
                available_at,
                parse_dec("revenue")?,
                parse_dec("net_income")?,
                parse_dec("book_value")?,
                parse_dec("market_cap")?,
                params
                    .get("source")
                    .and_then(|v| v.as_str())
                    .unwrap_or("sec_edgar"),
                params
                    .get("metadata_json")
                    .and_then(|v| v.as_str())
                    .unwrap_or("{}"),
            )?;
            port.save_fundamental_snapshot(&snap).await?;
            Ok(json!({ "saved": true, "fundamental": snap }))
        }
        "quant_lookahead_audit" => {
            let formula = params
                .get("formula")
                .and_then(|v| v.as_str())
                .ok_or_else(|| DomainError::Validation("Missing 'formula'".into()))?;
            match detect_lookahead_bias(formula) {
                Ok(()) => Ok(json!({ "formula": formula, "lookahead_clean": true })),
                Err(e) => Ok(
                    json!({ "formula": formula, "lookahead_clean": false, "reason": e.to_string() }),
                ),
            }
        }
        "quant_dsr_calculate" => {
            let sharpe = params
                .get("sharpe")
                .and_then(|v| v.as_f64())
                .ok_or_else(|| DomainError::Validation("Missing 'sharpe'".into()))?;
            let trials = params
                .get("trials_count")
                .and_then(|v| v.as_u64())
                .unwrap_or(1) as usize;
            let sample = params
                .get("sample_length")
                .and_then(|v| v.as_u64())
                .unwrap_or(252) as usize;
            let dsr = calculate_dsr(
                sharpe / 252.0_f64.sqrt(),
                trials,
                sample,
                0.0,
                3.0,
                1.0 / 252.0,
            );
            Ok(
                json!({ "annualized_sharpe": sharpe, "deflated_sharpe_ratio": dsr, "trials_evaluated": trials }),
            )
        }
        "quant_pbo_evaluate" => {
            let req: ComputePboRequest = serde_json::from_value(params.clone())
                .map_err(|e| DomainError::Validation(format!("Invalid PBO params: {e}")))?;
            let res = calculate_pbo_cscv(&req.score_matrix, req.max_combinations)?;
            serde_json::to_value(res).map_err(|e| DomainError::Validation(e.to_string()))
        }
        "quant_strategy_sweep" => {
            let port = require_port(port)?;
            let req: RunStrategySweepRequest =
                serde_json::from_value(params.clone()).map_err(|e| {
                    DomainError::Validation(format!("Invalid strategy sweep params: {e}"))
                })?;
            let pinned = req.expected_candidate_revision.is_some()
                || req.expected_dataset_revision.is_some()
                || req.expected_split_revision.is_some();
            let res = if pinned {
                SweepService::evaluate_pinned(req, port).await?
            } else {
                SweepService::run_sweep(req, port).await?
            };
            serde_json::to_value(res).map_err(|e| DomainError::Validation(e.to_string()))
        }
        "quant_bars_read" => {
            let port = require_port(port)?;
            let req: GetMarketBarsRequest = serde_json::from_value(params.clone())
                .map_err(|e| DomainError::Validation(format!("Invalid bars query: {e}")))?;
            let bars = MarketService::get_market_bars(req.clone(), port).await?;
            Ok(
                json!({ "symbol": req.symbol, "timeframe": req.timeframe, "count": bars.len(), "bars": bars }),
            )
        }
        "quant_indicators_compute" => {
            let port = require_port(port)?;
            let req: ComputeIndicatorsRequest = serde_json::from_value(params.clone())
                .map_err(|e| DomainError::Validation(format!("Invalid indicators params: {e}")))?;
            BacktestService::compute_indicators(req, port).await
        }
        "quant_evidence_assess" => {
            let port = require_port(port)?;
            let req: AssessEvidenceRequest = serde_json::from_value(params.clone())
                .map_err(|e| DomainError::Validation(format!("Invalid evidence params: {e}")))?;
            let summary = MarketService::assess_evidence(req, port).await?;
            serde_json::to_value(summary).map_err(|e| DomainError::Validation(e.to_string()))
        }
        "quant_factors_discover" => {
            let port = require_port(port)?;
            let req: DiscoverFactorsRequest =
                serde_json::from_value(params.clone()).map_err(|e| {
                    DomainError::Validation(format!("Invalid factor discover params: {e}"))
                })?;
            MarketService::discover_factors(req, port).await
        }
        "run_backtest" => {
            let port = require_port(port)?;
            let req: SubmitBacktestRequest = serde_json::from_value(params.clone())
                .map_err(|e| DomainError::Validation(format!("Invalid backtest params: {e}")))?;
            if req.bars.is_none() && req.symbol.is_none() {
                return Err(DomainError::Validation(
                    "run_backtest requires 'symbol' (with ingested SQLite bars) or explicit 'bars'; synthetic data generation is prohibited (Zero-Mock INV-11)".into(),
                ));
            }
            if let Some(ref sym) = req.symbol {
                let stored = port.get_market_bars(sym, &req.timeframe, 10).await?;
                if stored.len() < 5 && req.bars.is_none() {
                    return Err(DomainError::Validation(format!(
                        "Insufficient real market bars for '{}' ({}); call quant_market_fetch_public or ingest verified OHLCV bars first",
                        sym, req.timeframe
                    )));
                }
            }
            let sheet = BacktestService::submit_backtest(req, port).await?;
            serde_json::to_value(sheet).map_err(|e| DomainError::Validation(e.to_string()))
        }
        "quant_positions_read" => {
            let port = require_port(port)?;
            let strategy_id = params
                .get("strategy_id")
                .and_then(|v| v.as_str())
                .map(str::to_string);
            let task_id = params
                .get("task_id")
                .and_then(|v| v.as_str())
                .map(str::to_string);
            if matches!(task_id.as_deref(), None | Some("")) {
                return Err(DomainError::Validation(
                    "Missing or empty 'task_id' parameter".into(),
                ));
            }
            let positions = MarketService::list_positions(
                ListPositionsRequest {
                    strategy_id: strategy_id.clone(),
                    task_id: task_id.clone(),
                },
                port,
            )
            .await?;
            let fills = MarketService::list_fills(
                ListFillsRequest {
                    strategy_id,
                    task_id,
                    symbol: None,
                    limit: 100,
                },
                port,
            )
            .await?;
            Ok(json!({ "positions": positions, "recent_fills": fills }))
        }
        "quant_review_analyze" => {
            let port = require_port(port)?;
            let req: ComputeReviewRequest = serde_json::from_value(params.clone())
                .map_err(|e| DomainError::Validation(format!("Invalid review params: {e}")))?;
            let report = MarketService::compute_review_with_store(req, port).await?;
            serde_json::to_value(report).map_err(|e| DomainError::Validation(e.to_string()))
        }
        "quant_order_propose" => {
            let port = require_port(port)?;
            let symbol = params
                .get("symbol")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let direction = params
                .get("direction")
                .and_then(|v| v.as_str())
                .unwrap_or("buy")
                .to_string();
            let quantity = params
                .get("quantity")
                .and_then(|v| v.as_f64())
                .unwrap_or(0.0);
            let limit_price = params.get("limit_price").and_then(|v| v.as_f64());
            let strategy_id = params
                .get("strategy_id")
                .and_then(|v| v.as_str())
                .ok_or_else(|| {
                    DomainError::Validation("Missing or empty 'strategy_id' parameter".into())
                })?
                .to_string();
            let task_id = params
                .get("task_id")
                .and_then(|v| v.as_str())
                .ok_or_else(|| {
                    DomainError::Validation("Missing or empty 'task_id' parameter".into())
                })?
                .to_string();
            let target_weight = params
                .get("target_weight")
                .and_then(|v| v.as_f64())
                .unwrap_or(0.05);

            let ref_price = match limit_price {
                Some(p) if p > 0.0 => p,
                _ => port
                    .get_market_bars(&symbol, "1d", 1)
                    .await?
                    .last()
                    .map(|b| b.close)
                    .ok_or_else(|| {
                        DomainError::Validation(format!("No market price available for '{symbol}'"))
                    })?,
            };
            let gate = MarketService::evaluate_gate_with_store(
                EvaluateGateRequest {
                    task_id: task_id.clone(),
                    strategy_id: strategy_id.clone(),
                    symbol: symbol.clone(),
                    direction: direction.clone(),
                    quantity,
                    estimated_price: ref_price,
                    current_drawdown: None,
                    consecutive_losses: None,
                    daily_executed_notional: None,
                    is_risk_reducing: false,
                },
                port,
            )
            .await?;
            if !gate["is_allowed"].as_bool().unwrap_or(false) {
                return Err(DomainError::Validation(format!(
                    "Pre-trade risk gate rejected order proposal: {}",
                    gate["outcome"]
                )));
            }
            let created = OrderExecutionService::create_orders(
                CreateOrdersRequest {
                    strategy_id,
                    task_id,
                    orders: vec![OrderSpecDto {
                        symbol,
                        direction,
                        quantity,
                        target_weight,
                        limit_price: Some(ref_price),
                        estimated_slippage_bps: Some(2.0),
                    }],
                },
                port,
            )
            .await?;
            Ok(
                json!({ "status": "awaiting_human_permit", "gate": gate, "created_orders": created }),
            )
        }
        "quant_emergency_kill_switch" => {
            let port = require_port(port)?;
            let req: KillSwitchRequest =
                serde_json::from_value(params.clone()).unwrap_or(KillSwitchRequest {
                    reason: "Agent emergency kill-switch".into(),
                });
            OrderExecutionService::kill_switch(req, port).await
        }
        _ => Err(DomainError::Validation(format!(
            "Unsupported quant tool: '{tool_name}'"
        ))),
    }
}
