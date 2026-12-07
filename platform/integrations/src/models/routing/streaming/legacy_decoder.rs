//! Incremental provider framing decoder for legacy provider events.

use super::types::{actual_model, count, event, Wire};
use crate::{ProviderEvent, ProviderEventType, TokenUsage, ToolCall};
use custos_contracts::DomainError;
use serde_json::Value;

use std::collections::HashMap;

#[derive(Default)]
pub(crate) struct Decoder {
    pub(crate) model: Option<String>,
    pub(crate) text: String,
    pub(crate) input: Option<usize>,
    pub(crate) output: Option<usize>,
    pub(crate) cached_read: Option<usize>,
    pub(crate) cache_write: Option<usize>,
    pub(crate) completed: bool,
    openai_tool_meta: HashMap<usize, (String, String)>,
    claude_tool_meta: HashMap<usize, (String, String)>,
}

impl Decoder {
    pub(crate) fn completion(self, id: &str) -> ProviderEvent {
        let mut event = ProviderEvent::completed(
            id,
            Some(self.text),
            Some(TokenUsage {
                input_tokens: self.input,
                output_tokens: self.output,
                cached_read_tokens: self.cached_read,
                cache_write_tokens: self.cache_write,
            }),
        );
        event.model_id = self.model;
        event.tokens_used = self
            .input
            .zip(self.output)
            .map(|(a, b)| a.saturating_add(b));
        event
    }

    pub(crate) fn decode(
        &mut self,
        id: &str,
        wire: Wire,
        data: &str,
    ) -> Result<Vec<ProviderEvent>, DomainError> {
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
        let mut events = vec![];
        let previous_usage = (self.input, self.output, self.cached_read, self.cache_write);
        self.model = actual_model(wire, &value).or(self.model.take());

        match wire {
            Wire::OpenAi => {
                if let Some(text) = value
                    .pointer("/choices/0/delta/content")
                    .and_then(Value::as_str)
                {
                    self.text.push_str(text);
                    events.push(ProviderEvent::chunk(id, text));
                }
                if value
                    .pointer("/choices/0/delta/reasoning_content")
                    .is_some()
                {
                    events.push(event(id, ProviderEventType::Thinking, None));
                }
                self.input = count(&value, "/usage/prompt_tokens").or(self.input);
                self.output = count(&value, "/usage/completion_tokens").or(self.output);
                self.cached_read = count(&value, "/usage/prompt_tokens_details/cached_tokens")
                    .or(self.cached_read);
                if value
                    .pointer("/choices/0/finish_reason")
                    .is_some_and(|v| !v.is_null())
                {
                    self.completed = true;
                }
                if let Some(calls) = value
                    .pointer("/choices/0/delta/tool_calls")
                    .and_then(Value::as_array)
                {
                    for (pos, call) in calls.iter().enumerate() {
                        let idx = call
                            .get("index")
                            .and_then(Value::as_u64)
                            .map(|v| v as usize)
                            .unwrap_or(pos);
                        let entry = self
                            .openai_tool_meta
                            .entry(idx)
                            .or_insert_with(|| (format!("call-{idx}"), "tool".into()));
                        if let Some(cid) = call
                            .get("id")
                            .and_then(Value::as_str)
                            .filter(|s| !s.is_empty())
                        {
                            entry.0 = cid.to_string();
                        }
                        if let Some(fname) = call
                            .pointer("/function/name")
                            .and_then(Value::as_str)
                            .filter(|s| !s.is_empty())
                        {
                            entry.1 = fname.to_string();
                        }
                        let (resolved_id, resolved_name) = entry.clone();
                        let mut e = event(id, ProviderEventType::ToolCall, None);
                        e.tool_calls = Some(vec![ToolCall {
                            call_id: resolved_id,
                            name: resolved_name,
                            arguments: serde_json::json!({"partial_json":call.pointer("/function/arguments")}),
                        }]);
                        events.push(e);
                    }
                }
            }
            Wire::Claude => {
                let kind = value.get("type").and_then(Value::as_str).unwrap_or("");
                if kind == "content_block_delta" {
                    if let Some(text) =
                        value
                            .pointer("/delta/text")
                            .and_then(Value::as_str)
                            .filter(|_| {
                                value.pointer("/delta/type").and_then(Value::as_str)
                                    == Some("text_delta")
                            })
                    {
                        self.text.push_str(text);
                        events.push(ProviderEvent::chunk(id, text));
                    }
                    if value.pointer("/delta/type").and_then(Value::as_str)
                        == Some("thinking_delta")
                    {
                        events.push(event(id, ProviderEventType::Thinking, None));
                    }
                }
                if kind == "content_block_delta"
                    && value.pointer("/delta/type").and_then(Value::as_str)
                        == Some("input_json_delta")
                {
                    let idx = value.get("index").and_then(Value::as_u64).unwrap_or(0) as usize;
                    let (resolved_id, resolved_name) = self
                        .claude_tool_meta
                        .get(&idx)
                        .cloned()
                        .unwrap_or_else(|| (format!("block-{idx}"), "tool".into()));
                    let mut e = event(id, ProviderEventType::ToolCall, None);
                    e.tool_calls = Some(vec![ToolCall {
                        call_id: resolved_id,
                        name: resolved_name,
                        arguments: serde_json::json!({"partial_json":value.pointer("/delta/partial_json")}),
                    }]);
                    events.push(e);
                }
                if kind == "content_block_start"
                    && value.pointer("/content_block/type").and_then(Value::as_str)
                        == Some("tool_use")
                {
                    let block = &value["content_block"];
                    let idx = value.get("index").and_then(Value::as_u64).unwrap_or(0) as usize;
                    let cid: String = block["id"]
                        .as_str()
                        .map(str::to_string)
                        .unwrap_or_else(|| format!("block-{idx}"));
                    let fname: String = block["name"].as_str().unwrap_or("tool").into();
                    self.claude_tool_meta
                        .insert(idx, (cid.clone(), fname.clone()));
                    let mut e = event(id, ProviderEventType::ToolCall, None);
                    e.tool_calls = Some(vec![ToolCall {
                        call_id: cid,
                        name: fname,
                        arguments: block["input"].clone(),
                    }]);
                    events.push(e);
                }
                self.input = count(&value, "/message/usage/input_tokens")
                    .or(count(&value, "/usage/input_tokens"))
                    .or(self.input);
                self.output = count(&value, "/usage/output_tokens")
                    .or(count(&value, "/message/usage/output_tokens"))
                    .or(self.output);
                self.cached_read = count(&value, "/message/usage/cache_read_input_tokens")
                    .or(count(&value, "/usage/cache_read_input_tokens"))
                    .or(self.cached_read);
                self.cache_write = count(&value, "/message/usage/cache_creation_input_tokens")
                    .or(count(&value, "/usage/cache_creation_input_tokens"))
                    .or(self.cache_write);
                if kind == "message_stop" {
                    self.completed = true;
                }
            }
            Wire::Codex => {
                let kind = value["type"].as_str().unwrap_or("");
                if matches!(
                    kind,
                    "response.output_text.delta" | "response.refusal.delta"
                ) {
                    if let Some(text) = value["delta"].as_str() {
                        self.text.push_str(text);
                        events.push(ProviderEvent::chunk(id, text));
                    }
                }
                if kind == "response.reasoning_summary_text.delta" {
                    events.push(event(
                        id,
                        ProviderEventType::ReasoningSummary,
                        value["delta"].as_str().map(str::to_string),
                    ));
                }
                if kind == "response.function_call_arguments.delta" {
                    let mut e = event(id, ProviderEventType::ToolCall, None);
                    e.tool_calls = Some(vec![ToolCall {
                        call_id: value["item_id"].as_str().unwrap_or("tool").into(),
                        name: value["name"].as_str().unwrap_or("tool").into(),
                        arguments: serde_json::json!({"partial_json":value["delta"]}),
                    }]);
                    events.push(e);
                }
                if kind == "response.function_call_arguments.done"
                    || (kind == "response.output_item.done"
                        && value.pointer("/item/type").and_then(Value::as_str)
                            == Some("function_call"))
                {
                    let item = value.get("item").unwrap_or(&value);
                    let arguments = item["arguments"]
                        .as_str()
                        .and_then(|text| serde_json::from_str::<Value>(text).ok())
                        .unwrap_or_else(|| serde_json::json!({"invalid_json":true}));
                    let mut e = event(id, ProviderEventType::ToolCall, None);
                    e.tool_calls = Some(vec![ToolCall {
                        call_id: item["call_id"]
                            .as_str()
                            .or_else(|| item["item_id"].as_str())
                            .unwrap_or("tool")
                            .into(),
                        name: item["name"].as_str().unwrap_or("tool").into(),
                        arguments,
                    }]);
                    events.push(e);
                }
                if kind == "response.completed" {
                    self.completed = true;
                    self.input = count(&value, "/response/usage/input_tokens");
                    self.output = count(&value, "/response/usage/output_tokens");
                    self.cached_read =
                        count(&value, "/response/usage/input_tokens_details/cached_tokens")
                            .or_else(|| {
                                count(
                                    &value,
                                    "/response/usage/prompt_tokens_details/cached_tokens",
                                )
                            })
                            .or(self.cached_read);
                    let canonical = value
                        .pointer("/response/output")
                        .and_then(Value::as_array)
                        .map(|items| {
                            items
                                .iter()
                                .filter_map(|i| i.get("content").and_then(Value::as_array))
                                .flatten()
                                .filter(|c| {
                                    matches!(c["type"].as_str(), Some("output_text" | "refusal"))
                                })
                                .filter_map(|c| {
                                    c.get("text")
                                        .or_else(|| c.get("refusal"))
                                        .and_then(Value::as_str)
                                })
                                .collect::<String>()
                        });
                    if let Some(text) = canonical.filter(|t| !t.is_empty()) {
                        self.text = text;
                    }
                }
            }
            Wire::Ollama => {
                if let Some(text) = value.pointer("/message/content").and_then(Value::as_str) {
                    self.text.push_str(text);
                    events.push(ProviderEvent::chunk(id, text));
                }
                if value
                    .pointer("/message/thinking")
                    .and_then(Value::as_str)
                    .is_some_and(|v| !v.is_empty())
                {
                    events.push(event(id, ProviderEventType::Thinking, None));
                }
                if let Some(calls) = value
                    .pointer("/message/tool_calls")
                    .and_then(Value::as_array)
                {
                    let parsed: Vec<ToolCall> = calls
                        .iter()
                        .enumerate()
                        .filter_map(|(idx, call)| {
                            let name = call.pointer("/function/name").and_then(Value::as_str)?;
                            let arguments = call
                                .pointer("/function/arguments")
                                .cloned()
                                .unwrap_or_else(|| serde_json::json!({}));
                            Some(ToolCall {
                                call_id: call
                                    .get("id")
                                    .and_then(Value::as_str)
                                    .map(str::to_string)
                                    .unwrap_or_else(|| format!("ollama-{idx}")),
                                name: name.to_string(),
                                arguments,
                            })
                        })
                        .collect();
                    if !parsed.is_empty() {
                        let mut e = event(id, ProviderEventType::ToolCall, None);
                        e.tool_calls = Some(parsed);
                        events.push(e);
                    }
                }
                self.input = count(&value, "/prompt_eval_count").or(self.input);
                self.output = count(&value, "/eval_count").or(self.output);
                if value["done"].as_bool() == Some(true) {
                    self.completed = true;
                }
            }
            Wire::Google => {
                let v = value.get("response").unwrap_or(&value);
                if let Some(parts) = v
                    .pointer("/candidates/0/content/parts")
                    .and_then(Value::as_array)
                {
                    for part in parts {
                        if part["thought"].as_bool() == Some(true) {
                            events.push(event(id, ProviderEventType::Thinking, None));
                        } else if let Some(fc) = part.get("functionCall") {
                            let name = fc["name"].as_str().unwrap_or_default().to_string();
                            if !name.is_empty() {
                                let args = fc
                                    .get("args")
                                    .cloned()
                                    .unwrap_or_else(|| serde_json::json!({}));
                                let call_id = fc
                                    .get("id")
                                    .and_then(Value::as_str)
                                    .map(str::to_string)
                                    .unwrap_or_else(|| custos_contracts::new_id("gcall"));
                                let tc = ToolCall {
                                    call_id,
                                    name,
                                    arguments: args,
                                };
                                let mut e = event(id, ProviderEventType::ToolCall, None);
                                e.tool_calls = Some(vec![tc]);
                                events.push(e);
                            }
                        } else if let Some(text) = part["text"].as_str() {
                            self.text.push_str(text);
                            events.push(ProviderEvent::chunk(id, text));
                        }
                    }
                }
                self.input = count(v, "/usageMetadata/promptTokenCount").or(self.input);
                self.output = count(v, "/usageMetadata/candidatesTokenCount").or(self.output);
                self.cached_read =
                    count(v, "/usageMetadata/cachedContentTokenCount").or(self.cached_read);
                if v.pointer("/candidates/0/finishReason").is_some() {
                    self.completed = true;
                }
            }
        }
        if previous_usage != (self.input, self.output, self.cached_read, self.cache_write) {
            let mut usage = event(id, ProviderEventType::Usage, None);
            usage.usage = Some(TokenUsage {
                input_tokens: self.input,
                output_tokens: self.output,
                cached_read_tokens: self.cached_read,
                cache_write_tokens: self.cache_write,
            });
            events.push(usage);
        }
        if self.text.len() > 2 * 1024 * 1024 {
            return Err(DomainError::Validation(
                "Provider output exceeded limit".into(),
            ));
        }
        Ok(events)
    }
}

pub fn unary_completion(id: &str, wire: Wire, value: &Value) -> Result<ProviderEvent, DomainError> {
    if value.get("error").is_some() {
        return Err(DomainError::Validation("Provider reported failure".into()));
    }
    let v = value.get("response").unwrap_or(value);
    let (text, input, output, cached_read, cache_write) = match wire {
        Wire::OpenAi => (
            v.pointer("/choices/0/message/content")
                .and_then(Value::as_str)
                .map(str::to_string),
            count(v, "/usage/prompt_tokens"),
            count(v, "/usage/completion_tokens"),
            count(v, "/usage/prompt_tokens_details/cached_tokens"),
            None,
        ),
        Wire::Claude => (
            v["content"].as_array().map(|blocks| {
                blocks
                    .iter()
                    .filter(|b| b["type"] == "text")
                    .filter_map(|b| b["text"].as_str())
                    .collect::<String>()
            }),
            count(v, "/usage/input_tokens"),
            count(v, "/usage/output_tokens"),
            count(v, "/usage/cache_read_input_tokens"),
            count(v, "/usage/cache_creation_input_tokens"),
        ),
        Wire::Ollama => (
            v.pointer("/message/content")
                .and_then(Value::as_str)
                .map(str::to_string),
            count(v, "/prompt_eval_count"),
            count(v, "/eval_count"),
            None,
            None,
        ),
        Wire::Google => (
            v.pointer("/candidates/0/content/parts")
                .and_then(Value::as_array)
                .map(|parts| {
                    parts
                        .iter()
                        .filter(|p| p["thought"].as_bool() != Some(true))
                        .filter_map(|p| p["text"].as_str())
                        .collect::<String>()
                }),
            count(v, "/usageMetadata/promptTokenCount"),
            count(v, "/usageMetadata/candidatesTokenCount"),
            count(v, "/usageMetadata/cachedContentTokenCount"),
            None,
        ),
        Wire::Codex => (
            v["output"].as_array().map(|items| {
                items
                    .iter()
                    .filter_map(|i| i["content"].as_array())
                    .flatten()
                    .filter(|c| matches!(c["type"].as_str(), Some("output_text" | "refusal")))
                    .filter_map(|c| c["text"].as_str().or_else(|| c["refusal"].as_str()))
                    .collect::<String>()
            }),
            count(v, "/usage/input_tokens"),
            count(v, "/usage/output_tokens"),
            count(v, "/usage/input_tokens_details/cached_tokens")
                .or_else(|| count(v, "/usage/prompt_tokens_details/cached_tokens")),
            None,
        ),
    };
    let text = text
        .filter(|t| !t.is_empty())
        .ok_or_else(|| DomainError::Validation("Provider returned no answer".into()))?;
    let mut event = ProviderEvent::completed(
        id,
        Some(text),
        Some(TokenUsage {
            input_tokens: input,
            output_tokens: output,
            cached_read_tokens: cached_read,
            cache_write_tokens: cache_write,
        }),
    );
    event.model_id = actual_model(wire, v);
    event.tokens_used = input.zip(output).map(|(a, b)| a.saturating_add(b));
    Ok(event)
}
