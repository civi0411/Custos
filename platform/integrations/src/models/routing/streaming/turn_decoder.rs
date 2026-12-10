//! Model turn SSE stream decoder and observer.

use super::types::{actual_model, count, Wire};
use crate::turn::{ModelTurnEvent, TurnDelta};
use custos_contracts::DomainError;
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

#[derive(Default)]
pub struct ModelTurnStreamDecoder {
    pub completed: bool,
    pub sequence: u64,
    block_tools: HashMap<u64, (String, Option<String>)>,
    item_tools: HashMap<String, (String, Option<String>)>,
    seen_arg_deltas: HashSet<String>,
    completed_tool_ids: HashSet<String>,
}

impl ModelTurnStreamDecoder {
    fn resolve_codex_call_id(
        &self,
        explicit_call_id: Option<&str>,
        item_id: Option<&str>,
        out_idx: Option<u64>,
    ) -> String {
        let resolved = item_id
            .and_then(|iid| self.item_tools.get(iid))
            .or_else(|| out_idx.and_then(|idx| self.block_tools.get(&idx)));
        explicit_call_id
            .filter(|s| !s.is_empty())
            .map(String::from)
            .or_else(|| resolved.map(|(id, _)| id.clone()))
            .or_else(|| item_id.filter(|s| !s.is_empty()).map(String::from))
            .unwrap_or_else(|| out_idx.map_or_else(|| "call-0".into(), |i| format!("call-{i}")))
    }

    fn push_str(
        &mut self,
        ev: &mut Vec<ModelTurnEvent>,
        ctx: (Uuid, &str, &str),
        text: Option<&str>,
        reasoning: bool,
    ) {
        if let Some(s) = text.filter(|s| !s.is_empty()) {
            let d = if reasoning {
                TurnDelta::Reasoning { text: s.into() }
            } else {
                TurnDelta::Text { text: s.into() }
            };
            self.push_delta(ev, ctx, d);
        }
    }

    fn push_delta(
        &mut self,
        events: &mut Vec<ModelTurnEvent>,
        ctx: (Uuid, &str, &str),
        delta: TurnDelta,
    ) {
        self.sequence += 1;
        events.push(ModelTurnEvent {
            attempt_id: ctx.0,
            sequence: self.sequence,
            actual_provider: Some(ctx.1.to_string()),
            actual_model: Some(ctx.2.to_string()),
            actual_transport: Some("turn_sse".to_string()),
            delta,
            usage_certainty: Some("estimated".to_string()),
            provider_response_id: None,
        });
    }

    pub fn decode(
        &mut self,
        attempt_id: Uuid,
        actual_provider: &str,
        fallback_model: &str,
        wire: Wire,
        data: &str,
    ) -> Result<Vec<ModelTurnEvent>, DomainError> {
        if data.trim() == "[DONE]" {
            self.completed = true;
            return Ok(vec![]);
        }
        let value: Value = serde_json::from_str(data)
            .map_err(|_| DomainError::Validation("Malformed provider stream frame".into()))?;
        if value.get("error").is_some()
            || matches!(
                value.get("type").and_then(Value::as_str),
                Some("error" | "response.failed" | "response.incomplete")
            )
        {
            return Err(DomainError::Validation(
                "Provider reported stream failure".into(),
            ));
        }

        let mut events = Vec::new();
        let model = actual_model(wire, &value).unwrap_or_else(|| fallback_model.to_string());
        let ctx = (attempt_id, actual_provider, model.as_str());

        match wire {
            Wire::Claude => {
                let kind = value.get("type").and_then(Value::as_str).unwrap_or("");
                if kind == "content_block_delta" {
                    let delta_type = value.pointer("/delta/type").and_then(Value::as_str);
                    if delta_type == Some("thinking_delta") {
                        self.push_str(
                            &mut events,
                            ctx,
                            value.pointer("/delta/thinking").and_then(Value::as_str),
                            true,
                        );
                    } else if delta_type == Some("text_delta") {
                        self.push_str(
                            &mut events,
                            ctx,
                            value.pointer("/delta/text").and_then(Value::as_str),
                            false,
                        );
                    } else if delta_type == Some("input_json_delta") {
                        if let Some(partial) =
                            value.pointer("/delta/partial_json").and_then(Value::as_str)
                        {
                            let idx = value.get("index").and_then(Value::as_u64).unwrap_or(0);
                            let id = self
                                .block_tools
                                .get(&idx)
                                .map(|(id, _)| id.clone())
                                .unwrap_or_else(|| format!("block-{idx}"));
                            self.push_delta(
                                &mut events,
                                ctx,
                                TurnDelta::ToolCall {
                                    id,
                                    name: None,
                                    arguments_chunk: partial.to_string(),
                                },
                            );
                        }
                    }
                } else if kind == "content_block_start" {
                    if value.pointer("/content_block/type").and_then(Value::as_str)
                        == Some("tool_use")
                    {
                        let idx = value.get("index").and_then(Value::as_u64).unwrap_or(0);
                        let block = &value["content_block"];
                        let id = block["id"]
                            .as_str()
                            .filter(|s| !s.is_empty())
                            .map(String::from)
                            .unwrap_or_else(|| format!("block-{idx}"));
                        let name = block["name"].as_str().map(String::from);
                        self.block_tools.insert(idx, (id.clone(), name.clone()));
                        self.push_delta(
                            &mut events,
                            ctx,
                            TurnDelta::ToolCall {
                                id,
                                name,
                                arguments_chunk: String::new(),
                            },
                        );
                    }
                } else if kind == "content_block_stop" {
                    let idx = value.get("index").and_then(Value::as_u64).unwrap_or(0);
                    if let Some((id, _)) = self.block_tools.remove(&idx) {
                        self.push_delta(&mut events, ctx, TurnDelta::ToolCallComplete { id });
                    }
                } else if matches!(kind, "message_start" | "message_delta" | "message_stop") {
                    let input = count(&value, "/message/usage/input_tokens")
                        .or_else(|| count(&value, "/usage/input_tokens"));
                    let output = count(&value, "/usage/output_tokens")
                        .or_else(|| count(&value, "/message/usage/output_tokens"));
                    let cache_read = count(&value, "/message/usage/cache_read_input_tokens")
                        .or_else(|| count(&value, "/usage/cache_read_input_tokens"));
                    let cache_write = count(&value, "/message/usage/cache_creation_input_tokens")
                        .or_else(|| count(&value, "/usage/cache_creation_input_tokens"));
                    if input.is_some()
                        || output.is_some()
                        || cache_read.is_some()
                        || cache_write.is_some()
                    {
                        self.push_delta(
                            &mut events,
                            ctx,
                            TurnDelta::Usage {
                                input_tokens: input.unwrap_or(0) as u64,
                                output_tokens: output.unwrap_or(0) as u64,
                                cache_read_tokens: cache_read.map(|c| c as u64),
                                cache_write_tokens: cache_write.map(|c| c as u64),
                            },
                        );
                    }
                    if kind == "message_stop" {
                        self.completed = true;
                        let stop_reason = value
                            .pointer("/delta/stop_reason")
                            .and_then(Value::as_str)
                            .unwrap_or("stop");
                        self.push_delta(
                            &mut events,
                            ctx,
                            TurnDelta::Completed {
                                finish_reason: Some(stop_reason.to_string()),
                            },
                        );
                    }
                }
            }
            Wire::OpenAi => {
                let reasoning = value
                    .pointer("/choices/0/delta/reasoning_content")
                    .or_else(|| value.pointer("/choices/0/delta/reasoning"))
                    .and_then(Value::as_str);
                self.push_str(&mut events, ctx, reasoning, true);
                self.push_str(
                    &mut events,
                    ctx,
                    value
                        .pointer("/choices/0/delta/content")
                        .and_then(Value::as_str),
                    false,
                );
                if let Some(calls) = value
                    .pointer("/choices/0/delta/tool_calls")
                    .and_then(Value::as_array)
                {
                    for call in calls {
                        let idx = call.get("index").and_then(Value::as_u64).unwrap_or(0);
                        let incoming_name = call
                            .pointer("/function/name")
                            .and_then(Value::as_str)
                            .filter(|s| !s.is_empty())
                            .map(String::from);
                        let id = if let Some(raw_id) = call
                            .get("id")
                            .and_then(Value::as_str)
                            .filter(|s| !s.is_empty())
                        {
                            let resolved_name = incoming_name.clone().or_else(|| {
                                self.block_tools.get(&idx).and_then(|(_, n)| n.clone())
                            });
                            self.block_tools
                                .insert(idx, (raw_id.to_string(), resolved_name));
                            raw_id.to_string()
                        } else if let Some((existing_id, existing_name)) =
                            self.block_tools.get_mut(&idx)
                        {
                            if incoming_name.is_some() {
                                *existing_name = incoming_name.clone();
                            }
                            existing_id.clone()
                        } else {
                            format!("call-{idx}")
                        };
                        let chunk = call
                            .pointer("/function/arguments")
                            .and_then(Value::as_str)
                            .unwrap_or("")
                            .to_string();
                        let d = TurnDelta::ToolCall {
                            id,
                            name: incoming_name,
                            arguments_chunk: chunk,
                        };
                        self.push_delta(&mut events, ctx, d);
                    }
                }
                if let (Some(input), Some(output)) = (
                    count(&value, "/usage/prompt_tokens"),
                    count(&value, "/usage/completion_tokens"),
                ) {
                    let cache_read = count(&value, "/usage/prompt_tokens_details/cached_tokens");
                    let d = TurnDelta::Usage {
                        input_tokens: input as u64,
                        output_tokens: output as u64,
                        cache_read_tokens: cache_read.map(|c| c as u64),
                        cache_write_tokens: None,
                    };
                    self.push_delta(&mut events, ctx, d);
                }
                if let Some(reason) = value
                    .pointer("/choices/0/finish_reason")
                    .and_then(Value::as_str)
                {
                    self.completed = true;
                    let d = TurnDelta::Completed {
                        finish_reason: Some(reason.to_string()),
                    };
                    self.push_delta(&mut events, ctx, d);
                }
            }
            Wire::Google => {
                let v = value.get("response").unwrap_or(&value);
                if let Some(parts) = v
                    .pointer("/candidates/0/content/parts")
                    .and_then(Value::as_array)
                {
                    for part in parts {
                        if part.get("thought").and_then(Value::as_bool) == Some(true) {
                            self.push_str(
                                &mut events,
                                ctx,
                                part.get("text").and_then(Value::as_str),
                                true,
                            );
                        } else if let Some(text) = part.get("text").and_then(Value::as_str) {
                            self.push_str(&mut events, ctx, Some(text), false);
                        } else if let Some(func) = part.get("functionCall") {
                            self.push_delta(
                                &mut events,
                                ctx,
                                TurnDelta::ToolCall {
                                    id: "gemini_call".to_string(),
                                    name: func
                                        .get("name")
                                        .and_then(Value::as_str)
                                        .map(String::from),
                                    arguments_chunk: func
                                        .get("args")
                                        .map(|a| a.to_string())
                                        .unwrap_or_default(),
                                },
                            );
                        }
                    }
                }
                if let (Some(input), Some(output)) = (
                    count(v, "/usageMetadata/promptTokenCount"),
                    count(v, "/usageMetadata/candidatesTokenCount"),
                ) {
                    let cache_read = count(v, "/usageMetadata/cachedContentTokenCount");
                    self.push_delta(
                        &mut events,
                        ctx,
                        TurnDelta::Usage {
                            input_tokens: input as u64,
                            output_tokens: output as u64,
                            cache_read_tokens: cache_read.map(|c| c as u64),
                            cache_write_tokens: None,
                        },
                    );
                }
                if let Some(reason) = v
                    .pointer("/candidates/0/finishReason")
                    .and_then(Value::as_str)
                {
                    self.completed = true;
                    self.push_delta(
                        &mut events,
                        ctx,
                        TurnDelta::Completed {
                            finish_reason: Some(reason.to_string()),
                        },
                    );
                }
            }
            Wire::Ollama => {
                self.push_str(
                    &mut events,
                    ctx,
                    value.pointer("/message/thinking").and_then(Value::as_str),
                    true,
                );
                self.push_str(
                    &mut events,
                    ctx,
                    value.pointer("/message/content").and_then(Value::as_str),
                    false,
                );
                if let Some(tool_calls) = value
                    .pointer("/message/tool_calls")
                    .and_then(Value::as_array)
                {
                    for (idx, tc) in tool_calls.iter().enumerate() {
                        let name = tc
                            .pointer("/function/name")
                            .and_then(Value::as_str)
                            .unwrap_or_default();
                        if name.is_empty() {
                            continue;
                        }
                        let call_id = tc
                            .get("id")
                            .and_then(Value::as_str)
                            .map(str::to_string)
                            .unwrap_or_else(|| format!("ollama_call_{}_{idx}", attempt_id));
                        let args_str = match tc
                            .pointer("/function/arguments")
                            .cloned()
                            .unwrap_or_else(|| serde_json::json!({}))
                        {
                            Value::String(s) => s,
                            other => other.to_string(),
                        };
                        self.push_delta(
                            &mut events,
                            ctx,
                            TurnDelta::ToolCall {
                                id: call_id.clone(),
                                name: Some(name.to_string()),
                                arguments_chunk: args_str,
                            },
                        );
                        self.push_delta(
                            &mut events,
                            ctx,
                            TurnDelta::ToolCallComplete { id: call_id },
                        );
                    }
                }
                if value.get("done").and_then(Value::as_bool) == Some(true) {
                    self.completed = true;
                    self.push_delta(
                        &mut events,
                        ctx,
                        TurnDelta::Usage {
                            input_tokens: count(&value, "/prompt_eval_count").unwrap_or(0) as u64,
                            output_tokens: count(&value, "/eval_count").unwrap_or(0) as u64,
                            cache_read_tokens: None,
                            cache_write_tokens: None,
                        },
                    );
                    self.push_delta(
                        &mut events,
                        ctx,
                        TurnDelta::Completed {
                            finish_reason: Some("stop".to_string()),
                        },
                    );
                }
            }
            Wire::Codex => {
                let kind = value.get("type").and_then(Value::as_str).unwrap_or("");
                if kind == "response.output_item.added"
                    && value.pointer("/item/type").and_then(Value::as_str) == Some("function_call")
                {
                    let item = &value["item"];
                    let out_idx = value.get("output_index").and_then(Value::as_u64);
                    let item_id = item.get("id").and_then(Value::as_str);
                    let call_id = self.resolve_codex_call_id(
                        item.get("call_id").and_then(Value::as_str),
                        item_id,
                        out_idx,
                    );
                    let name = item.get("name").and_then(Value::as_str).map(String::from);
                    if let Some(idx) = out_idx {
                        self.block_tools
                            .insert(idx, (call_id.clone(), name.clone()));
                    }
                    if let Some(iid) = item_id {
                        self.item_tools
                            .insert(iid.to_string(), (call_id.clone(), name.clone()));
                    }
                    self.push_delta(
                        &mut events,
                        ctx,
                        TurnDelta::ToolCall {
                            id: call_id,
                            name,
                            arguments_chunk: String::new(),
                        },
                    );
                } else if kind == "response.function_call_arguments.delta" {
                    if let Some(delta) = value.get("delta").and_then(Value::as_str) {
                        let call_id = self.resolve_codex_call_id(
                            value.get("call_id").and_then(Value::as_str),
                            value.get("item_id").and_then(Value::as_str),
                            value.get("output_index").and_then(Value::as_u64),
                        );
                        self.seen_arg_deltas.insert(call_id.clone());
                        self.push_delta(
                            &mut events,
                            ctx,
                            TurnDelta::ToolCall {
                                id: call_id,
                                name: value.get("name").and_then(Value::as_str).map(String::from),
                                arguments_chunk: delta.to_string(),
                            },
                        );
                    }
                } else if kind == "response.function_call_arguments.done"
                    || (kind == "response.output_item.done"
                        && value.pointer("/item/type").and_then(Value::as_str)
                            == Some("function_call"))
                {
                    let item = value.get("item").unwrap_or(&value);
                    let call_id = self.resolve_codex_call_id(
                        item.get("call_id").and_then(Value::as_str),
                        item.get("id")
                            .or_else(|| value.get("item_id"))
                            .and_then(Value::as_str),
                        value.get("output_index").and_then(Value::as_u64),
                    );
                    if !self.seen_arg_deltas.contains(&call_id) {
                        if let Some(args) = item
                            .get("arguments")
                            .and_then(Value::as_str)
                            .filter(|s| !s.is_empty())
                        {
                            self.seen_arg_deltas.insert(call_id.clone());
                            let name = item.get("name").and_then(Value::as_str).map(String::from);
                            self.push_delta(
                                &mut events,
                                ctx,
                                TurnDelta::ToolCall {
                                    id: call_id.clone(),
                                    name,
                                    arguments_chunk: args.to_string(),
                                },
                            );
                        }
                    }
                    if self.completed_tool_ids.insert(call_id.clone()) {
                        self.push_delta(
                            &mut events,
                            ctx,
                            TurnDelta::ToolCallComplete { id: call_id },
                        );
                    }
                } else if let Some(delta) = value.pointer("/delta").and_then(Value::as_str) {
                    if kind.contains("reasoning") {
                        self.push_str(&mut events, ctx, Some(delta), true);
                    } else if matches!(
                        kind,
                        "response.output_text.delta"
                            | "response.refusal.delta"
                            | "response.text.delta"
                    ) {
                        self.push_str(&mut events, ctx, Some(delta), false);
                    }
                }
                if value.get("type").and_then(Value::as_str) == Some("response.completed") {
                    self.completed = true;
                    let input = count(&value, "/response/usage/input_tokens").unwrap_or(0) as u64;
                    let output = count(&value, "/response/usage/output_tokens").unwrap_or(0) as u64;
                    let cache_read =
                        count(&value, "/response/usage/input_tokens_details/cached_tokens")
                            .or_else(|| {
                                count(
                                    &value,
                                    "/response/usage/prompt_tokens_details/cached_tokens",
                                )
                            })
                            .map(|c| c as u64);
                    self.push_delta(
                        &mut events,
                        ctx,
                        TurnDelta::Usage {
                            input_tokens: input,
                            output_tokens: output,
                            cache_read_tokens: cache_read,
                            cache_write_tokens: None,
                        },
                    );
                    self.push_delta(
                        &mut events,
                        ctx,
                        TurnDelta::Completed {
                            finish_reason: Some("stop".to_string()),
                        },
                    );
                }
            }
        }

        Ok(events)
    }
}
