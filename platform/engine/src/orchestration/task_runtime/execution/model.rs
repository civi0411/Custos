use super::super::*;
use custos_contracts::contracts::harness::RunObserver;
use custos_contracts::inference::{ModelResponse, ProviderEventType, ProviderRequest, TokenUsage};
use custos_contracts::{new_id, SessionId, StartRunCommand};

impl TaskRuntime {
    pub(super) async fn execute_model_turn(
        &self,
        cmd: &StartRunCommand,
        run: &mut Run,
        wrun: &mut WorkerRun,
        requested_mode: &str,
        observer: &Arc<dyn RunObserver>,
    ) -> Result<Option<String>, DomainError> {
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
                    let compiled =
                        crate::context::compile_session_history(&journal, &prompt_text, 12_000);
                    run.metadata["session_context"] = serde_json::json!({
                        "compiler_version": "journal-recent-v1",
                        "session_id": session_id.0,
                        "included_entry_ids": compiled.included_entry_ids,
                        "omitted_entry_ids": compiled.omitted_entry_ids,
                        "estimated_tokens": compiled.estimated_tokens,
                        "destination_model": target_model,
                    });
                    prompt_text = compiled.prompt;
                }
            }

            // Inject recalled personal vault memory into non-persona model turns
            // (persona runs already inject scoped memory via PersonaContextAssembler).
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
                                "[Personal Memory Context]\n{}\n\n{}",
                                mem_lines.join("\n"),
                                prompt_text
                            );
                        }
                    }
                }
            }

            let available_tools = match &self.tool_executor {
                Some(exec) => exec.dynamic_tools_for_actor(&cmd.actor).await,
                None => Vec::new(),
            };

            let mut content = String::new();
            let mut usage = TokenUsage::default();
            let mut actual_model = target_model.to_string();
            let mut tokens_used = None;
            let mut recorded_activities: Vec<serde_json::Value> = Vec::new();
            let mut launched_once = false;

            const MAX_TOOL_ROUNDS: u32 = 6;
            for round in 1..=MAX_TOOL_ROUNDS {
                let mut req = ProviderRequest::new(
                    new_id("req"),
                    &cmd.task_id,
                    round,
                    prompt_text.clone(),
                    target_model,
                );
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
                if !available_tools.is_empty() {
                    req.tools = Some(available_tools.clone());
                }

                let mut receiver = match model.stream(&req).await {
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
                            observer.emit("reasoning_summary", serde_json::json!({"text":event.text}));
                        }
                        ProviderEventType::ToolCall => {
                            observer.emit("status", serde_json::json!({"status":"tool-running"}));
                            if let Some(ref calls) = event.tool_calls {
                                round_tool_calls.extend(calls.clone());
                                let call_payload = serde_json::json!({"calls": calls});
                                observer.emit("tool_input", call_payload.clone());
                                recorded_activities.push(serde_json::json!({
                                    "kind": "tool_input",
                                    "payload": call_payload,
                                }));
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
                            self.supervision
                                .record_error(custos_contracts::supervision::StepError {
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
                                });
                            return Err(DomainError::Validation(msg));
                        }
                    }
                    if let Some(measured) = event.usage {
                        if let Some(inp) = measured.input_tokens {
                            usage.input_tokens = Some(usage.input_tokens.unwrap_or(0).saturating_add(inp));
                        }
                        if let Some(outp) = measured.output_tokens {
                            usage.output_tokens = Some(usage.output_tokens.unwrap_or(0).saturating_add(outp));
                        }
                        observer.emit(
                            "usage",
                            serde_json::json!({
                                "input_tokens": usage.input_tokens,
                                "output_tokens": usage.output_tokens,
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

                // Execute returned tool calls through GovernedToolExecutor and feed results back to model.
                let Some(ref executor) = self.tool_executor else {
                    break;
                };
                if round_tool_calls.is_empty() || round == MAX_TOOL_ROUNDS {
                    break;
                }

                let inv_ctx = crate::execution::runtime_port::InvocationContext {
                    task_id: cmd.task_id.clone(),
                    run_id: run.id.clone(),
                    actor: cmd.actor.clone(),
                    scope: cmd.session_id.clone(),
                };
                // Reassemble streamed partial_json chunks (OpenAI/Claude/Codex SSE) into complete ToolCalls.
                let assembled_calls = reassemble_tool_calls(round_tool_calls);
                let mut tool_feedback = Vec::new();
                let mut awaiting_approval = false;

                for call in assembled_calls {
                    let started_ms = chrono::Utc::now().timestamp_millis();
                    let exec_res = executor.execute(&inv_ctx, &call.name, &call.arguments).await;
                    let ended_ms = chrono::Utc::now().timestamp_millis();
                    let (status, out_val) = match exec_res {
                        Ok(crate::execution::runtime_port::ToolResult::Success(val)) => {
                            if call.name == "run_verifier" {
                                if !run.metadata.is_object() {
                                    run.metadata = serde_json::json!({});
                                }
                                if let Some(obj) = run.metadata.as_object_mut() {
                                    let arr = obj
                                        .entry("proof_receipts")
                                        .or_insert_with(|| serde_json::json!([]));
                                    if let Some(list) = arr.as_array_mut() {
                                        list.push(val.clone());
                                    }
                                }
                            }
                            (custos_contracts::supervision::StepSpanStatus::Success, val)
                        }
                        Ok(crate::execution::runtime_port::ToolResult::PendingApproval { attempt_id }) => {
                            awaiting_approval = true;
                            run.metadata["pending_approval_attempt_id"] = serde_json::json!(attempt_id);
                            run.metadata["pending_approval_reason"] =
                                serde_json::json!(format!("Tool '{}' requires approval", call.name));
                            if run.status == RunStatus::Active {
                                let _ = run.transition(RunStatus::Suspended);
                                let _ = wrun.transition(RunStatus::Suspended);
                            }
                            observer.emit(
                                "approval_request",
                                serde_json::json!({
                                    "approval_id": attempt_id,
                                    "action": call.name,
                                    "title": format!("Approve tool '{}'", call.name),
                                    "description": "High-risk action queued in Outbox for your review.",
                                    "input": call.arguments,
                                }),
                            );
                            (
                                custos_contracts::supervision::StepSpanStatus::Success,
                                serde_json::json!({ "status": "pending_approval", "attempt_id": attempt_id }),
                            )
                        }
                        Ok(crate::execution::runtime_port::ToolResult::Error(err)) => (
                            custos_contracts::supervision::StepSpanStatus::Error,
                            serde_json::json!({ "error": err }),
                        ),
                        Err(err) => (
                            custos_contracts::supervision::StepSpanStatus::Error,
                            serde_json::json!({ "error": err.to_string() }),
                        ),
                    };

                    self.supervision.record_span(custos_contracts::supervision::RunStepSpan {
                        id: new_id("step"),
                        run_id: run.id.clone(),
                        worker_run_id: Some(wrun.id.clone()),
                        parent_id: None,
                        kind: custos_contracts::supervision::StepSpanKind::Tool,
                        name: call.name.clone(),
                        status,
                        started_at_ms: started_ms,
                        ended_at_ms: Some(ended_ms),
                        duration_ms: Some(ended_ms.saturating_sub(started_ms)),
                        metadata: serde_json::json!({ "call_id": call.call_id, "arguments": call.arguments }),
                    });

                    if let Some(surface) = crate::orchestration::surface_projector::SurfaceProjector::project(
                        &call.name,
                        &call.arguments,
                        &out_val,
                        cmd.workspace_id.as_deref(),
                    ) {
                        if let Ok(surface_val) = serde_json::to_value(&surface) {
                            observer.emit("ui_surface", surface_val.clone());
                            recorded_activities.push(serde_json::json!({
                                "kind": "ui_surface",
                                "payload": surface_val,
                            }));
                        }
                    }

                    let out_str = out_val.to_string();
                    const MAX_TOOL_FEEDBACK_BYTES: usize = 32 * 1024;
                    let bounded_out = if out_str.len() > MAX_TOOL_FEEDBACK_BYTES {
                        let mut end = MAX_TOOL_FEEDBACK_BYTES;
                        while end > 0 && !out_str.is_char_boundary(end) {
                            end -= 1;
                        }
                        format!("{}...[truncated {} bytes]", &out_str[..end], out_str.len() - end)
                    } else {
                        out_str
                    };
                    let out_payload = serde_json::json!({
                        "name": call.name,
                        "call_id": call.call_id,
                        "output": if bounded_out.len() < 4096 { out_val } else { serde_json::json!({ "summary": bounded_out.chars().take(2048).collect::<String>() }) },
                    });
                    observer.emit("tool_output", out_payload.clone());
                    recorded_activities.push(serde_json::json!({
                        "kind": "tool_output",
                        "payload": out_payload,
                    }));
                    tool_feedback.push(format!("[Tool Result: {}]\n{}", call.name, bounded_out));
                }

                if awaiting_approval {
                    break;
                }
                prompt_text = format!(
                    "{}\n\n{}\n\nContinue answering the user based on the tool results above.",
                    prompt_text,
                    tool_feedback.join("\n\n")
                );
            }
            if !recorded_activities.is_empty() {
                run.metadata["activities"] = serde_json::json!(recorded_activities);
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
                    "total_tokens": resp.total_tokens,
                }),
            );
            run.metadata["usage"] = serde_json::json!({
                "input_tokens": resp.input_tokens,
                "output_tokens": resp.output_tokens,
                "total_tokens": resp.total_tokens,
            });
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

/// Reassembles streamed `ToolCall` deltas (`{"partial_json": ...}`) into complete tool calls.
fn reassemble_tool_calls(
    raw: Vec<custos_contracts::inference::ToolCall>,
) -> Vec<custos_contracts::inference::ToolCall> {
    let mut assembled: Vec<(custos_contracts::inference::ToolCall, String)> = Vec::new();
    for call in raw {
        let partial = call
            .arguments
            .get("partial_json")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        if let Some(chunk) = partial {
            if let Some(last) = assembled.last_mut().filter(|(c, _)| {
                c.call_id == call.call_id || call.call_id == "pending" || call.name == "tool"
            }) {
                if last.0.name == "tool" && call.name != "tool" {
                    last.0.name = call.name;
                }
                last.1.push_str(&chunk);
            } else {
                assembled.push((call, chunk));
            }
        } else if let Some(existing) = assembled
            .iter_mut()
            .find(|(c, _)| c.call_id == call.call_id && !call.call_id.is_empty())
        {
            existing.0.name = call.name;
            existing.0.arguments = call.arguments;
            existing.1.clear();
        } else {
            assembled.push((call, String::new()));
        }
    }
    assembled
        .into_iter()
        .map(|(mut call, buf)| {
            if !buf.is_empty() {
                call.arguments = serde_json::from_str(&buf)
                    .unwrap_or_else(|_| serde_json::json!({ "raw": buf }));
            }
            call
        })
        .collect()
}
