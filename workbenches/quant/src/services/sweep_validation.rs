use super::super::dto::RunStrategySweepRequest;
use custos_contracts::DomainError;

pub(super) const MAX_SWEEP_CANDIDATES: usize = 16;
const MAX_SWEEP_PERIOD_VALUES: usize = 64;
const MAX_COST_STRESS_MULTIPLIERS: usize = 16;
const MAX_SWEEP_FORMULA_BYTES: usize = 4 * 1024;
const MAX_COST_STRESS_MULTIPLIER: f64 = 100.0;

pub(super) fn validate_sweep_request(req: &RunStrategySweepRequest) -> Result<(), DomainError> {
    if req.symbol.trim().is_empty() {
        return Err(DomainError::Validation(
            "Missing or empty 'symbol' parameter".into(),
        ));
    }
    if req.formulas.len() > MAX_SWEEP_CANDIDATES {
        return Err(DomainError::Validation(format!(
            "Strategy sweep accepts at most {MAX_SWEEP_CANDIDATES} formulas; received {}",
            req.formulas.len()
        )));
    }
    if req
        .formulas
        .iter()
        .any(|formula| formula.len() > MAX_SWEEP_FORMULA_BYTES)
    {
        return Err(DomainError::Validation(format!(
            "Strategy sweep formulas must be at most {MAX_SWEEP_FORMULA_BYTES} bytes"
        )));
    }
    let formula_count = req
        .formulas
        .iter()
        .filter(|formula| !formula.trim().is_empty())
        .count();
    if req.fast_periods.len() > MAX_SWEEP_PERIOD_VALUES
        || req.slow_periods.len() > MAX_SWEEP_PERIOD_VALUES
    {
        return Err(DomainError::Validation(format!(
            "Strategy sweep accepts at most {MAX_SWEEP_PERIOD_VALUES} values per period list"
        )));
    }
    for (name, values) in [
        ("fast_periods", req.fast_periods.as_slice()),
        ("slow_periods", req.slow_periods.as_slice()),
    ] {
        let unique: std::collections::HashSet<_> = values.iter().collect();
        if unique.len() != values.len() {
            return Err(DomainError::Validation(format!(
                "{name} must not contain duplicate period values"
            )));
        }
        if values.contains(&0) {
            return Err(DomainError::Validation(format!(
                "{name} values must be greater than zero"
            )));
        }
    }
    if req.cost_multipliers.len() > MAX_COST_STRESS_MULTIPLIERS {
        return Err(DomainError::Validation(format!(
            "Strategy sweep accepts at most {MAX_COST_STRESS_MULTIPLIERS} cost-stress multipliers"
        )));
    }
    if !req.walk_forward_split.is_finite() || !(0.5..=0.7).contains(&req.walk_forward_split) {
        return Err(DomainError::Validation(
            "walk_forward_split must be finite and between 0.5 and 0.7".into(),
        ));
    }
    for (name, value, min_exclusive) in [
        ("initial_capital", req.initial_capital, true),
        ("leverage", req.leverage, true),
        ("commission", req.commission, false),
        ("slippage_bps", req.slippage_bps, false),
    ] {
        let invalid = if min_exclusive {
            value <= 0.0
        } else {
            value < 0.0
        };
        if !value.is_finite() || invalid {
            let bound = if min_exclusive {
                "positive"
            } else {
                "non-negative"
            };
            return Err(DomainError::Validation(format!(
                "{name} must be finite and {bound}"
            )));
        }
    }
    if !req.target_weight.is_finite() {
        return Err(DomainError::Validation(
            "target_weight must be finite".into(),
        ));
    }
    if req.cost_multipliers.iter().any(|multiplier| {
        !multiplier.is_finite() || *multiplier < 0.0 || *multiplier > MAX_COST_STRESS_MULTIPLIER
    }) {
        return Err(DomainError::Validation(format!(
            "cost_multipliers must be finite values between 0 and {MAX_COST_STRESS_MULTIPLIER}"
        )));
    }
    if formula_count == 0 {
        let fasts = if req.fast_periods.is_empty() {
            &[5, 10, 15][..]
        } else {
            req.fast_periods.as_slice()
        };
        let slows = if req.slow_periods.is_empty() {
            &[20, 40, 60][..]
        } else {
            req.slow_periods.as_slice()
        };
        let candidate_count = fasts
            .iter()
            .flat_map(|fast| slows.iter().map(move |slow| (fast, slow)))
            .filter(|(fast, slow)| fast < slow)
            .count();
        if candidate_count > MAX_SWEEP_CANDIDATES {
            return Err(DomainError::Validation(format!(
                "Strategy sweep grid expands to {candidate_count} candidates; maximum is {MAX_SWEEP_CANDIDATES}"
            )));
        }
    }
    Ok(())
}
