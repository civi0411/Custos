//! Deterministic Wake Circuit Breaker for Autonomous Experiment Supervision.
//!
//! Prevents infinite `run -> fail -> auto-wake -> tweak -> run` loops by capping
//! consecutive non-improving wakes and repeated identical error signatures.

use std::collections::HashMap;

#[derive(Debug, Clone, Default)]
pub struct AttemptWakeState {
    pub consecutive_wakes: u32,
    pub last_error_hash: Option<u64>,
    pub repeated_error_count: u32,
    pub tripped: bool,
}

#[derive(Debug, Default)]
pub struct WakeCircuitBreaker {
    states: HashMap<String, AttemptWakeState>,
}

impl WakeCircuitBreaker {
    pub const MAX_CONSECUTIVE_WAKES: u32 = 3;
    pub const MAX_REPEATED_ERRORS: u32 = 2;

    /// Evaluates whether an auto-wake is allowed for `attempt_id`, returning `false` if tripped.
    pub fn record_and_check(&mut self, attempt_id: &str, error_signature: Option<&str>) -> bool {
        let entry = self.states.entry(attempt_id.to_string()).or_default();
        if entry.tripped {
            return false;
        }
        entry.consecutive_wakes += 1;

        if let Some(sig) = error_signature {
            let h = simple_hash(sig);
            if entry.last_error_hash == Some(h) {
                entry.repeated_error_count += 1;
            } else {
                entry.last_error_hash = Some(h);
                entry.repeated_error_count = 1;
            }
            if entry.repeated_error_count >= Self::MAX_REPEATED_ERRORS {
                entry.tripped = true;
                return false;
            }
        }

        if entry.consecutive_wakes > Self::MAX_CONSECUTIVE_WAKES {
            entry.tripped = true;
            return false;
        }
        true
    }
}

fn simple_hash(s: &str) -> u64 {
    let mut h: u64 = 14695981039346656037;
    for b in s.as_bytes() {
        h ^= *b as u64;
        h = h.wrapping_mul(1099511628211);
    }
    h
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn breaker_trips_on_repeated_error_or_max_wakes() {
        let mut b = WakeCircuitBreaker::default();
        assert!(b.record_and_check("att_1", Some("CUDA out of memory")));
        assert!(!b.record_and_check("att_1", Some("CUDA out of memory")));

        let mut b2 = WakeCircuitBreaker::default();
        assert!(b2.record_and_check("att_2", Some("err_a")));
        assert!(b2.record_and_check("att_2", Some("err_b")));
        assert!(b2.record_and_check("att_2", Some("err_c")));
        assert!(!b2.record_and_check("att_2", Some("err_d")));
    }
}
