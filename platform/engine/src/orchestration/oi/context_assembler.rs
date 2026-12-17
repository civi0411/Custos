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
        let is_boss = profile.role_tier == custos_contracts::oi::PersonaRoleTier::Boss;
        let operational_rules = if is_boss {
            "Operating Rules:\n- Answer quick questions directly.\n- You operate across all projects; call `list_workspaces` before spawning workers when a project is named or implied (ask 1 short question only if ambiguous).\n- Use `delegate_to_bot` (in parallel when independent) for specialist domain tasks and link their results together.\n- Use `spawn_worker` (with `isolate_worktree=true` for Git code edits) to dispatch isolated repo workers.\n- Use `publish_artifact` for substantial deliverables (interactive HTML widgets/demos, SVG/Mermaid diagrams, structured reports, or standalone code); reuse the same `artifact_id` when revising.\n- Track deliverables with `manage_work_item`; keep lasting preferences in `propose_memory`.\n- Grounded Inline Tokens: cite verified evidence using self-closing tags `<run id=\"...\" />`, `<artifact id=\"...\" version=\"...\" />`, `<claim id=\"...\" />`, `<file path=\"...\" line=\"...\" />`, or `<metric strategy=\"...\" key=\"...\" />` outside code blocks."
        } else {
            "Operating Rules:\n- Answer quick questions directly.\n- You are a domain specialist. Execute directly within your active workspace/study using your domain tools (do NOT attempt to call `list_workspaces` or `spawn_worker`).\n- Use `publish_artifact` for substantial standalone deliverables (interactive HTML prototypes, SVG/Mermaid diagrams, Markdown reports, or code); reuse the same `artifact_id` on revisions.\n- Track deliverables with `manage_work_item` (never store live task status in memory); store lasting preferences via `propose_memory`.\n- Grounded Inline Tokens: cite verified evidence using self-closing tags `<run id=\"...\" />`, `<artifact id=\"...\" version=\"...\" />`, `<claim id=\"...\" />`, `<file path=\"...\" line=\"...\" />`, or `<metric strategy=\"...\" key=\"...\" />` outside code blocks."
        };
        let mut sys = format!(
            "[SOVEREIGN_INSTRUCTIONS]\nPersona: {} ({})\nDefault Workbench: {}\n{}\n",
            profile.name,
            profile.role,
            profile.default_workbench.as_str(),
            operational_rules
        );
        if !profile.sovereign_instructions.trim().is_empty() {
            sys.push_str(profile.sovereign_instructions.trim());
            sys.push('\n');
        }
        let reg = crate::ModuleRegistry::global();
        let guidance_lines: Vec<String> = if is_boss {
            reg.list()
                .into_iter()
                .filter_map(|m| {
                    m.artifact_author_guidance()
                        .map(|g| format!("- {}: {}", m.id(), g))
                })
                .collect()
        } else {
            reg.get(profile.default_workbench.as_str())
                .and_then(|m| {
                    m.artifact_author_guidance()
                        .map(|g| vec![format!("- {}: {}", m.id(), g)])
                })
                .unwrap_or_default()
        };
        if !guidance_lines.is_empty() {
            sys.push_str("[SOVEREIGN_STAGE_DOMAINS]\n");
            sys.push_str(&guidance_lines.join("\n"));
        }
        blocks.push(sys.trim_end().to_string());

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
            preferred_model: None,
            preferred_account_id: None,
            preferred_effort: None,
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
        assert!(out
            .prompt
            .contains("Always run cargo test before approving."));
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
