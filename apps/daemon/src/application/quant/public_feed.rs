//! Public Market OHLCV Bars Fetcher (`v1.quant.market.fetch_public`).
//!
//! Fetches historical OHLCV bars via [`custos_workbench_quant::PublicMarketFeedPort`]
//! and persists them via [`MarketService::ingest_market_bars`].

use crate::api::*;
use custos_workbench_quant::is_crypto_market_symbol;
use custos_workbench_quant::services::{IngestMarketBarsRequest, MarketService};

impl LocalApiDispatcher {
    #[cfg(feature = "custos-workbench-quant")]
    pub(crate) async fn handle_quant_fetch_public(&self, req: ApiRequest) -> ApiResponse {
        let Some(quant_arc) = self.quant_port() else {
            return ApiResponse::error(req.id, "Quant workbench is not enabled on daemon");
        };
        let quant: &dyn custos_workbench_quant::QuantPort = quant_arc.as_ref();

        let Some(raw_sym) = req.params.get("symbol").and_then(|v| v.as_str()) else {
            return ApiResponse::error(req.id, "Missing 'symbol' parameter");
        };
        let symbol = raw_sym.trim().to_uppercase();
        if symbol.is_empty() {
            return ApiResponse::error(req.id, "Symbol cannot be empty");
        }
        let timeframe = req
            .params
            .get("timeframe")
            .and_then(|v| v.as_str())
            .unwrap_or("1d")
            .trim()
            .to_ascii_lowercase();
        if !matches!(timeframe.as_str(), "1d" | "4h" | "1h") {
            return ApiResponse::error(
                req.id,
                format!("Unsupported timeframe '{timeframe}'; expected '1d', '4h', or '1h'"),
            );
        }
        let limit = req
            .params
            .get("limit")
            .and_then(|v| v.as_u64())
            .unwrap_or(252)
            .clamp(20, 500) as usize;

        tracing::debug!(
            request_id = %req.id,
            symbol = %symbol,
            timeframe = %timeframe,
            limit,
            "Dispatching quant public market feed fetch"
        );

        let feed = self.public_market_feed_port();
        let batch = match feed.fetch_public_bars(&symbol, &timeframe, limit).await {
            Ok(b) => b,
            Err(err) => return ApiResponse::error(req.id, err.to_string()),
        };

        let raw_bars = batch.bars.clone();
        let ingest_req = IngestMarketBarsRequest {
            symbol: batch.symbol.clone(),
            timeframe: batch.timeframe.clone(),
            market: if is_crypto_market_symbol(&batch.symbol) {
                "Crypto".into()
            } else {
                "USStock".into()
            },
            venue: batch.source.clone(),
            bars: batch.bars,
        };

        match MarketService::ingest_market_bars(ingest_req, quant).await {
            Ok(count) => {
                let qts2_shards = self
                    .open_dataset_store_for("quant")
                    .ok()
                    .and_then(|ds| {
                        super::materialize::persist_qts2_bars(
                            ds.pod_dir(),
                            &batch.source,
                            &batch.symbol,
                            &batch.timeframe,
                            &raw_bars,
                        )
                        .ok()
                    })
                    .unwrap_or(0);
                ApiResponse::success(
                    req.id,
                    serde_json::json!({
                        "symbol": batch.symbol,
                        "timeframe": batch.timeframe,
                        "stored_bars": count,
                        "qts2_shards": qts2_shards,
                        "source": batch.source,
                    }),
                )
            }
            Err(e) => {
                ApiResponse::error(req.id, format!("Failed storing fetched market bars: {e}"))
            }
        }
    }

    #[cfg(not(feature = "custos-workbench-quant"))]
    pub(crate) async fn handle_quant_fetch_public(&self, req: ApiRequest) -> ApiResponse {
        ApiResponse::error(req.id, "Quant workbench is not enabled on daemon")
    }
}
