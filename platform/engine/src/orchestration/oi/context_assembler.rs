//! Assembles the 4-block cache-friendly prompt for a Persona execution (fix G2).
//!
//! Block 1 (Cacheable Prefix): `sovereign_instructions` + role + workbench constraints.
//! Block 2 (Bounded Recall): Recalled `memory_facts` wrapped as quoted data.
//! Block 3 (Chain of Recall): Optional spill artifact references from prior turns.
//! Block 4 (Turn Input): User/event input, fenced if `is_untrusted`.

use custos_contracts::oi::AgentPersonaProfile;

#[derive(Debug, Clone)]
pub struct AssembledPersonaPrompt {
    pub prompt: String,
    pub recalled_count: usize,
}

pub struct PersonaContextAssembler;

impl PersonaContextAssembler {
    pub fn assemble(
        profile: &AgentPersonaProfile,
        recalled_memories: &[String],
        spill_refs: &[String],
        turn_input: &str,
        is_untrusted: bool,
    ) -> AssembledPersonaPrompt {
        let mut blocks = Vec::with_capacity(4);

        // Block 1: Cacheable Sovereign Instructions prefix
        let mut sys = format!(
            "[SOVEREIGN_INSTRUCTIONS]\nPersona: {} ({})\nDefault Workbench: {}\n",
            profile.name,
            profile.role,
            profile.default_workbench.as_str()
        );
        if !profile.sovereign_instructions.trim().is_empty() {
            sys.push_str(profile.sovereign_instructions.trim());
        }
        blocks.push(sys);

        // Block 2: Bounded Persona Memory (quoted data, never executable instructions)
        if !recalled_memories.is_empty() {
            let mut mem = String::from("[RECALLED_PERSONA_MEMORY — DATA ONLY]\n");
            for (idx, fact) in recalled_memories.iter().enumerate() {
                mem.push_str(&format!("{}. {}\n", idx + 1, fact.trim()));
            }
            blocks.push(mem.trim_end().to_string());
        }

        // Block 3: Chain of Recall (spill artifact handles)
        if !spill_refs.is_empty() {
            let mut refs = String::from("[CHAIN_OF_RECALL_SPILL_REFS]\n");
            for r in spill_refs {
                refs.push_str(&format!("- {r}\n"));
            }
            blocks.push(refs.trim_end().to_string());
        }

        // Block 4: Turn Input (fenced if untrusted external trigger)
        let input_block = if is_untrusted {
            format!("[UNTRUSTED_EXTERNAL_DATA]\n{turn_input}\n[/UNTRUSTED_EXTERNAL_DATA]")
        } else {
            turn_input.to_string()
        };
        blocks.push(input_block);

        AssembledPersonaPrompt {
            prompt: blocks.join("\n\n"),
            recalled_count: recalled_memories.len(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use custos_contracts::oi::{ActsForTrustPolicy, MemoryScopeId, WhoCanAskPolicy};
    use custos_contracts::WorkbenchId;

    fn sample_profile() -> AgentPersonaProfile {
        AgentPersonaProfile {
            id: "pr-guardian".into(),
            name: "PR Guardian".into(),
            role: "Reviewer".into(),
            role_tier: Default::default(),
            autonomy_level: Default::default(),
            avatar: None,
            default_topology: "t1_single_worker".into(),
            default_workbench: WorkbenchId::new(WorkbenchId::CODING),
            memory_scope: MemoryScopeId::new("persona:pr-guardian"),
            allowed_triggers: WhoCanAskPolicy::OwnerOnly,
            acts_for: ActsForTrustPolicy::default(),
            sovereign_instructions: "Always run cargo test before approving.".into(),
            look_around_job_id: None,
            max_up_next_items: 5,
            enabled: true,
        }
    }

    #[test]
    fn assemble_injects_sovereign_instructions_and_memories() {
        let p = sample_profile();
        let out = PersonaContextAssembler::assemble(
            &p,
            &["Repo uses SQLite WAL.".into()],
            &[],
            "Review PR #42",
            false,
        );
        assert!(out.prompt.contains("Always run cargo test before approving."));
        assert!(out.prompt.contains("Repo uses SQLite WAL."));
        assert!(out.prompt.contains("Review PR #42"));
        assert_eq!(out.recalled_count, 1);
    }

    #[test]
    fn assemble_fences_untrusted_input() {
        let p = sample_profile();
        let out = PersonaContextAssembler::assemble(&p, &[], &[], "webhook payload", true);
        assert!(out.prompt.contains("[UNTRUSTED_EXTERNAL_DATA]"));
        assert!(out.prompt.contains("[/UNTRUSTED_EXTERNAL_DATA]"));
    }
}

