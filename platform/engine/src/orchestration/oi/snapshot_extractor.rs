//! Orchestration Intelligence (OI) Snapshot Extractor (RFC 003 §2A)
//!
//! Extracts an immutable DecisionSnapshot from the current state of reality:
//! Task, Budget, Outbox, and Contract criteria.

use custos_contracts::contracts::storage::{OutboxPort, OutboxStatus};
use custos_contracts::{DecisionSnapshot, DomainError, ExecutorRegistryPort, Task};

pub struct DecisionSnapshotExtractor;

impl DecisionSnapshotExtractor {
    pub async fn extract_snapshot(
        task: &Task,
        outbox: Option<&dyn OutboxPort>,
        remaining_budget_tokens: u64,
        remaining_budget_usd: f32,
    ) -> Result<DecisionSnapshot, DomainError> {
        Self::extract_snapshot_with_executors(
            task,
            outbox,
            None,
            None,
            remaining_budget_tokens,
            remaining_budget_usd,
        )
        .await
    }

    pub async fn extract_snapshot_with_executors(
        task: &Task,
        outbox: Option<&dyn OutboxPort>,
        executors: Option<&dyn ExecutorRegistryPort>,
        pinned_model: Option<String>,
        remaining_budget_tokens: u64,
        remaining_budget_usd: f32,
    ) -> Result<DecisionSnapshot, DomainError> {
        let (pending_effects, uncertain_effects) = if let Some(ob) = outbox {
            let pending = ob
                .list_by_task_and_status(&task.id, OutboxStatus::Pending)
                .await?
                .len();
            let uncertain = ob
                .list_by_task_and_status(&task.id, OutboxStatus::Uncertain)
                .await?
                .len();
            (pending, uncertain)
        } else {
            (0, 0)
        };

        let (mut criteria, mut required_capabilities) = if let Some(ref contract) = task.contract {
            let crit = contract
                .evidence_requirements
                .iter()
                .map(|e| format!("{:?}", e.kind))
                .collect();
            let caps = contract.required_capabilities.clone();
            (crit, caps)
        } else {
            (Vec::new(), Vec::new())
        };
        if task.contract.is_none() && required_capabilities.is_empty() {
            required_capabilities = Self::infer_capabilities_from_task(task);
        }

        // Enrich snapshot with zero-mutation S1Scout discovery signals when workspace_root exists on disk.
        if let Some(scout_report) = Self::inspect_workspace_s1(task) {
            let eco_label = match scout_report.ecosystem {
                crate::execution::s1::scout::ProjectEcosystem::RustCargo => "rust_cargo",
                crate::execution::s1::scout::ProjectEcosystem::NodePackage => "node_package",
                crate::execution::s1::scout::ProjectEcosystem::Python => "python",
                crate::execution::s1::scout::ProjectEcosystem::GoModule => "go_module",
                crate::execution::s1::scout::ProjectEcosystem::Generic => "generic",
            };
            criteria.push(format!("s1_ecosystem:{eco_label}"));
            criteria.push(format!(
                "s1_topology:{};is_workspace={};file_count={}",
                scout_report.recommended_topology,
                scout_report.is_workspace,
                scout_report.file_count
            ));
        }

        let available_executors = executors
            .map(|reg| {
                reg.list_available_executors()
                    .into_iter()
                    .map(|e| e.harness_id)
                    .collect()
            })
            .unwrap_or_default();

        Ok(DecisionSnapshot {
            task_id: task.id.clone(),
            task_version: task.epoch,
            policy_version: "custos.policy.v1".into(),
            remaining_budget_tokens,
            remaining_budget_usd,
            pending_effects_count: pending_effects,
            uncertain_effects_count: uncertain_effects,
            active_worker_runs_count: if task.status == custos_contracts::TaskStatus::Running {
                1
            } else {
                0
            },
            criteria,
            pinned_model,
            required_capabilities,
            egress_rules: Vec::new(),
            unknowns: Vec::new(),
            available_executors,
        })
    }

    /// Performs read-only `S1Scout` workspace discovery when `task.metadata["workspace_root"]` exists on disk.
    /// Guaranteed zero-mutation (`write_set` strictly empty).
    pub fn inspect_workspace_s1(
        task: &Task,
    ) -> Option<crate::execution::s1::scout::ScoutReport> {
        let root_str = task
            .metadata
            .get("workspace_root")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())?;
        let path = std::path::Path::new(root_str);
        if !path.exists() {
            return None;
        }
        let report = crate::execution::s1::scout::S1Scout::new()
            .inspect(path)
            .ok()?;
        report.write_set.is_empty().then_some(report)
    }

    /// Infers lightweight capability & topology hints from the task title, active revision goal,
    /// and metadata when no formal `TaskContract` is attached.
    pub fn infer_capabilities_from_task(task: &Task) -> Vec<String> {
        let mut combined = task.title.to_ascii_lowercase();
        if let Some(ref rev) = task.active_revision {
            combined.push(' ');
            combined.push_str(&rev.goal.to_ascii_lowercase());
        }
        for key in ["goal", "prompt"] {
            if let Some(s) = task.metadata.get(key).and_then(|v| v.as_str()) {
                combined.push(' ');
                combined.push_str(&s.to_ascii_lowercase());
            }
        }

        let mut caps: Vec<String> = Vec::new();
        let push_unique = |list: &mut Vec<String>, item: &str| {
            if !list.iter().any(|existing| existing == item) {
                list.push(item.to_string());
            }
        };

        if let Some(default_topo) = task
            .metadata
            .get("default_topology")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty() && !matches!(s.as_str(), "t0_direct" | "direct_model"))
        {
            push_unique(&mut caps, "fs_read");
            push_unique(&mut caps, &format!("topology:{default_topo}"));
        }

        let has_any = |words: &[&str]| words.iter().any(|w| combined.contains(w));

        let wants_worktree = has_any(&["worktree", "isolated branch"])
            || (has_any(&["parallel", "concurrent"])
                && has_any(&["implement", "refactor", "patch", "migrate", "write"]));
        let wants_lead = has_any(&[
            "lead worker",
            "sub-worker",
            "subworker",
            "across crates",
            "multi-agent",
            "coordinate workers",
        ]);
        let wants_repair = has_any(&["review", "repair", "regression", "fix failing", "debug"]);
        let wants_staged = has_any(&["implement", "refactor", "backtest", "pipeline", "migrate"]);
        let wants_read_fanout = has_any(&["audit", "compare", "research", "parallel"]);

        if wants_worktree {
            push_unique(&mut caps, "fs_read");
            push_unique(&mut caps, "file_write");
            push_unique(&mut caps, "worktree_isolation");
        }
        if wants_lead {
            push_unique(&mut caps, "fs_read");
            push_unique(&mut caps, "file_write");
            push_unique(&mut caps, "lead_worker");
        }
        if wants_repair {
            push_unique(&mut caps, "fs_read");
            push_unique(&mut caps, "file_write");
            push_unique(&mut caps, "repair_loop");
        }
        if wants_staged {
            push_unique(&mut caps, "fs_read");
            push_unique(&mut caps, "file_write");
            push_unique(&mut caps, "staged_pipeline");
        }
        if wants_read_fanout && !wants_worktree && !wants_lead && !wants_repair && !wants_staged {
            push_unique(&mut caps, "fs_read");
            push_unique(&mut caps, "parallel_read");
        }

        caps
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use custos_contracts::{ContractEvidence, EvidenceKind, TaskContract, TaskStatus};

    #[tokio::test]
    async fn test_extract_snapshot_from_task() {
        let mut task = Task::new("task_snapshot_01".into(), "Snapshot Task".into());
        task.status = TaskStatus::Running;
        task.contract = Some(TaskContract {
            pack_id: "engineering".into(),
            name: "test_contract".into(),
            description: "Test".into(),
            required_capabilities: vec![],
            evidence_requirements: vec![ContractEvidence {
                kind: EvidenceKind::FileAnchor,
                required: true,
            }],
        });

        let snapshot = DecisionSnapshotExtractor::extract_snapshot(&task, None, 50_000, 5.0)
            .await
            .unwrap();

        assert_eq!(snapshot.task_id, "task_snapshot_01");
        assert_eq!(snapshot.remaining_budget_tokens, 50_000);
        assert_eq!(snapshot.remaining_budget_usd, 5.0);
        assert_eq!(snapshot.active_worker_runs_count, 1);
        assert_eq!(snapshot.criteria, vec!["FileAnchor".to_string()]);
    }
}
