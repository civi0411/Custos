//! Quant Study-Family Trial Ledger & Holdout Burn Quota RPCs (04 · Quant).

use crate::api::*;

impl LocalApiDispatcher {
    pub(crate) async fn handle_quant_study_ledger(&self, req: ApiRequest) -> ApiResponse {
        let repo = match self.open_quant_pit_repo() {
            Ok(r) => r,
            Err(e) => return ApiResponse::error(req.id, e),
        };
        let str_param = |key: &str| {
            req.params
                .get(key)
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
        };
        match req.method.as_str() {
            "v1.quant.study_family.ensure" => {
                let Some(family_id) = str_param("family_id") else {
                    return ApiResponse::error(req.id, "family_id is required");
                };
                let max_burns = req
                    .params
                    .get("max_holdout_burns")
                    .and_then(|v| v.as_i64())
                    .unwrap_or(1);
                match repo.ensure_study_family(family_id, max_burns) {
                    Ok(()) => ApiResponse::success(
                        req.id,
                        serde_json::json!({ "family_id": family_id, "max_holdout_burns": max_burns }),
                    ),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.quant.study_family.trials.record" => {
                let (Some(trial_id), Some(family_id), Some(cand), Some(ds), Some(split)) = (
                    str_param("trial_id"),
                    str_param("family_id"),
                    str_param("candidate_revision"),
                    str_param("dataset_revision"),
                    str_param("split_revision"),
                ) else {
                    return ApiResponse::error(
                        req.id,
                        "trial_id, family_id, candidate_revision, dataset_revision, and split_revision are required",
                    );
                };
                let Some(oos_sharpe) = req.params.get("oos_sharpe").and_then(|v| v.as_f64()) else {
                    return ApiResponse::error(req.id, "oos_sharpe must be a finite number");
                };
                match repo.record_family_trial(trial_id, family_id, cand, ds, split, oos_sharpe) {
                    Ok(()) => ApiResponse::success(
                        req.id,
                        serde_json::json!({ "trial_id": trial_id, "family_id": family_id }),
                    ),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.quant.study_family.trials.count" => {
                let Some(family_id) = str_param("family_id") else {
                    return ApiResponse::error(req.id, "family_id is required");
                };
                match repo.count_family_trials(family_id) {
                    Ok(count) => ApiResponse::success(
                        req.id,
                        serde_json::json!({ "family_id": family_id, "trials_count": count }),
                    ),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.quant.study_family.holdout.burn" => {
                let (
                    Some(burn_id),
                    Some(family_id),
                    Some(cand),
                    Some(ds),
                    Some(split),
                    Some(actor),
                ) = (
                    str_param("burn_id"),
                    str_param("family_id"),
                    str_param("candidate_revision"),
                    str_param("dataset_revision"),
                    str_param("split_revision"),
                    str_param("actor"),
                )
                else {
                    return ApiResponse::error(
                        req.id,
                        "burn_id, family_id, candidate_revision, dataset_revision, split_revision, and actor are required",
                    );
                };
                match repo.consume_holdout_burn(burn_id, family_id, cand, ds, split, actor) {
                    Ok(()) => ApiResponse::success(
                        req.id,
                        serde_json::json!({ "burn_id": burn_id, "family_id": family_id, "burned": true }),
                    ),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            _ => ApiResponse::error(
                req.id,
                format!("Unknown study_family method: {}", req.method),
            ),
        }
    }
}
