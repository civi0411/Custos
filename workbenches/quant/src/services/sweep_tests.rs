use super::*;

#[test]
fn sweep_computes_walk_forward_pbo_and_cost_stress() {
    let mk_bars = |n: i64| -> Vec<OhlcvBar> {
        (0..n)
            .map(|i| {
                let base = 100.0 + (i as f64) * 0.4 + ((i as f64) * 0.35).sin() * 2.5;
                OhlcvBar::new(
                    1_700_000_000 + i * 86_400,
                    base - 0.5,
                    base + 1.2,
                    base - 1.0,
                    base,
                    1_000.0,
                )
            })
            .collect()
    };
    let mk_req = || RunStrategySweepRequest {
        strategy_id: "strat_test".into(),
        symbol: "AAPL".into(),
        timeframe: "1d".into(),
        formulas: Vec::new(),
        fast_periods: vec![3, 5],
        slow_periods: vec![8, 12],
        slippage_bps: 2.0,
        commission: 0.0005,
        leverage: 1.0,
        initial_capital: 100_000.0,
        target_weight: 1.0,
        walk_forward_split: 0.7,
        cost_multipliers: vec![1.0, 2.0, 3.0],
        expected_candidate_revision: None,
        expected_dataset_revision: None,
        expected_split_revision: None,
        train_end_idx: None,
        validation_end_idx: None,
    };

    // Unwarmed 48-bar fixture whose slow period (50) exceeds pre-holdout bars produces 0 fills
    // -> must not crown a winner or fake PBO=100%.
    let mut no_trade_req = mk_req();
    no_trade_req.fast_periods = vec![20, 25];
    no_trade_req.slow_periods = vec![50, 60];
    let short_out =
        SweepService::run_sweep_on_bars(no_trade_req, &mk_bars(48)).expect("sweep passes");
    assert_eq!(short_out.candidates.len(), 4);
    assert!(!short_out.pbo.available);
    assert_eq!(short_out.pbo.status, "insufficient_trades");
    assert!(short_out
        .best_candidate_label
        .contains("insufficient_trades"));

    // Sufficient 800-bar fixture trades across validation -> PBO and DSR are computed normally.
    let out = SweepService::run_sweep_on_bars(mk_req(), &mk_bars(800)).expect("sweep passes");
    assert_eq!(out.candidates.len(), 4);
    assert_eq!(out.candidates[0].cost_stress.len(), 3);
    assert!(out.best_holdout_sharpe.is_none());
    assert!(out
        .candidates
        .iter()
        .all(|candidate| candidate.holdout_sharpe.is_none()));
    assert!(out.candidates.iter().any(|c| c.trades_count > 0));
    assert!(out.pbo.available);
    assert!(out.deflated_sharpe.is_finite());
}

#[test]
fn sweep_rejects_fifteen_bars_without_panic_and_rejects_unsorted_timestamps() {
    let mk_bars = |n: i64| -> Vec<OhlcvBar> {
        (0..n)
            .map(|i| {
                let p = 100.0 + i as f64 * 0.5;
                OhlcvBar::new(1_700_000_000 + i * 86_400, p, p + 1.0, p - 1.0, p, 1_000.0)
            })
            .collect()
    };
    let req = RunStrategySweepRequest {
        strategy_id: "bounds-15".into(),
        symbol: "AAPL".into(),
        timeframe: "1d".into(),
        formulas: Vec::new(),
        fast_periods: vec![3],
        slow_periods: vec![6],
        slippage_bps: 2.0,
        commission: 0.0005,
        leverage: 1.0,
        initial_capital: 100_000.0,
        target_weight: 1.0,
        walk_forward_split: 0.7,
        cost_multipliers: vec![1.0],
        expected_candidate_revision: None,
        expected_dataset_revision: None,
        expected_split_revision: None,
        train_end_idx: None,
        validation_end_idx: None,
    };
    assert!(SweepService::run_sweep_on_bars(req.clone(), &mk_bars(15)).is_err());

    let mut unsorted = mk_bars(20);
    unsorted.swap(4, 5);
    assert!(SweepService::run_sweep_on_bars(req.clone(), &unsorted).is_err());

    let mut dup = mk_bars(20);
    dup[5].timestamp = dup[4].timestamp;
    assert!(SweepService::run_sweep_on_bars(req, &dup).is_err());
}

#[test]
fn holdout_values_cannot_change_sweep_selection_or_validation_metrics() {
    let bars: Vec<OhlcvBar> = (0..48)
        .map(|i| {
            let close = 90.0 + i as f64 * 0.7 + (i as f64 * 0.42).sin() * 3.0;
            OhlcvBar::new(
                1_710_000_000 + i * 86_400,
                close - 0.4,
                close + 1.0,
                close - 1.2,
                close,
                2_000.0,
            )
        })
        .collect();
    let req = RunStrategySweepRequest {
        strategy_id: "holdout-isolation".into(),
        symbol: "AAPL".into(),
        timeframe: "1d".into(),
        formulas: Vec::new(),
        fast_periods: vec![3, 5],
        slow_periods: vec![8, 12],
        slippage_bps: 2.0,
        commission: 0.0005,
        leverage: 1.0,
        initial_capital: 100_000.0,
        target_weight: 1.0,
        walk_forward_split: 0.7,
        cost_multipliers: vec![1.0, 2.0],
        expected_candidate_revision: None,
        expected_dataset_revision: None,
        expected_split_revision: None,
        train_end_idx: None,
        validation_end_idx: None,
    };
    let mut changed_holdout = bars.clone();
    for (offset, bar) in changed_holdout.iter_mut().enumerate().skip(39) {
        let close = if offset % 2 == 0 { 10_000.0 } else { 1.0 };
        *bar = OhlcvBar::new(
            1_710_000_000 + offset as i64 * 86_400,
            close,
            close * 1.5,
            close * 0.5,
            close,
            9_000_000.0,
        );
    }

    let original = SweepService::run_sweep_on_bars(req.clone(), &bars).unwrap();
    let mutated = SweepService::run_sweep_on_bars(req, &changed_holdout).unwrap();
    assert_eq!(original.candidate_revision, mutated.candidate_revision);
    assert_eq!(original.split_revision, mutated.split_revision);
    assert_eq!(original.dataset_revision, mutated.dataset_revision);
    assert_eq!(original.best_candidate_label, mutated.best_candidate_label);
    assert_eq!(original.best_formula, mutated.best_formula);
    assert_eq!(original.best_oos_sharpe, mutated.best_oos_sharpe);
    assert_eq!(original.pbo, mutated.pbo);
    assert_eq!(original.candidates.len(), mutated.candidates.len());
    for (before, after) in original.candidates.iter().zip(&mutated.candidates) {
        assert_eq!(before.in_sample_sharpe, after.in_sample_sharpe);
        assert_eq!(before.out_of_sample_sharpe, after.out_of_sample_sharpe);
        assert_eq!(before.cost_stress.len(), after.cost_stress.len());
    }
}

#[test]
fn sweep_rejects_requests_that_exceed_compute_bounds_or_have_non_finite_inputs() {
    let req = RunStrategySweepRequest {
        strategy_id: "bounded-sweep".into(),
        symbol: "AAPL".into(),
        timeframe: "1d".into(),
        formulas: vec!["close > sma(close, 5)".into(); MAX_SWEEP_CANDIDATES + 1],
        fast_periods: Vec::new(),
        slow_periods: Vec::new(),
        slippage_bps: 2.0,
        commission: 0.0005,
        leverage: 1.0,
        initial_capital: 100_000.0,
        target_weight: 1.0,
        walk_forward_split: 0.7,
        cost_multipliers: vec![1.0],
        expected_candidate_revision: None,
        expected_dataset_revision: None,
        expected_split_revision: None,
        train_end_idx: None,
        validation_end_idx: None,
    };
    assert!(validate_sweep_request(&req)
        .unwrap_err()
        .to_string()
        .contains("at most 16 formulas"));

    let mut req = req;
    req.formulas.clear();
    req.walk_forward_split = f64::NAN;
    assert!(validate_sweep_request(&req)
        .unwrap_err()
        .to_string()
        .contains("walk_forward_split must be finite"));

    req.walk_forward_split = 0.7;
    req.cost_multipliers = vec![1.0, f64::INFINITY];
    assert!(validate_sweep_request(&req)
        .unwrap_err()
        .to_string()
        .contains("finite values between 0 and 100"));

    req.cost_multipliers = vec![1.0];
    req.fast_periods = vec![5, 5];
    assert!(validate_sweep_request(&req)
        .unwrap_err()
        .to_string()
        .contains("fast_periods must not contain duplicate"));
}

#[test]
fn sweep_rejects_grid_expansion_instead_of_silently_truncating_candidates() {
    let req = RunStrategySweepRequest {
        strategy_id: "bounded-grid".into(),
        symbol: "AAPL".into(),
        timeframe: "1d".into(),
        formulas: Vec::new(),
        fast_periods: (1..=5).collect(),
        slow_periods: (6..=10).collect(),
        slippage_bps: 2.0,
        commission: 0.0005,
        leverage: 1.0,
        initial_capital: 100_000.0,
        target_weight: 1.0,
        walk_forward_split: 0.7,
        cost_multipliers: vec![1.0],
        expected_candidate_revision: None,
        expected_dataset_revision: None,
        expected_split_revision: None,
        train_end_idx: None,
        validation_end_idx: None,
    };
    let bars: Vec<OhlcvBar> = (0..48)
        .map(|i| {
            OhlcvBar::new(
                1_710_000_000 + i * 86_400,
                100.0,
                102.0,
                98.0,
                101.0,
                1_000.0,
            )
        })
        .collect();
    let error = SweepService::run_sweep_on_bars(req, &bars).unwrap_err();
    assert!(error.to_string().contains("expands to 25 candidates"));
}

#[test]
fn pinned_sweep_requires_all_exact_revisions() {
    let valid = [
        ("candidate", Some("sha256:abc"), "sha256:abc"),
        ("dataset", Some("sha256:def"), "sha256:def"),
        ("split", Some("sha256:ghi"), "sha256:ghi"),
    ];
    assert!(verify_pinned_revisions(valid).is_ok());
    assert!(verify_pinned_revisions([
        ("candidate", Some("sha256:old"), "sha256:new"),
        ("dataset", Some("sha256:def"), "sha256:def"),
        ("split", Some("sha256:ghi"), "sha256:ghi"),
    ])
    .unwrap_err()
    .to_string()
    .contains("candidate revision changed"));
}

#[test]
fn explicit_split_bounds_isolate_revisions_when_holdout_bars_are_appended() {
    let base_bars: Vec<OhlcvBar> = (0..40)
        .map(|i| {
            let close = 100.0 + i as f64 * 0.5 + (i as f64 * 0.35).sin() * 2.0;
            OhlcvBar::new(
                1_710_000_000 + i * 86_400,
                close - 0.3,
                close + 0.8,
                close - 0.9,
                close,
                1_000.0,
            )
        })
        .collect();
    let mut extended = base_bars.clone();
    for i in 40..60 {
        let close = if i % 2 == 0 { 5_000.0 } else { 2.0 };
        extended.push(OhlcvBar::new(
            1_710_000_000 + i * 86_400,
            close,
            close * 1.2,
            close * 0.8,
            close,
            5_000_000.0,
        ));
    }
    let req = RunStrategySweepRequest {
        strategy_id: "explicit-bounds".into(),
        symbol: "AAPL".into(),
        timeframe: "1d".into(),
        formulas: Vec::new(),
        fast_periods: vec![3, 5],
        slow_periods: vec![8, 12],
        slippage_bps: 2.0,
        commission: 0.0005,
        leverage: 1.0,
        initial_capital: 100_000.0,
        target_weight: 1.0,
        walk_forward_split: 0.7,
        cost_multipliers: vec![1.0, 2.0],
        expected_candidate_revision: None,
        expected_dataset_revision: None,
        expected_split_revision: None,
        train_end_idx: Some(20),
        validation_end_idx: Some(32),
    };
    let base_out = SweepService::run_sweep_on_bars(req.clone(), &base_bars).unwrap();
    let ext_out = SweepService::run_sweep_on_bars(req, &extended).unwrap();
    assert_eq!(base_out.candidate_revision, ext_out.candidate_revision);
    assert_eq!(base_out.dataset_revision, ext_out.dataset_revision);
    assert_eq!(base_out.split_revision, ext_out.split_revision);
    assert_eq!(base_out.best_candidate_label, ext_out.best_candidate_label);
    assert_eq!(base_out.best_oos_sharpe, ext_out.best_oos_sharpe);
}
