//! Collects non-forgeable `DelegationExecutionProof` receipts from kernel run/span/outbox records.

use custos_contracts::{
    DelegationExecutionProof, OutboxPort, TouchedFileStat, VerifiedCommandTail,
    VerifierReceiptSummary,
};
use std::collections::BTreeSet;

const MAX_COMMAND_TAIL_CHARS: usize = 1_500;

fn is_domain_proof_tool(tool_name: &str) -> bool {
    matches!(
        tool_name,
        "run_backtest"
            | "quant_strategy_sweep"
            | "quant_factors_discover"
            | "quant_pbo_evaluate"
            | "quant_dsr_calculate"
            | "quant_review_analyze"
            | "quant_order_propose"
            | "research_save_source"
            | "research_propose_claim"
            | "research_verify_claim"
            | "research_save_recipe"
            | "research_save_synthesis_proposal"
            | "notebook_upsert_cell"
            | "publish_artifact"
            | "publish_blackboard_artifact"
            | "save_draft"
            | "queue_outbox"
            | "save_note"
            | "automation_schedule_job"
            | "schedule_task"
    )
}

/// Builds a kernel-verified execution proof for a completed/failed delegated child run.
pub(super) async fn collect_delegation_proof(
    store: &custos_storage::SqliteTaskStore,
    child_task_id: &str,
    child_run_id: &str,
    claimed_summary: &str,
) -> DelegationExecutionProof {
    let mut proof = DelegationExecutionProof {
        child_run_id: child_run_id.to_string(),
        ..Default::default()
    };

    let mut touched_paths: BTreeSet<String> = BTreeSet::new();
    let mut domain_actions: BTreeSet<String> = BTreeSet::new();

    let mut entries = Vec::new();
    for status in [
        custos_contracts::OutboxStatus::Receipted,
        custos_contracts::OutboxStatus::Failed,
    ] {
        if let Ok(mut batch) = store
            .outbox()
            .list_by_task_and_status(child_task_id, status)
            .await
        {
            entries.append(&mut batch);
        }
    }

    for entry in entries {
        let action = entry.action_id.to_ascii_lowercase();
        let target = entry
            .recipient
            .clone()
            .unwrap_or_else(|| entry.action_id.clone());
        if action.contains("write") || action.contains("edit") || action.contains("patch") {
            if !target.trim().is_empty() {
                touched_paths.insert(target);
            }
        } else if action.contains("bash") || action.contains("shell") || action.contains("exec") {
            proof.commands_executed = proof.commands_executed.saturating_add(1);
            let exit_code = match entry.status {
                custos_contracts::OutboxStatus::Receipted => 0,
                _ => 1,
            };
            let raw_tail = entry
                .error_message
                .as_deref()
                .or(entry.payload_json.as_deref())
                .unwrap_or("");
            let tail = raw_tail
                .chars()
                .rev()
                .take(MAX_COMMAND_TAIL_CHARS)
                .collect::<String>()
                .chars()
                .rev()
                .collect();
            proof.last_command = Some(VerifiedCommandTail {
                command: target,
                exit_code,
                output_tail: tail,
            });
        } else if action.contains("verif") {
            proof.verifier_receipts.push(VerifierReceiptSummary {
                verifier_id: target,
                passed: entry.status == custos_contracts::OutboxStatus::Receipted,
                artifact_hash: Some(entry.argument_digest.clone()),
            });
        }
    }

    if let Ok(Some(run)) = store.runs().get_run(child_run_id) {
        if let Some(activities) = run.metadata.get("activities").and_then(|v| v.as_array()) {
            for act in activities {
                if act.get("kind").and_then(|v| v.as_str()) != Some("tool_output") {
                    continue;
                }
                let Some(payload) = act.get("payload") else {
                    continue;
                };
                let tool_name = payload
                    .get("name")
                    .or_else(|| payload.get("tool"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                if tool_name.is_empty() {
                    continue;
                }
                let out = payload.get("output").or_else(|| payload.get("result"));
                if tool_name == "run_verifier" {
                    let vid = out
                        .and_then(|o| o.get("verifier_id").or_else(|| o.get("id")))
                        .and_then(|v| v.as_str())
                        .unwrap_or("run_verifier")
                        .to_string();
                    let passed = out
                        .and_then(|o| o.get("passed"))
                        .and_then(|v| v.as_bool())
                        .unwrap_or(false);
                    if !proof.verifier_receipts.iter().any(|r| r.verifier_id == vid) {
                        proof.verifier_receipts.push(VerifierReceiptSummary {
                            verifier_id: vid,
                            passed,
                            artifact_hash: None,
                        });
                    }
                } else if is_domain_proof_tool(tool_name) {
                    proof.domain_metrics = proof.domain_metrics.saturating_add(1);
                    let detail = out
                        .and_then(|o| {
                            o.get("best_formula")
                                .or_else(|| o.get("strategy_id"))
                                .or_else(|| o.get("claim_id"))
                                .or_else(|| o.get("title"))
                                .or_else(|| o.get("artifact_id"))
                                .and_then(|v| v.as_str())
                        })
                        .map(|s| format!("{tool_name}: {s}"))
                        .unwrap_or_else(|| tool_name.to_string());
                    domain_actions.insert(detail);
                }
            }
        }
    }

    proof.domain_actions = domain_actions.into_iter().take(16).collect();
    proof.files_touched = touched_paths
        .into_iter()
        .map(|path| TouchedFileStat {
            path,
            added_lines: 0,
            removed_lines: 0,
        })
        .collect();

    proof.evaluate_contradiction(claimed_summary);
    proof
}
