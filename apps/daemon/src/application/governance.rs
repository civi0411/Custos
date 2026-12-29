//! Zero-polling coalesced Governance Snapshot RPC (`v1.governance.snapshot`).
//!
//! Replaces 10 separate polling RPCs from `GovernanceContext.tsx` with one atomic,
//! non-blocking snapshot offloaded to `tokio::task::spawn_blocking`.

use super::*;
use custos_contracts::oi::PersonaItemBucket;
use custos_contracts::ProposalStatus;
use custos_engine::contracts::storage::{OutboxPort, OutboxStatus};
use custos_engine::contracts::workflow::{SupervisionQueryPort, SupervisionRunFilter};

impl LocalApiDispatcher {
    pub(crate) async fn handle_governance(&self, req: ApiRequest) -> ApiResponse {
        match req.method.as_str() {
            METHOD_GOVERNANCE_SNAPSHOT => self.build_governance_snapshot(req.id).await,
            unknown => ApiResponse::error(req.id, format!("Unknown governance method: {unknown}")),
        }
    }

    async fn build_governance_snapshot(&self, req_id: String) -> ApiResponse {
        let pending_hooks = self.kernel.hook_channel.list_pending();
        let hook_pending_count = pending_hooks.len() as u64;
        let active_grants = self.kernel.grants.list(None);

        let recent_runs = self
            .kernel
            .supervision
            .list_runs(SupervisionRunFilter {
                workbench_id: None,
                workspace_id: None,
                status: None,
                limit: Some(15),
            })
            .await
            .unwrap_or_default();

        let (outbox_actions, outbox_pending_count) = self.collect_outbox_snapshot().await;

        let fleet_fallback = self.workbenches.fleet_automation.clone();
        let (
            bot_escalations,
            bot_handled_items,
            memory_proposals,
            personas,
            rooms,
            automations,
            all_runs,
        ) = if let Some(store) = self.kernel.sqlite_store.clone() {
            match tokio::task::spawn_blocking(move || {
                let escalations = store
                    .personas()
                    .list_recent_items_sync(None, Some(PersonaItemBucket::NeedsYou), 30)
                    .unwrap_or_default();
                let handled = store
                    .personas()
                    .list_recent_items_sync(None, Some(PersonaItemBucket::Handled), 20)
                    .unwrap_or_default();
                let proposals = store
                    .memory()
                    .list_proposals(Some(ProposalStatus::Pending), 20)
                    .unwrap_or_default();
                let persona_list = store.personas().list_personas_sync().unwrap_or_default();
                let room_list = store.personas().list_rooms_sync().unwrap_or_default();
                let jobs = store
                    .fleet_automation()
                    .list_headless_jobs()
                    .unwrap_or_default();
                let run_rows = store
                    .runs()
                    .list_all_run_status_and_metadata()
                    .unwrap_or_default();
                (
                    escalations,
                    handled,
                    proposals,
                    persona_list,
                    room_list,
                    jobs,
                    run_rows,
                )
            })
            .await
            {
                Ok(tuple) => tuple,
                Err(e) => {
                    return ApiResponse::error(
                        req_id,
                        format!("Governance snapshot worker failed: {e}"),
                    );
                }
            }
        } else {
            let jobs = match fleet_fallback {
                Some(fleet) => tokio::task::spawn_blocking(move || {
                    fleet.list_headless_jobs().unwrap_or_default()
                })
                .await
                .unwrap_or_default(),
                None => Vec::new(),
            };
            let mut run_rows = Vec::new();
            if let Some(ref run_port) = self.kernel.usage_runs {
                if let Ok(tasks) = self.kernel.task_service.list_tasks().await {
                    for task in tasks {
                        if let Ok(t_runs) = run_port.list_runs_for_task(&task.id).await {
                            for run in t_runs {
                                run_rows.push((run.status.to_string(), run.metadata.to_string()));
                            }
                        }
                    }
                }
            }
            (
                Vec::new(),
                Vec::new(),
                Vec::new(),
                Vec::new(),
                Vec::new(),
                jobs,
                run_rows,
            )
        };

        let global_metrics = compute_global_metrics_json(
            &all_runs,
            hook_pending_count.saturating_add(outbox_pending_count),
        );

        ApiResponse::success(
            req_id,
            serde_json::json!({
                "pending_hooks": pending_hooks,
                "bot_escalations": bot_escalations,
                "bot_handled_items": bot_handled_items,
                "memory_proposals": memory_proposals,
                "outbox_actions": outbox_actions,
                "active_grants": active_grants,
                "personas": personas,
                "rooms": rooms,
                "recent_runs": recent_runs,
                "automations": automations,
                "global_metrics": global_metrics,
            }),
        )
    }

    async fn collect_outbox_snapshot(&self) -> (Vec<crate::api::OutboxActionItem>, u64) {
        let Some(outbox) = self.outbox_repo() else {
            return (Vec::new(), 0);
        };
        let mut all = Vec::new();
        for status in [
            OutboxStatus::Pending,
            OutboxStatus::Dispatching,
            OutboxStatus::Receipted,
            OutboxStatus::Approved,
            OutboxStatus::Failed,
            OutboxStatus::Uncertain,
        ] {
            if let Ok(entries) = outbox.list_by_status(status).await {
                all.extend(entries);
            }
        }
        all.sort_by_key(|entry| std::cmp::Reverse(entry.created_at));
        let mut pending_count: u64 = 0;
        let items = all
            .into_iter()
            .map(|e| {
                if e.status == OutboxStatus::Pending {
                    pending_count = pending_count.saturating_add(1);
                }
                let recipient_str = e
                    .recipient
                    .clone()
                    .unwrap_or_else(|| "Unknown (not stored in outbox record)".into());
                let payload_summary_str = e
                    .payload_json
                    .as_ref()
                    .map(|p| {
                        if p.chars().count() > 100 {
                            format!("{}...", p.chars().take(100).collect::<String>())
                        } else {
                            p.clone()
                        }
                    })
                    .unwrap_or_else(|| format!("Payload digest: {}", e.argument_digest));
                crate::api::OutboxActionItem {
                    id: e.id,
                    task_id: e.task_id,
                    title: format!("Outbox: {}", e.action_id),
                    action_type: e.action_id,
                    recipient: recipient_str,
                    payload_summary: payload_summary_str,
                    payload_digest: e.argument_digest,
                    status: match e.status {
                        OutboxStatus::Approved => "approved".into(),
                        OutboxStatus::Pending => "pending_approval".into(),
                        OutboxStatus::Dispatching => "dispatching".into(),
                        OutboxStatus::Receipted => "receipted".into(),
                        OutboxStatus::Failed => "failed".into(),
                        OutboxStatus::Uncertain => "uncertain".into(),
                    },
                    permit_id: Some(e.permit_id),
                    receipt_id: e.receipt.as_ref().map(|r| r.receipt_id.clone()),
                    payload_json: e.payload_json,
                    error_message: e.error_message,
                    created_at: e.created_at.to_rfc3339(),
                }
            })
            .collect();
        (items, pending_count)
    }
}

fn compute_global_metrics_json(
    runs: &[(String, String)],
    pending_approvals: u64,
) -> serde_json::Value {
    let mut tokens_in: u64 = 0;
    let mut tokens_out: u64 = 0;
    let mut total_tokens: u64 = 0;
    let mut total_tokens_are_known = true;
    let mut estimated_cost_usd = 0.0;
    let mut cost_is_known = true;
    let mut active_runs: u64 = 0;

    for (status_str, meta_json) in runs {
        let is_terminal = matches!(
            status_str.to_ascii_lowercase().as_str(),
            "completed" | "succeeded" | "failed" | "cancelled"
        );
        if !is_terminal {
            active_runs += 1;
        }
        let metadata: serde_json::Value =
            serde_json::from_str(meta_json).unwrap_or_else(|_| serde_json::json!({}));
        if let Some(usage) = metadata.get("usage") {
            let input_tokens = usage.get("input_tokens").and_then(|v| v.as_u64());
            let output_tokens = usage.get("output_tokens").and_then(|v| v.as_u64());
            let reported_total = usage.get("total_tokens").and_then(|v| v.as_u64());
            tokens_in = tokens_in.saturating_add(input_tokens.unwrap_or(0));
            tokens_out = tokens_out.saturating_add(output_tokens.unwrap_or(0));
            let run_total = reported_total.or_else(|| {
                input_tokens
                    .zip(output_tokens)
                    .map(|(i, o)| i.saturating_add(o))
            });
            if let Some(rt) = run_total {
                total_tokens = total_tokens.saturating_add(rt);
            } else {
                total_tokens_are_known = false;
            }
            if let (Some(i), Some(o)) = (input_tokens, output_tokens) {
                let model_id = metadata
                    .get("model_id")
                    .or_else(|| metadata.get("requested_model"))
                    .and_then(|v| v.as_str());
                if let Some(price) =
                    model_id.and_then(custos_integrations::catalog::lookup_model_pricing)
                {
                    estimated_cost_usd += custos_integrations::catalog::calculate_token_cost(
                        &price, i, o, None, None,
                    );
                } else {
                    cost_is_known = false;
                }
            } else {
                cost_is_known = false;
            }
        } else if metadata.get("actual_mode").and_then(|v| v.as_str()) == Some("model") {
            total_tokens_are_known = false;
            cost_is_known = false;
        }
    }

    let rounded_cost = cost_is_known.then(|| (estimated_cost_usd * 10000.0).round() / 10000.0);
    serde_json::json!({
        "session_id": serde_json::Value::Null,
        "tokens_in": tokens_in,
        "tokens_out": tokens_out,
        "total_tokens": total_tokens_are_known.then_some(total_tokens),
        "estimated_cost_usd": rounded_cost,
        "active_runs": active_runs,
        "pending_approvals": pending_approvals,
    })
}
