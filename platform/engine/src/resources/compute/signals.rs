//! Pure Zero-I/O experiment progress parsing and deterministic tripwire evaluation.

use custos_contracts::{AttentionFlag, AttentionFlagKind, GroundingLedger, ProgressSignal};

pub const PROGRESS_PREFIX: &str = "::custos::";

/// Parses a single log line for an embedded `::custos:: {...}` structured progress JSON payload.
pub fn parse_progress_line(line: &str) -> Option<ProgressSignal> {
    let idx = line.find(PROGRESS_PREFIX)?;
    let rest = line[idx + PROGRESS_PREFIX.len()..].trim();
    if rest.is_empty() {
        return None;
    }
    serde_json::from_str::<ProgressSignal>(rest).ok()
}

pub struct TripwireInput<'a> {
    pub attempt_id: &'a str,
    pub signals: &'a [ProgressSignal],
    pub log_tail: &'a str,
    pub seconds_since_last_output: u64,
    pub stall_threshold_secs: u64,
    pub primary_metric_key: Option<&'a str>,
    pub parent_metric_value: Option<f64>,
    pub parent_series: Option<&'a [(f64, f64)]>,
    pub higher_is_better: bool,
    pub now_epoch_secs: i64,
}

/// Evaluates deterministic, Zero-I/O tripwires against parsed signals and recent log output.
pub fn evaluate_tripwires(input: &TripwireInput<'_>) -> Vec<AttentionFlag> {
    let mut flags = Vec::new();

    // 1. Non-finite metric check (NaN/Inf in structured signals or log tail)
    let mut non_finite_key: Option<String> = None;
    for sig in input.signals {
        for (k, v) in &sig.metrics {
            let is_bad = match v {
                serde_json::Value::Number(n) => n.as_f64().is_some_and(|f| !f.is_finite()),
                serde_json::Value::String(s) => {
                    let lower = s.trim().to_ascii_lowercase();
                    matches!(
                        lower.as_str(),
                        "nan" | "inf" | "-inf" | "infinity" | "-infinity"
                    )
                }
                _ => false,
            };
            if is_bad {
                non_finite_key = Some(k.clone());
                break;
            }
        }
        if non_finite_key.is_some() {
            break;
        }
    }
    let lower_tail = input.log_tail.to_ascii_lowercase();
    if non_finite_key.is_none()
        && (lower_tail.contains("loss=nan")
            || lower_tail.contains("loss: nan")
            || lower_tail.contains("loss=inf")
            || lower_tail.contains("loss: inf"))
    {
        non_finite_key = Some("loss".to_string());
    }
    if let Some(key) = non_finite_key {
        flags.push(AttentionFlag::new(
            input.attempt_id,
            AttentionFlagKind::NonFinite,
            format!("non_finite_{key}"),
            format!("Non-finite metric '{key}' detected"),
            format!("Metric '{key}' reported NaN or Inf during execution"),
            input.now_epoch_secs,
        ));
    }

    // 2. OOM or crash signature check
    let oom_patterns = [
        "cuda out of memory",
        "outofmemoryerror",
        "mps backend out of memory",
        "segmentation fault",
        "sigkill",
    ];
    if let Some(matched) = oom_patterns.iter().find(|p| lower_tail.contains(**p)) {
        flags.push(AttentionFlag::new(
            input.attempt_id,
            AttentionFlagKind::OomOrCrash,
            "oom_or_crash",
            "OOM or crash signature detected in log",
            format!("Matched failure signature '{matched}' in attempt output"),
            input.now_epoch_secs,
        ));
    }

    // 3. Silent stall check
    if input.stall_threshold_secs > 0
        && input.seconds_since_last_output >= input.stall_threshold_secs
    {
        flags.push(AttentionFlag::new(
            input.attempt_id,
            AttentionFlagKind::SilentStall,
            format!("silent_stall_{}", input.stall_threshold_secs),
            "Attempt stalled with no output",
            format!(
                "No log output observed for {}s (threshold {}s)",
                input.seconds_since_last_output, input.stall_threshold_secs
            ),
            input.now_epoch_secs,
        ));
    }

    // 4. Regression vs parent metric check (uses step-linear interpolation when parent_series is available)
    if let Some(key) = input.primary_metric_key {
        let latest_sig = input
            .signals
            .iter()
            .rev()
            .find(|s| s.metrics.get(key).and_then(|v| v.as_f64()).is_some());
        if let Some(sig) = latest_sig {
            let latest_val = sig.metrics.get(key).and_then(|v| v.as_f64());
            let parent_val = if let (Some(series), Some(step)) = (input.parent_series, sig.step) {
                let mut ledger = GroundingLedger::default();
                ledger
                    .step_series
                    .insert(("parent".into(), key.into()), series.to_vec());
                ledger.parent_at("parent", key, step as f64)
            } else {
                input.parent_metric_value
            };
            if let (Some(latest_val), Some(parent_val)) = (latest_val, parent_val) {
                if latest_val.is_finite() && parent_val.is_finite() {
                    let regressed = if input.higher_is_better {
                        latest_val < parent_val
                    } else {
                        latest_val > parent_val
                    };
                    if regressed {
                        flags.push(AttentionFlag::new(
                            input.attempt_id,
                            AttentionFlagKind::RegressedVsParent,
                            format!("regressed_{key}"),
                            format!("Metric '{key}' regressed vs parent"),
                            format!(
                                "Latest {key}={latest_val:.4} regressed vs parent {key}={parent_val:.4}"
                            ),
                            input.now_epoch_secs,
                        ));
                    }
                }
            }
        }
    }

    flags
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_progress_line_extracts_valid_payload_and_ignores_noise() {
        assert!(parse_progress_line("epoch 1 loss=0.5").is_none());
        let sig = parse_progress_line(
            r#"[12:00] ::custos:: {"phase":"train","step":10,"total":100,"metrics":{"loss":0.42}}"#,
        )
        .unwrap();
        assert_eq!(sig.phase.as_deref(), Some("train"));
        assert_eq!(sig.step, Some(10));
        assert_eq!(sig.total, Some(100));
        assert_eq!(sig.metrics.get("loss").and_then(|v| v.as_f64()), Some(0.42));
    }

    #[test]
    fn evaluate_tripwires_detects_all_deterministic_conditions() {
        let sig =
            parse_progress_line(r#"::custos:: {"step":5,"metrics":{"loss":"NaN","acc":0.61}}"#)
                .unwrap();
        let flags = evaluate_tripwires(&TripwireInput {
            attempt_id: "att_1",
            signals: &[sig],
            log_tail: "RuntimeError: CUDA out of memory. Tried to allocate 2 GiB",
            seconds_since_last_output: 700,
            stall_threshold_secs: 600,
            primary_metric_key: Some("acc"),
            parent_metric_value: Some(0.75),
            parent_series: None,
            higher_is_better: true,
            now_epoch_secs: 1_700_000_000,
        });
        let kinds: Vec<AttentionFlagKind> = flags.iter().map(|f| f.kind).collect();
        assert!(kinds.contains(&AttentionFlagKind::NonFinite));
        assert!(kinds.contains(&AttentionFlagKind::OomOrCrash));
        assert!(kinds.contains(&AttentionFlagKind::SilentStall));
        assert!(kinds.contains(&AttentionFlagKind::RegressedVsParent));
    }
}
