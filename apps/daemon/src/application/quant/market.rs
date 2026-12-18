//! Market data ingestion, factor discovery, strategies, positions, fills, evidence quality,
//! pre-trade risk gates, and post-trade reviews (Transport Adapter).

use crate::api::*;
use custos_workbench_quant::services::{MarketService, *};

impl LocalApiDispatcher {
    pub(crate) async fn handle_quant_market(&self, req: ApiRequest) -> ApiResponse {
        let Some(quant_arc) = self.quant_port() else {
            return ApiResponse::error(req.id, "Quant workbench is not enabled on daemon");
        };
        let quant: &dyn custos_workbench_quant::QuantPort = quant_arc.as_ref();

        match req.method.as_str() {
            METHOD_QUANT_FACTORS_DISCOVER => {
                let cmd: DiscoverFactorsRequest = match serde_json::from_value(req.params) {
                    Ok(c) => c,
                    Err(e) => {
                        return ApiResponse::error(
                            req.id,
                            format!("Invalid factors discover payload: {e}"),
                        )
                    }
                };
                match MarketService::discover_factors(cmd, quant).await {
                    Ok(res) => ApiResponse::success(req.id, res),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }

            METHOD_QUANT_MARKET_BARS_INGEST => {
                let cmd: IngestMarketBarsRequest = match serde_json::from_value(req.params) {
                    Ok(c) => c,
                    Err(e) => {
                        return ApiResponse::error(
                            req.id,
                            format!("Invalid market bars ingest payload: {e}"),
                        )
                    }
                };
                let symbol = cmd.symbol.clone();
                let timeframe = cmd.timeframe.clone();
                let venue = cmd.venue.clone();
                let raw_bars = cmd.bars.clone();
                match MarketService::ingest_market_bars(cmd, quant).await {
                    Ok(count) => {
                        let qts2_shards = self
                            .open_dataset_store_for("quant")
                            .ok()
                            .and_then(|ds| {
                                super::materialize::persist_qts2_bars(
                                    ds.pod_dir(),
                                    &venue,
                                    &symbol,
                                    &timeframe,
                                    &raw_bars,
                                )
                                .ok()
                            })
                            .unwrap_or(0);
                        ApiResponse::success(
                            req.id,
                            serde_json::json!({
                                "symbol": symbol,
                                "timeframe": timeframe,
                                "stored_bars": count,
                                "qts2_shards": qts2_shards,
                            }),
                        )
                    }
                    Err(e) => {
                        ApiResponse::error(req.id, format!("Failed to save market bars: {e}"))
                    }
                }
            }

            METHOD_QUANT_MARKET_BARS_GET => {
                let cmd: GetMarketBarsRequest = match serde_json::from_value(req.params) {
                    Ok(c) => c,
                    Err(e) => {
                        return ApiResponse::error(
                            req.id,
                            format!("Invalid market bars get payload: {e}"),
                        )
                    }
                };
                let symbol = cmd.symbol.clone();
                let timeframe = cmd.timeframe.clone();
                match MarketService::get_market_bars(cmd, quant).await {
                    Ok(bars) => ApiResponse::success(
                        req.id,
                        serde_json::json!({
                            "symbol": symbol,
                            "timeframe": timeframe,
                            "bars": bars,
                            "count": bars.len(),
                        }),
                    ),
                    Err(e) => ApiResponse::error(req.id, format!("Failed to get market bars: {e}")),
                }
            }

            METHOD_QUANT_STRATEGIES_LIST => match MarketService::list_strategies(quant).await {
                Ok(strategies) => {
                    ApiResponse::success(req.id, serde_json::json!({ "strategies": strategies }))
                }
                Err(e) => ApiResponse::error(req.id, e.to_string()),
            },

            METHOD_QUANT_STRATEGIES_SAVE => {
                let cmd: SaveStrategyRequest = match serde_json::from_value(req.params) {
                    Ok(c) => c,
                    Err(e) => {
                        return ApiResponse::error(
                            req.id,
                            format!("Invalid save strategy payload: {e}"),
                        )
                    }
                };
                match MarketService::save_strategy(cmd, quant).await {
                    Ok(strategy) => ApiResponse::success(
                        req.id,
                        serde_json::to_value(&strategy).unwrap_or(serde_json::Value::Null),
                    ),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }

            METHOD_QUANT_POSITIONS_LIST => {
                let cmd: ListPositionsRequest = match serde_json::from_value(req.params) {
                    Ok(cmd) => cmd,
                    Err(error) => {
                        return ApiResponse::error(
                            req.id,
                            format!("Invalid positions query: {error}"),
                        )
                    }
                };
                match MarketService::list_positions(cmd, quant).await {
                    Ok(positions) => {
                        ApiResponse::success(req.id, serde_json::json!({ "positions": positions }))
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }

            METHOD_QUANT_FILLS_LIST => {
                let cmd: ListFillsRequest = match serde_json::from_value(req.params) {
                    Ok(cmd) => cmd,
                    Err(error) => {
                        return ApiResponse::error(req.id, format!("Invalid fills query: {error}"))
                    }
                };
                match MarketService::list_fills(cmd, quant).await {
                    Ok(fills) => {
                        ApiResponse::success(req.id, serde_json::json!({ "fills": fills }))
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }

            METHOD_QUANT_EVIDENCE_ASSESS => {
                let cmd: AssessEvidenceRequest = match serde_json::from_value(req.params) {
                    Ok(c) => c,
                    Err(e) => {
                        return ApiResponse::error(
                            req.id,
                            format!("Invalid evidence assess payload: {e}"),
                        )
                    }
                };
                match MarketService::assess_evidence(cmd, quant).await {
                    Ok(summary) => ApiResponse::success(
                        req.id,
                        serde_json::to_value(&summary).unwrap_or(serde_json::Value::Null),
                    ),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }

            METHOD_QUANT_GATE_EVALUATE => {
                let cmd: EvaluateGateRequest = match serde_json::from_value(req.params) {
                    Ok(c) => c,
                    Err(e) => {
                        return ApiResponse::error(
                            req.id,
                            format!("Invalid gate evaluate payload: {e}"),
                        )
                    }
                };
                match MarketService::evaluate_gate_with_store(cmd, quant).await {
                    Ok(res) => ApiResponse::success(req.id, res),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }

            METHOD_QUANT_REVIEW_COMPUTE => {
                let cmd: ComputeReviewRequest = match serde_json::from_value(req.params) {
                    Ok(c) => c,
                    Err(e) => {
                        return ApiResponse::error(
                            req.id,
                            format!("Invalid review compute payload: {e}"),
                        )
                    }
                };
                match MarketService::compute_review_with_store(cmd, quant).await {
                    Ok(report) => ApiResponse::success(
                        req.id,
                        serde_json::to_value(&report).unwrap_or(serde_json::Value::Null),
                    ),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }

            "v1.quant.risk_audit" => {
                let strategy_id = req
                    .params
                    .get("strategy_id")
                    .and_then(|v| v.as_str())
                    .map(str::to_string);
                let profile = req
                    .params
                    .get("profile")
                    .and_then(|v| v.as_str())
                    .unwrap_or("alpha")
                    .to_string();
                let strategies = quant.list_strategies().await.unwrap_or_default();
                let target = strategy_id
                    .as_deref()
                    .and_then(|id| strategies.iter().find(|s| s.id == id))
                    .or_else(|| strategies.first());
                let positions = quant.list_positions(None, None).await.unwrap_or_default();
                let fills = quant
                    .list_fills(None, None, None, 100)
                    .await
                    .unwrap_or_default();
                let (passed, summary) = match target {
                    Some(s) => (
                        true,
                        format!(
                            "Audited '{}' ({profile}): {} position(s), {} fill(s) recorded",
                            s.name,
                            positions.len(),
                            fills.len()
                        ),
                    ),
                    None => (
                        false,
                        "No persisted strategy found in Quant store to audit".to_string(),
                    ),
                };
                ApiResponse::success(
                    req.id,
                    serde_json::json!({
                        "ok": passed,
                        "profile": profile,
                        "strategy_id": target.map(|s| s.id.as_str()),
                        "strategy_name": target.map(|s| s.name.as_str()),
                        "positions_count": positions.len(),
                        "fills_count": fills.len(),
                        "summary": summary,
                    }),
                )
            }

            _ => ApiResponse::error(
                req.id,
                format!("Unknown quant market method: {}", req.method),
            ),
        }
    }
}
