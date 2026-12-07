//! Structured Magentic-One Dual-Ledger Snapshot (`Task Ledger` + `Progress Ledger`)
//!
//! Provides a serializable one-line projection of objective, verified facts, assumptions,
//! active topology, per-node token budget allocation, and replan counter for `run.metadata["dual_ledger"]`.

use custos_contracts::workflow::WorkflowRevision;
use serde::{Deserialize, Serialize};

use super::explain::DecisionExplain;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DualLedgerNode {
    pub node_id: String,
    pub step_name: String,
    pub role: String,
    pub harness_id: String,
    pub allocated_budget_tokens: u64,
    #[serde(default)]
    pub depends_on: Vec<String>,
    pub status: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DualLedgerSnapshot {
    pub objective: String,
    pub verified_facts: Vec<String>,
    pub assumptions: Vec<String>,
    pub topology: String,
    pub allocated_budget_tokens: u64,
    pub nodes: Vec<DualLedgerNode>,
    pub replan_count: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub s1_confidence: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub s1_rationale: Option<String>,
}

impl DualLedgerSnapshot {
    pub fn from_revision(
        goal: &str,
        revision: &WorkflowRevision,
        explain: Option<&DecisionExplain>,
    ) -> Self {
        let trimmed_goal = goal.trim();
        let objective = if trimmed_goal.is_empty() {
            format!("Task {}", revision.task_id)
        } else {
            trimmed_goal.to_string()
        };

        let topology = match explain {
            Some(exp) => exp.chosen_topology.to_string(),
            None => infer_topology_label(revision).to_string(),
        };

        let sum_node_budgets: u64 = revision
            .nodes
            .iter()
            .map(|n| n.allocated_budget_tokens)
            .fold(0u64, u64::saturating_add);
        let allocated_budget_tokens = if sum_node_budgets > 0 {
            sum_node_budgets
        } else {
            explain.map(|e| e.estimated_tokens).unwrap_or(0)
        };

        let mut verified_facts = vec![
            format!("task_id={}", revision.task_id),
            format!("revision_id={}", revision.revision_id),
        ];
        let mut s1_confidence = None;
        let mut s1_rationale = None;
        if let Some(exp) = explain {
            verified_facts.push(format!("chosen_harness={}", exp.chosen_harness_id));
            let admissible_count = exp.candidates.iter().filter(|c| c.admissible).count();
            verified_facts.push(format!(
                "admissible_candidates={}/{}",
                admissible_count,
                exp.candidates.len()
            ));
            if let Some((conf, rat)) = super::selector::parse_s1_calibration(&exp.reasoning) {
                s1_confidence = Some(conf);
                if !rat.is_empty() {
                    s1_rationale = Some(rat);
                }
                verified_facts.push(format!("s1_confidence={conf:.2}"));
            }
            for seg in exp.reasoning.split(';').map(str::trim) {
                if seg.starts_with("s1_ecosystem:") {
                    verified_facts.push(seg.to_string());
                }
            }
        }
        for ob in &revision.obligations {
            verified_facts.push(format!("obligation:{ob}"));
        }

        let mut assumptions = Vec::new();
        if let Some(exp) = explain {
            if exp.unknown_tokens > 0 {
                assumptions.push(format!(
                    "unknown_investigation_reserve_tokens={}",
                    exp.unknown_tokens
                ));
            }
            if !exp.reasoning.trim().is_empty() {
                assumptions.push(exp.reasoning.clone());
            }
        }
        if revision.nodes.iter().any(|n| !n.write_set.is_empty()) {
            assumptions.push("write_sets_governed_by_capability_gate".to_string());
        }

        let nodes = revision
            .nodes
            .iter()
            .map(|node| {
                let depends_on = revision
                    .dependencies
                    .iter()
                    .filter(|(_, to)| to == &node.node_id)
                    .map(|(from, _)| from.clone())
                    .collect();
                DualLedgerNode {
                    node_id: node.node_id.clone(),
                    step_name: node.step_name.clone(),
                    role: node.role.clone(),
                    harness_id: node.harness_id.clone(),
                    allocated_budget_tokens: node.allocated_budget_tokens,
                    depends_on,
                    status: "planned".to_string(),
                }
            })
            .collect();

        Self {
            objective,
            verified_facts,
            assumptions,
            topology,
            allocated_budget_tokens,
            nodes,
            replan_count: revision.revision_number.saturating_sub(1),
            s1_confidence,
            s1_rationale,
        }
    }
}

fn infer_topology_label(revision: &WorkflowRevision) -> &'static str {
    if revision
        .obligations
        .iter()
        .any(|o| o == "lead_synthesis_gate")
    {
        "t5_lead_worker"
    } else if revision
        .obligations
        .iter()
        .any(|o| o == "worktree_clean_merge")
    {
        "t4_worktree"
    } else if revision
        .obligations
        .iter()
        .any(|o| o == "repair_budget_bounded")
    {
        "t6_repair_loop"
    } else if revision.nodes.len() == 3 && revision.nodes.iter().any(|n| n.role == "analyzer") {
        "t2_staged_pipeline"
    } else if revision.nodes.len() >= 3 && revision.nodes.iter().any(|n| n.role == "reader") {
        "t3_read_fan_out"
    } else if revision.nodes.len() == 1 && revision.nodes[0].role == "synthesizer" {
        "t0_direct"
    } else {
        "t1_single_worker"
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::orchestration::oi::{
        DecisionSnapshotExtractor, ExplainService, OiEngine, PlanCompiler,
    };
    use custos_contracts::oi::ExecutionTopology;
    use custos_contracts::{OiPlannerPort, Task};

    #[tokio::test]
    async fn unlocked_oi_plans_multi_node_topologies_and_stamps_dual_ledger() {
        let oi = OiEngine::new();

        // 1. Staged pipeline inferred from "Implement and refactor..."
        let t_staged = Task::new(
            "task-staged".into(),
            "Implement and refactor rate limiter pipeline".into(),
        );
        let snap_staged = DecisionSnapshotExtractor::extract_snapshot(&t_staged, None, 80_000, 5.0)
            .await
            .unwrap();
        let prop_staged = oi.plan(&snap_staged).await.unwrap();
        assert_eq!(
            prop_staged.chosen_topology,
            ExecutionTopology::T2StagedPipeline
        );
        let explain = ExplainService::explain(&snap_staged).unwrap();
        let rev = PlanCompiler::compile(&prop_staged, 2);
        let ledger = DualLedgerSnapshot::from_revision(&t_staged.title, &rev, Some(&explain));
        assert_eq!(ledger.topology, "t2_staged_pipeline");
        assert_eq!(ledger.nodes.len(), 3);
        assert_eq!(ledger.replan_count, 1);
        assert!(ledger.allocated_budget_tokens > 0);

        // 2. Read fan-out inferred from "Audit and compare..."
        let t_audit = Task::new(
            "task-audit".into(),
            "Audit and compare research findings".into(),
        );
        let snap_audit = DecisionSnapshotExtractor::extract_snapshot(&t_audit, None, 80_000, 5.0)
            .await
            .unwrap();
        let prop_audit = oi.plan(&snap_audit).await.unwrap();
        assert_eq!(prop_audit.chosen_topology, ExecutionTopology::T3ReadFanOut);

        // 3. Repair loop inferred from "Review and repair regression..."
        let t_repair = Task::new(
            "task-repair".into(),
            "Review and repair regression in auth".into(),
        );
        let snap_repair = DecisionSnapshotExtractor::extract_snapshot(&t_repair, None, 80_000, 5.0)
            .await
            .unwrap();
        let prop_repair = oi.plan(&snap_repair).await.unwrap();
        assert_eq!(prop_repair.chosen_topology, ExecutionTopology::T6RepairLoop);
    }

    #[tokio::test]
    async fn s1_scout_and_s1_judge_calibrate_explain_and_dual_ledger() {
        let tmp = tempfile::tempdir().unwrap();
        std::fs::write(
            tmp.path().join("Cargo.toml"),
            "[workspace]\nmembers = [\"crates/core\"]\n",
        )
        .unwrap();

        let mut task = Task::new(
            "task-s1-calibrated".into(),
            "Implement workspace indexing feature".into(),
        );
        task.metadata = serde_json::json!({
            "workspace_root": tmp.path().display().to_string(),
        });

        let snap = DecisionSnapshotExtractor::extract_snapshot(&task, None, 100_000, 10.0)
            .await
            .unwrap();
        assert!(
            snap.criteria.iter().any(|c| c == "s1_ecosystem:rust_cargo"),
            "Expected s1_ecosystem:rust_cargo in criteria: {:?}",
            snap.criteria
        );
        assert!(
            snap.criteria
                .iter()
                .any(|c| c.starts_with("s1_topology:T4Worktree;is_workspace=true")),
            "Expected s1_topology signal in criteria: {:?}",
            snap.criteria
        );

        let explain = ExplainService::explain(&snap).unwrap();
        assert!(explain.reasoning.contains("s1_confidence=0.85"));
        assert!(explain.reasoning.contains("S1 Verified"));
        assert!(explain.reasoning.contains("s1_ecosystem:rust_cargo"));

        let oi = OiEngine::new();
        let proposal = oi.plan(&snap).await.unwrap();
        let rev = PlanCompiler::compile(&proposal, 1);
        let ledger = DualLedgerSnapshot::from_revision(&task.title, &rev, Some(&explain));
        assert_eq!(ledger.s1_confidence, Some(0.85));
        assert!(ledger
            .s1_rationale
            .as_deref()
            .unwrap_or("")
            .contains("S1 Verified"));
        assert!(ledger
            .verified_facts
            .iter()
            .any(|f| f == "s1_confidence=0.85"));
        assert!(ledger
            .verified_facts
            .iter()
            .any(|f| f == "s1_ecosystem:rust_cargo"));

        // Uncertain effects trigger S1Judge abstain (< 0.75) and S2 deliberation escalation
        let mut uncertain_snap = snap.clone();
        uncertain_snap.uncertain_effects_count = 2;
        let uncertain_explain = ExplainService::explain(&uncertain_snap).unwrap();
        assert!(uncertain_explain.reasoning.contains("s1_confidence=0.50"));
        assert!(uncertain_explain.reasoning.contains("S1 Abstain"));
        assert!(uncertain_explain
            .obligations
            .iter()
            .any(|o| o == "s2_deliberation_escalation"));
        let uncertain_ledger =
            DualLedgerSnapshot::from_revision(&task.title, &rev, Some(&uncertain_explain));
        assert_eq!(uncertain_ledger.s1_confidence, Some(0.50));
        assert!(uncertain_ledger
            .s1_rationale
            .as_deref()
            .unwrap_or("")
            .contains("S1 Abstain"));
    }
}
