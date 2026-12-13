//! Workflow execution application use cases over the shared daemon context.

use super::*;

mod telemetry;

impl LocalApiDispatcher {
    pub(crate) async fn handle_workflow(&self, req: ApiRequest) -> ApiResponse {
        let submethod = req
            .method
            .strip_prefix("v1.workflow.")
            .or_else(|| req.method.strip_prefix("custos.workflow."))
            .or_else(|| req.method.strip_prefix("workflow."))
            .or_else(|| req.method.strip_prefix("v1.supervision."))
            .or_else(|| req.method.strip_prefix("custos.supervision."))
            .or_else(|| req.method.strip_prefix("supervision."))
            .unwrap_or(req.method.as_str())
            .to_string();

        match submethod.as_str() {
            "session_runs" => {
                let Some(session) = req.params.get("session_id").and_then(|v| v.as_str()) else {
                    return ApiResponse::error(req.id, "Missing session_id");
                };
                if self
                    .kernel
                    .session_manager
                    .get_session(&SessionId(session.to_string()))
                    .await
                    .is_none()
                {
                    return ApiResponse::error(req.id, "Unknown session");
                }
                let all_runs = if let Some(sqlite) = self.kernel.sqlite_store.clone() {
                    let sid_owned = session.to_string();
                    match tokio::task::spawn_blocking(move || {
                        sqlite.runs().list_runs_for_session(&sid_owned)
                    })
                    .await
                    {
                        Ok(Ok(runs)) => runs,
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
                            Ok(task_runs) => acc.extend(task_runs),
                            Err(e) => return ApiResponse::error(req.id, e.to_string()),
                        }
                    }
                    acc
                } else {
                    return ApiResponse::error(req.id, "Run store unavailable");
                };
                let mut task_titles: std::collections::HashMap<String, String> =
                    std::collections::HashMap::new();
                let mut runs = Vec::new();
                for run in all_runs {
                    if run.metadata.get("session_id").and_then(|v| v.as_str()) == Some(session)
                        && (run.metadata.get("background").and_then(|v| v.as_bool()) == Some(true)
                            || run.metadata.get("journal_occurred_at").is_some()
                            || !run.status.is_terminal())
                    {
                        let task_title = if let Some(t) = task_titles.get(&run.task_id) {
                            t.clone()
                        } else {
                            let title = match self.kernel.task_service.get_task(&run.task_id).await
                            {
                                Ok(Some(task)) => task.title,
                                Ok(None) => String::new(),
                                Err(e) => return ApiResponse::error(req.id, e.to_string()),
                            };
                            task_titles.insert(run.task_id.clone(), title.clone());
                            title
                        };
                        runs.push(serde_json::json!({
                            "run_id": run.id,
                            "task_id": run.task_id,
                            "task_title": task_title,
                            "model": run.metadata.get("requested_model").filter(|value| !value.is_null()).or_else(|| run.metadata.get("harness_id")),
                            "status": run.status.to_string(),
                            "journal_occurred_at": run.metadata.get("journal_occurred_at")
                        }));
                    }
                }
                ApiResponse::success(req.id, serde_json::json!(runs))
            }
            "live_run" => {
                let session = req
                    .params
                    .get("session_id")
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let run = req
                    .params
                    .get("run_id")
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let cursor = req
                    .params
                    .get("cursor")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(0);
                match self.live_run(session, run, cursor).await {
                    Ok(replay) => match serde_json::to_value(replay) {
                        Ok(value) => ApiResponse::success(req.id, value),
                        Err(error) => ApiResponse::error(req.id, error.to_string()),
                    },
                    Err(error) => ApiResponse::error(req.id, error.to_string()),
                }
            }
            "start_run" => {
                let workflow = match self.kernel.workflow.as_ref() {
                    Some(w) => w,
                    None => {
                        return ApiResponse::error(req.id, "WorkflowPort not configured on daemon")
                    }
                };
                let explicit_external_session_id = req
                    .params
                    .get("external_session_id")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(String::from);
                let explicit_workbench_id = req
                    .params
                    .get("workbench_id")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(String::from);
                let params: StartRunRequest = match serde_json::from_value(req.params) {
                    Ok(p) => p,
                    Err(e) => return ApiResponse::error(req.id, format!("Invalid params: {e}")),
                };

                if let Some(ref sid) = params.session_id {
                    let sess_opt = self
                        .kernel
                        .session_manager
                        .get_session(&SessionId(sid.to_string()))
                        .await;
                    if sess_opt.is_none() {
                        return ApiResponse::error(
                            req.id,
                            format!("Admission gate refused unverified session_id '{sid}': session does not exist"),
                        );
                    }
                }

                let actor = match params.actor {
                    Some(ref a) => {
                        let trimmed = a.trim();
                        if trimmed.is_empty() {
                            "daemon_user".to_string()
                        } else if trimmed.eq_ignore_ascii_case("system")
                            || trimmed.eq_ignore_ascii_case("kernel")
                            || trimmed.eq_ignore_ascii_case("root")
                        {
                            return ApiResponse::error(
                                req.id,
                                format!("Admission gate refused privileged actor override '{trimmed}': caller cannot claim system/kernel authority over Local API transport"),
                            );
                        } else if trimmed.len() > 128
                            || !trimmed.chars().all(|c| {
                                c.is_alphanumeric() || c == '_' || c == '-' || c == '@' || c == '.'
                            })
                        {
                            return ApiResponse::error(
                                req.id,
                                format!("Admission gate refused invalid actor identifier '{trimmed}': must be valid alphanumeric identifier up to 128 chars"),
                            );
                        } else {
                            trimmed.to_string()
                        }
                    }
                    None => "daemon_user".into(),
                };

                let mut resolved_workspace_id = params
                    .workspace_id
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_string);

                let resolved_workspace_root = if let Some(ref workspace_id) = resolved_workspace_id
                {
                    let workspace = match self
                        .resolve_workspace_for_dispatch(&req.id, workspace_id)
                        .await
                    {
                        Ok(workspace) => workspace,
                        Err(response) => return response,
                    };
                    if !workspace.is_ready() {
                        return ApiResponse::error(
                            req.id,
                            format!("Workspace '{workspace_id}' is not ready for execution"),
                        );
                    }
                    Some(workspace.path)
                } else if let Some(raw_root) = params
                    .workspace_root
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                {
                    let matched_ws = if let Some(coordinator) = self.env.workspace.as_ref() {
                        let req_canon = tokio::fs::canonicalize(raw_root).await.ok();
                        let list = coordinator.list_workspaces().await.unwrap_or_default();
                        let mut found = None;
                        for ws in list {
                            if !ws.is_ready() {
                                continue;
                            }
                            let ws_canon = tokio::fs::canonicalize(&ws.path).await.ok();
                            let matches_path = match (&req_canon, &ws_canon) {
                                (Some(a), Some(b)) => a == b,
                                _ => ws.path == raw_root,
                            };
                            if matches_path {
                                found = Some(ws);
                                break;
                            }
                        }
                        found
                    } else {
                        None
                    };
                    match matched_ws {
                        Some(ws) => {
                            resolved_workspace_id = Some(ws.id.to_string());
                            Some(ws.path)
                        }
                        None => {
                            return ApiResponse::error(
                                req.id,
                                "Runs require a registered workspace_id; unregistered workspace_root paths are not accepted",
                            );
                        }
                    }
                } else if params.preferred_mode.as_deref() == Some("native") {
                    return ApiResponse::error(
                        req.id,
                        "Native Task runs require workspace_id; raw workspace paths are not accepted",
                    );
                } else {
                    None
                };

                let mut cmd = custos_contracts::StartRunCommand::new(params.task_id, actor);
                if let Some(rev) = params.workflow_revision {
                    cmd = cmd.with_workflow_revision(rev);
                }
                if let Some(mode) = params.preferred_mode {
                    cmd = cmd.with_preferred_mode(mode);
                }
                if let Some(harness) = params.harness_id {
                    cmd = cmd.with_harness_id(harness);
                }
                if let Some(root) = resolved_workspace_root {
                    cmd = cmd.with_workspace_root(root);
                }
                if let Some(ws_id) = resolved_workspace_id {
                    cmd = cmd.with_workspace_id(ws_id);
                }
                if let Some(ref session_id) = params.session_id {
                    cmd = cmd.with_session_id(session_id.clone());
                }
                if let Some(ref turn_id) = params.turn_id {
                    cmd = cmd.with_turn_id(turn_id.clone());
                }
                if let Some(ref m) = params.model {
                    cmd = cmd.with_model(m.clone());
                }

                cmd.reasoning_effort = params.reasoning_effort;
                cmd.provider_account_id = params.provider_account_id;
                cmd.external_session_id = explicit_external_session_id;

                if cmd.external_session_id.is_none() {
                    let is_native =
                        cmd.preferred_mode.as_deref() == Some("native") || cmd.harness_id.is_some();
                    let target_harness = cmd
                        .harness_id
                        .clone()
                        .or_else(|| self.env.harnesses.default_harness_id().map(str::to_string));
                    if let (true, Some(ref sid), Some(ref hid)) =
                        (is_native, &cmd.session_id, &target_harness)
                    {
                        cmd.external_session_id =
                            self.lookup_warm_external_session_id(sid, hid).await;
                    }
                }

                let prompt = if let Some(p) = params.prompt {
                    Some(p)
                } else if let Some(ref sid) = params.session_id {
                    self.kernel
                        .session_manager
                        .latest_user_message(&SessionId(sid.to_string()))
                        .await
                } else {
                    None
                };

                if let Some(p) = prompt {
                    cmd = cmd.with_prompt(p);
                }

                // Resolve workbench_id from request or task metadata and compile bounded domain context.
                let mut wb_id = explicit_workbench_id;
                if wb_id.is_none() {
                    if let Ok(Some(task)) = self.kernel.task_service.get_task(&cmd.task_id).await {
                        wb_id = task
                            .metadata
                            .get("workbench_id")
                            .or_else(|| task.metadata.get("pack_id"))
                            .or_else(|| task.metadata.get("lens"))
                            .and_then(|v| v.as_str())
                            .map(str::to_string);
                    }
                }
                if let Some(wb) = wb_id {
                    let canonical = match wb.as_str() {
                        "coding" | "code" => "engineering",
                        "copilot" | "chat" => "assistant",
                        other => other,
                    };
                    cmd.workbench_id = Some(match wb.as_str() {
                        "engineering" | "code" => "coding".to_string(),
                        "copilot" | "chat" => "assistant".to_string(),
                        other => other.to_string(),
                    });
                    if let Some(pack) = self.workbenches.pack_registry.get_pack(canonical) {
                        cmd.domain_context_overlay = pack
                            .compile_domain_context(cmd.workspace_id.as_deref(), &cmd.task_id)
                            .await;
                    }
                    if let Some(stage_guidance) = custos_engine::ModuleRegistry::global()
                        .get(canonical)
                        .and_then(|m| m.artifact_author_guidance())
                    {
                        let line = format!("[Sovereign Stage Authoring] {stage_guidance}");
                        cmd.domain_context_overlay =
                            Some(match cmd.domain_context_overlay.take() {
                                Some(existing) if !existing.trim().is_empty() => {
                                    format!("{existing}\n\n{line}")
                                }
                                _ => line,
                            });
                    }
                }
                if let Some(skill_overlay) =
                    crate::application::skills::resolve_skill_and_agents_overlay(
                        self.kernel.sqlite_store.as_deref(),
                        cmd.prompt.as_deref(),
                        cmd.workspace_root.as_deref(),
                    )
                {
                    cmd.domain_context_overlay = Some(match cmd.domain_context_overlay.take() {
                        Some(existing) if !existing.is_empty() => {
                            format!("{skill_overlay}\n\n{existing}")
                        }
                        _ => skill_overlay,
                    });
                }

                let background = params.background;
                let result = if background {
                    workflow.start_run_background(cmd).await
                } else {
                    workflow.start_run(cmd).await
                };
                match result {
                    Ok(handle) => {
                        if let (Some(ref sid), Some(out)) = (
                            params.session_id.as_ref().filter(|_| !background),
                            handle.output.as_ref(),
                        ) {
                            let _ = self
                                .kernel
                                .session_manager
                                .append_assistant_message(&SessionId(sid.to_string()), out)
                                .await;
                        }
                        match serde_json::to_value(&handle) {
                            Ok(val) => ApiResponse::success(req.id, val),
                            Err(e) => ApiResponse::error(req.id, e.to_string()),
                        }
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "cancel_run" => {
                let workflow = match self.kernel.workflow.as_ref() {
                    Some(w) => w,
                    None => {
                        return ApiResponse::error(req.id, "WorkflowPort not configured on daemon")
                    }
                };
                let params: CancelRunRequest = match serde_json::from_value(req.params) {
                    Ok(p) => p,
                    Err(e) => return ApiResponse::error(req.id, format!("Invalid params: {e}")),
                };
                let reason = params
                    .reason
                    .unwrap_or_else(|| "User requested cancellation".into());

                match workflow.request_cancel(&params.run_id, &reason).await {
                    Ok(receipt) => match serde_json::to_value(&receipt) {
                        Ok(val) => ApiResponse::success(req.id, val),
                        Err(e) => ApiResponse::error(req.id, e.to_string()),
                    },
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "resume_run" => {
                let workflow = match self.kernel.workflow.as_ref() {
                    Some(w) => w,
                    None => {
                        return ApiResponse::error(req.id, "WorkflowPort not configured on daemon")
                    }
                };
                let run_id = match req.params.get("run_id").and_then(|v| v.as_str()) {
                    Some(id) if !id.trim().is_empty() => id.to_string(),
                    _ => return ApiResponse::error(req.id, "Missing run_id"),
                };
                let _checkpoint_id = req
                    .params
                    .get("checkpoint_id")
                    .and_then(|v| v.as_str())
                    .map(ToString::to_string);
                match workflow.resume(&run_id).await {
                    Ok(handle) => match serde_json::to_value(&handle) {
                        Ok(val) => ApiResponse::success(req.id, val),
                        Err(e) => ApiResponse::error(req.id, e.to_string()),
                    },
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            // All telemetry and watchdog submethods routed cleanly:
            telemetry_submethod => {
                let sub_str = telemetry_submethod.to_string();
                self.handle_workflow_telemetry(req, &sub_str).await
            }
        }
    }

    async fn lookup_warm_external_session_id(
        &self,
        session_id: &str,
        harness_id: &str,
    ) -> Option<String> {
        let runs = if let Some(sqlite) = self.kernel.sqlite_store.clone() {
            let sid_owned = session_id.to_string();
            tokio::task::spawn_blocking(move || {
                sqlite
                    .runs()
                    .list_runs_for_session(&sid_owned)
                    .unwrap_or_default()
            })
            .await
            .unwrap_or_default()
        } else {
            let store = self.kernel.usage_runs.as_ref()?;
            let tasks = self.kernel.task_service.list_tasks().await.ok()?;
            let mut acc = Vec::new();
            for task in tasks {
                if let Ok(t_runs) = store.list_runs_for_task(&task.id).await {
                    acc.extend(t_runs);
                }
            }
            acc
        };
        runs.into_iter()
            .filter(|r| {
                r.metadata.get("session_id").and_then(|v| v.as_str()) == Some(session_id)
                    && r.metadata.get("harness_id").and_then(|v| v.as_str()) == Some(harness_id)
            })
            .max_by_key(|r| r.started_at)
            .and_then(|r| {
                r.metadata
                    .get("external_session_id")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(String::from)
            })
    }

    pub(crate) async fn resolve_hook_or_protocol_permission(
        &self,
        request_id: &str,
        allow: bool,
        reason: Option<String>,
    ) -> Result<(), String> {
        let hook_res = self.kernel.hook_channel.resolve(request_id, allow, reason);
        let proto_res = if let Some(ref wf) = self.kernel.workflow {
            wf.resolve_protocol_approval(request_id, allow)
                .await
                .unwrap_or(false)
        } else {
            false
        };
        if hook_res.is_err() && !proto_res {
            return hook_res.map_err(|e| e.to_string());
        }
        if let Some(ref store) = self.kernel.sqlite_store {
            let now = chrono::Utc::now().to_rfc3339();
            if let Ok(resolved_ids) = store.personas().resolve_linked_items_by_source_sync(
                "hook_permission",
                request_id,
                &now,
            ) {
                for (persona_id, item_id) in resolved_ids {
                    let _ = self.kernel.event_bus.send(
                        crate::api::contexts::DaemonBroadcastEvent::PersonaItemUpdated {
                            persona_id,
                            item_id,
                            bucket: "handled".into(),
                        },
                    );
                }
            }
        }
        let _ = self.kernel.event_bus.send(
            crate::api::contexts::DaemonBroadcastEvent::HookPermissionResolved {
                request_id: request_id.to_string(),
                allow,
            },
        );
        Ok(())
    }

    pub(crate) async fn handle_hooks(&self, req: ApiRequest) -> ApiResponse {
        let submethod = req
            .method
            .strip_prefix("v1.hooks.")
            .or_else(|| req.method.strip_prefix("custos.hooks."))
            .unwrap_or(req.method.as_str());
        match submethod {
            "permission.pending" => {
                let pending = self.kernel.hook_channel.list_pending();
                ApiResponse::success(req.id, serde_json::json!(pending))
            }
            "permission.resolve" => {
                let request_id = match req.params.get("request_id").and_then(|v| v.as_str()) {
                    Some(id) if !id.trim().is_empty() => id.to_string(),
                    _ => return ApiResponse::error(req.id, "Missing request_id"),
                };
                let allow = req
                    .params
                    .get("allow")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                let reason = req
                    .params
                    .get("reason")
                    .and_then(|v| v.as_str())
                    .map(ToString::to_string);
                match self
                    .resolve_hook_or_protocol_permission(&request_id, allow, reason)
                    .await
                {
                    Ok(()) => ApiResponse::success(req.id, serde_json::json!({ "ok": true })),
                    Err(err) => ApiResponse::error(req.id, err),
                }
            }
            _ => ApiResponse::error(req.id, format!("Unknown hooks method: {}", req.method)),
        }
    }
}
