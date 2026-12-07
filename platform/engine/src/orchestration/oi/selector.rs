//! Pareto Multi-Objective Selector for OI Engine (RFC 004 §3)
//!
//! Scores each admissible candidate with a utility function:
//!   U = w_q * Q  -  w_c * C  -  w_t * T
//! where Q = quality proxy (1 / latency_ms, normalised), C = cost_usd_max (normalised),
//! T = latency_ms (normalised).  Weights are configurable; defaults: quality 0.5, cost 0.3,
//! latency 0.2.  The candidate with the highest U wins; ties broken by lower cost.
//!
//! Candidates that fail HardFilters are excluded from scoring and recorded in
//! `alternatives_considered` as abstained with reasons.

use super::hard_filters::HardFilters;
use custos_contracts::oi::{Candidate, DecisionSnapshot, StrategyProposal};
use custos_contracts::DomainError;

/// Pareto utility weights — sum should equal 1.0 (not enforced; normalisation is relative).
struct Weights {
    quality: f64,
    cost: f64,
    latency: f64,
}

impl Default for Weights {
    fn default() -> Self {
        Self {
            quality: 0.5,
            cost: 0.3,
            latency: 0.2,
        }
    }
}

pub struct Selector;

impl Selector {
    pub fn select(
        candidates: Vec<Candidate>,
        snapshot: &DecisionSnapshot,
    ) -> Result<StrategyProposal, DomainError> {
        Self::select_with_weights(candidates, snapshot, &Weights::default())
    }

    fn select_with_weights(
        candidates: Vec<Candidate>,
        snapshot: &DecisionSnapshot,
        w: &Weights,
    ) -> Result<StrategyProposal, DomainError> {
        if candidates.is_empty() {
            return Err(DomainError::Validation(
                "No candidates provided to selector".into(),
            ));
        }

        // Separate admissible from rejected, collecting rejection reasons
        let mut admissible: Vec<(Candidate, StrategyProposal)> = Vec::new();
        let mut alternatives: Vec<String> = Vec::new();

        for cand in candidates {
            let proposal = Self::candidate_to_proposal(&cand, snapshot, vec![]);
            match HardFilters::evaluate(&proposal, snapshot) {
                Ok(_) => admissible.push((cand, proposal)),
                Err(reasons) => {
                    let reason_str = reasons
                        .iter()
                        .map(|r| r.to_string())
                        .collect::<Vec<_>>()
                        .join(", ");
                    alternatives.push(format!("{} (rejected: {reason_str})", cand.harness_id));
                }
            }
        }

        if admissible.is_empty() {
            return Err(DomainError::Validation(
                "No admissible candidates — all rejected by hard filters".into(),
            ));
        }

        // Normalise cost and latency across admissible set for fair comparison
        let max_cost = admissible
            .iter()
            .map(|(c, _)| c.est_cost_usd_max as f64)
            .fold(f64::NEG_INFINITY, f64::max)
            .max(f64::EPSILON); // avoid div-by-zero for all-local (cost = 0)

        let max_latency = admissible
            .iter()
            .map(|(c, _)| c.est_latency_ms as f64)
            .fold(f64::NEG_INFINITY, f64::max)
            .max(f64::EPSILON);

        // Utility: U = w_q * Q - w_c * C_norm - w_t * T_norm + alignment_bonus
        // Q reflects topology reasoning capability minus risk penalties, plus capability-driven topology fit.
        let score = |(c, _): &(Candidate, StrategyProposal)| -> f64 {
            let cost_norm = c.est_cost_usd_max as f64 / max_cost;
            let latency_norm = c.est_latency_ms as f64 / max_latency;
            let base_quality = match c.topology {
                custos_contracts::oi::ExecutionTopology::T0Direct
                | custos_contracts::oi::ExecutionTopology::DirectModel => 0.65,
                custos_contracts::oi::ExecutionTopology::T1SingleWorker
                | custos_contracts::oi::ExecutionTopology::NativeBaseline => 0.75,
                custos_contracts::oi::ExecutionTopology::T2StagedPipeline => 0.88,
                custos_contracts::oi::ExecutionTopology::T3ReadFanOut => 0.85,
                custos_contracts::oi::ExecutionTopology::T4Worktree => 0.89,
                custos_contracts::oi::ExecutionTopology::T5LeadWorker => 0.91,
                custos_contracts::oi::ExecutionTopology::T6RepairLoop => 0.90,
                custos_contracts::oi::ExecutionTopology::ParallelDag => 0.94,
                _ => 0.82,
            };
            let alignment = topology_alignment_bonus(c.topology, snapshot);
            let quality_proxy = (base_quality - 0.05 * c.risks.len() as f64).clamp(0.1, 1.0);
            w.quality * quality_proxy + alignment - w.cost * cost_norm - w.latency * latency_norm
        };

        // Pick highest utility; on exact tie prefer lower cost
        let best_idx = admissible
            .iter()
            .enumerate()
            .max_by(|(ai, a), (bi, b)| {
                let sa = score(a);
                let sb = score(b);
                sa.partial_cmp(&sb)
                    .unwrap_or(std::cmp::Ordering::Equal)
                    .then_with(|| {
                        // tie-break: lower cost wins (reverse comparison)
                        b.0.est_cost_usd_max
                            .partial_cmp(&a.0.est_cost_usd_max)
                            .unwrap_or(std::cmp::Ordering::Equal)
                    })
                    .then(ai.cmp(bi).reverse()) // stable: prefer earlier index on full tie
            })
            .map(|(i, _)| i)
            .unwrap_or(0); // admissible is guaranteed non-empty above

        let (best_cand, _) = admissible.remove(best_idx);

        // Remaining admissible candidates go to alternatives as deferred
        for (cand, _) in admissible {
            alternatives.push(format!(
                "{} (admitted, deferred by Pareto score)",
                cand.harness_id
            ));
        }

        let judgment = Self::calibrate_candidate_s1(&best_cand, snapshot);
        let mut assumptions = vec![
            format!("s1_confidence={:.2}", judgment.confidence),
            format!("s1_rationale={}", judgment.rationale),
        ];
        let mut s1_tags = Vec::new();
        for crit in &snapshot.criteria {
            if crit.starts_with("s1_ecosystem:") || crit.starts_with("s1_topology:") {
                assumptions.push(crit.clone());
                s1_tags.push(crit.clone());
            }
        }
        let s1_suffix = if s1_tags.is_empty() {
            String::new()
        } else {
            format!("; {}", s1_tags.join("; "))
        };

        let reasoning = format!(
            "Pareto selection: U=w_q*{:.1}-w_c*{:.1}-w_t*{:.1}; \
             chosen harness='{}' topology={:?} cost_max=${:.4} latency={}ms; \
             s1_confidence={:.2}; s1_rationale={}{}",
            w.quality,
            w.cost,
            w.latency,
            best_cand.harness_id,
            best_cand.topology,
            best_cand.est_cost_usd_max,
            best_cand.est_latency_ms,
            judgment.confidence,
            judgment.rationale,
            s1_suffix,
        );

        let mut proposal = Self::candidate_to_proposal(&best_cand, snapshot, alternatives)
            .with_reasoning(reasoning);
        proposal.assumptions = assumptions;
        Ok(proposal)
    }

    /// Evaluates candidate selection confidence through `S1Judge` (`JudgmentPort` calibration).
    pub fn calibrate_candidate_s1(
        cand: &Candidate,
        snapshot: &DecisionSnapshot,
    ) -> custos_contracts::contracts::judgment::JudgmentResult {
        let judge = crate::execution::s1::judge::S1Judge::new();
        let status = if snapshot.uncertain_effects_count > 0 || snapshot.unknowns.len() >= 4 {
            "uncertain"
        } else {
            "admissible"
        };
        let filtered_criteria: Vec<String> = snapshot
            .criteria
            .iter()
            .filter(|c| !c.to_ascii_lowercase().starts_with("contains:"))
            .cloned()
            .collect();
        let criteria = if filtered_criteria.is_empty() {
            vec!["clean".to_string()]
        } else {
            filtered_criteria
        };
        let mut candidate_payload = serde_json::json!({
            "harness_id": cand.harness_id,
            "topology": format!("{:?}", cand.topology),
            "status": status,
            "exit_code": 0,
            "risks": cand.risks,
        });
        if cand.risks.is_empty() {
            candidate_payload["output"] = serde_json::json!(format!(
                "est_tokens={} cost_max={:.4} latency_ms={}",
                cand.est_tokens, cand.est_cost_usd_max, cand.est_latency_ms
            ));
        }
        let req = custos_contracts::contracts::judgment::JudgmentRequest {
            judgment_id: custos_contracts::new_id("s1j"),
            task_id: snapshot.task_id.clone(),
            criteria,
            candidate: candidate_payload,
            context: None,
        };
        judge.judge_sync(req).unwrap_or_else(|_| {
            custos_contracts::contracts::judgment::JudgmentResult {
                judgment_id: "s1j_fallback".into(),
                passed: false,
                score: 0.0,
                confidence: 0.50,
                rationale: "S1 Abstain: fallback calibration".into(),
                violations: None,
            }
        })
    }

    fn candidate_to_proposal(
        cand: &Candidate,
        snapshot: &DecisionSnapshot,
        alternatives: Vec<String>,
    ) -> StrategyProposal {
        StrategyProposal {
            id: custos_contracts::new_id("prop"),
            task_id: snapshot.task_id.clone(),
            chosen_topology: cand.topology,
            candidate_harness: cand.harness_id.clone(),
            reasoning: String::new(),
            estimated_cost_usd: cand.est_cost_usd_max,
            estimated_tokens: cand.est_tokens,
            alternatives_considered: alternatives,
            assumptions: vec![],
            context_strategy: Some(context_strategy_for(snapshot)),
        }
    }
}

/// Computes deterministic alignment bonus when snapshot capability hints target a specific topology.
fn topology_alignment_bonus(
    topology: custos_contracts::oi::ExecutionTopology,
    snap: &DecisionSnapshot,
) -> f64 {
    use custos_contracts::oi::ExecutionTopology;
    let has = |needle: &str| {
        snap.required_capabilities
            .iter()
            .any(|c| c.eq_ignore_ascii_case(needle))
    };

    match topology {
        ExecutionTopology::T2StagedPipeline
            if has("topology:t2_staged_pipeline") || has("staged_pipeline") =>
        {
            0.28
        }
        ExecutionTopology::T3ReadFanOut
            if has("topology:t3_read_fan_out")
                || has("topology:parallel_dag")
                || has("parallel_read") =>
        {
            0.28
        }
        ExecutionTopology::T4Worktree
            if has("topology:t4_worktree") || has("worktree_isolation") =>
        {
            0.30
        }
        ExecutionTopology::T5LeadWorker
            if has("topology:t5_lead_worker") || has("lead_worker") =>
        {
            0.32
        }
        ExecutionTopology::T6RepairLoop
            if has("topology:t6_repair_loop") || has("repair_loop") =>
        {
            0.29
        }
        ExecutionTopology::T1SingleWorker if has("topology:t1_single_worker") => 0.15,
        _ => {
            let s1_topo = snap
                .criteria
                .iter()
                .find_map(|c| c.strip_prefix("s1_topology:"))
                .and_then(|rest| rest.split(';').next());
            match (topology, s1_topo) {
                (ExecutionTopology::T4Worktree, Some("T4Worktree")) => 0.12,
                (ExecutionTopology::T3ReadFanOut, Some("T3ReadFanout")) => 0.12,
                (ExecutionTopology::T1SingleWorker, Some("T1SingleWorker")) => 0.05,
                _ => 0.0,
            }
        }
    }
}

/// Parses `(s1_confidence, s1_rationale)` stamped into an OI `StrategyProposal` / `ExplainReport` reasoning string.
pub fn parse_s1_calibration(reasoning: &str) -> Option<(f64, String)> {
    let conf_marker = "s1_confidence=";
    let conf_start = reasoning.find(conf_marker)? + conf_marker.len();
    let after_conf = &reasoning[conf_start..];
    let conf_str = after_conf.split(';').next()?.trim();
    let conf: f64 = conf_str.parse().ok()?;

    let rat_marker = "s1_rationale=";
    let rationale = if let Some(rat_idx) = after_conf.find(rat_marker) {
        let after_rat = &after_conf[rat_idx + rat_marker.len()..];
        after_rat.split(';').next().unwrap_or("").trim().to_string()
    } else {
        String::new()
    };
    Some((conf, rationale))
}

/// Chooses a context windowing strategy based on snapshot complexity.
fn context_strategy_for(snap: &DecisionSnapshot) -> String {
    let complexity =
        snap.unknowns.len() + snap.uncertain_effects_count + snap.pending_effects_count;
    if complexity >= 5 {
        "cache_anchored".into() // prefer prefix-cached context for complex tasks
    } else {
        "default_windowed".into()
    }
}

// Builder extension on StrategyProposal to set reasoning after construction
trait WithReasoning: Sized {
    fn with_reasoning(self, r: String) -> Self;
}
impl WithReasoning for StrategyProposal {
    fn with_reasoning(mut self, r: String) -> Self {
        self.reasoning = r;
        self
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use custos_contracts::oi::{Candidate, DecisionSnapshot, ExecutionTopology};

    fn snap() -> DecisionSnapshot {
        DecisionSnapshot {
            task_id: "t1".into(),
            unknowns: vec![],
            uncertain_effects_count: 0,
            pending_effects_count: 0,
            criteria: vec![],
            ..Default::default()
        }
    }

    fn cand(id: &str, cost: f32, latency: u64) -> Candidate {
        Candidate {
            topology: ExecutionTopology::T1SingleWorker,
            harness_id: id.into(),
            est_cost_usd_min: cost * 0.5,
            est_cost_usd_max: cost,
            est_tokens: 1000,
            est_latency_ms: latency,
            risks: vec![],
        }
    }

    #[test]
    fn prefers_lower_cost_on_equal_latency() {
        let candidates = vec![cand("expensive", 0.10, 1000), cand("cheap", 0.01, 1000)];
        let proposal = Selector::select(candidates, &snap()).unwrap();
        assert_eq!(proposal.candidate_harness, "cheap");
    }

    #[test]
    fn pareto_reasoning_in_output() {
        let candidates = vec![cand("a", 0.05, 2000), cand("b", 0.02, 3000)];
        let proposal = Selector::select(candidates, &snap()).unwrap();
        assert!(proposal.reasoning.contains("Pareto"));
    }

    #[test]
    fn all_rejected_returns_error() {
        // CandidateBuilder normally enforces non-empty; here we test selector directly with no candidates
        let result = Selector::select(vec![], &snap());
        assert!(result.is_err());
    }
}
