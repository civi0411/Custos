//! Probability of Backtest Overfitting (PBO) via CSCV
//!
//! Implements Combinatorially Symmetric Cross-Validation (CSCV) to assess the
//! probability that the highest-ranking in-sample strategy variant underperforms
//! the median strategy out-of-sample (Bailey, Borwein, López de Prado & Zhu, 2014).

use custos_contracts::DomainError;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PboResult {
    pub available: bool,
    pub probability: f64,
    pub samples: usize,
    pub median_logit: f64,
    pub logits: Vec<f64>,
    pub is_overfitted: bool,
    pub status: String,
}

/// Helper to generate up to `limit` symmetric `(combo, complement)` pairs of indices out of `n`
/// without OOM, preserving CSCV train/test balance across all sub-periods even when capped.
fn generate_combinations_bounded(n: usize, k: usize, limit: usize) -> Vec<Vec<usize>> {
    if k == 0 || k >= n {
        return Vec::new();
    }
    let cap = if limit == 0 { 2_000 } else { limit.min(10_000) };
    let mut result = Vec::with_capacity(cap.min(256));
    let mut current = Vec::with_capacity(k);

    fn backtrack(
        start: usize,
        n: usize,
        k: usize,
        limit: usize,
        current: &mut Vec<usize>,
        result: &mut Vec<Vec<usize>>,
    ) {
        if result.len() >= limit {
            return;
        }
        if current.len() == k {
            result.push(current.clone());
            if result.len() < limit {
                let complement: Vec<usize> = (0..n).filter(|idx| !current.contains(idx)).collect();
                result.push(complement);
            }
            return;
        }
        for i in start..n {
            if result.len() >= limit {
                break;
            }
            current.push(i);
            backtrack(i + 1, n, k, limit, current, result);
            current.pop();
        }
    }

    // Fix element 0 in `current` so `(current, complement)` partitions combinations without duplicates.
    current.push(0);
    backtrack(1, n, k, cap, &mut current, &mut result);
    result
}

/// Computes the Probability of Backtest Overfitting (PBO) from a candidate score matrix.
///
/// Matrix dimensions: M strategy candidates (rows) x T sub-periods (columns).
/// Requires at least 2 candidates and at least 4 evaluation sub-periods.
pub fn calculate_pbo_cscv(
    score_matrix: &[Vec<f64>],
    max_combinations: usize,
) -> Result<PboResult, DomainError> {
    calculate_pbo_cscv_purged(score_matrix, max_combinations, 0, 0)
}

/// Computes CSCV PBO with optional boundary purging and embargoing (`T2.6`) to prevent
/// overlapping-label leakage between in-sample (train) and out-of-sample (test) slices.
pub fn calculate_pbo_cscv_purged(
    score_matrix: &[Vec<f64>],
    max_combinations: usize,
    purge_periods: usize,
    embargo_periods: usize,
) -> Result<PboResult, DomainError> {
    if score_matrix.len() < 2 {
        return Ok(PboResult {
            available: false,
            probability: 0.0,
            samples: 0,
            median_logit: 0.0,
            logits: Vec::new(),
            is_overfitted: false,
            status: "insufficient_candidates".into(),
        });
    }

    let min_periods = score_matrix.iter().map(|row| row.len()).min().unwrap_or(0);
    if min_periods < 4 {
        return Ok(PboResult {
            available: false,
            probability: 0.0,
            samples: 0,
            median_logit: 0.0,
            logits: Vec::new(),
            is_overfitted: false,
            status: "insufficient_periods".into(),
        });
    }

    let num_candidates = score_matrix.len();
    let half_periods = min_periods / 2;

    let combinations = generate_combinations_bounded(min_periods, half_periods, max_combinations);

    let mut logits = Vec::with_capacity(combinations.len());

    for train_indices in &combinations {
        let mut train_scores = vec![0.0; num_candidates];
        let mut test_scores = vec![0.0; num_candidates];

        let train_len = train_indices.len() as f64;
        let test_len = (min_periods - train_indices.len()) as f64;

        // Fast lookup for train membership + purged/embargoed test exclusion mask
        let mut is_train = vec![false; min_periods];
        for &idx in train_indices {
            is_train[idx] = true;
        }
        let mut is_excluded_test = vec![false; min_periods];
        if purge_periods > 0 || embargo_periods > 0 {
            for (t, &trained) in is_train.iter().enumerate().take(min_periods) {
                if !trained {
                    continue;
                }
                let start = t.saturating_sub(purge_periods);
                let end = (t + purge_periods + embargo_periods + 1).min(min_periods);
                for slot in is_excluded_test.iter_mut().take(end).skip(start) {
                    *slot = true;
                }
            }
        }
        let active_test_count = (0..min_periods)
            .filter(|&t| !is_train[t] && !is_excluded_test[t])
            .count();
        if active_test_count == 0 {
            continue;
        }
        let effective_test_len = active_test_count as f64;

        for (cand_idx, row) in score_matrix.iter().enumerate() {
            let mut train_sum = 0.0;
            let mut test_sum = 0.0;
            for t in 0..min_periods {
                if is_train[t] {
                    train_sum += row[t];
                } else if !is_excluded_test[t] {
                    test_sum += row[t];
                }
            }
            train_scores[cand_idx] = train_sum / train_len;
            test_scores[cand_idx] = test_sum / effective_test_len;
        }
        let _ = test_len;

        // Skip degenerate splits where all candidates tie identically (e.g., 0 fills across board).
        let clean = |s: f64| if s.is_finite() { s } else { f64::NEG_INFINITY };
        let first_test = clean(test_scores[0]);
        let has_test_dispersion = test_scores
            .iter()
            .skip(1)
            .any(|&s| (clean(s) - first_test).abs() > 1e-12);
        let first_train = clean(train_scores[0]);
        let has_train_dispersion = train_scores
            .iter()
            .skip(1)
            .any(|&s| (clean(s) - first_train).abs() > 1e-12);
        if !has_train_dispersion || !has_test_dispersion {
            continue;
        }

        // Find the in-sample (train) winning candidate (non-finite scores never win)
        let mut is_winner = 0;
        let mut best_train_score = first_train;
        for (i, &score) in train_scores.iter().enumerate().skip(1) {
            let s = clean(score);
            if s > best_train_score {
                best_train_score = s;
                is_winner = i;
            }
        }

        // Average 1-based rank of the IS winner in out-of-sample (test) scores (tie-safe).
        let winner_test_score = clean(test_scores[is_winner]);
        let mut strictly_worse = 0usize;
        let mut tied = 0usize;
        for &score in &test_scores {
            let s = clean(score);
            if (s - winner_test_score).abs() <= 1e-12 {
                tied += 1;
            } else if s < winner_test_score {
                strictly_worse += 1;
            }
        }
        let rank = strictly_worse as f64 + (tied as f64 + 1.0) / 2.0;

        let percentile = (rank / (num_candidates as f64 + 1.0)).clamp(1e-6, 1.0 - 1e-6);
        let logit = (percentile / (1.0 - percentile)).ln();
        logits.push(logit);
    }

    if logits.is_empty() {
        return Ok(PboResult {
            available: false,
            probability: 0.0,
            samples: 0,
            median_logit: 0.0,
            logits: Vec::new(),
            is_overfitted: false,
            status: "zero_dispersion".into(),
        });
    }

    let underperformed_count = logits.iter().filter(|&&l| l <= 0.0).count();
    let probability = (underperformed_count as f64 / logits.len() as f64).clamp(0.0, 1.0);

    let mut sorted_logits = logits.clone();
    sorted_logits.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let median_logit = sorted_logits[sorted_logits.len() / 2];

    let is_overfitted = probability > 0.50;

    Ok(PboResult {
        available: true,
        probability: (probability * 10000.0).round() / 10000.0,
        samples: logits.len(),
        median_logit: (median_logit * 10000.0).round() / 10000.0,
        logits: logits.into_iter().take(200).collect(),
        is_overfitted,
        status: if is_overfitted {
            "overfitted"
        } else {
            "robust"
        }
        .into(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_pbo_cscv_insufficient_inputs() {
        let matrix = vec![vec![1.0, 2.0]];
        let result = calculate_pbo_cscv(&matrix, 100).expect("handles small matrix");
        assert!(!result.available);
        assert_eq!(result.status, "insufficient_candidates");

        let matrix_few_periods = vec![vec![1.0, 2.0], vec![2.0, 3.0]];
        let result2 = calculate_pbo_cscv(&matrix_few_periods, 100).expect("handles few periods");
        assert!(!result2.available);
        assert_eq!(result2.status, "insufficient_periods");
    }

    #[test]
    fn test_pbo_cscv_calculation() {
        // 4 strategy candidates across 6 sub-periods
        let matrix = vec![
            vec![1.5, 2.0, 1.8, 1.2, 0.9, 1.4],    // Robust performer
            vec![2.5, 2.2, 2.9, -1.0, -0.5, -0.8], // Overfitted: good first half, bad second
            vec![0.5, 0.6, 0.4, 0.5, 0.7, 0.6],    // Consistent low performer
            vec![1.2, 1.1, 1.3, 1.4, 1.2, 1.3],    // Steady benchmark
        ];

        let result = calculate_pbo_cscv(&matrix, 500).expect("pbo calculated");
        assert!(result.available);
        assert_eq!(result.samples, 20); // 6 choose 3 = 20
        assert!(result.probability >= 0.0 && result.probability <= 1.0);
    }

    #[test]
    fn test_pbo_cscv_nan_guard_and_bounded_symmetry() {
        let combos = generate_combinations_bounded(8, 4, 10);
        assert_eq!(combos.len(), 10);
        let zero_in_train = combos.iter().filter(|c| c.contains(&0)).count();
        assert_eq!(
            zero_in_train, 5,
            "sub-period 0 must appear in train and test equally"
        );

        let nan_matrix = vec![
            vec![f64::NAN, f64::NAN, f64::NAN, f64::NAN],
            vec![1.0, 1.2, 1.1, 1.3],
            vec![0.2, 0.3, 0.1, 0.2],
        ];
        let res = calculate_pbo_cscv(&nan_matrix, 100).unwrap();
        assert!(res.available);
        assert!(
            !res.is_overfitted,
            "NaN candidate must not beat valid winner"
        );
    }

    #[test]
    fn test_pbo_cscv_purged_and_embargoed_excludes_boundary_slices() {
        let matrix = vec![
            vec![1.5, 2.0, 1.8, 1.2, 0.9, 1.4, 1.1, 1.6],
            vec![2.5, 2.2, 2.9, -1.0, -0.5, -0.8, 0.2, 0.1],
            vec![0.5, 0.6, 0.4, 0.5, 0.7, 0.6, 0.4, 0.5],
        ];
        let unpurged = calculate_pbo_cscv(&matrix, 200).unwrap();
        let purged = calculate_pbo_cscv_purged(&matrix, 200, 1, 1).unwrap();
        assert!(unpurged.available);
        // Tight purge+embargo drops boundary-contaminated combinations so fewer or equal samples remain.
        assert!(purged.samples <= unpurged.samples);
    }
}
