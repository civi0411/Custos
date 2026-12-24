//! Quantitative trading application handlers organized by domain submodules:
//! - backtest: backtesting simulation, tearsheet persistence, PBO evaluation, grid search, indicators
//! - orders: order ticket creation, approval governance, kill switch emergency stop, orderbook depth
//! - market: market data ingestion/query, factor discovery, pre-trade risk gates, post-trade reviews

pub mod backtest;
pub mod levels;
pub mod market;
pub mod materialize;
pub mod orders;
pub mod pit;
pub mod public_feed;
pub mod study_ledger;

use crate::api::*;

impl LocalApiDispatcher {
    pub(crate) async fn handle_quant(&self, req: ApiRequest) -> ApiResponse {
        if let Err(denied) = self.require_pack_enabled("quant", &req.id) {
            return denied;
        }

        match req.method.as_str() {
            METHOD_QUANT_MARKET_FETCH_PUBLIC => self.handle_quant_fetch_public(req).await,

            METHOD_QUANT_BACKTEST_SUBMIT
            | METHOD_QUANT_TEARSHEET_GET
            | METHOD_QUANT_PBO_COMPUTE
            | METHOD_QUANT_SWEEP_RUN
            | METHOD_QUANT_SWEEP_EVALUATE
            | METHOD_QUANT_GRID_EVALUATE
            | METHOD_QUANT_INDICATORS_COMPUTE => self.handle_quant_backtest(req).await,

            METHOD_QUANT_ORDERS_CREATE
            | METHOD_QUANT_ORDERS_LIST
            | METHOD_QUANT_ORDERS_APPROVE
            | METHOD_QUANT_ORDERS_CLOSE_POSITION
            | METHOD_QUANT_KILL_SWITCH
            | METHOD_QUANT_ORDERBOOK_GET => self.handle_quant_orders(req).await,

            METHOD_QUANT_FACTORS_DISCOVER
            | METHOD_QUANT_MARKET_BARS_INGEST
            | METHOD_QUANT_MARKET_BARS_GET
            | METHOD_QUANT_GATE_EVALUATE
            | METHOD_QUANT_REVIEW_COMPUTE
            | METHOD_QUANT_STRATEGIES_LIST
            | METHOD_QUANT_STRATEGIES_SAVE
            | METHOD_QUANT_POSITIONS_LIST
            | METHOD_QUANT_FILLS_LIST
            | METHOD_QUANT_EVIDENCE_ASSESS
            | "v1.quant.risk_audit" => self.handle_quant_market(req).await,

            "v1.quant.universe.save"
            | "v1.quant.universe.get_as_of"
            | "v1.quant.fundamentals.save"
            | "v1.quant.fundamentals.list_pit"
            | "v1.quant.ledger.append_fenced"
            | "v1.quant.ledger.count_fenced"
            | "v1.quant.worker.columnar_scan" => self.handle_quant_pit(req).await,

            "v1.quant.pit.materialize_factor_frame" => self.handle_quant_materialize(req).await,

            "v1.quant.levels.register" | "v1.quant.levels.match_tick" | "v1.quant.levels.clear" => {
                self.handle_quant_levels(req).await
            }

            "v1.quant.study_family.ensure"
            | "v1.quant.study_family.trials.record"
            | "v1.quant.study_family.trials.count"
            | "v1.quant.study_family.holdout.burn" => self.handle_quant_study_ledger(req).await,

            _ => ApiResponse::error(req.id, format!("Unknown quant method: {}", req.method)),
        }
    }
}
