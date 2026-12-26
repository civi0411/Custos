//! T4 Worktree Workers & Integrator Coordinator (RFC 004 §2A, G10)
//!
//! Allocates isolated workspace leases for concurrent branch workers, prevents write-set
//! conflicts prior to execution, and merges clean diffs into base workspace via Integrator.

use crate::oi::join_policy::{JoinEvaluation, JoinEvaluator, JoinPolicy, WriteSetConflictChecker};
use crate::workspace::lease::{WorkspaceLease, WorkspaceLeaseManager};
use custos_contracts::oi::{NodePlacement, WorkerResult};
use custos_contracts::workflow::RevisionNode;
use custos_contracts::DomainError;

pub struct T4WorktreeCoordinator;

impl T4WorktreeCoordinator {
    /// Validates write-set isolation, prepares isolated leases for `task_id`,
    /// rolling back any leases already acquired if a later acquire fails.
    pub async fn prepare_and_verify_leases_for_task(
        task_id: &str,
        nodes: &[RevisionNode],
        dependencies: &[(String, String)],
        placements: &[NodePlacement],
        lease_manager: &WorkspaceLeaseManager,
    ) -> Result<Vec<WorkspaceLease>, DomainError> {
        // Enforce Gate 5 Write-Set Conflict Checker: must fail if concurrent nodes lack leases
        WriteSetConflictChecker::check_conflicts(nodes, dependencies, Some(placements))?;

        let mut acquired: Vec<WorkspaceLease> = Vec::new();
        for placement in placements {
            if placement.workspace_lease_id.is_some() {
                match lease_manager.acquire_lease(task_id, &placement.node_id) {
                    Ok(lease) => acquired.push(lease),
                    Err(err) => {
                        for lease in &acquired {
                            let _ = lease_manager.release_lease(&lease.lease_id);
                        }
                        return Err(err);
                    }
                }
            }
        }

        Ok(acquired)
    }

    /// Validates write-set isolation, prepares isolated leases, and coordinates execution.
    pub async fn prepare_and_verify_leases(
        nodes: &[RevisionNode],
        dependencies: &[(String, String)],
        placements: &[NodePlacement],
        lease_manager: &WorkspaceLeaseManager,
    ) -> Result<Vec<WorkspaceLease>, DomainError> {
        let task_id = nodes
            .first()
            .map(|n| n.node_id.as_str())
            .unwrap_or("t4_task");
        Self::prepare_and_verify_leases_for_task(
            task_id,
            nodes,
            dependencies,
            placements,
            lease_manager,
        )
        .await
    }

    /// Integrator merges diffs from all branch worker leases with an optional
    /// permitted path prefix check, evaluated via IntegrationOracle.
    pub async fn integrate_branches_with_prefix(
        leases: &[WorkspaceLease],
        lease_manager: &WorkspaceLeaseManager,
        branch_results: &[WorkerResult],
        permitted_prefix: Option<&str>,
    ) -> Result<JoinEvaluation, DomainError> {
        let eval = JoinEvaluator::evaluate(&JoinPolicy::IntegrationOracle, branch_results);
        if let JoinEvaluation::Approved { .. } = &eval {
            for lease in leases {
                lease_manager.merge_lease(lease, permitted_prefix)?;
            }
        }
        Ok(eval)
    }

    /// Integrator merges diffs from all branch worker leases and evaluates via IntegrationOracle.
    pub async fn integrate_branches(
        leases: &[WorkspaceLease],
        lease_manager: &WorkspaceLeaseManager,
        branch_results: &[WorkerResult],
    ) -> Result<JoinEvaluation, DomainError> {
        Self::integrate_branches_with_prefix(leases, lease_manager, branch_results, None).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_t4_worktree_coordination() {
        let temp_dir = tempfile::tempdir().unwrap();
        let lease_manager = WorkspaceLeaseManager::new(temp_dir.path());

        let node_a = RevisionNode {
            node_id: "branch_a".into(),
            step_name: "Branch A".into(),
            role: "worker".into(),
            harness_id: "claude".into(),
            allocated_budget_tokens: 2000,
            read_set: vec![],
            write_set: vec!["src/a.rs".into()],
            required_capabilities: vec![],
        };
        let node_b = RevisionNode {
            node_id: "branch_b".into(),
            step_name: "Branch B".into(),
            role: "worker".into(),
            harness_id: "claude".into(),
            allocated_budget_tokens: 2000,
            read_set: vec![],
            write_set: vec!["tests/b.rs".into()],
            required_capabilities: vec![],
        };

        let placements = vec![
            NodePlacement {
                node_id: "branch_a".into(),
                role: "worker".into(),
                backend_harness: "claude".into(),
                budget_tokens_slice: 2000,
                workspace_lease_id: Some("lease_a".into()),
            },
            NodePlacement {
                node_id: "branch_b".into(),
                role: "worker".into(),
                backend_harness: "claude".into(),
                budget_tokens_slice: 2000,
                workspace_lease_id: Some("lease_b".into()),
            },
        ];

        let leases = T4WorktreeCoordinator::prepare_and_verify_leases(
            &[node_a, node_b],
            &[],
            &placements,
            &lease_manager,
        )
        .await
        .unwrap();

        assert_eq!(leases.len(), 2);

        let r1 = WorkerResult::success("branch_a", "Branch A diff ready");
        let r2 = WorkerResult::success("branch_b", "Branch B diff ready");

        let join_res =
            T4WorktreeCoordinator::integrate_branches(&leases, &lease_manager, &[r1, r2])
                .await
                .unwrap();

        assert!(matches!(join_res, JoinEvaluation::Approved { .. }));
    }
}
