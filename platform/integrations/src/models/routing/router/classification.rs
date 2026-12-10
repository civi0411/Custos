use crate::ProviderRequest;
use custos_contracts::DomainError;

use super::catalog::find_by_model;

/// Determines the provider service type from a given model identifier.
pub fn classify_provider(model: &str) -> &'static str {
    let m = model.trim().to_lowercase();
    if m.starts_with("native:") {
        return "native-local";
    }
    if m.starts_with("ollama/") || m.starts_with("local/") || m.starts_with("local:") {
        return "local";
    }
    if m.starts_with("lmstudio/") || m == "lmstudio" {
        return "lmstudio";
    }
    if m.starts_with("copilot/") {
        return "copilot";
    }
    if m.starts_with("gemini-oauth/") {
        return "gemini-oauth";
    }
    if m.starts_with("antigravity/") {
        return "antigravity";
    }
    if let Some((_, service)) = find_by_model(&m) {
        return service;
    }
    if m.starts_with("gpt-")
        || m.starts_with("o1")
        || m.starts_with("o3")
        || m.starts_with("o4")
        || m.starts_with("chatgpt")
        || m.starts_with("text-embedding")
        || m == "openai"
        || m == "openai-codex"
        || m == "codex"
    {
        "openai"
    } else if m.starts_with("claude-") || m == "anthropic" {
        "anthropic"
    } else if m.starts_with("gemini-") || m == "google" || m == "gemini" {
        "gemini"
    } else if m.starts_with("deepseek-") || m == "deepseek" {
        "deepseek"
    } else if m.starts_with("llama")
        || m.starts_with("qwen")
        || m.starts_with("mistral")
        || m == "local"
        || m == "ollama"
    {
        "local"
    } else if m.contains("claude") {
        "anthropic"
    } else if m.contains("gemini") {
        "gemini"
    } else if m.contains("deepseek") {
        "deepseek"
    } else {
        "openai"
    }
}

/// True when an OpenAI-family model uses reasoning tokens and rejects arbitrary `temperature` / `max_tokens`.
pub(crate) fn is_openai_reasoning_family(model: &str) -> bool {
    let lower = model.trim().to_ascii_lowercase();
    let bare = lower.rsplit('/').next().unwrap_or(&lower);
    bare.starts_with("o1")
        || bare.starts_with("o3")
        || bare.starts_with("o4")
        || bare.starts_with("gpt-5")
        || bare.starts_with("gpt-6")
}

/// True when a `/chat/completions` endpoint model accepts the `reasoning_effort` field without 400 error.
pub(crate) fn supports_chat_reasoning_effort(service: &str, model: &str) -> bool {
    if is_openai_reasoning_family(model) {
        return true;
    }
    let lower = model.trim().to_ascii_lowercase();
    let bare = lower.rsplit('/').next().unwrap_or(&lower);
    bare.contains("reasoner")
        || bare.contains("deepseek-r1")
        || bare.starts_with("qwq")
        || bare.starts_with("qwen3")
        || bare.starts_with("grok-3-mini")
        || bare.starts_with("grok-4")
        || service == "openrouter"
}

/// Maps `reasoning_effort` to Anthropic Claude `budget_tokens` on thinking-capable Claude 3.7 / Claude 4 models.
pub(crate) fn anthropic_thinking_budget(model: &str, effort: Option<&str>) -> Option<usize> {
    let effort = effort?.trim().to_ascii_lowercase();
    if matches!(effort.as_str(), "" | "none") {
        return None;
    }
    let lower = model.trim().to_ascii_lowercase();
    let supports = lower.contains("claude-3-7")
        || lower.contains("claude-3.7")
        || lower.contains("claude-sonnet-4")
        || lower.contains("claude-opus-4")
        || lower.contains("claude-haiku-4")
        || lower.contains("claude-4");
    if !supports {
        return None;
    }
    Some(match effort.as_str() {
        "minimal" | "extra-low" | "low" => 4_096,
        "medium" => 10_000,
        "high" => 16_000,
        "xhigh" | "max" | "ultra" => 24_000,
        _ => 8_192,
    })
}

pub(crate) fn clamp_responses_effort(model: &str, effort: &str) -> String {
    let lower_effort = effort.trim().to_ascii_lowercase();
    let lower_model = model.trim().to_ascii_lowercase();
    if lower_model.contains("gpt-6") {
        return lower_effort;
    }
    match lower_effort.as_str() {
        "minimal" | "extra-low" => "low".to_string(),
        "xhigh" | "max" | "ultra" if !lower_model.contains("gpt-5") => "high".to_string(),
        "max" | "ultra" => "high".to_string(),
        _ => lower_effort,
    }
}

fn extract_message_text(msg: &serde_json::Value) -> String {
    match msg.get("content") {
        Some(serde_json::Value::String(s)) => s.clone(),
        Some(serde_json::Value::Array(blocks)) => blocks
            .iter()
            .filter_map(|b| b.get("text").and_then(|t| t.as_str()))
            .collect::<Vec<_>>()
            .join("\n"),
        _ => String::new(),
    }
}

/// Builds OpenAI-compatible `messages` array, preferring non-empty multi-turn `req.messages`.
pub(crate) fn build_ollama_chat_payload(
    clean_model: &str,
    req: &ProviderRequest,
    stream: bool,
) -> serde_json::Value {
    let mut options = serde_json::Map::new();
    if let Some(v) = req.temperature {
        options.insert("temperature".into(), serde_json::json!(v));
    }
    if let Some(v) = req.max_tokens {
        options.insert("num_predict".into(), serde_json::json!(v));
    }
    let messages = build_chat_messages(req);
    let mut payload = serde_json::json!({
        "model": clean_model,
        "messages": messages,
        "stream": stream,
        "options": options
    });
    if let Some(effort) = req
        .reasoning_effort
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        payload["think"] = serde_json::json!(effort != "none");
    }
    if let Some(tools) = req.tools.as_ref().filter(|t| !t.is_empty()) {
        payload["tools"] = serde_json::json!(tools);
    }
    if let Some(spec) = &req.response_format {
        match spec {
            custos_contracts::StructuredOutputSpec::JsonObject => {
                payload["format"] = serde_json::json!("json");
            }
            custos_contracts::StructuredOutputSpec::JsonSchema { schema, .. } => {
                payload["format"] = schema.clone();
            }
        }
        // Disable repetition penalty so GBNF grammar tokens are not suppressed.
        payload["options"]["repeat_penalty"] = serde_json::json!(1.0);
    }
    payload
}

pub(crate) fn build_chat_messages(req: &ProviderRequest) -> Vec<serde_json::Value> {
    if let Some(msgs) = req.messages.as_ref().filter(|m| !m.is_empty()) {
        let has_system = msgs
            .iter()
            .any(|m| m.get("role").and_then(|r| r.as_str()) == Some("system"));
        let mut out = Vec::with_capacity(msgs.len() + 1);
        if !has_system {
            if let Some(sys) = req
                .system
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                out.push(serde_json::json!({"role": "system", "content": sys}));
            }
        }
        out.extend(msgs.iter().cloned());
        return out;
    }
    let mut out = Vec::new();
    if let Some(sys) = req
        .system
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        out.push(serde_json::json!({"role": "system", "content": sys}));
    }
    out.push(serde_json::json!({"role": "user", "content": req.prompt}));
    out
}

/// Builds Anthropic `/v1/messages` `messages` array and extracted `system` string,
/// normalizing any OpenAI-style `tool` / `tool_calls` multi-turn entries cleanly.
pub(crate) fn build_anthropic_messages_and_system(
    req: &ProviderRequest,
) -> (Vec<serde_json::Value>, Option<String>) {
    let explicit_sys = req
        .system
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let Some(msgs) = req.messages.as_ref().filter(|m| !m.is_empty()) else {
        return (
            vec![serde_json::json!({"role": "user", "content": req.prompt})],
            explicit_sys,
        );
    };

    let mut sys_parts = Vec::new();
    if let Some(s) = explicit_sys {
        sys_parts.push(s);
    }
    let mut out = Vec::with_capacity(msgs.len());
    for msg in msgs {
        let role = msg.get("role").and_then(|r| r.as_str()).unwrap_or("user");
        if role == "system" {
            let text = extract_message_text(msg);
            if !text.trim().is_empty() && sys_parts.is_empty() {
                sys_parts.push(text);
            }
            continue;
        }
        if role == "tool" {
            let tool_use_id = msg
                .get("tool_call_id")
                .and_then(|v| v.as_str())
                .unwrap_or("call_0");
            out.push(serde_json::json!({
                "role": "user",
                "content": [{
                    "type": "tool_result",
                    "tool_use_id": tool_use_id,
                    "content": extract_message_text(msg),
                }]
            }));
            continue;
        }
        if role == "assistant" {
            if let Some(calls) = msg
                .get("tool_calls")
                .and_then(|v| v.as_array())
                .filter(|c| !c.is_empty())
            {
                let mut blocks = Vec::new();
                let text = extract_message_text(msg);
                if !text.trim().is_empty() {
                    blocks.push(serde_json::json!({"type": "text", "text": text}));
                }
                for call in calls {
                    let f = call.get("function").unwrap_or(call);
                    let id = call.get("id").and_then(|v| v.as_str()).unwrap_or("call_0");
                    let name = f.get("name").and_then(|v| v.as_str()).unwrap_or("tool");
                    let input = match f.get("arguments") {
                        Some(serde_json::Value::String(s)) => {
                            serde_json::from_str(s).unwrap_or_else(|_| serde_json::json!({}))
                        }
                        Some(v) => v.clone(),
                        None => serde_json::json!({}),
                    };
                    blocks.push(serde_json::json!({
                        "type": "tool_use",
                        "id": id,
                        "name": name,
                        "input": input,
                    }));
                }
                out.push(serde_json::json!({"role": "assistant", "content": blocks}));
                continue;
            }
        }
        out.push(msg.clone());
    }
    if out.is_empty() {
        out.push(serde_json::json!({"role": "user", "content": req.prompt}));
    }
    let final_sys = (!sys_parts.is_empty()).then(|| sys_parts.join("\n\n"));
    (out, final_sys)
}

/// Converts OpenAI/generic tool schemas into Anthropic `/v1/messages` tool declarations with trailing `cache_control`.
pub(crate) fn build_anthropic_tools(tools: &[serde_json::Value]) -> Vec<serde_json::Value> {
    let mut anthropic_tools: Vec<serde_json::Value> = tools
        .iter()
        .filter_map(|t| {
            let f = t.get("function").unwrap_or(t);
            let name = f.get("name")?.as_str()?;
            Some(serde_json::json!({
                "name": name,
                "description": f.get("description").and_then(|d| d.as_str()).unwrap_or(""),
                "input_schema": f.get("parameters").cloned().unwrap_or_else(|| serde_json::json!({"type": "object", "properties": {}})),
            }))
        })
        .collect();
    if let Some(last_tool) = anthropic_tools.last_mut() {
        last_tool["cache_control"] = serde_json::json!({ "type": "ephemeral" });
    }
    anthropic_tools
}

/// Applies Anthropic-dialect `cache_control` breakpoints when supported by `(service, model)`.
pub(crate) fn maybe_apply_cache_breakpoints(
    service: &str,
    model: &str,
    payload: &mut serde_json::Value,
) {
    let use_breakpoints = crate::cache_semantics::CacheSemantics::for_model(service, model)
        .uses_explicit_breakpoints()
        || (matches!(service, "openrouter" | "litellm")
            && (model.starts_with("anthropic/") || model.to_ascii_lowercase().contains("claude")));
    if use_breakpoints {
        crate::cache_semantics::apply_chat_payload_breakpoints(payload);
    }
}

pub(crate) fn responses_payload(req: &ProviderRequest, model: &str) -> serde_json::Value {
    let mut sys_override: Option<String> = None;
    let input: Vec<serde_json::Value> =
        if let Some(msgs) = req.messages.as_ref().filter(|m| !m.is_empty()) {
            let mut items = Vec::with_capacity(msgs.len());
            for msg in msgs {
                if msg.get("type").is_some() && msg.get("role").is_none() {
                    items.push(msg.clone());
                    continue;
                }
                let role = msg.get("role").and_then(|r| r.as_str()).unwrap_or("user");
                match role {
                    "system" => {
                        let t = extract_message_text(msg);
                        if !t.trim().is_empty() && sys_override.is_none() {
                            sys_override = Some(t);
                        }
                    }
                    "tool" => {
                        let call_id = msg
                            .get("tool_call_id")
                            .and_then(|v| v.as_str())
                            .unwrap_or("call_0");
                        items.push(serde_json::json!({
                            "type": "function_call_output",
                            "call_id": call_id,
                            "output": extract_message_text(msg),
                        }));
                    }
                    "assistant" => {
                        let text = extract_message_text(msg);
                        if !text.is_empty() {
                            items.push(serde_json::json!({
                                "role": "assistant",
                                "content": [{"type": "output_text", "text": text}]
                            }));
                        }
                        if let Some(calls) = msg.get("tool_calls").and_then(|v| v.as_array()) {
                            for call in calls {
                                let f = call.get("function").unwrap_or(call);
                                let call_id =
                                    call.get("id").and_then(|v| v.as_str()).unwrap_or("call_0");
                                let name = f.get("name").and_then(|v| v.as_str()).unwrap_or("tool");
                                let args = match f.get("arguments") {
                                    Some(serde_json::Value::String(s)) => s.clone(),
                                    Some(v) => v.to_string(),
                                    None => "{}".to_string(),
                                };
                                items.push(serde_json::json!({
                                    "type": "function_call",
                                    "call_id": call_id,
                                    "name": name,
                                    "arguments": args,
                                }));
                            }
                        }
                    }
                    _ => {
                        items.push(serde_json::json!({
                            "role": "user",
                            "content": [{"type": "input_text", "text": extract_message_text(msg)}]
                        }));
                    }
                }
            }
            if items.is_empty() {
                vec![serde_json::json!({
                    "role": "user",
                    "content": [{"type": "input_text", "text": req.prompt}]
                })]
            } else {
                items
            }
        } else {
            vec![serde_json::json!({
                "role": "user",
                "content": [{
                    "type": "input_text",
                    "text": req.prompt
                }]
            })]
        };

    let instructions = req
        .system
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or(sys_override.as_deref())
        .unwrap_or("You are a helpful assistant.");
    let mut payload = serde_json::json!({
        "model": model,
        "input": input,
        "instructions": instructions,
        "store": false,
        "stream": true
    });
    if let Some(cache_key) = req
        .prompt_cache_key
        .as_deref()
        .map(str::trim)
        .filter(|k| !k.is_empty())
    {
        payload["prompt_cache_key"] = serde_json::json!(cache_key);
    }
    if let Some(effort) = req
        .reasoning_effort
        .as_deref()
        .filter(|s| !s.is_empty() && *s != "none")
    {
        let clamped = clamp_responses_effort(model, effort);
        payload["reasoning"] = serde_json::json!({
            "effort": clamped,
            "summary": "auto"
        });
    }
    if let Some(tools) = req.tools.as_ref().filter(|t| !t.is_empty()) {
        let responses_tools: Vec<serde_json::Value> = tools
            .iter()
            .filter_map(|t| {
                let f = t.get("function").unwrap_or(t);
                let name = f.get("name")?.as_str()?;
                Some(serde_json::json!({
                    "type": "function",
                    "name": name,
                    "description": f.get("description").and_then(|d| d.as_str()).unwrap_or(""),
                    "parameters": f.get("parameters").cloned().unwrap_or_else(|| serde_json::json!({"type": "object", "properties": {}})),
                }))
            })
            .collect();
        if !responses_tools.is_empty() {
            payload["tools"] = serde_json::json!(responses_tools);
        }
    }
    payload
}

/// Formats non-success provider API errors, decorating known credit/quota balance issues
/// with actionable instructions.
pub fn format_provider_error(
    status: reqwest::StatusCode,
    body: &str,
    provider_label: &str,
) -> String {
    if provider_label == "OpenAI"
        && (body.contains("credit_balance_exhausted") || body.contains("insufficient_quota"))
    {
        "OpenAI API error 429 (credit_balance_exhausted): You have no prepaid API credits remaining on your OpenAI Platform organization.\n\n\
        Note: ChatGPT Plus subscription ($20/mo) only covers web/app ChatGPT and does NOT cover OpenAI Platform Developer API usage. \
        Please add credits ($5+) at https://platform.openai.com/settings/organization/billing/ or switch to Google Gemini (free tier) / Ollama.".to_string()
    } else {
        format!("{provider_label} API error {status}: {body}")
    }
}

/// Parses SSE event stream returned by ChatGPT Codex responses endpoint
/// (`https://chatgpt.com/backend-api/codex/responses`).
pub fn parse_codex_sse_stream(raw: &str) -> Result<(String, usize), DomainError> {
    let mut content = String::new();
    let mut tokens_used: Option<usize> = None;
    let mut completed = false;

    for line in raw.lines() {
        let line = line.trim();
        if let Some(json_str) = line.strip_prefix("data: ") {
            if json_str == "[DONE]" {
                break;
            }
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(json_str) {
                if matches!(
                    val.get("type").and_then(|t| t.as_str()),
                    Some("error" | "response.failed" | "response.incomplete")
                ) {
                    let message = val
                        .pointer("/error/message")
                        .or_else(|| val.pointer("/response/error/message"))
                        .or_else(|| val.get("message"))
                        .and_then(|m| m.as_str())
                        .unwrap_or("Response failed or incomplete");
                    return Err(DomainError::Validation(format!(
                        "ChatGPT Codex stream error: {message}"
                    )));
                }
                completed |= val.get("type").and_then(|t| t.as_str()) == Some("response.completed");
                if let Some(delta) = val.get("delta").and_then(|d| d.as_str()) {
                    content.push_str(delta);
                }
                if let Some(usage) = val.get("response").and_then(|r| r.get("usage")) {
                    if let Some(total) = usage.get("total_tokens").and_then(|t| t.as_u64()) {
                        tokens_used = Some(total as usize);
                    }
                } else if let Some(total) = val
                    .get("usage")
                    .and_then(|u| u.get("total_tokens"))
                    .and_then(|t| t.as_u64())
                {
                    tokens_used = Some(total as usize);
                }
            }
        }
    }

    if !completed {
        return Err(DomainError::Validation(
            "ChatGPT Codex stream ended before completion".into(),
        ));
    }
    if content.is_empty() {
        return Err(DomainError::Validation(
            "ChatGPT Codex returned an empty stream response".into(),
        ));
    }

    let resolved_tokens = tokens_used.unwrap_or_else(|| (content.len() / 4).max(1));
    Ok((content, resolved_tokens))
}
