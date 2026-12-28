//! Budget Governor Service (Custos.md §16.3)
//!
//! Controls token and span quotas with atomic Reserve & Settle cycles,
//! enforcing the Anti-Gaming Invariant to prevent models from gaming execution limits.

use custos_contracts::{new_id, Budget, DomainError, Headroom, ReservationToken};
use std::collections::HashMap;
use std::sync::{Arc, RwLock};

#[derive(Debug)]
struct BudgetState {
    budget: Budget,
    active_reservations: HashMap<String, ReservationToken>,
}

#[derive(Debug, Clone)]
pub struct BudgetGovernor {
    state: Arc<RwLock<BudgetState>>,
}

impl BudgetGovernor {
    pub fn new(budget: Budget) -> Self {
        Self {
            state: Arc::new(RwLock::new(BudgetState {
                budget,
                active_reservations: HashMap::new(),
            })),
        }
    }

    /// Reserves computational tokens/spans before dispatching model inference.
    pub fn reserve(
        &self,
        task_id: &str,
        spans: u32,
        tokens: u64,
    ) -> Result<ReservationToken, DomainError> {
        let mut state = self.state.write().unwrap_or_else(|e| e.into_inner());
        state.budget.reserve(spans, tokens)?;

        let token = ReservationToken {
            token_id: new_id("rsrv"),
            task_id: task_id.to_string(),
            reserved_spans: spans,
            reserved_tokens: tokens,
        };
        state
            .active_reservations
            .insert(token.token_id.clone(), token.clone());

        Ok(token)
    }

    /// Settles the actual consumption atomically against the caller's own reservation.
    /// Keeps the reservation token intact if validation fails so callers can still refund.
    pub fn settle(
        &self,
        token_id: &str,
        actual_spans: u32,
        actual_tokens: u64,
    ) -> Result<(), DomainError> {
        let mut state = self.state.write().unwrap_or_else(|e| e.into_inner());
        let token =
            state
                .active_reservations
                .get(token_id)
                .ok_or_else(|| DomainError::NotFound {
                    kind: "ReservationToken".into(),
                    id: token_id.into(),
                })?;

        if actual_spans > token.reserved_spans || actual_tokens > token.reserved_tokens {
            return Err(DomainError::InvariantViolation(format!(
                "Cannot settle {actual_spans} spans and {actual_tokens} tokens from reservation '{}' of {} spans and {} tokens",
                token_id, token.reserved_spans, token.reserved_tokens
            )));
        }

        let mut next_budget = state.budget.clone();
        next_budget.settle(actual_spans, actual_tokens)?;
        let span_diff = token.reserved_spans - actual_spans;
        let token_diff = token.reserved_tokens - actual_tokens;
        if span_diff > 0 || token_diff > 0 {
            next_budget.refund(span_diff, token_diff)?;
        }

        state.budget = next_budget;
        state.active_reservations.remove(token_id);
        Ok(())
    }

    /// Refunds the entire reservation atomically upon cancellation or dispatch failure.
    pub fn refund(&self, token_id: &str) -> Result<(), DomainError> {
        let mut state = self.state.write().unwrap_or_else(|e| e.into_inner());
        let token =
            state
                .active_reservations
                .get(token_id)
                .ok_or_else(|| DomainError::NotFound {
                    kind: "ReservationToken".into(),
                    id: token_id.into(),
                })?;

        let mut next_budget = state.budget.clone();
        next_budget.refund(token.reserved_spans, token.reserved_tokens)?;
        state.budget = next_budget;
        state.active_reservations.remove(token_id);
        Ok(())
    }

    /// Provides abstract headroom signal (Abundant, Constrained, Critical) without leaking raw counters (Anti-Gaming).
    pub fn headroom(&self) -> Headroom {
        let state = self.state.read().unwrap_or_else(|e| e.into_inner());
        state.budget.headroom()
    }

    /// Returns a snapshot of the current budget metrics.
    pub fn snapshot(&self) -> Budget {
        let state = self.state.read().unwrap_or_else(|e| e.into_inner());
        state.budget.clone()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_budget_governor_reserve_settle_refund_cycle() {
        let governor = BudgetGovernor::new(Budget::new(10, 1000, 100));

        assert_eq!(governor.headroom(), Headroom::Abundant);

        // Reserve 400 tokens
        let token = governor.reserve("task_1", 1, 400).expect("Reserve ok");
        assert_eq!(token.reserved_tokens, 400);

        // Settle actual 250 tokens (150 should be automatically refunded)
        governor.settle(&token.token_id, 1, 250).expect("Settle ok");

        let snap = governor.snapshot();
        assert_eq!(snap.settled_tokens, 250);
        assert_eq!(snap.reserved_tokens, 0);

        // Reserve another 600 tokens (total 250 + 600 = 850 / 1000 => 150 remaining = 15%)
        let token2 = governor.reserve("task_1", 1, 600).expect("Reserve ok");
        assert_eq!(governor.headroom(), Headroom::Constrained);

        // Refund token2 -> back to Abundant (250 / 1000)
        governor.refund(&token2.token_id).expect("Refund ok");
        let snap2 = governor.snapshot();
        assert_eq!(snap2.reserved_tokens, 0);
        assert_eq!(governor.headroom(), Headroom::Abundant);
    }

    #[test]
    fn failed_settle_preserves_token_and_never_consumes_peer_reservation() {
        let governor = BudgetGovernor::new(Budget::new(10, 1000, 100));
        let solo = governor.reserve("solo", 1, 100).expect("reserve solo");
        assert!(matches!(
            governor.settle(&solo.token_id, 1, 1500),
            Err(DomainError::InvariantViolation(_))
        ));
        assert_eq!(governor.snapshot().reserved_tokens, 100);
        governor
            .refund(&solo.token_id)
            .expect("refund still works after failed settle");
        assert_eq!(governor.snapshot().reserved_tokens, 0);

        let a = governor.reserve("A", 1, 100).expect("reserve A");
        let b = governor.reserve("B", 1, 300).expect("reserve B");
        assert!(matches!(
            governor.settle(&a.token_id, 1, 250),
            Err(DomainError::InvariantViolation(_))
        ));
        assert_eq!(governor.snapshot().reserved_tokens, 400);
        governor.refund(&a.token_id).expect("refund A");
        governor.refund(&b.token_id).expect("refund B full 300");
        assert_eq!(governor.snapshot().reserved_tokens, 0);
        assert!(matches!(
            governor.refund(&b.token_id),
            Err(DomainError::NotFound { .. })
        ));
    }
}
