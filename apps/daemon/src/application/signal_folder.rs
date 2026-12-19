//! Structured `::custos::` signal folding with monotonic `knows_less` checkpoint
//! retention and 500ms SSE emission throttling.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FoldedSignal {
    pub phase: Option<String>,
    pub step: Option<u64>,
    #[serde(default)]
    pub m: BTreeMap<String, f64>,
}

pub struct SignalFolder {
    pub current_phase: Option<String>,
    pub latest_step: Option<u64>,
    pub metrics: BTreeMap<String, f64>,
    last_emit: Option<Instant>,
    min_emit_interval: Duration,
}

impl Default for SignalFolder {
    fn default() -> Self {
        Self::new(Duration::from_millis(500))
    }
}

impl SignalFolder {
    pub fn new(min_emit_interval: Duration) -> Self {
        Self {
            current_phase: None,
            latest_step: None,
            metrics: BTreeMap::new(),
            last_emit: None,
            min_emit_interval,
        }
    }

    /// Folds a stdout/stderr chunk and returns `true` when an SSE broadcast should fire.
    pub fn ingest_chunk(&mut self, text: &str) -> bool {
        let mut phase_changed = false;
        let mut updated = false;

        for line in text.lines() {
            if let Some(json_part) = line.split("::custos::").nth(1) {
                if let Ok(sig) = serde_json::from_str::<FoldedSignal>(json_part.trim()) {
                    if let Some(phase) = sig.phase {
                        if self.current_phase.as_deref() != Some(phase.as_str()) {
                            self.current_phase = Some(phase);
                            phase_changed = true;
                        }
                    }
                    if let Some(step) = sig.step {
                        self.latest_step =
                            Some(self.latest_step.map_or(step, |prev| prev.max(step)));
                    }
                    // Monotonic `knows_less`: only update keys present in this signal.
                    for (k, v) in sig.m {
                        if v.is_finite() {
                            self.metrics.insert(k, v);
                            updated = true;
                        }
                    }
                }
            } else if let Some(val) = parse_kv_metric(line, "val_loss=") {
                self.metrics.insert("val_loss".to_string(), val);
                updated = true;
            }
        }

        if !updated && !phase_changed {
            return false;
        }
        let now = Instant::now();
        let interval_elapsed = self
            .last_emit
            .is_none_or(|prev| now.duration_since(prev) >= self.min_emit_interval);
        if phase_changed || interval_elapsed {
            self.last_emit = Some(now);
            true
        } else {
            false
        }
    }
}

fn parse_kv_metric(line: &str, key: &str) -> Option<f64> {
    let idx = line.find(key)?;
    let rest = &line[idx + key.len()..];
    let token = rest
        .split(|c: char| c.is_whitespace() || c == ',' || c == ';')
        .next()?;
    token.parse::<f64>().ok().filter(|v| v.is_finite())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn folds_structured_and_retains_prior_metrics() {
        let mut folder = SignalFolder::new(Duration::from_millis(500));
        assert!(folder.ingest_chunk(
            "::custos:: {\"phase\":\"train\",\"step\":100,\"m\":{\"val_loss\":0.42,\"acc\":0.81}}"
        ));
        // Second signal omits `acc`; `knows_less` must retain `acc = 0.81` and throttle within 500ms.
        assert!(!folder.ingest_chunk(
            "::custos:: {\"phase\":\"train\",\"step\":120,\"m\":{\"val_loss\":0.39}}"
        ));
        assert_eq!(folder.metrics.get("val_loss"), Some(&0.39));
        assert_eq!(folder.metrics.get("acc"), Some(&0.81));
        assert_eq!(folder.latest_step, Some(120));
    }
}
