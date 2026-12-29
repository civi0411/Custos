//! sessions application use cases over the shared daemon context.

use super::*;
use custos_engine::bridge::{AttachMode, BridgePort};

impl LocalApiDispatcher {
    pub(crate) async fn handle_sessions(&self, req: ApiRequest) -> ApiResponse {
        match req.method.as_str() {
            "v1.sessions.create" => {
                let mode: SessionMode = match req.params.get("mode").and_then(|v| v.as_str()) {
                    Some("assisted") => SessionMode::Assisted,
                    _ => SessionMode::Bare,
                };

                let session = self.kernel.session_manager.create_session(mode).await;
                match serde_json::to_value(&session) {
                    Ok(val) => ApiResponse::success(req.id, val),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.sessions.get" => {
                let session_id = match req.params.get("session_id").and_then(|v| v.as_str()) {
                    Some(id) => SessionId(id.to_string()),
                    None => return ApiResponse::error(req.id, "Missing session_id param"),
                };

                match self.kernel.session_manager.get_session(&session_id).await {
                    Some(s) => match serde_json::to_value(&s) {
                        Ok(val) => ApiResponse::success(req.id, val),
                        Err(e) => ApiResponse::error(req.id, e.to_string()),
                    },
                    None => ApiResponse::error(req.id, format!("Session {session_id} not found")),
                }
            }
            METHOD_SESSIONS_DELETE => {
                let session_id = match req.params.get("session_id").and_then(|v| v.as_str()) {
                    Some(id) => SessionId(id.to_string()),
                    None => return ApiResponse::error(req.id, "Missing session_id param"),
                };

                match self
                    .kernel
                    .session_manager
                    .delete_session(&session_id)
                    .await
                {
                    Ok(deleted) => ApiResponse::success(
                        req.id,
                        serde_json::json!({
                            "deleted": deleted,
                            "session_id": session_id.0,
                        }),
                    ),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.sessions.update" | "v1.sessions.rename" => {
                let Some(id_str) = req
                    .params
                    .get("session_id")
                    .or_else(|| req.params.get("id"))
                    .and_then(|v| v.as_str())
                else {
                    return ApiResponse::error(req.id, "Missing session_id param");
                };
                let title = req
                    .params
                    .get("title")
                    .or_else(|| req.params.get("current_goal"))
                    .and_then(|v| v.as_str())
                    .map(str::to_string);
                let status = match req.params.get("status").and_then(|v| v.as_str()) {
                    Some("active") => Some(SessionStatus::Active),
                    Some("paused") => Some(SessionStatus::Paused),
                    Some("closed") | Some("archived") => Some(SessionStatus::Closed),
                    _ => None,
                };
                match self
                    .kernel
                    .session_manager
                    .update_session_metadata(&SessionId(id_str.to_string()), title, status)
                    .await
                {
                    Ok(s) => match serde_json::to_value(&s) {
                        Ok(val) => ApiResponse::success(req.id, val),
                        Err(e) => ApiResponse::error(req.id, e.to_string()),
                    },
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.sessions.promote" => {
                let session_id = match req.params.get("session_id").and_then(|v| v.as_str()) {
                    Some(id) => SessionId(id.to_string()),
                    None => return ApiResponse::error(req.id, "Missing session_id param"),
                };

                let contract: TaskContract = match req.params.get("contract") {
                    Some(c) => match serde_json::from_value(c.clone()) {
                        Ok(parsed) => parsed,
                        Err(e) => {
                            return ApiResponse::error(req.id, format!("Invalid contract: {e}"))
                        }
                    },
                    None => return ApiResponse::error(req.id, "Missing contract param"),
                };

                match self
                    .kernel
                    .bridge_service
                    .promote(session_id, contract)
                    .await
                {
                    Ok(task) => match serde_json::to_value(&task) {
                        Ok(val) => ApiResponse::success(req.id, val),
                        Err(e) => ApiResponse::error(req.id, e.to_string()),
                    },
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.bridge.steer" | "v1.sessions.steer" => {
                let session_id = match req.params.get("session_id").and_then(|v| v.as_str()) {
                    Some(id) => SessionId(id.to_string()),
                    None => return ApiResponse::error(req.id, "Missing session_id param"),
                };

                let task_id = match req.params.get("task_id").and_then(|v| v.as_str()) {
                    Some(id) => id.to_string(),
                    None => return ApiResponse::error(req.id, "Missing task_id param"),
                };

                let message = match req.params.get("message").and_then(|v| v.as_str()) {
                    Some(m) => m.to_string(),
                    None => return ApiResponse::error(req.id, "Missing message param"),
                };

                match self
                    .kernel
                    .bridge_service
                    .steer(task_id, session_id, message)
                    .await
                {
                    Ok(receipt) => match serde_json::to_value(&receipt) {
                        Ok(val) => ApiResponse::success(req.id, val),
                        Err(e) => ApiResponse::error(req.id, e.to_string()),
                    },
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.sessions.list" => match self.kernel.session_manager.list_sessions().await {
                Ok(sessions) => {
                    // Exclude internal persona room/thread SSE transport sessions from user session listings.
                    let internal_sids: std::collections::HashSet<String> =
                        if let Some(store) = self.kernel.sqlite_store.as_ref() {
                            store
                                .personas()
                                .list_rooms()
                                .await
                                .unwrap_or_default()
                                .into_iter()
                                .filter_map(|r| r.active_session_id)
                                .collect()
                        } else {
                            std::collections::HashSet::new()
                        };
                    let visible: Vec<_> = sessions
                        .into_iter()
                        .filter(|s| {
                            !internal_sids.contains(&s.id.0) && !s.id.0.starts_with("subthread:")
                        })
                        .collect();
                    match serde_json::to_value(&visible) {
                        Ok(val) => ApiResponse::success(req.id, val),
                        Err(e) => ApiResponse::error(req.id, e.to_string()),
                    }
                }
                Err(e) => ApiResponse::error(req.id, e.to_string()),
            },
            "v1.sessions.journal" => {
                let session_id = match req.params.get("session_id").and_then(|v| v.as_str()) {
                    Some(id) => SessionId(id.to_string()),
                    None => return ApiResponse::error(req.id, "Missing session_id param"),
                };

                match self.kernel.session_manager.get_journal(&session_id).await {
                    Some(journal) => match serde_json::to_value(&journal) {
                        Ok(val) => ApiResponse::success(req.id, val),
                        Err(e) => ApiResponse::error(req.id, e.to_string()),
                    },
                    None => ApiResponse::error(req.id, format!("Session {session_id} not found")),
                }
            }
            "v1.sessions.open_in_lens" => {
                let session_id = match req.params.get("session_id").and_then(|v| v.as_str()) {
                    Some(id) => SessionId(id.to_string()),
                    None => return ApiResponse::error(req.id, "Missing session_id param"),
                };
                let lens: custos_contracts::WorkbenchLens = match req.params.get("lens") {
                    Some(value) => match serde_json::from_value(value.clone()) {
                        Ok(lens) => lens,
                        Err(e) => return ApiResponse::error(req.id, format!("Invalid lens: {e}")),
                    },
                    None => return ApiResponse::error(req.id, "Missing lens param"),
                };
                match self
                    .kernel
                    .session_manager
                    .open_in_lens(&session_id, lens)
                    .await
                {
                    Ok(()) => {
                        ApiResponse::success(req.id, serde_json::json!({ "status": "opened" }))
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.sessions.message" => {
                let session_id = match req.params.get("session_id").and_then(|v| v.as_str()) {
                    Some(id) => SessionId(id.to_string()),
                    None => return ApiResponse::error(req.id, "Missing session_id param"),
                };
                let role = req
                    .params
                    .get("role")
                    .and_then(|v| v.as_str())
                    .unwrap_or("user");
                let content = match req.params.get("content").and_then(|v| v.as_str()) {
                    Some(c) => c,
                    None => return ApiResponse::error(req.id, "Missing content param"),
                };

                let res = if role == "assistant" {
                    self.kernel
                        .session_manager
                        .append_assistant_message(&session_id, content)
                        .await
                } else {
                    self.kernel
                        .session_manager
                        .append_user_message(&session_id, content)
                        .await
                };

                match res {
                    Ok(()) => {
                        ApiResponse::success(req.id, serde_json::json!({ "status": "appended" }))
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.bridge.attach" | "v1.sessions.attach" => {
                let session_id = match req.params.get("session_id").and_then(|v| v.as_str()) {
                    Some(id) => SessionId(id.to_string()),
                    None => return ApiResponse::error(req.id, "Missing session_id param"),
                };
                let task_id = match req.params.get("task_id").and_then(|v| v.as_str()) {
                    Some(id) => id.to_string(),
                    None => return ApiResponse::error(req.id, "Missing task_id param"),
                };

                match self.kernel.task_service.get_task(&task_id).await {
                    Ok(Some(_)) => {}
                    Ok(None) => {
                        return ApiResponse::error(req.id, format!("Task {task_id} not found"))
                    }
                    Err(error) => return ApiResponse::error(req.id, error.to_string()),
                }
                match self
                    .kernel
                    .bridge_service
                    .attach(session_id, task_id, AttachMode::Steer)
                    .await
                {
                    Ok(()) => {
                        ApiResponse::success(req.id, serde_json::json!({ "status": "attached" }))
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.sessions.metrics" | "v1.session.metrics" => {
                let session_opt = req.params.get("session_id").and_then(|v| v.as_str());
                let scoped = session_opt.is_some_and(|s| !s.is_empty());
                let run_rows: Vec<(String, String, serde_json::Value)> =
                    if let Some(sqlite) = self.kernel.sqlite_store.clone() {
                        let sid_owned = session_opt.filter(|s| !s.is_empty()).map(str::to_string);
                        match tokio::task::spawn_blocking(move || match sid_owned {
                            Some(sid) => sqlite.runs().list_runs_for_session(&sid).map(|runs| {
                                runs.into_iter()
                                    .map(|r| (r.task_id, r.status.to_string(), r.metadata))
                                    .collect::<Vec<_>>()
                            }),
                            // Unbounded global metrics scan so historical runs > 5,000 never skew active/token totals.
                            None => sqlite
                                .runs()
                                .list_all_run_status_and_metadata()
                                .map(|rows| {
                                    rows.into_iter()
                                        .map(|(status, meta_json)| {
                                            let meta = serde_json::from_str(&meta_json)
                                                .unwrap_or_else(|_| serde_json::json!({}));
                                            (String::new(), status, meta)
                                        })
                                        .collect::<Vec<_>>()
                                }),
                        })
                        .await
                        {
                            Ok(Ok(rows)) => rows,
                            Ok(Err(e)) => return ApiResponse::error(req.id, e.to_string()),
                            Err(e) => return ApiResponse::error(req.id, e.to_string()),
                        }
                    } else if let Some(store) = &self.kernel.usage_runs {
                        let tasks = match self.kernel.task_service.list_tasks().await {
                            Ok(tasks) => tasks,
                            Err(e) => return ApiResponse::error(req.id, e.to_string()),
                        };
                        let mut acc = Vec::new();
                        for task in tasks {
                            match store.list_runs_for_task(&task.id).await {
                                Ok(task_runs) => acc.extend(
                                    task_runs
                                        .into_iter()
                                        .map(|r| (r.task_id, r.status.to_string(), r.metadata)),
                                ),
                                Err(e) => return ApiResponse::error(req.id, e.to_string()),
                            }
                        }
                        acc
                    } else {
                        return ApiResponse::error(req.id, "Run store unavailable");
                    };
                let mut tokens_in: u64 = 0;
                let mut tokens_out: u64 = 0;
                let mut total_tokens: u64 = 0;
                let mut total_tokens_are_known = true;
                let mut estimated_cost_usd = 0.0;
                let mut cost_is_known = true;
                let mut active_runs: u64 = 0;
                let mut matching_task_ids: std::collections::HashSet<String> =
                    std::collections::HashSet::new();

                for (task_id, status_str, metadata) in run_rows {
                    let matches_session = match session_opt {
                        Some(s) if !s.is_empty() => {
                            metadata.get("session_id").and_then(|v| v.as_str()) == Some(s)
                        }
                        _ => true,
                    };
                    if !matches_session {
                        continue;
                    }
                    if scoped {
                        matching_task_ids.insert(task_id);
                    }

                    let is_terminal = matches!(
                        status_str.to_ascii_lowercase().as_str(),
                        "completed" | "succeeded" | "failed" | "cancelled"
                    );
                    if !is_terminal {
                        active_runs += 1;
                    }

                    if let Some(usage) = metadata.get("usage") {
                        let input_tokens = usage.get("input_tokens").and_then(|v| v.as_u64());
                        let output_tokens = usage.get("output_tokens").and_then(|v| v.as_u64());
                        let reported_total = usage.get("total_tokens").and_then(|v| v.as_u64());
                        tokens_in = tokens_in.saturating_add(input_tokens.unwrap_or(0));
                        tokens_out = tokens_out.saturating_add(output_tokens.unwrap_or(0));
                        let run_total = reported_total.or_else(|| {
                            input_tokens
                                .zip(output_tokens)
                                .map(|(input, output)| input.saturating_add(output))
                        });
                        if let Some(run_total) = run_total {
                            total_tokens = total_tokens.saturating_add(run_total);
                        } else {
                            total_tokens_are_known = false;
                        }

                        if let (Some(input), Some(output)) = (input_tokens, output_tokens) {
                            let model_id = metadata
                                .get("model_id")
                                .or_else(|| metadata.get("requested_model"))
                                .and_then(|value| value.as_str());
                            let price = model_id
                                .and_then(custos_integrations::catalog::lookup_model_pricing);
                            if let Some(price) = price {
                                estimated_cost_usd +=
                                    custos_integrations::catalog::calculate_token_cost(
                                        &price, input, output, None, None,
                                    );
                            } else {
                                cost_is_known = false;
                            }
                        } else {
                            cost_is_known = false;
                        }
                    } else if metadata.get("actual_mode").and_then(|value| value.as_str())
                        == Some("model")
                    {
                        total_tokens_are_known = false;
                        cost_is_known = false;
                    }
                }

                let hook_pending = self
                    .kernel
                    .hook_channel
                    .list_pending()
                    .into_iter()
                    .filter(|h| match session_opt {
                        Some(s) if !s.is_empty() => h.session_id.as_deref() == Some(s),
                        _ => true,
                    })
                    .count() as u64;
                let outbox_pending = match self.outbox_repo() {
                    Some(outbox) => outbox
                        .list_by_status(custos_contracts::OutboxStatus::Pending)
                        .await
                        .unwrap_or_default()
                        .into_iter()
                        .filter(|e| !scoped || matching_task_ids.contains(&e.task_id))
                        .count() as u64,
                    None => 0,
                };
                let pending_approvals: u64 = hook_pending.saturating_add(outbox_pending);

                let rounded_cost =
                    cost_is_known.then(|| (estimated_cost_usd * 10000.0).round() / 10000.0);

                ApiResponse::success(
                    req.id,
                    serde_json::json!({
                        "session_id": session_opt,
                        "tokens_in": tokens_in,
                        "tokens_out": tokens_out,
                        "total_tokens": total_tokens_are_known.then_some(total_tokens),
                        "estimated_cost_usd": rounded_cost,
                        "active_runs": active_runs,
                        "pending_approvals": pending_approvals
                    }),
                )
            }
            unknown => ApiResponse::error(req.id, format!("Unknown method: {unknown}")),
        }
    }
}
