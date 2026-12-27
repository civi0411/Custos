//! Zero-I/O kernel-verified execution proof for Boss -> Specialist Bot delegations.

use serde::{Deserialize, Serialize};

/// Summary of one file modified during a delegated child run.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TouchedFileStat {
    pub path: String,
    pub added_lines: u32,
    pub removed_lines: u32,
}

/// Verified shell command execution observed by the kernel outbox/span ledger.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct VerifiedCommandTail {
    pub command: String,
    pub exit_code: i32,
    /// Bounded, redacted tail of stdout/stderr (capped at 1,500 chars).
    pub output_tail: String,
}

/// Summary of an independent deterministic verifier run during delegation.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct VerifierReceiptSummary {
    pub verifier_id: String,
    pub passed: bool,
    pub artifact_hash: Option<String>,
}

/// Non-forgeable execution receipt collected by the kernel for every child delegation.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct DelegationExecutionProof {
    pub child_run_id: String,
    pub files_touched: Vec<TouchedFileStat>,
    pub commands_executed: u32,
    pub last_command: Option<VerifiedCommandTail>,
    pub verifier_receipts: Vec<VerifierReceiptSummary>,
    pub contradiction_warning: Option<String>,
    /// Non-coding workbench actions observed during execution (e.g. `run_backtest`, `research_verify_claim`).
    #[serde(default)]
    pub domain_actions: Vec<String>,
    /// Count of domain-specific verifier/simulation/claim checks recorded for the child run.
    #[serde(default)]
    pub domain_metrics: u32,
}

impl DelegationExecutionProof {
    /// Checks whether a Bot's prose summary contradicts verified kernel execution facts.
    pub fn evaluate_contradiction(&mut self, claimed_summary: &str) {
        let lower = claimed_summary.to_lowercase();
        let negated_test_claim = lower.contains("no tests pass")
            || lower.contains("zero tests pass")
            || lower.contains("0 tests pass")
            || lower.contains("none of the tests pass")
            || lower.contains("không có kiểm thử nào đạt")
            || lower.contains("không kiểm thử nào đạt");
        let claims_tests_passed = !negated_test_claim
            && (lower.contains("all tests pass")
                || lower.contains("tests passed")
                || lower.contains("build succeeded")
                || lower.contains("compilation successful")
                || lower.contains("compiled successfully")
                || lower.contains("passed cleanly")
                || lower.contains("tất cả kiểm thử đã đạt")
                || lower.contains("kiểm thử đã đạt")
                || lower.contains("build thành công")
                || lower.contains("biên dịch thành công"));

        if let Some(ref cmd) = self.last_command {
            if cmd.exit_code != 0 && claims_tests_passed {
                self.contradiction_warning = Some(format!(
                    "Summary claims success, but last verified command `{}` exited with code {}.",
                    cmd.command, cmd.exit_code
                ));
                return;
            }
        } else if claims_tests_passed
            && self.verifier_receipts.is_empty()
            && self.domain_metrics == 0
        {
            self.contradiction_warning = Some(
                "Summary claims tests/build passed, but zero verified commands or verifiers were executed."
                    .to_string(),
            );
            return;
        }

        if let Some(failed) = self.verifier_receipts.iter().find(|v| !v.passed) {
            if claims_tests_passed {
                self.contradiction_warning = Some(format!(
                    "Summary claims success, but deterministic verifier `{}` failed.",
                    failed.verifier_id
                ));
                return;
            }
        }

        // KernelGroundingChecker verification: if summary cites numbers when zero commands/verifiers ran, warn.
        let mut ledger = crate::evidence::grounding::GroundingLedger::default();
        ledger.push_entity_metric(&self.child_run_id, self.commands_executed as f64);
        ledger.push_entity_metric(&self.child_run_id, self.files_touched.len() as f64);
        ledger.push_entity_metric(&self.child_run_id, self.domain_metrics as f64);
        if let Some(ref cmd) = self.last_command {
            ledger.push_entity_text(&self.child_run_id, &cmd.output_tail);
            ledger.push_entity_metric(&self.child_run_id, cmd.exit_code as f64);
        }
        for v in &self.verifier_receipts {
            ledger.push_entity_text(&self.child_run_id, &v.verifier_id);
        }
        let violations =
            crate::evidence::grounding::KernelGroundingChecker::check(claimed_summary, &ledger);
        if !violations.is_empty()
            && self.commands_executed == 0
            && self.verifier_receipts.is_empty()
        {
            let tokens: Vec<String> = violations.into_iter().take(4).map(|v| v.token).collect();
            self.contradiction_warning = Some(format!(
                "Summary cites unverified metrics/tokens ({}) with zero executed commands or verifiers.",
                tokens.join(", ")
            ));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_contradiction_when_last_command_failed() {
        let mut proof = DelegationExecutionProof {
            child_run_id: "run_1".into(),
            commands_executed: 1,
            last_command: Some(VerifiedCommandTail {
                command: "cargo test".into(),
                exit_code: 101,
                output_tail: "test failed".into(),
            }),
            ..Default::default()
        };
        proof.evaluate_contradiction("All tests passed cleanly!");
        assert!(proof
            .contradiction_warning
            .as_deref()
            .is_some_and(|w| w.contains("exited with code 101")));
    }

    #[test]
    fn detects_contradiction_when_no_command_executed() {
        let mut proof = DelegationExecutionProof {
            child_run_id: "run_2".into(),
            ..Default::default()
        };
        proof.evaluate_contradiction("Tests passed and build succeeded.");
        assert!(proof
            .contradiction_warning
            .as_deref()
            .is_some_and(|w| w.contains("zero verified commands")));
    }

    #[test]
    fn accepts_domain_metrics_without_shell_commands() {
        let mut proof = DelegationExecutionProof {
            child_run_id: "run_quant".into(),
            domain_actions: vec!["quant_strategy_sweep".into()],
            domain_metrics: 1,
            ..Default::default()
        };
        proof.evaluate_contradiction("Passed cleanly across sweep candidates.");
        assert_eq!(proof.contradiction_warning, None);
    }

    #[test]
    fn ignores_negated_claims_and_detects_vietnamese_and_compilation_claims() {
        let mut neg = DelegationExecutionProof {
            child_run_id: "run_neg".into(),
            ..Default::default()
        };
        neg.evaluate_contradiction("No tests passed.");
        assert_eq!(neg.contradiction_warning, None);

        let mut vi = DelegationExecutionProof {
            child_run_id: "run_vi".into(),
            verifier_receipts: vec![VerifierReceiptSummary {
                verifier_id: "ci".into(),
                passed: false,
                artifact_hash: None,
            }],
            ..Default::default()
        };
        vi.evaluate_contradiction("Tất cả kiểm thử đã đạt");
        assert!(vi.contradiction_warning.is_some());

        let mut comp = DelegationExecutionProof {
            child_run_id: "run_comp".into(),
            ..Default::default()
        };
        comp.evaluate_contradiction("Compilation successful");
        assert!(comp.contradiction_warning.is_some());
    }
}
