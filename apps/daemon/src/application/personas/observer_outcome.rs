//! Outcome recording and 2-way room reply projection for finished persona runs.

use crate::api::contexts::DaemonBroadcastEvent;
use chrono::Utc;
use custos_contracts::oi::{
    PersonaItem, PersonaItemBucket, PersonaItemKind, PersonaRoomMessage, PersonaRoomSenderKind,
    CUSTOS_QUIET_MARKER,
};
use custos_contracts::{new_id, PersonaRoomPort, PersonaTriagePort};
use custos_engine::orchestration::oi::GroupMentionParser;
use custos_storage::SqliteTaskStore;
use tokio::sync::broadcast;

#[derive(Debug, Clone)]
pub struct ObservedRunOutcome {
    pub persona_id: String,
    pub task_id: String,
    pub run_id: String,
    pub succeeded: bool,
    pub summary: String,
    pub room_id: Option<String>,
    pub root_request_id: Option<String>,
}

pub struct RunCompletionObserver;

impl RunCompletionObserver {
    pub async fn record_outcome(
        store: &SqliteTaskStore,
        event_bus: &broadcast::Sender<DaemonBroadcastEvent>,
        outcome: ObservedRunOutcome,
    ) -> Result<PersonaItem, String> {
        let now = Utc::now().to_rfc3339();
        // Interactive DM/Room failures surface directly inline in chat; only headless background failures escalate to NeedsYou.
        let needs_you_failure = !outcome.succeeded && outcome.room_id.is_none();
        let bucket = if needs_you_failure {
            PersonaItemBucket::NeedsYou
        } else {
            PersonaItemBucket::Handled
        };
        let bucket_str = if needs_you_failure {
            "needs_you"
        } else {
            "handled"
        };

        let task_record = store.tasks().get_task(&outcome.task_id).ok().flatten();
        let run_meta = store
            .runs()
            .get_run(&outcome.run_id)
            .ok()
            .flatten()
            .map(|mut r| {
                if let Some(ref t) = task_record {
                    let mut patched = false;
                    for key in ["oi_explain", "dual_ledger"] {
                        if r.metadata.get(key).is_none() {
                            if let Some(val) = t.metadata.get(key) {
                                r.metadata[key] = val.clone();
                                patched = true;
                            }
                        }
                    }
                    if patched {
                        let _ = store.runs().save_run(&mut r);
                    }
                }
                r.metadata
            });
        let proof_receipts = run_meta
            .as_ref()
            .and_then(|m| m.get("proof_receipts").cloned())
            .filter(|v| v.is_array())
            .unwrap_or_else(|| serde_json::json!([]));
        let projected_message_meta = run_meta
            .as_ref()
            .and_then(|meta| project_run_message_metadata(meta, &proof_receipts));

        let task_label = task_record
            .map(|t| t.title)
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "Task".to_string());
        let item = PersonaItem {
            id: new_id("pitem"),
            persona_id: outcome.persona_id.clone(),
            bucket,
            kind: PersonaItemKind::TaskResult,
            title: if outcome.succeeded {
                format!("Completed: {task_label}")
            } else {
                format!("Failed: {task_label}")
            },
            summary: outcome.summary.clone(),
            ask_questions: Vec::new(),
            source_ref: None,
            task_id: Some(outcome.task_id.clone()),
            run_id: Some(outcome.run_id.clone()),
            priority: if outcome.succeeded { 10 } else { 90 },
            payload_json: serde_json::json!({
                "succeeded": outcome.succeeded,
                "room_id": outcome.room_id,
                "proof_receipts": proof_receipts,
            }),
            created_at: now.clone(),
            updated_at: now.clone(),
            resolved_at: (!needs_you_failure).then(|| now.clone()),
        };
        if let Ok(open_items) = store
            .personas()
            .list_items_sync(Some(&outcome.persona_id), None)
        {
            for mut w in open_items.into_iter().filter(|w| {
                w.resolved_at.is_none() && w.task_id.as_deref() == Some(outcome.task_id.as_str())
            }) {
                w.bucket = bucket;
                w.updated_at = now.clone();
                w.resolved_at = item.resolved_at.clone();
                let _ = super::blackboard::upsert_persona_item_compat(store, &w).await;
                let _ = event_bus.send(DaemonBroadcastEvent::PersonaItemUpdated {
                    persona_id: w.persona_id,
                    item_id: w.id,
                    bucket: bucket_str.into(),
                });
            }
        }
        if outcome.room_id.is_none() || needs_you_failure {
            store
                .personas()
                .upsert_item(&item)
                .await
                .map_err(|e| e.to_string())?;
            let _ = event_bus.send(DaemonBroadcastEvent::PersonaItemUpdated {
                persona_id: outcome.persona_id.clone(),
                item_id: item.id.clone(),
                bucket: bucket_str.into(),
            });
        }
        let _ = event_bus.send(DaemonBroadcastEvent::RunUpdated {
            run_id: outcome.run_id.clone(),
            task_id: outcome.task_id.clone(),
            status: if outcome.succeeded {
                "success".into()
            } else {
                "error".into()
            },
        });

        // 2-way Group Room reply (suppress if bot returned CUSTOS_QUIET_MARKER)
        if let Some(room_id) = outcome.room_id {
            if !outcome.summary.contains(CUSTOS_QUIET_MARKER) {
                let mut final_meta = projected_message_meta;
                if !outcome.succeeded {
                    let mut obj = final_meta
                        .and_then(|v| v.as_object().cloned())
                        .unwrap_or_default();
                    obj.insert("is_error".into(), serde_json::json!(true));
                    final_meta = Some(serde_json::Value::Object(obj));
                }
                if !room_id.starts_with("dm:") && !room_id.starts_with("thread:") {
                    if let Some(ref root_id) = outcome.root_request_id {
                        if let Ok(recent) = store.personas().list_room_messages(&room_id, 16).await
                        {
                            let chain_bots: Vec<_> = recent
                                .iter()
                                .filter(|m| {
                                    m.root_request_id.as_deref() == Some(root_id)
                                        && m.sender_kind == PersonaRoomSenderKind::Persona
                                })
                                .collect();
                            if let Some(prev) = chain_bots.last() {
                                let mentioned = GroupMentionParser::parse_mentions(
                                    &prev.content,
                                    std::slice::from_ref(&outcome.persona_id),
                                );
                                if mentioned
                                    .iter()
                                    .any(|m| m.eq_ignore_ascii_case(&outcome.persona_id))
                                {
                                    let max_hops = store
                                        .personas()
                                        .get_room_sync(&room_id)
                                        .ok()
                                        .flatten()
                                        .map(|r| r.max_handoff_depth)
                                        .unwrap_or(3);
                                    let mut obj = final_meta
                                        .and_then(|v| v.as_object().cloned())
                                        .unwrap_or_default();
                                    obj.insert(
                                        "handoff_from".into(),
                                        serde_json::json!(prev.sender),
                                    );
                                    obj.insert(
                                        "handoff_step".into(),
                                        serde_json::json!(chain_bots.len()),
                                    );
                                    obj.insert("handoff_max".into(), serde_json::json!(max_hops));
                                    final_meta = Some(serde_json::Value::Object(obj));
                                }
                            }
                        }
                    }
                }
                let msg = PersonaRoomMessage {
                    id: new_id("pmsg"),
                    room_id: room_id.clone(),
                    sender: outcome.persona_id.clone(),
                    sender_kind: PersonaRoomSenderKind::Persona,
                    target_persona_id: None,
                    root_request_id: outcome.root_request_id,
                    content: outcome.summary,
                    task_id: Some(outcome.task_id),
                    run_id: Some(outcome.run_id),
                    metadata: final_meta,
                    created_at: now,
                };
                store
                    .personas()
                    .append_room_message(&msg)
                    .await
                    .map_err(|e| e.to_string())?;
                let room_sid = store
                    .personas()
                    .get_room_sync(&room_id)
                    .ok()
                    .flatten()
                    .and_then(|r| r.active_session_id);
                super::rooms::dual_write_room_turn(store, room_sid.as_deref(), &msg, "assistant");
                let _ = event_bus.send(DaemonBroadcastEvent::PersonaRoomMessageAdded {
                    room_id,
                    message_id: msg.id,
                    persona_id: outcome.persona_id,
                });
            }
        }

        Ok(item)
    }
}

fn extract_deliverable_from_tool_payload(payload: &serde_json::Value) -> Option<serde_json::Value> {
    let tool = payload
        .get("name")
        .or_else(|| payload.get("tool"))
        .and_then(|v| v.as_str())?;
    let out = payload
        .get("output")
        .or_else(|| payload.get("result"))
        .unwrap_or(&serde_json::Value::Null);
    let (workbench_id, route_tab, title_hint, resource_hint) = match tool {
        "run_backtest" => (
            "quant",
            "tearsheet",
            out.get("strategy_id")
                .and_then(|v| v.as_str())
                .map(|s| format!("Backtest · {s}"))
                .unwrap_or_else(|| "Quant Backtest".into()),
            out.get("strategy_id")
                .and_then(|v| v.as_str())
                .map(str::to_string),
        ),
        "quant_strategy_sweep" => (
            "quant",
            "studio",
            out.get("best_formula")
                .and_then(|v| v.as_str())
                .map(|f| format!("Sweep · {f}"))
                .unwrap_or_else(|| "Walk-Forward Sweep".into()),
            out.get("symbol")
                .and_then(|v| v.as_str())
                .map(str::to_string),
        ),
        "quant_factors_discover" | "quant_pbo_evaluate" | "quant_dsr_calculate" => (
            "quant",
            if tool == "quant_factors_discover" {
                "studio"
            } else {
                "risk_audit"
            },
            format!("Quant · {tool}"),
            out.get("symbol")
                .and_then(|v| v.as_str())
                .map(str::to_string),
        ),
        "quant_review_analyze" | "quant_order_propose" => (
            "quant",
            if tool == "quant_review_analyze" {
                "risk_audit"
            } else {
                "execution"
            },
            format!("Quant · {tool}"),
            out.get("strategy_id")
                .and_then(|v| v.as_str())
                .map(str::to_string),
        ),
        "research_propose_claim" | "research_verify_claim" => (
            "research",
            "findings",
            out.get("statement")
                .or_else(|| out.get("claim").and_then(|c| c.get("statement")))
                .and_then(|v| v.as_str())
                .map(|s| s.chars().take(48).collect())
                .unwrap_or_else(|| "Research Claim".into()),
            out.get("claim_id")
                .or_else(|| out.get("id"))
                .and_then(|v| v.as_str())
                .map(str::to_string),
        ),
        "research_save_source" => (
            "research",
            "literature",
            out.get("source")
                .and_then(|s| s.get("title"))
                .and_then(|v| v.as_str())
                .unwrap_or("Saved Source")
                .into(),
            out.get("source")
                .and_then(|s| s.get("id"))
                .and_then(|v| v.as_str())
                .map(str::to_string),
        ),
        "notebook_upsert_cell" => (
            "research",
            "notebook",
            "Notebook Cell Updated".into(),
            out.get("cell")
                .and_then(|c| c.get("id"))
                .and_then(|v| v.as_str())
                .map(str::to_string),
        ),
        "research_save_recipe" | "research_save_synthesis_proposal" => (
            "research",
            if tool == "research_save_recipe" {
                "methods"
            } else {
                "synthesis"
            },
            if tool == "research_save_recipe" {
                "Method Recipe"
            } else {
                "Synthesis Proposal"
            }
            .into(),
            out.get("id").and_then(|v| v.as_str()).map(str::to_string),
        ),
        "publish_artifact" => (
            out.get("workbench_id")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
                .unwrap_or("copilot"),
            "stage",
            out.get("title")
                .and_then(|v| v.as_str())
                .unwrap_or("Artifact")
                .into(),
            out.get("artifact_id")
                .and_then(|v| v.as_str())
                .map(str::to_string),
        ),
        "save_draft"
        | "queue_outbox"
        | "save_note"
        | "automation_schedule_job"
        | "schedule_task" => (
            "copilot",
            match tool {
                "save_draft" => "drafts",
                "queue_outbox" => "outbox",
                "save_note" => "notes",
                _ => "automations",
            },
            out.get("title")
                .and_then(|v| v.as_str())
                .unwrap_or(tool)
                .into(),
            out.get("draft_id")
                .or_else(|| out.get("id"))
                .and_then(|v| v.as_str())
                .map(str::to_string),
        ),
        "write_file" | "edit_file" | "patch_preview" => (
            "coding",
            if tool == "patch_preview" {
                "diff"
            } else {
                "workspace"
            },
            out.get("path")
                .and_then(|v| v.as_str())
                .unwrap_or("Code Edit")
                .into(),
            out.get("path").and_then(|v| v.as_str()).map(str::to_string),
        ),
        _ => return None,
    };

    Some(serde_json::json!({
        "workbench_id": workbench_id,
        "kind": tool,
        "title": title_hint,
        "route_tab": route_tab,
        "resource_id": resource_hint,
    }))
}

fn project_run_message_metadata(
    meta: &serde_json::Value,
    proof_receipts: &serde_json::Value,
) -> Option<serde_json::Value> {
    let activities = meta
        .get("activities")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    let ui_surfaces: Vec<serde_json::Value> = activities
        .iter()
        .filter(|a| a.get("kind").and_then(|k| k.as_str()) == Some("ui_surface"))
        .filter_map(|a| a.get("payload").cloned())
        .take(32)
        .collect();
    let delegations: Vec<serde_json::Value> = activities
        .iter()
        .filter(|a| a.get("kind").and_then(|k| k.as_str()) == Some("tool_output"))
        .filter_map(|a| a.get("payload"))
        .filter(|p| {
            p.get("name")
                .or_else(|| p.get("tool"))
                .and_then(|v| v.as_str())
                .is_some_and(|s| {
                    s.eq_ignore_ascii_case("delegate_to_bot")
                        || s.eq_ignore_ascii_case("spawn_worker")
                        || s.eq_ignore_ascii_case("spawn_candidate_race")
                        || s.eq_ignore_ascii_case("propose_specialist_bot")
                })
        })
        .take(16)
        .cloned()
        .collect();
    let has_ui_artifact = ui_surfaces.iter().any(|s| {
        s.get("payload")
            .and_then(|p| p.get("surface_type"))
            .and_then(|v| v.as_str())
            == Some("artifact")
    });
    let artifacts: Vec<serde_json::Value> = if has_ui_artifact {
        Vec::new()
    } else {
        activities
            .iter()
            .filter(|a| a.get("kind").and_then(|k| k.as_str()) == Some("tool_output"))
            .filter_map(|a| a.get("payload"))
            .filter(|p| {
                p.get("name")
                    .or_else(|| p.get("tool"))
                    .and_then(|v| v.as_str())
                    .is_some_and(|s| s.eq_ignore_ascii_case("publish_artifact"))
            })
            .filter_map(|p| p.get("output").or_else(|| p.get("result")).cloned())
            .take(16)
            .collect()
    };
    let has_proofs = proof_receipts
        .as_array()
        .map(|a| !a.is_empty())
        .unwrap_or(false);
    let deliverables: Vec<serde_json::Value> = activities
        .iter()
        .filter(|a| a.get("kind").and_then(|k| k.as_str()) == Some("tool_output"))
        .filter_map(|a| a.get("payload"))
        .filter_map(extract_deliverable_from_tool_payload)
        .take(16)
        .collect();
    let oi_explain = meta.get("oi_explain").cloned();
    let dual_ledger = meta.get("dual_ledger").cloned();
    if ui_surfaces.is_empty()
        && delegations.is_empty()
        && artifacts.is_empty()
        && deliverables.is_empty()
        && !has_proofs
        && oi_explain.is_none()
        && dual_ledger.is_none()
    {
        return None;
    }
    let mut obj = serde_json::Map::new();
    if !ui_surfaces.is_empty() {
        obj.insert("ui_surfaces".into(), serde_json::Value::Array(ui_surfaces));
    }
    if !delegations.is_empty() {
        obj.insert("delegations".into(), serde_json::Value::Array(delegations));
    }
    if !artifacts.is_empty() {
        obj.insert("artifacts".into(), serde_json::Value::Array(artifacts));
    }
    if !deliverables.is_empty() {
        obj.insert(
            "deliverables".into(),
            serde_json::Value::Array(deliverables),
        );
    }
    if has_proofs {
        obj.insert("proofs".into(), proof_receipts.clone());
    }
    if let Some(ex) = oi_explain {
        obj.insert("oi_explain".into(), ex);
    }
    if let Some(dl) = dual_ledger {
        obj.insert("dual_ledger".into(), dl);
    }
    Some(serde_json::Value::Object(obj))
}
