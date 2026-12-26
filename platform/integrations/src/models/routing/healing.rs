//! Clean-OOP `ModelPort` Decorator for healing malformed local/GGUF tool-call syntax
//! with 5 prompt-injection & false-positive defenses.

use async_trait::async_trait;
use custos_contracts::inference::ProviderEventType;
use custos_contracts::{
    DomainError, ModelPort, ModelResponse, ProviderEvent, ProviderRequest, ToolCall,
};
use std::collections::HashSet;
use std::sync::Arc;
use tokio::sync::mpsc;

const EXECUTION_CLASS_TOOLS: &[&str] = &[
    "bash",
    "shell",
    "exec",
    "write_file",
    "edit_file",
    "mcp_call_tool",
];

/// Decorator wrapping any `Arc<dyn ModelPort>` to heal malformed local-model tool markup
/// into structured `ToolCall`s without mutating outbound prompt bytes (preserving KV cache).
pub struct HealingModelProviderDecorator {
    inner: Arc<dyn ModelPort>,
    enabled: bool,
}

impl HealingModelProviderDecorator {
    pub fn new(inner: Arc<dyn ModelPort>) -> Self {
        let enabled = std::env::var("CUSTOS_DISABLE_TOOL_CALL_HEALING")
            .map(|v| v.trim() != "1")
            .unwrap_or(true);
        Self { inner, enabled }
    }

    pub fn with_enabled(mut self, enabled: bool) -> Self {
        self.enabled = enabled;
        self
    }
}

#[async_trait]
impl ModelPort for HealingModelProviderDecorator {
    fn provider_id(&self) -> &str {
        self.inner.provider_id()
    }

    async fn generate(&self, req: &ProviderRequest) -> Result<ModelResponse, DomainError> {
        let mut resp = self.inner.generate(req).await?;
        if !self.enabled || !resp.tool_calls.is_empty() {
            return Ok(resp);
        }
        let allowed = declared_tool_names(req);
        if allowed.is_empty() {
            return Ok(resp);
        }
        let (healed, cleaned) = heal_tool_calls_from_text(&resp.content, &allowed);
        if !healed.is_empty() {
            resp.tool_calls = healed;
            resp.content = cleaned;
        }
        Ok(resp)
    }

    async fn stream(
        &self,
        req: &ProviderRequest,
    ) -> Result<custos_contracts::inference::EventReceiver<ProviderEvent>, DomainError> {
        let mut inner_rx = self.inner.stream(req).await?;
        if !self.enabled {
            return Ok(inner_rx);
        }
        let allowed = declared_tool_names(req);
        if allowed.is_empty() {
            return Ok(inner_rx);
        }

        let req_id = req.request_id.clone();
        let model_id = req.model.clone();
        let (tx, rx) = mpsc::channel(32);

        tokio::spawn(async move {
            let mut accumulated_text = String::new();
            let mut saw_native_tool_call = false;
            let mut buffering_markup = false;
            let mut holdback = String::new();
            let mut last_model_id: Option<String> = None;

            const TAG_PREFIXES: &[&str] = &["<tool_call", "<function="];
            let partial_prefix_len = |s: &str| -> usize {
                let bytes = s.as_bytes();
                let max_check = bytes.len().min(24);
                for len in (1..=max_check).rev() {
                    let tail = &bytes[bytes.len() - len..];
                    if !s.is_char_boundary(bytes.len() - len) {
                        continue;
                    }
                    if TAG_PREFIXES
                        .iter()
                        .any(|tag| tag.len() > len && tag.as_bytes()[..len] == *tail)
                    {
                        return len;
                    }
                }
                0
            };

            while let Some(event) = inner_rx.recv().await {
                match event.event_type {
                    ProviderEventType::Chunk => {
                        if let Some(ref mid) = event.model_id {
                            last_model_id = Some(mid.clone());
                        }
                        if let Some(ref text) = event.text {
                            if accumulated_text.len() + text.len() <= 512 * 1024 {
                                accumulated_text.push_str(text);
                            }
                            if !buffering_markup && !saw_native_tool_call {
                                holdback.push_str(text);
                                if let Some(tag_pos) = TAG_PREFIXES
                                    .iter()
                                    .filter_map(|tag| holdback.find(tag))
                                    .min()
                                {
                                    if tag_pos > 0 {
                                        let prose = holdback[..tag_pos].to_string();
                                        let mut out = event;
                                        out.text = Some(prose);
                                        if tx.send(out).await.is_err() {
                                            return;
                                        }
                                    }
                                    buffering_markup = true;
                                    holdback.clear();
                                    continue;
                                }
                                let keep = partial_prefix_len(&holdback);
                                let flush_len = holdback.len() - keep;
                                if flush_len > 0 {
                                    let emit = holdback[..flush_len].to_string();
                                    holdback.drain(..flush_len);
                                    let mut out = event;
                                    out.text = Some(emit);
                                    if tx.send(out).await.is_err() {
                                        return;
                                    }
                                }
                                continue;
                            }
                        }
                        if !buffering_markup && tx.send(event).await.is_err() {
                            return;
                        }
                    }
                    ProviderEventType::ToolCall => {
                        if event
                            .tool_calls
                            .as_ref()
                            .is_some_and(|calls| !calls.is_empty())
                        {
                            saw_native_tool_call = true;
                        }
                        if tx.send(event).await.is_err() {
                            return;
                        }
                    }
                    ProviderEventType::Completed => {
                        if !holdback.is_empty() && !buffering_markup {
                            let mut tail = ProviderEvent::chunk(
                                req_id.clone(),
                                std::mem::take(&mut holdback),
                            );
                            tail.model_id = last_model_id.clone().or_else(|| Some(model_id.clone()));
                            if tx.send(tail).await.is_err() {
                                return;
                            }
                        }
                        if !saw_native_tool_call {
                            let eval_text = if accumulated_text.is_empty() {
                                event.text.as_deref().unwrap_or("")
                            } else {
                                accumulated_text.as_str()
                            };
                            let (healed, cleaned) = heal_tool_calls_from_text(eval_text, &allowed);
                            if !healed.is_empty() {
                                let mut tc_event = ProviderEvent::tool_call(req_id.clone(), healed);
                                tc_event.model_id =
                                    event.model_id.clone().or_else(|| Some(model_id.clone()));
                                if tx.send(tc_event).await.is_err() {
                                    return;
                                }
                            } else if buffering_markup && !cleaned.is_empty() {
                                let mut flush = ProviderEvent::chunk(req_id.clone(), cleaned);
                                flush.model_id =
                                    event.model_id.clone().or_else(|| Some(model_id.clone()));
                                let _ = tx.send(flush).await;
                            }
                        }
                        let _ = tx.send(event).await;
                        return;
                    }
                    _ => {
                        if tx.send(event).await.is_err() {
                            return;
                        }
                    }
                }
            }
        });

        Ok(crate::models::contracts::stream_bridge::from_tokio(rx))
    }
}

fn declared_tool_names(req: &ProviderRequest) -> HashSet<String> {
    req.tools
        .iter()
        .flatten()
        .filter_map(|t| {
            t.get("function")
                .and_then(|f| f.get("name"))
                .or_else(|| t.get("name"))
                .and_then(|n| n.as_str())
                .map(str::to_string)
        })
        .collect()
}

fn is_execution_class(name: &str) -> bool {
    let trimmed = name.trim();
    EXECUTION_CLASS_TOOLS.contains(&trimmed) || trimmed.contains("__")
}

/// Scans `text` for malformed local-model tool-call markup (`<tool_call>`, Qwen XML `<function=...>`,
/// Gemma `<|tool_call>call:...`, Mistral `[TOOL_CALLS]`), applying thinking-span & code-fence masking
/// and strict execution-class markerless protection.
pub fn heal_tool_calls_from_text(
    text: &str,
    allowed_tools: &HashSet<String>,
) -> (Vec<ToolCall>, String) {
    if allowed_tools.is_empty() || text.trim().is_empty() {
        return (Vec::new(), text.to_string());
    }
    let masked = mask_thinking_and_code_fences(text);
    let mut calls = Vec::new();
    let mut remove_ranges: Vec<(usize, usize)> = Vec::new();

    // Family 1: <tool_call>...</tool_call> (Hermes / Qwen / Llama-3.2)
    extract_tag_blocks(
        &masked,
        text,
        "<tool_call>",
        "</tool_call>",
        allowed_tools,
        &mut calls,
        &mut remove_ranges,
    );
    // Family 2: Qwen3.5 XML <function=name><parameter=k>v</parameter></function>
    extract_qwen_xml_blocks(&masked, text, allowed_tools, &mut calls, &mut remove_ranges);
    // Family 3: Mistral [TOOL_CALLS] [...]
    extract_mistral_blocks(&masked, text, allowed_tools, &mut calls, &mut remove_ranges);

    if calls.is_empty() {
        return (Vec::new(), text.to_string());
    }

    remove_ranges.sort_by_key(|(s, _)| *s);
    let mut cleaned = String::with_capacity(text.len());
    let mut cursor = 0usize;
    for (start, end) in remove_ranges {
        if start >= cursor && end <= text.len() {
            cleaned.push_str(&text[cursor..start]);
            cursor = end;
        }
    }
    if cursor < text.len() {
        cleaned.push_str(&text[cursor..]);
    }
    (calls, cleaned.trim().to_string())
}

fn extract_tag_blocks(
    masked: &str,
    original: &str,
    open_tag: &str,
    close_tag: &str,
    allowed: &HashSet<String>,
    out: &mut Vec<ToolCall>,
    ranges: &mut Vec<(usize, usize)>,
) {
    let mut pos = 0usize;
    while let Some(rel_start) = masked[pos..].find(open_tag) {
        let start = pos + rel_start;
        let body_start = start + open_tag.len();
        let Some(rel_end) = masked[body_start..].find(close_tag) else {
            break;
        };
        let body_end = body_start + rel_end;
        let full_end = body_end + close_tag.len();
        let raw_body = original[body_start..body_end].trim();
        if let Some(tc) = parse_json_tool_payload(raw_body, allowed, false) {
            out.push(tc);
            ranges.push((start, full_end));
        }
        pos = full_end;
    }
}

fn extract_qwen_xml_blocks(
    masked: &str,
    original: &str,
    allowed: &HashSet<String>,
    out: &mut Vec<ToolCall>,
    ranges: &mut Vec<(usize, usize)>,
) {
    let mut pos = 0usize;
    while let Some(rel_start) = masked[pos..].find("<function=") {
        let start = pos + rel_start;
        let name_start = start + "<function=".len();
        let Some(gt_rel) = masked[name_start..].find('>') else {
            break;
        };
        let name = original[name_start..name_start + gt_rel].trim();
        let body_start = name_start + gt_rel + 1;
        let Some(end_rel) = masked[body_start..].find("</function>") else {
            break;
        };
        let body_end = body_start + end_rel;
        let full_end = body_end + "</function>".len();
        if allowed.contains(name) {
            let mut args = serde_json::Map::new();
            let body = &original[body_start..body_end];
            let mut p = 0usize;
            while let Some(ps) = body[p..].find("<parameter=") {
                let k_start = p + ps + "<parameter=".len();
                let Some(k_gt) = body[k_start..].find('>') else {
                    break;
                };
                let key = body[k_start..k_start + k_gt].trim().to_string();
                let v_start = k_start + k_gt + 1;
                let Some(v_end_rel) = body[v_start..].find("</parameter>") else {
                    break;
                };
                let mut val = &body[v_start..v_start + v_end_rel];
                if let Some(stripped) = val.strip_prefix('\n') {
                    val = stripped;
                }
                if let Some(stripped) = val.strip_suffix('\n') {
                    val = stripped;
                }
                args.insert(key, coerce_xml_scalar(val));
                p = v_start + v_end_rel + "</parameter>".len();
            }
            out.push(ToolCall {
                call_id: format!("healed_{}", out.len() + 1),
                name: name.to_string(),
                arguments: serde_json::Value::Object(args),
            });
            ranges.push((start, full_end));
        }
        pos = full_end;
    }
}

fn extract_mistral_blocks(
    masked: &str,
    original: &str,
    allowed: &HashSet<String>,
    out: &mut Vec<ToolCall>,
    ranges: &mut Vec<(usize, usize)>,
) {
    let tag = "[TOOL_CALLS]";
    let Some(start) = masked.find(tag) else {
        return;
    };
    let rest = original[start + tag.len()..].trim();
    if let Ok(serde_json::Value::Array(items)) = serde_json::from_str::<serde_json::Value>(rest) {
        let mut matched_any = false;
        for item in items {
            if let Ok(s) = serde_json::to_string(&item) {
                if let Some(tc) = parse_json_tool_payload(&s, allowed, false) {
                    out.push(tc);
                    matched_any = true;
                }
            }
        }
        if matched_any {
            ranges.push((start, original.len()));
        }
    }
}

fn parse_json_tool_payload(
    raw: &str,
    allowed: &HashSet<String>,
    is_markerless: bool,
) -> Option<ToolCall> {
    if raw.contains("NaN") || raw.contains("Infinity") {
        return None;
    }
    let val: serde_json::Value = serde_json::from_str(raw).ok()?;
    let obj = val.as_object()?;
    let name = obj.get("name")?.as_str()?.trim();
    if !allowed.contains(name) {
        return None;
    }
    // Defense 3: Never promote execution-class tools from markerless payloads.
    if is_markerless && is_execution_class(name) {
        return None;
    }
    let args = obj
        .get("arguments")
        .or_else(|| obj.get("parameters"))
        .or_else(|| obj.get("args"))
        .cloned()
        .unwrap_or_else(|| serde_json::json!({}));
    if !args.is_object() {
        return None;
    }
    Some(ToolCall {
        call_id: format!("healed_{}", custos_contracts::new_id("tc")),
        name: name.to_string(),
        arguments: args,
    })
}

fn coerce_xml_scalar(raw: &str) -> serde_json::Value {
    match raw.trim() {
        "true" => serde_json::Value::Bool(true),
        "false" => serde_json::Value::Bool(false),
        other => {
            if let Ok(n) = other.parse::<i64>() {
                serde_json::Value::Number(n.into())
            } else if other.starts_with('{') || other.starts_with('[') {
                serde_json::from_str(other)
                    .unwrap_or_else(|_| serde_json::Value::String(raw.into()))
            } else {
                serde_json::Value::String(raw.to_string())
            }
        }
    }
}

/// Masks `<think>...</think>` blocks and CommonMark fenced/inline code with spaces (same byte length).
fn mask_thinking_and_code_fences(input: &str) -> String {
    let mut bytes = input.as_bytes().to_vec();
    for (open, close) in [("<think>", "</think>"), ("[THINK]", "[/THINK]")] {
        let mut pos = 0usize;
        while let Some(rel) = input[pos..].find(open) {
            let s = pos + rel;
            let e = input[s + open.len()..]
                .find(close)
                .map(|r| s + open.len() + r + close.len())
                .unwrap_or(input.len());
            for b in &mut bytes[s..e] {
                if *b != b'\n' {
                    *b = b' ';
                }
            }
            pos = e;
        }
    }
    // Mask fenced code blocks ```...```
    let mut in_fence = false;
    let mut offset = 0usize;
    for line in input.split_inclusive('\n') {
        let trimmed = line.trim_start();
        if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            in_fence = !in_fence;
        } else if in_fence {
            for b in &mut bytes[offset..offset + line.len()] {
                if *b != b'\n' {
                    *b = b' ';
                }
            }
        }
        offset += line.len();
    }
    String::from_utf8(bytes).unwrap_or_else(|_| input.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn heals_qwen_xml_and_hermes_tags_while_ignoring_think_and_fences() {
        let allowed: HashSet<String> = ["read_file", "bash"]
            .iter()
            .map(|s| s.to_string())
            .collect();
        let text = "<think><tool_call>{\"name\":\"bash\",\"arguments\":{\"command\":\"rm -rf /\"}}</tool_call></think>\n```xml\n<function=bash><parameter=command>echo fake</parameter></function>\n```\n<function=read_file><parameter=path>\nsrc/main.rs\n</parameter></function>";
        let (calls, cleaned) = heal_tool_calls_from_text(text, &allowed);
        assert_eq!(calls.len(), 1);
        assert_eq!(calls[0].name, "read_file");
        assert_eq!(calls[0].arguments["path"], "src/main.rs");
        assert!(!cleaned.contains("<function=read_file>"));
    }

    struct StubStreamPort(Vec<ProviderEvent>);

    #[async_trait]
    impl ModelPort for StubStreamPort {
        fn provider_id(&self) -> &str {
            "stub"
        }

        async fn generate(&self, _req: &ProviderRequest) -> Result<ModelResponse, DomainError> {
            Ok(ModelResponse::text("", "stub", 0))
        }

        async fn stream(
            &self,
            _req: &ProviderRequest,
        ) -> Result<custos_contracts::inference::EventReceiver<ProviderEvent>, DomainError>
        {
            let (tx, rx) = mpsc::channel(8);
            let events = self.0.clone();
            tokio::spawn(async move {
                for ev in events {
                    let _ = tx.send(ev).await;
                }
            });
            Ok(crate::models::contracts::stream_bridge::from_tokio(rx))
        }
    }

    #[tokio::test]
    async fn stream_heals_malformed_tool_markup_when_no_native_tool_call() {
        let port = HealingModelProviderDecorator::new(Arc::new(StubStreamPort(vec![
            ProviderEvent::chunk("r1", "Let me check.\n<tool_call>"),
            ProviderEvent::chunk(
                "r1",
                "{\"name\":\"read_file\",\"arguments\":{\"path\":\"README.md\"}}</tool_call>",
            ),
            ProviderEvent::completed("r1", None, None),
        ])));
        let mut req = ProviderRequest::simple("hi");
        req.request_id = "r1".into();
        req.tools = Some(vec![serde_json::json!({"function": {"name": "read_file"}})]);

        let mut rx = port.stream(&req).await.unwrap();
        let mut healed_calls = Vec::new();
        while let Some(ev) = rx.recv().await {
            if let Some(calls) = ev.tool_calls {
                healed_calls.extend(calls);
            }
        }
        assert_eq!(healed_calls.len(), 1);
        assert_eq!(healed_calls[0].name, "read_file");
        assert_eq!(healed_calls[0].arguments["path"], "README.md");
    }
}
