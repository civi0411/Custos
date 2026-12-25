use super::super::*;
use super::model_context_window::resolve_effective_context_window;
use super::model_helpers::{
    apply_block_observation_masking, build_assistant_tool_turn, execute_tool_call_batches,
    process_executed_tool_batches, reassemble_tool_calls, resolve_or_compile_repo_map,
    resolve_prompt_cache_key, resolve_system_prompt, seed_turn_messages, try_fast_path_turn,
    TrackedToolObservation,
};
use custos_contracts::contracts::harness::RunObserver;
use custos_contracts::inference::{ModelResponse, ProviderEventType, ProviderRequest, TokenUsage};
use custos_contracts::{new_id, SessionId, StartRunCommand, WorkspaceKind};

impl TaskRuntime {
    pub(super) async fn execute_model_turn(
        &self,
        cmd: &StartRunCommand,
        run: &mut Run,
        wrun: &mut WorkerRun,
        requested_mode: &str,
        observer: &Arc<dyn RunObserver>,
    ) -> Result<Option<String>, DomainError> {
        if let Some(raw_prompt) = cmd.prompt.as_deref() {
            if let Some(response) = try_fast_path_turn(cmd, raw_prompt, run, observer) {
                if let Some(ref store) = self.run_store {
                    store.save_run(run).await?;
                    store.save_worker_run(wrun).await?;
                }
                return Ok(Some(response));
            }
        }
        let mut turn_output: Option<String> = None;
        if let Some(ref model) = self.model {
            let mut launch = custos_contracts::LaunchAttempt::new(&wrun.id, requested_mode)?;
            let mut prompt_text = cmd
                .prompt
                .clone()
                .unwrap_or_else(|| format!("Initial run turn for task {}", cmd.task_id));
            let target_model = cmd
                .model
                .as_deref()
                .filter(|m| !m.trim().is_empty())
                .unwrap_or_else(|| model.provider_id());
            let effective_ctx_window = resolve_effective_context_window(target_model, run);

            if let Some(ref store) = self.run_store {
                store.save_launch_attempt(&launch).await?;
            }
            run.metadata["launch_attempt_id"] = serde_json::json!(launch.id);
            wrun.continuation_packet_ref = Some(format!("launch:{}", launch.id));

            let raw_user_prompt = prompt_text.clone();
            if let (Some(session_id), Some(session_store)) =
                (cmd.session_id.as_ref(), self.session_store.as_ref())
            {
                let session_id = SessionId::new(session_id.clone());
                if session_store.get_session(&session_id).await?.is_none() {
                    return Err(DomainError::Validation(format!(
                        "Unknown session '{}' for model run",
                        session_id
                    )));
                }
                // Persona runs already assemble scoped room/DM history after [SOVEREIGN_INSTRUCTIONS];
                // skipping journal prepending avoids duplicate history and preserves Block 1 prefix cache.
                if cmd.persona_id.is_none() {
                    let journal = session_store.get_journal(&session_id).await?;
                    let history_budget = (effective_ctx_window * 3) / 8;
                    let compiled = crate::context::compile_session_history(
                        &journal,
                        &prompt_text,
                        history_budget,
                    );
                    run.metadata["session_context"] = serde_json::json!({
                        "compiler_version": "journal-recent-v2",
                        "session_id": session_id.0,
                        "included_entry_ids": compiled.included_entry_ids,
                        "omitted_entry_ids": compiled.omitted_entry_ids,
                        "estimated_tokens": compiled.estimated_tokens,
                        "context_window_tokens": effective_ctx_window,
                        "destination_model": target_model,
                    });
                    prompt_text = compiled.prompt;
                }
            }

            // Inject recalled personal vault memory AFTER stable session history so prefix KV caches stay warm.
            if cmd.persona_id.is_none() {
                if let Some(ref memory) = self.memory {
                    let query = custos_contracts::context::memory::RecallQuery {
                        text: raw_user_prompt.clone(),
                        limit: 5,
                        token_budget: Some(1024),
                    };
                    let scope = custos_contracts::context::memory::MemoryScope {
                        include_personal: true,
                        persona_scope: None,
                        ..Default::default()
                    };
                    if let Ok(recalled) = memory.recall_context(&query, &scope).await {
                        if !recalled.is_empty() {
                            let mem_lines: Vec<String> = recalled
                                .iter()
                                .map(|f| format!("- {}", f.content))
                                .collect();
                            prompt_text = format!(
                                "{prompt_text}\n\n[Personal Memory Context]\n{}",
                                mem_lines.join("\n")
                            );
                        }
                    }
                }
            }

            let available_tools = match &self.tool_executor {
                Some(exec) => {
                    exec.dynamic_tools_for_actor_with_context(
                        &cmd.actor,
                        Some(effective_ctx_window),
                    )
                    .await
                }
                None => Vec::new(),
            };

            // Resolve active workspace path & git branch for cache-friendly system instructions.
            let mut resolved_ws_path = cmd.workspace_root.clone();
            let mut resolved_branch: Option<String> = None;
            let mut resolved_ws: Option<custos_contracts::ExecutionWorkspace> = None;
            if let (Some(ws_id_str), Some(ref ws_coord)) =
                (cmd.workspace_id.as_deref(), &self.workspace_coordinator)
            {
                if let Ok(Some(ws)) = ws_coord
                    .get_workspace(&custos_contracts::WorkspaceId::new(ws_id_str))
                    .await
                {
                    resolved_ws_path = Some(ws.path.clone());
                    resolved_branch = match &ws.kind {
                        WorkspaceKind::Git { branch, .. } => Some(branch.clone()),
                        _ => ws.lineage.target_branch.clone(),
                    };
                    if !ws.is_archived() {
                        resolved_ws = Some(ws);
                    }
                }
            }
            let mut system_prompt = resolve_system_prompt(
                cmd,
                resolved_ws_path.as_deref(),
                resolved_branch.as_deref(),
                !available_tools.is_empty(),
            );
            let needs_repo_map = available_tools.is_empty()
                || available_tools.iter().any(|t| {
                    matches!(
                        t.get("function")
                            .and_then(|f| f.get("name"))
                            .and_then(|n| n.as_str()),
                        Some("edit_file" | "read_file" | "write_file" | "grep_search")
                    )
                });
            if needs_repo_map {
                if let (Some(ref files_port), Some(ref ws)) = (&self.files_port, &resolved_ws) {
                    if let Some(repo_map) = resolve_or_compile_repo_map(
                        files_port.as_ref(),
                        &self.repo_map_cache,
                        ws,
                        resolved_branch.as_deref(),
                        &raw_user_prompt,
                    )
                    .await
                    {
                        system_prompt = Some(match system_prompt {
                            Some(mut base) => {
                                base.push_str("\n\n");
                                base.push_str(&repo_map);
                                base
                            }
                            None => repo_map,
                        });
                    }
                }
            }
            if let Some(overlay) = cmd
                .domain_context_overlay
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                let bounded = super::bound_domain_context_overlay(overlay, 8_192);
                system_prompt = Some(match system_prompt {
                    Some(mut base) => {
                        base.push_str("\n\n");
                        base.push_str(&bounded);
                        base
                    }
                    None => bounded,
                });
            }
            let prompt_cache_key = resolve_prompt_cache_key(cmd);
            let mut turn_messages =
                seed_turn_messages(cmd.checkpoint_messages.as_ref(), &prompt_text);
            let mut tracked_observations: Vec<TrackedToolObservation> = Vec::new();
            let allocated_budget = cmd.allocated_budget_tokens.filter(|b| *b > 0);
            let mut budget_exhausted = false;

            let mut content = String::new();
            let mut usage = TokenUsage::default();
            let mut actual_model = target_model.to_string();
            let mut tokens_used = None;
            let mut recorded_activities: Vec<serde_json::Value> = Vec::new();
            let mut launched_once = false;

            const MAX_TOOL_ROUNDS: u32 = 8;
            for round in 1..=MAX_TOOL_ROUNDS {
                if observer.is_cancelled() {
                    return Err(DomainError::Validation("Run cancelled".into()));
                }
                apply_block_observation_masking(
                    round,
                    &mut tracked_observations,
                    &mut turn_messages,
                    &mut prompt_text,
                    self.cas.as_ref(),
                )
                .await;

                let mut req = ProviderRequest::new(
                    new_id("req"),
                    &cmd.task_id,
                    round,
                    prompt_text.clone(),
                    target_model,
                );
                req.system = system_prompt.clone();
                req.prompt_cache_key = prompt_cache_key.clone();
                req.messages = Some(turn_messages.clone());
                req.reasoning_effort = run
                    .metadata
                    .get("reasoning_effort")
                    .and_then(|v| v.as_str())
                    .map(str::to_string);
                req.provider_account_id = run
                    .metadata
                    .get("provider_account_id")
                    .and_then(|v| v.as_str())
                    .map(str::to_string);
                if !available_tools.is_empty() && !budget_exhausted {
                    req.tools = Some(available_tools.clone());
                }

                let mut dispatch = super::context_dispatch_record(
                    target_model,
                    &req.request_id,
                    &serde_json::json!({
                        "prompt": req.prompt,
                        "messages": req.messages,
                        "system": req.system,
                        "tools": req.tools,
                    }),
                );
                let result = model.stream(&req).await;
                dispatch["state"] = serde_json::json!(if result.is_ok() {
                    "adapter_accepted"
                } else {
                    "unknown"
                });
                let records = run.metadata.as_object_mut().and_then(|metadata| {
                    metadata
                        .entry("context_dispatches")
                        .or_insert_with(|| serde_json::json!([]))
                        .as_array_mut()
                });
                if let Some(records) = records {
                    records.push(dispatch);
                }
                let mut receiver = match result {
                    Ok(rx) => {
                        if !launched_once {
                            launch.mark_launched("model", Some(target_model.to_string()))?;
                            if let Some(ref store) = self.run_store {
                                store.save_launch_attempt(&launch).await?;
                            }
                            launched_once = true;
                        }
                        rx
                    }
                    Err(err) => {
                        if !launched_once {
                            launch.mark_failed(err.to_string())?;
                            if let Some(ref store) = self.run_store {
                                let _ = store.save_launch_attempt(&launch).await;
                            }
                        }
                        return Err(err);
                    }
                };

                let mut round_content = String::new();
                let mut round_tool_calls: Vec<custos_contracts::inference::ToolCall> = Vec::new();
                let mut completed = false;

                while let Some(event) = receiver.recv().await {
                    match event.event_type {
                        ProviderEventType::Chunk => {
                            if let Some(text) = event.text {
                                if content.len().saturating_add(text.len()) > 2 * 1024 * 1024 {
                                    return Err(DomainError::Validation(
                                        "Model output exceeded live limit".into(),
                                    ));
                                }
                                observer.emit("status", serde_json::json!({"status":"running"}));
                                round_content.push_str(&text);
                                content.push_str(&text);
                                observer.emit("text_delta", serde_json::json!({"text":text}));
                            }
                        }
                        ProviderEventType::Thinking => {
                            observer.emit("status", serde_json::json!({"status":"thinking"}));
                        }
                        ProviderEventType::ReasoningSummary => {
                            observer.emit("status", serde_json::json!({"status":"thinking"}));
                            observer
                                .emit("reasoning_summary", serde_json::json!({"text":event.text}));
                        }
                        ProviderEventType::ToolCall => {
                            observer.emit("status", serde_json::json!({"status":"tool-running"}));
                            if let Some(ref calls) = event.tool_calls {
                                round_tool_calls.extend(calls.clone());
                            }
                        }
                        ProviderEventType::ToolOutput => {
                            observer.emit("tool_output", serde_json::json!({"text":event.text}));
                        }
                        ProviderEventType::Usage => {}
                        ProviderEventType::Completed => {
                            if let Some(text) = event.text {
                                if round_content.is_empty() && !text.is_empty() {
                                    round_content = text.clone();
                                    content.push_str(&text);
                                }
                            }
                            if let Some(model_name) = event.model_id {
                                actual_model = model_name;
                            }
                            if let Some(t) = event.tokens_used {
                                tokens_used = Some(tokens_used.unwrap_or(0usize).saturating_add(t));
                            }
                            completed = true;
                        }
                        ProviderEventType::Failed => {
                            let msg = event
                                .error
                                .unwrap_or_else(|| "Provider stream failed".into());
                            let now_ms = chrono::Utc::now().timestamp_millis();
                            let (_, sig) = custos_contracts::supervision::compute_error_signature(
                                "ProviderStreamError",
                                &msg,
                            );
                            self.supervision.record_error(
                                custos_contracts::supervision::StepError {
                                    id: new_id("serr"),
                                    run_id: run.id.clone(),
                                    worker_run_id: Some(wrun.id.clone()),
                                    span_id: None,
                                    error_type: "ProviderStreamError".into(),
                                    message: msg.clone(),
                                    stack: None,
                                    agent: target_model.to_string(),
                                    signature_hash: sig,
                                    timestamp_ms: now_ms,
                                },
                            );
                            return Err(DomainError::Validation(msg));
                        }
                    }
                    if let Some(measured) = event.usage {
                        if let Some(inp) = measured.input_tokens {
                            usage.input_tokens =
                                Some(usage.input_tokens.unwrap_or(0).saturating_add(inp));
                        }
                        if let Some(outp) = measured.output_tokens {
                            usage.output_tokens =
                                Some(usage.output_tokens.unwrap_or(0).saturating_add(outp));
                        }
                        if let Some(cr) = measured.cached_read_tokens {
                            usage.cached_read_tokens =
                                Some(usage.cached_read_tokens.unwrap_or(0).saturating_add(cr));
                        }
                        if let Some(cw) = measured.cache_write_tokens {
                            usage.cache_write_tokens =
                                Some(usage.cache_write_tokens.unwrap_or(0).saturating_add(cw));
                        }
                        observer.emit(
                            "usage",
                            serde_json::json!({
                                "input_tokens": usage.input_tokens,
                                "output_tokens": usage.output_tokens,
                                "cached_read_tokens": usage.cached_read_tokens,
                                "cache_write_tokens": usage.cache_write_tokens,
                                "total_tokens": usage.input_tokens.zip(usage.output_tokens).map(|(a, b)| a.saturating_add(b)),
                            }),
                        );
                    }
                    if completed {
                        break;
                    }
                }
                if !completed {
                    return Err(DomainError::Validation(
                        "Provider stream ended without completion".into(),
                    ));
                }

                let cumulative_tokens = usage
                    .input_tokens
                    .unwrap_or(0)
                    .saturating_add(usage.output_tokens.unwrap_or(0))
                    .max(tokens_used.unwrap_or(0)) as u64;
                if budget_exhausted {
                    break;
                }
                if let Some(budget) = allocated_budget {
                    if cumulative_tokens > budget {
                        budget_exhausted = true;
                        run.metadata["budget_exhausted"] = serde_json::json!(true);
                    }
                }

                // Execute returned tool calls through GovernedToolExecutor and feed results back to model.
                let Some(ref executor) = self.tool_executor else {
                    break;
                };
                if round_tool_calls.is_empty() || round == MAX_TOOL_ROUNDS {
                    if !round_tool_calls.is_empty() {
                        run.metadata["round_limit_reached"] = serde_json::json!(true);
                        run.metadata["status"] = serde_json::json!("round_limit_reached");
                    }
                    break;
                }

                let inv_ctx = crate::execution::runtime_port::InvocationContext {
                    task_id: cmd.task_id.clone(),
                    run_id: run.id.clone(),
                    actor: cmd.actor.clone(),
                    scope: cmd.session_id.clone(),
                };
                let assembled_calls = reassemble_tool_calls(round_tool_calls);
                if !assembled_calls.is_empty() {
                    let call_payload = serde_json::json!({ "calls": &assembled_calls });
                    observer.emit("tool_input", call_payload.clone());
                    recorded_activities.push(serde_json::json!({
                        "kind": "tool_input",
                        "payload": call_payload,
                    }));
                }

                let executed_batches =
                    execute_tool_call_batches(executor, &inv_ctx, &assembled_calls).await;
                let processed = process_executed_tool_batches(
                    cmd,
                    run,
                    wrun,
                    observer,
                    &self.supervision,
                    &mut recorded_activities,
                    executed_batches,
                );
                let tool_feedback = processed.tool_feedback;
                let round_raw_observations = processed.raw_observations;
                let awaiting_approval = processed.awaiting_approval;

                turn_messages.push(build_assistant_tool_turn(&round_content, &assembled_calls));

                if awaiting_approval {
                    run.metadata["checkpoint_messages"] = serde_json::json!(turn_messages);
                    break;
                }

                let continuation_instruction = if budget_exhausted {
                    "Token budget reached. Provide your final synthesis summary directly without further tool calls."
                } else {
                    "Continue based on the tool results above."
                };
                let user_msg_idx = turn_messages.len();
                let feedback_joined = tool_feedback.join("\n\n");
                turn_messages.push(serde_json::json!({
                    "role": "user",
                    "content": format!("{feedback_joined}\n\n{continuation_instruction}"),
                }));
                for (call_header, raw_output, current_segment, raw_char_len) in
                    round_raw_observations
                {
                    tracked_observations.push(TrackedToolObservation {
                        round,
                        message_index: user_msg_idx,
                        call_header,
                        raw_output,
                        current_segment,
                        raw_char_len,
                        masked: false,
                    });
                }

                let assistant_step = if round_content.trim().is_empty() {
                    String::new()
                } else {
                    format!("\n\nAssistant: {}", round_content.trim())
                };
                prompt_text = format!(
                    "{}{}\n\n{}\n\n{}",
                    prompt_text, assistant_step, feedback_joined, continuation_instruction
                );
            }
            if !recorded_activities.is_empty() {
                run.metadata["activities"] = serde_json::json!(recorded_activities);
            }
            let context_digest = custos_contracts::digest(
                format!(
                    "{}\0{}",
                    system_prompt.as_deref().unwrap_or(""),
                    prompt_text
                )
                .as_bytes(),
            );
            let token_est =
                ((system_prompt.as_deref().unwrap_or("").len() + prompt_text.len()) / 4) as u64;
            if let Ok(mut receipt) = custos_contracts::ContextReceipt::new(
                &run.id,
                "model-context.v2",
                format!("sha256:{context_digest}"),
                format!(
                    "sha256:{}",
                    custos_contracts::digest(b"no-redaction-applied")
                ),
                token_est,
                cmd.preferred_mode.as_deref().unwrap_or("model"),
                &actual_model,
            ) {
                if system_prompt.is_some() {
                    receipt.included_source_refs.push("system:prompt".into());
                }
                if cmd
                    .domain_context_overlay
                    .as_deref()
                    .is_some_and(|s| !s.trim().is_empty())
                {
                    receipt.included_source_refs.push("domain:overlay".into());
                }
                if !prompt_text.trim().is_empty() {
                    receipt.included_source_refs.push("turn:prompt".into());
                }
                if launched_once {
                    let _ = receipt.mark_delivered(&run.id);
                }
                run.metadata["context_receipt"] =
                    serde_json::to_value(&receipt).unwrap_or_default();
            }
            let known_total = usage
                .input_tokens
                .zip(usage.output_tokens)
                .map(|(input, output)| input.saturating_add(output));
            let resp = ModelResponse::text(
                content,
                actual_model,
                tokens_used
                    .or(known_total)
                    .or(usage.output_tokens)
                    .unwrap_or(0),
            )
            .with_usage(usage.input_tokens, usage.output_tokens, None);

            observer.emit(
                "usage",
                serde_json::json!({
                    "input_tokens": resp.input_tokens,
                    "output_tokens": resp.output_tokens,
                    "cached_read_tokens": usage.cached_read_tokens,
                    "cache_write_tokens": usage.cache_write_tokens,
                    "total_tokens": resp.total_tokens,
                }),
            );
            run.metadata["usage"] = serde_json::json!({
                "input_tokens": resp.input_tokens,
                "output_tokens": resp.output_tokens,
                "cached_read_tokens": usage.cached_read_tokens,
                "cache_write_tokens": usage.cache_write_tokens,
                "total_tokens": resp.total_tokens,
            });
            run.metadata["cached_read_tokens"] =
                serde_json::json!(usage.cached_read_tokens.unwrap_or(0));
            run.metadata["cache_write_tokens"] =
                serde_json::json!(usage.cache_write_tokens.unwrap_or(0));
            run.metadata["output"] = serde_json::json!(resp.content);
            run.metadata["tokens_used"] = serde_json::json!(resp.tokens_used);
            run.metadata["model_id"] = serde_json::json!(resp.model_id);
            turn_output = Some(resp.content);
            if let Some(ref store) = self.run_store {
                store.save_run(run).await?;
                store.save_worker_run(wrun).await?;
            }
        }
        Ok(turn_output)
    }
}
