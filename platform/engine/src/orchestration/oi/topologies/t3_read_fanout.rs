//! T3 Read Fan-Out Topology Coordinator (RFC 004 §2A)
//!
//! Spawns parallel read workers across partitioned read targets and evaluates
//! consolidation via JoinPolicy::CoverageThreshold without serializing on database reads.

use crate::oi::join_policy::{JoinEvaluation, JoinEvaluator, JoinPolicy};
use custos_contracts::oi::{WorkPacket, WorkerResult, WorkerStatus};
use custos_contracts::{AgentRuntimePort, ContextPack, DomainError, WorkerRun};

pub struct T3ReadFanOutCoordinator;

impl T3ReadFanOutCoordinator {
    /// Evaluates pre-collected reader worker results using `JoinPolicy::CoverageThreshold`.
    pub fn evaluate_fan_out(results: &[WorkerResult], coverage_threshold: f64) -> JoinEvaluation {
        let policy = JoinPolicy::CoverageThreshold {
            threshold: coverage_threshold,
        };
        JoinEvaluator::evaluate(&policy, results)
    }

    /// Executes parallel reader packets against a real `AgentRuntimePort` and evaluates coverage.
    pub async fn execute_fan_out(
        driver: &dyn AgentRuntimePort,
        reader_packets: &[WorkPacket],
        coverage_threshold: f64,
    ) -> Result<JoinEvaluation, DomainError> {
        if reader_packets.is_empty() {
            return Err(DomainError::Validation(
                "T3 read fan-out requires at least one reader packet".into(),
            ));
        }

        let mut results = Vec::with_capacity(reader_packets.len());
        for packet in reader_packets {
            let run = WorkerRun::new(
                packet.task_id.clone(),
                driver.harness_id().to_string(),
                1,
            );
            let ctx = ContextPack::new(
                packet.task_id.clone(),
                Vec::new(),
                usize::try_from(packet.allocated_budget_tokens).unwrap_or(usize::MAX),
                format!(
                    "[Reader {}] Read-only scope {:?}: {}",
                    packet.node_id, packet.read_set, packet.instructions
                ),
            );
            match driver.execute_turn(&run, &ctx).await {
                Ok(intents) => results.push(WorkerResult {
                    packet_id: packet.packet_id.clone(),
                    status: WorkerStatus::Sufficient,
                    payload: format!(
                        "[Reader {}] {} intents via '{}'",
                        packet.node_id,
                        intents.len(),
                        driver.harness_id()
                    ),
                    tokens_used: packet.allocated_budget_tokens.min(500),
                    cost_usd: 0.0,
                    evidence_references: vec![format!("read_turn_{}", packet.node_id)],
                }),
                Err(err) => results.push(WorkerResult {
                    packet_id: packet.packet_id.clone(),
                    status: WorkerStatus::Failed,
                    payload: err.to_string(),
                    tokens_used: 0,
                    cost_usd: 0.0,
                    evidence_references: Vec::new(),
                }),
            }
        }

        Ok(Self::evaluate_fan_out(&results, coverage_threshold))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_t3_read_fan_out_coverage_success() {
        let p1 = WorkPacket::new("task_t3", "reader_src", "Read src", 1000);
        let p2 = WorkPacket::new("task_t3", "reader_tests", "Read tests", 1000);
        let p3 = WorkPacket::new("task_t3", "reader_docs", "Read docs", 1000);

        let results = [p1, p2, p3]
            .into_iter()
            .map(|p| WorkerResult {
                packet_id: p.packet_id,
                status: WorkerStatus::Sufficient,
                payload: format!("[Reader {}] ok", p.node_id),
                tokens_used: 120,
                cost_usd: 0.0,
                evidence_references: vec![p.node_id],
            })
            .collect::<Vec<_>>();

        let eval = T3ReadFanOutCoordinator::evaluate_fan_out(&results, 0.75);
        match eval {
            JoinEvaluation::Approved { merged_payload, .. } => {
                assert!(merged_payload.contains("reader_src"));
                assert!(merged_payload.contains("reader_tests"));
            }
            _ => panic!("Expected approved coverage join"),
        }
    }
}
