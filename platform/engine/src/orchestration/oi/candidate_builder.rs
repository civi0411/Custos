use custos_contracts::oi::{Candidate, DecisionSnapshot, ExecutionTopology};

/// Open/Closed factory interface for contributing OI strategy candidates.
pub trait CandidateFactory: Send + Sync {
    fn generate(&self, snapshot: &DecisionSnapshot) -> Vec<Candidate>;
}

/// Default baseline factory for `NativeBaseline` and `DirectModel`.
pub struct BaselineCandidateFactory;

impl CandidateFactory for BaselineCandidateFactory {
    fn generate(&self, snapshot: &DecisionSnapshot) -> Vec<Candidate> {
        let mut candidates = vec![
            candidate(ExecutionTopology::NativeBaseline, "claude-code"),
            candidate(ExecutionTopology::NativeBaseline, "custos-agent"),
            candidate(ExecutionTopology::DirectModel, "claude-3-5-sonnet"),
            candidate(ExecutionTopology::DirectModel, "custos-local"),
        ];
        if let Some(pin) = &snapshot.pinned_model {
            if !candidates.iter().any(|c| &c.harness_id == pin) {
                candidates.push(candidate(ExecutionTopology::DirectModel, pin));
            }
        }
        candidates
    }
}

/// Topology factory contributing `T0Direct`..`T6RepairLoop` candidates based on snapshot capabilities.
pub struct TopologyCandidateFactory;

impl CandidateFactory for TopologyCandidateFactory {
    fn generate(&self, snapshot: &DecisionSnapshot) -> Vec<Candidate> {
        let is_local_only =
            snapshot.required_capabilities.iter().any(|c| {
                c.eq_ignore_ascii_case("LocalOnly") || c.eq_ignore_ascii_case("local-only")
            }) || snapshot
                .egress_rules
                .iter()
                .any(|r| r == "no-external-egress" || r.eq_ignore_ascii_case("local-only"));

        let primary = if let Some(ref pin) = snapshot.pinned_model {
            pin.clone()
        } else if let Some(first) = snapshot.available_executors.first() {
            first.clone()
        } else if is_local_only {
            "custos-local".to_string()
        } else {
            "custos-agent".to_string()
        };

        let mut topologies = vec![
            ExecutionTopology::T0Direct,
            ExecutionTopology::T1SingleWorker,
        ];
        let push_topo = |list: &mut Vec<ExecutionTopology>, topo: ExecutionTopology| {
            if !list.contains(&topo) {
                list.push(topo);
            }
        };

        let tool_caps: Vec<&str> = snapshot
            .required_capabilities
            .iter()
            .map(String::as_str)
            .filter(|c| {
                !c.eq_ignore_ascii_case("LocalOnly") && !c.eq_ignore_ascii_case("local-only")
            })
            .collect();

        if !tool_caps.is_empty() {
            for cap in &tool_caps {
                match *cap {
                    "topology:t2_staged_pipeline" | "staged_pipeline" => {
                        push_topo(&mut topologies, ExecutionTopology::T2StagedPipeline);
                    }
                    "topology:t3_read_fan_out" | "topology:parallel_dag" | "parallel_read" => {
                        push_topo(&mut topologies, ExecutionTopology::T3ReadFanOut);
                    }
                    "topology:t4_worktree" | "worktree_isolation" => {
                        push_topo(&mut topologies, ExecutionTopology::T4Worktree);
                    }
                    "topology:t5_lead_worker" | "lead_worker" => {
                        push_topo(&mut topologies, ExecutionTopology::T5LeadWorker);
                    }
                    "topology:t6_repair_loop" | "repair_loop" => {
                        push_topo(&mut topologies, ExecutionTopology::T6RepairLoop);
                    }
                    _ => {}
                }
            }

            let is_read_only = tool_caps.iter().all(|c| {
                matches!(
                    *c,
                    "fs_read"
                        | "read_only"
                        | "parallel_read"
                        | "topology:t3_read_fan_out"
                        | "claim_verify"
                        | "pdf_extract"
                        | "calendar_read"
                )
            });

            if is_read_only {
                push_topo(&mut topologies, ExecutionTopology::T3ReadFanOut);
            } else {
                push_topo(&mut topologies, ExecutionTopology::T2StagedPipeline);
                push_topo(&mut topologies, ExecutionTopology::T4Worktree);
                push_topo(&mut topologies, ExecutionTopology::T5LeadWorker);
                push_topo(&mut topologies, ExecutionTopology::T6RepairLoop);
            }
        }

        topologies
            .into_iter()
            .map(|topo| candidate(topo, &primary))
            .collect()
    }
}

pub struct CandidateBuilder;

impl CandidateBuilder {
    pub fn default_factories() -> Vec<Box<dyn CandidateFactory>> {
        vec![
            Box::new(BaselineCandidateFactory),
            Box::new(TopologyCandidateFactory),
        ]
    }

    pub fn build(snapshot: &DecisionSnapshot) -> Vec<Candidate> {
        let factories = Self::default_factories();
        Self::build_with_factories(snapshot, &factories)
    }

    pub fn build_with_factories(
        snapshot: &DecisionSnapshot,
        factories: &[Box<dyn CandidateFactory>],
    ) -> Vec<Candidate> {
        let mut candidates: Vec<Candidate> = factories
            .iter()
            .flat_map(|f| f.generate(snapshot))
            .collect();

        if !snapshot.available_executors.is_empty() {
            candidates.retain(|c| snapshot.available_executors.contains(&c.harness_id));
        }

        candidates
    }
}

fn candidate(topology: ExecutionTopology, harness_id: impl Into<String>) -> Candidate {
    Candidate {
        topology,
        harness_id: harness_id.into(),
        est_cost_usd_min: 0.0,
        est_cost_usd_max: 0.0,
        est_tokens: 0,
        est_latency_ms: 0,
        risks: vec![],
    }
}
