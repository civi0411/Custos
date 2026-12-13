//! Protocol Codec Strategy for CLI & ACP Harnesses.
//!
//! Unifies session extraction, event normalization, live steering framing, and
//! permission replies behind one polymorphic trait [`ProtocolCodec`].

use super::super::catalog::find_spec;
use super::super::spec::{sanitize_resume_session_id, StreamProtocol};
use super::{acp, claude, codex, opencode};
use custos_contracts::contracts::harness::RunObserver;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::Arc;

pub trait ProtocolCodec: Send + Sync {
    fn protocol(&self) -> StreamProtocol;
    fn supports_live_steer(&self) -> bool {
        self.protocol().supports_live_steer()
    }
    fn extract_session_id(&self, value: &Value) -> Option<String>;
    fn normalize(
        &self,
        value: &Value,
        observer: &Arc<dyn RunObserver>,
        parts: &mut HashMap<String, String>,
        answer: &str,
    ) -> Option<String>;
    fn format_steer(&self, run_id: &str, guidance: &str) -> Option<String>;
    fn format_permission_reply(
        &self,
        _rpc_id: &Value,
        _allow: bool,
        _option_id: Option<&str>,
    ) -> Option<String> {
        None
    }
}

struct ClaudeCodec;
impl ProtocolCodec for ClaudeCodec {
    fn protocol(&self) -> StreamProtocol {
        StreamProtocol::ClaudeJson
    }
    fn extract_session_id(&self, value: &Value) -> Option<String> {
        sanitize_resume_session_id(claude::extract_claude_session_id(value)).map(str::to_string)
    }
    fn normalize(
        &self,
        value: &Value,
        observer: &Arc<dyn RunObserver>,
        _parts: &mut HashMap<String, String>,
        answer: &str,
    ) -> Option<String> {
        claude::normalize_claude(value, observer, answer)
    }
    fn format_steer(&self, _run_id: &str, guidance: &str) -> Option<String> {
        let mut line = serde_json::json!({
            "type": "user",
            "message": { "role": "user", "content": guidance }
        })
        .to_string();
        line.push('\n');
        Some(line)
    }
}

struct CodexCodec;
impl ProtocolCodec for CodexCodec {
    fn protocol(&self) -> StreamProtocol {
        StreamProtocol::CodexJson
    }
    fn extract_session_id(&self, value: &Value) -> Option<String> {
        sanitize_resume_session_id(codex::extract_codex_session_id(value)).map(str::to_string)
    }
    fn normalize(
        &self,
        value: &Value,
        observer: &Arc<dyn RunObserver>,
        parts: &mut HashMap<String, String>,
        answer: &str,
    ) -> Option<String> {
        codex::normalize_codex(value, observer, parts, answer)
    }
    fn format_steer(&self, _run_id: &str, _guidance: &str) -> Option<String> {
        None
    }
}

struct OpenCodeCodec;
impl ProtocolCodec for OpenCodeCodec {
    fn protocol(&self) -> StreamProtocol {
        StreamProtocol::OpenCodeJson
    }
    fn extract_session_id(&self, value: &Value) -> Option<String> {
        sanitize_resume_session_id(opencode::extract_opencode_session_id(value)).map(str::to_string)
    }
    fn normalize(
        &self,
        value: &Value,
        observer: &Arc<dyn RunObserver>,
        _parts: &mut HashMap<String, String>,
        _answer: &str,
    ) -> Option<String> {
        opencode::normalize_opencode(value, observer)
    }
    fn format_steer(&self, _run_id: &str, _guidance: &str) -> Option<String> {
        None
    }
}

struct AcpCodec;
impl ProtocolCodec for AcpCodec {
    fn protocol(&self) -> StreamProtocol {
        StreamProtocol::AcpJsonRpc
    }
    fn extract_session_id(&self, value: &Value) -> Option<String> {
        let raw = value
            .get("sessionId")
            .or_else(|| value.get("session_id"))
            .or_else(|| value.pointer("/params/sessionId"))
            .or_else(|| value.pointer("/result/sessionId"))
            .and_then(Value::as_str);
        sanitize_resume_session_id(raw).map(str::to_string)
    }
    fn normalize(
        &self,
        value: &Value,
        observer: &Arc<dyn RunObserver>,
        _parts: &mut HashMap<String, String>,
        _answer: &str,
    ) -> Option<String> {
        acp::normalize_acp(value, observer)
    }
    fn format_steer(&self, run_id: &str, guidance: &str) -> Option<String> {
        Some(acp::format_acp_steer_frame(run_id, guidance))
    }
    fn format_permission_reply(
        &self,
        rpc_id: &Value,
        allow: bool,
        option_id: Option<&str>,
    ) -> Option<String> {
        if allow {
            Some(acp::format_acp_permission_reply(
                rpc_id,
                option_id.unwrap_or("allow_once"),
            ))
        } else {
            Some(
                serde_json::json!({
                    "jsonrpc": "2.0",
                    "id": rpc_id,
                    "result": { "outcome": { "outcome": "cancelled" } }
                })
                .to_string(),
            )
        }
    }
}

struct PlainTextCodec;
impl ProtocolCodec for PlainTextCodec {
    fn protocol(&self) -> StreamProtocol {
        StreamProtocol::PlainText
    }
    fn extract_session_id(&self, _value: &Value) -> Option<String> {
        None
    }
    fn normalize(
        &self,
        _value: &Value,
        _observer: &Arc<dyn RunObserver>,
        _parts: &mut HashMap<String, String>,
        _answer: &str,
    ) -> Option<String> {
        None
    }
    fn format_steer(&self, _run_id: &str, _guidance: &str) -> Option<String> {
        None
    }
}

static CLAUDE_CODEC: ClaudeCodec = ClaudeCodec;
static CODEX_CODEC: CodexCodec = CodexCodec;
static OPENCODE_CODEC: OpenCodeCodec = OpenCodeCodec;
static ACP_CODEC: AcpCodec = AcpCodec;
static PLAIN_CODEC: PlainTextCodec = PlainTextCodec;

pub fn codec_for(protocol: StreamProtocol) -> &'static dyn ProtocolCodec {
    match protocol {
        StreamProtocol::ClaudeJson => &CLAUDE_CODEC,
        StreamProtocol::CodexJson => &CODEX_CODEC,
        StreamProtocol::OpenCodeJson => &OPENCODE_CODEC,
        StreamProtocol::AcpJsonRpc => &ACP_CODEC,
        StreamProtocol::PlainText => &PLAIN_CODEC,
    }
}

pub fn resolve_protocol_for_harness(harness_id: &str) -> StreamProtocol {
    find_spec(harness_id)
        .map(|s| s.protocol)
        .unwrap_or(StreamProtocol::PlainText)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codec_steer_matches_protocol_semantics() {
        let claude = codec_for(StreamProtocol::ClaudeJson)
            .format_steer("r1", "be concise")
            .unwrap();
        assert!(claude.contains("\"type\":\"user\""));
        assert!(!claude.contains("session/steer"));

        let acp = codec_for(StreamProtocol::AcpJsonRpc)
            .format_steer("r1", "be concise")
            .unwrap();
        assert!(acp.contains("\"method\":\"session/steer\""));

        assert!(codec_for(StreamProtocol::CodexJson)
            .format_steer("r1", "nope")
            .is_none());
        assert!(codec_for(StreamProtocol::PlainText)
            .format_steer("r1", "nope")
            .is_none());
    }

    #[test]
    fn resolves_protocol_from_catalog_without_hardcoding() {
        assert_eq!(
            resolve_protocol_for_harness("claude-code"),
            StreamProtocol::ClaudeJson
        );
        assert_eq!(
            resolve_protocol_for_harness("codex"),
            StreamProtocol::CodexJson
        );
        assert_eq!(
            resolve_protocol_for_harness("opencode"),
            StreamProtocol::OpenCodeJson
        );
        assert_eq!(
            resolve_protocol_for_harness("unknown-cli"),
            StreamProtocol::PlainText
        );
    }
}
