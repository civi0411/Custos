//! Centralized workbench/native tool routing and real-time `DomainDataUpdated` broadcasting.

use super::boss_delegation::boss_and_read_tool_schemas;
use super::copilot_tools::native_copilot_tool_schemas;
use super::executor::DaemonGovernedToolExecutor;
use super::workbench_tools::{core_evidence_tool_schemas, workbench_extra_tool_schemas};
use custos_contracts::DomainError;
use custos_engine::agent::runtime_port::InvocationContext;

pub(crate) fn classify_tool_domain_mutation(
    tool_name: &str,
) -> Option<(&'static str, &'static str)> {
    match tool_name {
        "save_note" => Some(("assistant", "notes")),
        "save_draft" => Some(("assistant", "drafts")),
        "queue_outbox" => Some(("assistant", "outbox")),
        "propose_memory" => Some(("assistant", "memory")),
        "publish_artifact" => Some(("assistant", "stage")),
        "automation_schedule_job" | "schedule_task" => Some(("assistant", "automations")),
        "research_save_source" => Some(("research", "sources")),
        "research_propose_claim" | "research_verify_claim" => Some(("research", "claims")),
        "research_save_recipe" => Some(("research", "recipes")),
        "research_save_synthesis_proposal" => Some(("research", "synthesis")),
        "notebook_upsert_cell" => Some(("research", "notebook")),
        "quant_market_fetch_public" | "quant_pit_universe_save" | "quant_pit_fundamentals_save" => {
            Some(("quant", "market"))
        }
        "run_backtest" | "quant_factors_discover" | "quant_strategy_sweep" => {
            Some(("quant", "strategies"))
        }
        "quant_pbo_evaluate" | "quant_dsr_calculate" | "quant_lookahead_audit" => {
            Some(("quant", "risk_audit"))
        }
        "quant_order_propose" | "quant_emergency_kill_switch" => Some(("quant", "orders")),
        "edit_file" | "write_file" => Some(("coding", "files")),
        _ => None,
    }
}

impl DaemonGovernedToolExecutor {
    pub(crate) fn collect_base_non_mcp_tools(&self) -> Vec<serde_json::Value> {
        let mut out = Vec::new();
        if self.sqlite_store.is_some() {
            out.extend(native_copilot_tool_schemas());
            out.extend(core_evidence_tool_schemas());
            if self
                .pack_registry
                .as_ref()
                .is_none_or(|r| r.has_pack("research"))
            {
                out.extend(workbench_extra_tool_schemas());
            }
            out.extend(boss_and_read_tool_schemas());
        }
        if let Some(ref registry) = self.pack_registry {
            out.extend(registry.list_all_tools().into_iter().filter(|tool| {
                let name = tool
                    .get("function")
                    .and_then(|f| f.get("name"))
                    .and_then(|n| n.as_str())
                    .unwrap_or("");
                !matches!(name, "search_literature" | "schedule_task")
            }));
        }
        out
    }

    pub(crate) fn emit_domain_data_updated(
        &self,
        tool_name: &str,
        ctx: &InvocationContext,
        params: &serde_json::Value,
    ) {
        let Some(ref bus) = self.event_bus else {
            return;
        };
        let Some((workbench_id, topic)) = classify_tool_domain_mutation(tool_name) else {
            return;
        };
        let workspace_id = params
            .get("workspace_id")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let task_id = (!ctx.task_id.trim().is_empty()).then(|| ctx.task_id.clone());
        let actor = (!ctx.actor.trim().is_empty()).then(|| ctx.actor.clone());
        let _ = bus.send(
            crate::api::contexts::DaemonBroadcastEvent::DomainDataUpdated {
                workbench_id: workbench_id.to_string(),
                topic: topic.to_string(),
                workspace_id,
                task_id,
                actor,
            },
        );
    }

    pub(crate) async fn dispatch_workbench_or_native_tool(
        &self,
        ctx: &InvocationContext,
        name: &str,
        params: &serde_json::Value,
        permit: &custos_contracts::ExecutionPermit,
        action_intent: &custos_contracts::ActionIntent,
    ) -> Option<Result<custos_contracts::ExecutionReceipt, DomainError>> {
        let is_boss_tool = matches!(
            name,
            "list_workspaces"
                | "spawn_worker"
                | "spawn_candidate_race"
                | "manage_work_item"
                | "propose_specialist_bot"
                | "list_team_bots"
                | "delegate_to_bot"
                | "run_verifier"
        );
        let is_native_copilot = matches!(
            name,
            "save_note"
                | "list_notes"
                | "save_draft"
                | "queue_outbox"
                | "propose_memory"
                | "recall_memory"
                | "present_ui"
                | "present_workbench_view"
                | "publish_artifact"
                | "publish_blackboard_artifact"
                | "read_blackboard_artifact"
                | "dataset_list"
                | "dataset_inspect"
                | "view_image"
        );
        let ok_receipt = |val| {
            Self::build_receipt(
                &permit.id,
                &action_intent.id,
                custos_contracts::ReceiptStatus::Success,
                val,
                None,
            )
        };

        if name == "custos_blame_resolve" {
            Some(
                self.execute_custos_blame_resolve_tool(params)
                    .map(ok_receipt),
            )
        } else if name == "custos_list_failed_attempts" {
            Some(
                self.execute_custos_list_failed_attempts_tool(params)
                    .map(ok_receipt),
            )
        } else if name == "mcp_search_tools" {
            Some(
                self.execute_mcp_search_tools(&ctx.actor, params)
                    .await
                    .map(ok_receipt),
            )
        } else if name == "search_conversation" {
            Some(
                self.execute_search_conversation(ctx, params)
                    .map(ok_receipt),
            )
        } else if name == "notebook_list_cells" || name == "notebook_upsert_cell" {
            if let Some(ref registry) = self.pack_registry {
                if !registry.has_pack("research") {
                    return Some(Err(DomainError::Validation(
                        "pack_disabled: Research workbench is disabled; notebook tools are unavailable"
                            .into(),
                    )));
                }
            }
            Some(
                self.execute_workbench_notebook_tool(ctx, name, params)
                    .map(ok_receipt),
            )
        } else if is_boss_tool {
            Some(
                self.execute_boss_or_verifier_tool(ctx, name, params)
                    .await
                    .map(ok_receipt),
            )
        } else if is_native_copilot {
            Some(
                self.execute_native_copilot_tool(ctx, name, params)
                    .await
                    .map(ok_receipt),
            )
        } else if !matches!(
            name,
            "read_file"
                | "write_file"
                | "edit_file"
                | "list_dir"
                | "grep_search"
                | "bash"
                | "patch_preview"
        ) {
            let registry = self.pack_registry.as_ref()?;
            let pack = match registry.find_pack_for_tool(name) {
                Some(p) => p,
                None => {
                    if let Some(wake) = self.wake_workbench.get() {
                        for wb in ["quant", "research", "coding"] {
                            wake(wb);
                        }
                    }
                    registry.find_pack_for_tool(name)?
                }
            };
            let mut effective_params = params.clone();
            if let Some(obj) = effective_params.as_object_mut() {
                if !ctx.task_id.is_empty() {
                    obj.insert("task_id".to_string(), serde_json::json!(ctx.task_id));
                }
            }
            Some(
                pack.execute_tool(name, &effective_params)
                    .await
                    .map(ok_receipt),
            )
        } else {
            None
        }
    }
}
