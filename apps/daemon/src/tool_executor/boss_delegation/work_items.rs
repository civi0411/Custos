//! Deliverable tracking (`manage_work_item`) and Boss bot-proposal cards (`propose_specialist_bot`).

use chrono::Utc;
use custos_contracts::oi::{
    PersonaAskOption, PersonaAskQuestion, PersonaItem, PersonaItemBucket, PersonaItemKind,
    PersonaRoleTier,
};
use custos_contracts::{DomainError, PersonaRegistryPort, PersonaTriagePort};

use super::worker_dispatch::slugify;
use super::SUBAGENT_ACTOR_PREFIX;
use crate::api::contexts::DaemonBroadcastEvent;
use crate::tool_executor::DaemonGovernedToolExecutor;

pub(crate) fn enforce_persona_workbench_access(
    profile: &custos_contracts::oi::AgentPersonaProfile,
    name: &str,
) -> Result<(), DomainError> {
    if profile.role_tier == PersonaRoleTier::Boss {
        return Ok(());
    }
    let has = |wb: &str| {
        profile
            .acts_for
            .allowed_workbenches
            .iter()
            .any(|w| w.as_str() == wb)
    };
    let required = match name {
        "bash" | "edit_file" | "write_file" | "patch_preview" => Some("coding"),
        n if n.starts_with("coding_") => Some("coding"),
        "run_backtest" => Some("quant"),
        "save_note"
        | "list_notes"
        | "save_draft"
        | "queue_outbox"
        | "list_drafts"
        | "list_outbox"
        | "list_automations"
        | "automation_list_jobs"
        | "automation_schedule_job"
        | "schedule_task" => Some("assistant"),
        n if n.starts_with("quant_") => Some("quant"),
        n if n.starts_with("research_") | n.starts_with("notebook_") => Some("research"),
        _ => None,
    };
    if let Some(wb) = required {
        if !(has(wb) || (wb == "assistant" && has("copilot"))) {
            return Err(DomainError::Unauthorized(format!(
                "Tool '{name}' requires workbench '{wb}' not granted to '{}'",
                profile.name
            )));
        }
    }
    Ok(())
}

impl DaemonGovernedToolExecutor {
    pub(crate) async fn execute_manage_work_item(
        &self,
        ctx: &custos_engine::agent::runtime_port::InvocationContext,
        params: &serde_json::Value,
    ) -> Result<serde_json::Value, DomainError> {
        let store = self
            .sqlite_store
            .as_ref()
            .ok_or_else(|| DomainError::Validation("SqliteTaskStore is not configured".into()))?;
        let persona_id = ctx
            .actor
            .strip_prefix("persona:")
            .or_else(|| ctx.actor.strip_prefix(SUBAGENT_ACTOR_PREFIX))
            .unwrap_or("boss")
            .to_string();
        let action = params
            .get("action")
            .and_then(|v| v.as_str())
            .unwrap_or("add");
        let existing = params
            .get("item_id")
            .and_then(|v| v.as_str())
            .and_then(|id| store.personas().get_item_sync(id).ok().flatten());
        if let Some(ref item) = existing {
            let is_boss = persona_id == "boss"
                || store
                    .personas()
                    .get_persona(&persona_id)
                    .await?
                    .is_some_and(|p| p.role_tier == custos_contracts::oi::PersonaRoleTier::Boss);
            if item.persona_id != persona_id && !is_boss {
                return Err(DomainError::Unauthorized(format!(
                    "Persona '{persona_id}' cannot modify work item owned by '{}'",
                    item.persona_id
                )));
            }
        }
        let now = Utc::now().to_rfc3339();

        let bucket = match params.get("status").and_then(|v| v.as_str()) {
            Some("needs_you") => PersonaItemBucket::NeedsYou,
            Some("up_next") => PersonaItemBucket::UpNext,
            Some("handled") | Some("done") => PersonaItemBucket::Handled,
            Some("working") => PersonaItemBucket::Working,
            _ if action == "done" => PersonaItemBucket::Handled,
            _ if action == "ask_owner" => PersonaItemBucket::NeedsYou,
            _ => existing
                .as_ref()
                .map(|i| i.bucket)
                .unwrap_or(PersonaItemBucket::Working),
        };
        let title = params
            .get("title")
            .and_then(|v| v.as_str())
            .map(String::from)
            .or_else(|| existing.as_ref().map(|i| i.title.clone()))
            .unwrap_or_else(|| "Tracked deliverable".into());
        let summary = params
            .get("summary")
            .and_then(|v| v.as_str())
            .map(String::from)
            .or_else(|| existing.as_ref().map(|i| i.summary.clone()))
            .unwrap_or_default();

        let mut ask_questions = existing
            .as_ref()
            .map(|i| i.ask_questions.clone())
            .unwrap_or_default();
        if let Some(q_prompt) = params.get("question").and_then(|v| v.as_str()) {
            let options: Vec<PersonaAskOption> = params
                .get("options")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|v| v.as_str())
                        .enumerate()
                        .map(|(idx, label)| PersonaAskOption {
                            id: format!("opt_{idx}"),
                            label: label.to_string(),
                            recommended: idx == 0,
                        })
                        .collect()
                })
                .unwrap_or_default();
            ask_questions = vec![PersonaAskQuestion {
                id: "q_owner".into(),
                prompt: q_prompt.to_string(),
                multi_select: false,
                options,
            }];
        }

        let item_id = existing
            .as_ref()
            .map(|i| i.id.clone())
            .unwrap_or_else(|| custos_contracts::new_id("pitem"));
        let mut payload = existing
            .as_ref()
            .map(|i| i.payload_json.clone())
            .unwrap_or_else(|| serde_json::json!({}));
        if let Some(obj) = payload.as_object_mut() {
            if let Some(dm) = params.get("done_means").and_then(|v| v.as_str()) {
                obj.insert("done_means".into(), serde_json::json!(dm));
            }
            if let Some(ws) = params.get("workspace_id").and_then(|v| v.as_str()) {
                obj.insert("workspace_id".into(), serde_json::json!(ws));
            }
        }

        let item = PersonaItem {
            id: item_id.clone(),
            persona_id: persona_id.clone(),
            bucket,
            kind: PersonaItemKind::Deliverable,
            title: title.clone(),
            summary,
            ask_questions,
            source_ref: existing.as_ref().and_then(|i| i.source_ref.clone()),
            task_id: Some(ctx.task_id.clone()),
            run_id: Some(ctx.run_id.clone()),
            priority: existing.as_ref().map(|i| i.priority).unwrap_or(50),
            payload_json: payload,
            created_at: existing
                .as_ref()
                .map(|i| i.created_at.clone())
                .unwrap_or_else(|| now.clone()),
            updated_at: now.clone(),
            resolved_at: (bucket == PersonaItemBucket::Handled).then_some(now),
        };
        store.personas().upsert_item(&item).await?;
        let bucket_str = match bucket {
            PersonaItemBucket::NeedsYou => "needs_you",
            PersonaItemBucket::Working => "working",
            PersonaItemBucket::UpNext => "up_next",
            PersonaItemBucket::Handled => "handled",
        };
        if let Some(ref bus) = self.event_bus {
            let _ = bus.send(DaemonBroadcastEvent::PersonaItemUpdated {
                persona_id,
                item_id: item_id.clone(),
                bucket: bucket_str.into(),
            });
        }
        Ok(serde_json::json!({ "item_id": item_id, "bucket": bucket_str, "title": title }))
    }

    pub(crate) async fn execute_propose_specialist_bot(
        &self,
        ctx: &custos_engine::agent::runtime_port::InvocationContext,
        params: &serde_json::Value,
    ) -> Result<serde_json::Value, DomainError> {
        let store = self
            .sqlite_store
            .as_ref()
            .ok_or_else(|| DomainError::Validation("SqliteTaskStore is not configured".into()))?;
        let caller_id = ctx.actor.strip_prefix("persona:").unwrap_or("");
        let is_boss = store
            .personas()
            .get_persona(caller_id)
            .await?
            .is_some_and(|p| p.role_tier == PersonaRoleTier::Boss);
        if !is_boss {
            return Err(DomainError::Unauthorized(
                "Only Boss may propose new specialist Bots".into(),
            ));
        }
        let str_param = |k: &str, def: &str| {
            params
                .get(k)
                .and_then(|v| v.as_str())
                .unwrap_or(def)
                .to_string()
        };
        Ok(serde_json::json!({
            "status": "proposed",
            "proposal": {
                "id": slugify(&str_param("id", "specialist-bot")),
                "name": str_param("name", "Specialist Bot"),
                "role": str_param("role", "Domain Specialist"),
                "workbench": str_param("workbench", "coding"),
                "description": str_param("description", ""),
            }
        }))
    }
}
