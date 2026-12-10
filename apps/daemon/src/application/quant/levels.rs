//! Lazy Ordered Price-Level Trigger Index RPCs (`v1.quant.levels.*`).
//!
//! Instantiated on first register/match while Quant is enabled and completely dropped
//! when Quant is disabled or uninstalled (0 RAM).

use std::str::FromStr;

use crate::api::*;
use custos_contracts::pipeline::FixedDecimal;
use custos_workbench_quant::{OrderedPriceLevelIndex, PriceLevelKind, PriceLevelTrigger};

use super::pit::parse_instrument_from_params;

impl LocalApiDispatcher {
    pub(crate) async fn handle_quant_levels(&self, req: ApiRequest) -> ApiResponse {
        match req.method.as_str() {
            "v1.quant.levels.register" => {
                let inst = match parse_instrument_from_params(&req.params) {
                    Ok(i) => i,
                    Err(e) => return ApiResponse::error(req.id, e),
                };
                let trigger_id = req
                    .params
                    .get("trigger_id")
                    .and_then(|v| v.as_str())
                    .map(String::from)
                    .unwrap_or_else(|| custos_contracts::new_id("lvl"));
                let strategy_id = req
                    .params
                    .get("strategy_id")
                    .and_then(|v| v.as_str())
                    .unwrap_or("default_strategy")
                    .to_string();
                let kind_val = req
                    .params
                    .get("kind")
                    .cloned()
                    .unwrap_or_else(|| serde_json::json!("buy_limit"));
                let kind: PriceLevelKind = match serde_json::from_value(kind_val) {
                    Ok(k) => k,
                    Err(e) => {
                        return ApiResponse::error(req.id, format!("Invalid level kind: {e}"))
                    }
                };
                let parse_dec = |field: &str| -> Result<FixedDecimal, String> {
                    let s = req
                        .params
                        .get(field)
                        .and_then(|v| v.as_str())
                        .ok_or_else(|| format!("Missing exact decimal string '{field}'"))?;
                    FixedDecimal::from_str(s).map_err(|e| e.to_string())
                };
                let (trigger_price, quantity) =
                    match (parse_dec("trigger_price"), parse_dec("quantity")) {
                        (Ok(p), Ok(q)) => (p, q),
                        (Err(e), _) | (_, Err(e)) => return ApiResponse::error(req.id, e),
                    };
                let fencing_epoch = req
                    .params
                    .get("fencing_epoch")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(1);

                let trigger = PriceLevelTrigger {
                    trigger_id: trigger_id.clone(),
                    strategy_id,
                    kind,
                    trigger_price,
                    quantity,
                    fencing_epoch,
                };
                let mut guard = match self.workbenches.price_level_index.write() {
                    Ok(g) => g,
                    Err(_) => return ApiResponse::error(req.id, "Price level index lock poisoned"),
                };
                let idx = guard.get_or_insert_with(OrderedPriceLevelIndex::new);
                match idx.register_trigger(&inst, trigger) {
                    Ok(()) => ApiResponse::success(
                        req.id,
                        serde_json::json!({
                            "trigger_id": trigger_id,
                            "instrument_id": inst.canonical_id(),
                            "total_levels": idx.total_levels(),
                        }),
                    ),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.quant.levels.match_tick" => {
                let inst = match parse_instrument_from_params(&req.params) {
                    Ok(i) => i,
                    Err(e) => return ApiResponse::error(req.id, e),
                };
                let parse_dec = |field: &str| -> Result<FixedDecimal, String> {
                    let s = req
                        .params
                        .get(field)
                        .and_then(|v| v.as_str())
                        .ok_or_else(|| format!("Missing exact decimal string '{field}'"))?;
                    FixedDecimal::from_str(s).map_err(|e| e.to_string())
                };
                let (prev_price, next_price) =
                    match (parse_dec("prev_price"), parse_dec("next_price")) {
                        (Ok(p), Ok(n)) => (p, n),
                        (Err(e), _) | (_, Err(e)) => return ApiResponse::error(req.id, e),
                    };
                let mut guard = match self.workbenches.price_level_index.write() {
                    Ok(g) => g,
                    Err(_) => return ApiResponse::error(req.id, "Price level index lock poisoned"),
                };
                let (fired, remaining) = match guard.as_mut() {
                    Some(idx) => {
                        let list = idx.match_and_drain_crossed(&inst, prev_price, next_price);
                        (list, idx.total_levels())
                    }
                    None => (Vec::new(), 0),
                };
                ApiResponse::success(
                    req.id,
                    serde_json::json!({
                        "instrument_id": inst.canonical_id(),
                        "fired": fired,
                        "remaining_levels": remaining,
                    }),
                )
            }
            "v1.quant.levels.clear" => {
                let strategy_id = req.params.get("strategy_id").and_then(|v| v.as_str());
                let mut guard = match self.workbenches.price_level_index.write() {
                    Ok(g) => g,
                    Err(_) => return ApiResponse::error(req.id, "Price level index lock poisoned"),
                };
                let removed = if let Some(sid) = strategy_id {
                    guard.as_mut().map(|i| i.remove_strategy(sid)).unwrap_or(0)
                } else {
                    let count = guard.as_ref().map(|i| i.total_levels()).unwrap_or(0);
                    *guard = None;
                    count
                };
                ApiResponse::success(req.id, serde_json::json!({ "removed": removed }))
            }
            other => ApiResponse::error(req.id, format!("Unknown quant levels method: {other}")),
        }
    }
}
