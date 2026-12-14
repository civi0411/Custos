//! Fail-closed 1-shot self-correcting Living Report updater using `KernelGroundingChecker`.
//!
//! Zero I/O: accepts a cheap-model generator closure/trait and audits every numeric token and
//! `<run>` / `<file>` tag before accepting an update. On failure, returns the exact violations for
//! 1 correction attempt; if still invalid, rejects the update and preserves the previous report.

use custos_contracts::{DomainError, GroundingLedger, GroundingViolation, KernelGroundingChecker};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum GroundedReportOutcome {
    Accepted { body: String, corrected_once: bool },
    Rejected { violations: Vec<GroundingViolation> },
}

pub struct GroundedReportUpdater;

impl GroundedReportUpdater {
    pub async fn update_with_one_retry<F, Fut>(
        previous: Option<&str>,
        ledger: &GroundingLedger,
        mut generate: F,
    ) -> Result<GroundedReportOutcome, DomainError>
    where
        F: FnMut(Option<String>) -> Fut,
        Fut: std::future::Future<Output = Result<String, DomainError>>,
    {
        let mut feedback: Option<String> = None;
        for attempt in 0..2 {
            let candidate = generate(feedback.take()).await?;
            let violations = KernelGroundingChecker::check(&candidate, ledger);
            if violations.is_empty() {
                return Ok(GroundedReportOutcome::Accepted {
                    body: candidate,
                    corrected_once: attempt == 1,
                });
            }
            if attempt == 1 {
                let _ = previous;
                return Ok(GroundedReportOutcome::Rejected { violations });
            }
            let summary = violations
                .iter()
                .map(|v| v.detail.as_str())
                .collect::<Vec<_>>()
                .join("; ");
            feedback = Some(format!(
                "Your report failed numeric/tag grounding: {summary}. Fix every listed item using only measured inputs."
            ));
        }
        Ok(GroundedReportOutcome::Rejected {
            violations: Vec::new(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn retries_once_on_hallucinated_number_and_accepts_fixed_report() {
        let mut ledger = GroundingLedger::default();
        ledger.push_entity_text("run_1", "loss=0.42");

        let mut calls = 0usize;
        let outcome = GroundedReportUpdater::update_with_one_retry(
            Some("Run <run id=\"run_1\" label=\"loss 0.42\" />"),
            &ledger,
            |err_feedback| {
                calls += 1;
                let reply = if err_feedback.is_none() {
                    "Run <run id=\"run_1\" label=\"loss 0.99\" />".to_string()
                } else {
                    "Run <run id=\"run_1\" label=\"loss 0.42\" />".to_string()
                };
                async move { Ok(reply) }
            },
        )
        .await
        .unwrap();

        assert_eq!(calls, 2);
        assert!(matches!(
            outcome,
            GroundedReportOutcome::Accepted {
                corrected_once: true,
                ..
            }
        ));
    }

    #[tokio::test]
    async fn rejects_persistently_hallucinated_report() {
        let mut ledger = GroundingLedger::default();
        ledger.push_entity_text("run_1", "loss=0.42");

        let outcome = GroundedReportUpdater::update_with_one_retry(None, &ledger, |_| async {
            Ok("Run <run id=\"run_1\" label=\"loss 99.9\" />".to_string())
        })
        .await
        .unwrap();

        assert!(matches!(outcome, GroundedReportOutcome::Rejected { .. }));
    }
}
