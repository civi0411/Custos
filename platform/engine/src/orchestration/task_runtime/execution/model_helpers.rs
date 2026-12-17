//! Pure & bounded helper utilities for `TaskRuntime::execute_model_turn`:
//! - Cache-friendly deterministic system prompt + persona override + cache key routing
//! - Parallel read-only tool classification & concurrent batch execution
//! - Head+tail tool output truncation (40% head + 60% tail)
//! - Interleaved multi-tool SSE chunk reassembly
//! - Block-wise observation masking (`arXiv:2508.21433`) backed by CAS

use std::sync::Arc;

use custos_contracts::contracts::harness::RunObserver;
use custos_contracts::contracts::supervision::SupervisionTraceSink;
use custos_contracts::inference::ToolCall;
use custos_contracts::{CasPort, DomainError, Run, RunStatus, StartRunCommand, WorkerRun};

use crate::execution::fast_path::{FastPathFilter, FastPathResult};
use crate::execution::runtime_port::{GovernedToolExecutor, InvocationContext, ToolResult};

pub(super) const OBSERVATION_MASK_CHAR_THRESHOLD: usize = 1_200;
const REPO_MAP_CACHE_CAP: usize = 32;

/// Fetches or compiles a byte-stable `[Repository Structural Map]` keyed by `(workspace_id, head_or_branch)`.
pub(super) async fn resolve_or_compile_repo_map(
    files_port: &dyn custos_contracts::WorkspaceFilesPort,
    cache: &Arc<std::sync::RwLock<std::collections::HashMap<String, String>>>,
    ws: &custos_contracts::ExecutionWorkspace,
    branch_hint: Option<&str>,
    focus_query: &str,
) -> Option<String> {
    let head_or_branch = ws
        .lineage
        .head_commit
        .as_deref()
        .or(ws.base_commit_hash.as_deref())
        .or(branch_hint)
        .or(ws.active_branch.as_deref())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("head");
    let cache_key = format!("{}:{}", ws.id.0, head_or_branch);

    if let Ok(guard) = cache.read() {
        if let Some(cached) = guard.get(&cache_key) {
            return (!cached.trim().is_empty()).then(|| cached.clone());
        }
    }

    let compiled = crate::context::RepoMapCompiler::new()
        .compile(files_port, ws, focus_query)
        .await
        .ok()?;

    let stored = if let Ok(mut guard) = cache.write() {
        if guard.len() >= REPO_MAP_CACHE_CAP && !guard.contains_key(&cache_key) {
            if let Some(evict_key) = guard.keys().next().cloned() {
                guard.remove(&evict_key);
            }
        }
        guard.entry(cache_key).or_insert(compiled).clone()
    } else {
        compiled
    };

    (!stored.trim().is_empty()).then_some(stored)
}

pub(super) struct TrackedToolObservation {
    pub round: u32,
    pub message_index: usize,
    pub call_header: String,
    pub raw_output: String,
    pub current_segment: String,
    pub raw_char_len: usize,
    pub masked: bool,
}

pub(super) struct ProcessedToolBatch {
    pub tool_feedback: Vec<String>,
    pub raw_observations: Vec<(String, String, String, usize)>,
    pub awaiting_approval: bool,
}

/// Evaluates deterministic 0-token `/` slash commands at turn ingress before any LLM or CLI call.
pub(super) fn try_fast_path_turn(
    cmd: &StartRunCommand,
    raw_user_prompt: &str,
    run: &mut Run,
    observer: &Arc<dyn RunObserver>,
) -> Option<String> {
    let trimmed = raw_user_prompt.trim();
    let eligible = cmd.checkpoint_messages.is_none()
        && !cmd.actor.starts_with("look_around:")
        && !cmd.actor.starts_with("outbox_resume")
        && trimmed.starts_with('/');
    if !eligible {
        return None;
    }
    match FastPathFilter::evaluate(trimmed) {
        FastPathResult::Matched {
            command_kind,
            response,
        } => {
            let zero_usage = serde_json::json!({
                "input_tokens": 0,
                "output_tokens": 0,
                "total_tokens": 0,
            });
            observer.emit("text_delta", serde_json::json!({ "text": &response }));
            observer.emit("usage", zero_usage.clone());
            run.metadata["fast_path"] = serde_json::json!({
                "matched": true,
                "command_kind": command_kind,
                "tokens_used": 0,
            });
            run.metadata["usage"] = zero_usage;
            run.metadata["tokens_used"] = serde_json::json!(0);
            run.metadata["output"] = serde_json::json!(&response);
            Some(response)
        }
        FastPathResult::PassThrough => None,
    }
}

pub(super) fn resolve_system_prompt(
    cmd: &StartRunCommand,
    workspace_path: Option<&str>,
    git_branch: Option<&str>,
    has_tools: bool,
) -> Option<String> {
    if let Some(sys) = cmd.system_prompt.as_ref().filter(|s| !s.trim().is_empty()) {
        return Some(sys.clone());
    }
    if cmd.persona_id.is_none() {
        Some(build_agent_system_prompt(
            workspace_path,
            git_branch,
            has_tools,
        ))
    } else {
        None
    }
}

pub(super) fn resolve_prompt_cache_key(cmd: &StartRunCommand) -> Option<String> {
    cmd.session_id
        .clone()
        .or_else(|| cmd.room_id.clone())
        .or_else(|| cmd.persona_id.clone())
        .or_else(|| Some(cmd.task_id.clone()))
}

pub(super) fn seed_turn_messages(
    checkpoint_messages: Option<&Vec<serde_json::Value>>,
    prompt_text: &str,
) -> Vec<serde_json::Value> {
    let mut msgs = checkpoint_messages.cloned().unwrap_or_default();
    msgs.push(serde_json::json!({
        "role": "user",
        "content": prompt_text,
    }));
    msgs
}

pub(super) fn build_assistant_tool_turn(
    round_content: &str,
    calls: &[ToolCall],
) -> serde_json::Value {
    let call_lines: Vec<String> = calls
        .iter()
        .map(|c| {
            format!(
                "[Tool Call: {} (id={}) args={}]",
                c.name, c.call_id, c.arguments
            )
        })
        .collect();
    let calls_text = call_lines.join("\n");
    let content = if round_content.trim().is_empty() {
        calls_text
    } else if calls_text.is_empty() {
        round_content.trim().to_string()
    } else {
        format!("{}\n\n{}", round_content.trim(), calls_text)
    };
    serde_json::json!({
        "role": "assistant",
        "content": content,
    })
}

/// Applies coarse 2-round block-wise observation masking (`arXiv:2508.21433`):
/// Only triggers when `round >= 4 && round % 2 == 0`, masking tool observations from
/// rounds `<= round - 2` whose raw output exceeded `OBSERVATION_MASK_CHAR_THRESHOLD` (1,200 chars).
pub(super) async fn apply_block_observation_masking(
    round: u32,
    observations: &mut [TrackedToolObservation],
    turn_messages: &mut [serde_json::Value],
    prompt_text: &mut String,
    cas: Option<&Arc<dyn CasPort>>,
) {
    if round < 4 || !round.is_multiple_of(2) {
        return;
    }
    let cutoff_round = round.saturating_sub(2);
    for obs in observations.iter_mut() {
        if obs.masked
            || obs.round > cutoff_round
            || obs.raw_char_len <= OBSERVATION_MASK_CHAR_THRESHOLD
        {
            continue;
        }
        let hash = if let Some(cas_port) = cas {
            match cas_port
                .put(obs.raw_output.as_bytes(), Some("text/plain".into()))
                .await
            {
                Ok(cas_ref) => cas_ref.hash,
                Err(_) => custos_contracts::digest(obs.raw_output.as_bytes()),
            }
        } else {
            custos_contracts::digest(obs.raw_output.as_bytes())
        };
        let placeholder = format!(
            "[Masked Tool Output ({} chars, round {}) -> cas://{}]",
            obs.raw_char_len, obs.round, hash
        );
        let replacement_segment = format!("{}{}", obs.call_header, placeholder);

        if let Some(msg) = turn_messages.get_mut(obs.message_index) {
            if let Some(existing_str) = msg.get("content").and_then(|v| v.as_str()) {
                if existing_str.contains(&obs.current_segment) {
                    let updated =
                        existing_str.replacen(&obs.current_segment, &replacement_segment, 1);
                    msg["content"] = serde_json::Value::String(updated);
                }
            }
        }
        if prompt_text.contains(&obs.current_segment) {
            *prompt_text = prompt_text.replacen(&obs.current_segment, &replacement_segment, 1);
        }

        obs.masked = true;
        obs.raw_output.clear();
        obs.current_segment.clear();
    }
}

pub(super) async fn execute_tool_call_batches(
    executor: &Arc<dyn GovernedToolExecutor>,
    inv_ctx: &InvocationContext,
    assembled_calls: &[ToolCall],
) -> Vec<(ToolCall, i64, i64, Result<ToolResult, DomainError>)> {
    let mut executed_batches = Vec::with_capacity(assembled_calls.len());
    let mut idx = 0;
    while idx < assembled_calls.len() {
        if is_parallel_read_only_tool(&assembled_calls[idx].name) {
            let mut end = idx + 1;
            while end < assembled_calls.len()
                && is_parallel_read_only_tool(&assembled_calls[end].name)
            {
                end += 1;
            }
            let futs: Vec<_> = assembled_calls[idx..end]
                .iter()
                .map(|call| async move {
                    let started_ms = chrono::Utc::now().timestamp_millis();
                    let res = executor.execute(inv_ctx, &call.name, &call.arguments).await;
                    let ended_ms = chrono::Utc::now().timestamp_millis();
                    (call.clone(), started_ms, ended_ms, res)
                })
                .collect();
            executed_batches.extend(futures::future::join_all(futs).await);
            idx = end;
        } else {
            let call = assembled_calls[idx].clone();
            let started_ms = chrono::Utc::now().timestamp_millis();
            let res = executor.execute(inv_ctx, &call.name, &call.arguments).await;
            let ended_ms = chrono::Utc::now().timestamp_millis();
            executed_batches.push((call, started_ms, ended_ms, res));
            idx += 1;
        }
    }
    executed_batches
}

pub(super) fn process_executed_tool_batches(
    cmd: &StartRunCommand,
    run: &mut Run,
    wrun: &mut WorkerRun,
    observer: &Arc<dyn RunObserver>,
    supervision: &Arc<dyn SupervisionTraceSink>,
    recorded_activities: &mut Vec<serde_json::Value>,
    executed_batches: Vec<(ToolCall, i64, i64, Result<ToolResult, DomainError>)>,
) -> ProcessedToolBatch {
    let mut tool_feedback = Vec::new();
    let mut raw_observations: Vec<(String, String, String, usize)> = Vec::new();
    let mut awaiting_approval = false;

    for (call, started_ms, ended_ms, exec_res) in executed_batches {
        let (status, out_val) = match exec_res {
            Ok(ToolResult::Success(val)) => {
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
                let val_suspends = val.get("status").and_then(|v| v.as_str())
                    == Some("pending_approval")
                    || val.get("suspended").and_then(|v| v.as_bool()) == Some(true);
                if val_suspends {
                    awaiting_approval = true;
                    if run.status == RunStatus::Active {
                        let _ = run.transition(RunStatus::Suspended);
                        let _ = wrun.transition(RunStatus::Suspended);
                    }
                }
                (custos_contracts::supervision::StepSpanStatus::Success, val)
            }
            Ok(ToolResult::PendingApproval { attempt_id }) => {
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
            Ok(ToolResult::Error(err)) => (
                custos_contracts::supervision::StepSpanStatus::Error,
                serde_json::json!({ "error": err }),
            ),
            Err(err) => (
                custos_contracts::supervision::StepSpanStatus::Error,
                serde_json::json!({ "error": err.to_string() }),
            ),
        };

        // Tool StepSpanKind::Tool telemetry is recorded inside GovernedToolExecutor with redaction;
        // avoid emitting a duplicate unredacted span here.
        let _ = (supervision, status, started_ms, ended_ms);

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
        let raw_char_len = out_str.chars().count();
        const MAX_TOOL_FEEDBACK_BYTES: usize = 32 * 1024;
        let bounded_out = truncate_tool_feedback(&out_str, MAX_TOOL_FEEDBACK_BYTES);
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
        let call_header = format!("[Tool Result: {} (id={})]\n", call.name, call.call_id);
        let result_segment = format!("{call_header}{bounded_out}");
        if raw_char_len > OBSERVATION_MASK_CHAR_THRESHOLD {
            raw_observations.push((call_header, out_str, result_segment.clone(), raw_char_len));
        }
        tool_feedback.push(format!(
            "[Tool Call: {} (id={}) args={}]\n{}",
            call.name, call.call_id, call.arguments, result_segment
        ));
    }

    ProcessedToolBatch {
        tool_feedback,
        raw_observations,
        awaiting_approval,
    }
}

const CORE_SYSTEM_PREFIX: &str = "\
You are Custos, a sovereign engineering, research, and operations agent.
Core execution rules:
- Inspect before mutating: use `grep_search`, `list_dir`, and `read_file` (with `start_line`/`end_line` on large files) to understand existing code and conventions.
- Batch independent read-only tool calls in a single turn so they execute concurrently.
- Use `edit_file` with exact `old_str` and `new_str` for surgical modifications rather than rewriting entire files.
- Keep solutions minimal, root-cause focused, and free of speculative abstractions or mock data.
- Grounded Inline Tokens: when citing verified runs, artifacts, claims, files, or quant metrics in prose, emit self-closing tags `<run id=\"...\" />`, `<artifact id=\"...\" version=\"...\" />`, `<claim id=\"...\" />`, `<file path=\"...\" line=\"...\" />`, or `<metric strategy=\"...\" key=\"...\" />` (outside code blocks).";

pub(super) fn build_agent_system_prompt(
    workspace_path: Option<&str>,
    git_branch: Option<&str>,
    has_tools: bool,
) -> String {
    let mut sys = if has_tools {
        CORE_SYSTEM_PREFIX.to_string()
    } else {
        "You are Custos, a concise and accurate AI assistant. Give direct, well-structured answers grounded in facts.".to_string()
    };
    sys.push_str(&format!(
        "\n\n[Environment]\nOS: {}/{}",
        std::env::consts::OS,
        std::env::consts::ARCH
    ));
    if let Some(ws) = workspace_path.map(str::trim).filter(|s| !s.is_empty()) {
        sys.push_str(&format!("\nWorkspace: {ws}"));
    }
    if let Some(branch) = git_branch.map(str::trim).filter(|s| !s.is_empty()) {
        sys.push_str(&format!("\nGit Branch: {branch}"));
    }
    sys
}

pub(super) fn is_parallel_read_only_tool(name: &str) -> bool {
    matches!(
        name,
        "read_file"
            | "read"
            | "developer__read"
            | "list_dir"
            | "list"
            | "list_files"
            | "developer__list"
            | "grep_search"
            | "grep"
            | "search_files"
            | "list_workspaces"
            | "list_notes"
            | "recall_memory"
            | "read_blackboard_artifact"
            | "dataset_list"
            | "dataset_inspect"
            | "mcp_search_tools"
            | "list_team_bots"
            | "patch_preview"
            | "quant_bars_read"
            | "quant_positions_read"
            | "quant_indicators_compute"
            | "quant_lookahead_audit"
            | "quant_dsr_calculate"
            | "quant_pbo_evaluate"
            | "research_lookup_paper"
            | "research_list_sources"
            | "research_list_claims"
    )
}

/// Truncates tool output keeping 40% head and 60% tail so compiler errors and test summaries survive.
pub(super) fn truncate_tool_feedback(out_str: &str, max_bytes: usize) -> String {
    if out_str.len() <= max_bytes {
        return out_str.to_string();
    }
    let head_budget = (max_bytes * 2) / 5;
    let tail_budget = max_bytes.saturating_sub(head_budget);

    let mut head_end = head_budget.min(out_str.len());
    while head_end > 0 && !out_str.is_char_boundary(head_end) {
        head_end -= 1;
    }
    let mut tail_start = out_str.len().saturating_sub(tail_budget);
    while tail_start < out_str.len() && !out_str.is_char_boundary(tail_start) {
        tail_start += 1;
    }
    if head_end >= tail_start {
        return out_str[..head_end].to_string();
    }
    format!(
        "{}\n... [truncated {} bytes from middle] ...\n{}",
        &out_str[..head_end],
        tail_start - head_end,
        &out_str[tail_start..]
    )
}

/// Reassembles streamed `ToolCall` deltas (`{"partial_json": ...}`) into complete tool calls,
/// safely handling interleaved parallel tool-call chunks via `call_id` lookup.
pub(super) fn reassemble_tool_calls(raw: Vec<ToolCall>) -> Vec<ToolCall> {
    let mut assembled: Vec<(ToolCall, String)> = Vec::new();
    for call in raw {
        let partial = call
            .arguments
            .get("partial_json")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        if let Some(chunk) = partial {
            let matched = if !call.call_id.is_empty() && call.call_id != "pending" {
                assembled
                    .iter_mut()
                    .rfind(|(c, _)| c.call_id == call.call_id)
            } else {
                assembled.last_mut()
            };
            if let Some(slot) = matched {
                if slot.0.name == "tool" && call.name != "tool" {
                    slot.0.name = call.name;
                }
                slot.1.push_str(&chunk);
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reassembles_interleaved_parallel_tool_chunks_without_corruption() {
        let raw = vec![
            ToolCall {
                call_id: "call_0".into(),
                name: "read_file".into(),
                arguments: serde_json::json!({"partial_json": "{\"path\":"}),
            },
            ToolCall {
                call_id: "call_1".into(),
                name: "grep_search".into(),
                arguments: serde_json::json!({"partial_json": "{\"pattern\":"}),
            },
            ToolCall {
                call_id: "call_0".into(),
                name: "read_file".into(),
                arguments: serde_json::json!({"partial_json": "\"a.rs\"}"}),
            },
            ToolCall {
                call_id: "call_1".into(),
                name: "grep_search".into(),
                arguments: serde_json::json!({"partial_json": "\"main\"}"}),
            },
        ];
        let out = reassemble_tool_calls(raw);
        assert_eq!(out.len(), 2);
        assert_eq!(out[0].name, "read_file");
        assert_eq!(out[0].arguments["path"], "a.rs");
        assert_eq!(out[1].name, "grep_search");
        assert_eq!(out[1].arguments["pattern"], "main");
    }
}
