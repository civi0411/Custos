//! Declarative harness specifications, argument strategies, and streaming protocols.

use custos_contracts::contracts::harness::{CostVisibility, HarnessMaturity, ToolMediationLevel};
use serde::{Deserialize, Serialize};

/// Wire protocol emitted by the harness process stdout/stderr.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StreamProtocol {
    ClaudeJson,
    CodexJson,
    OpenCodeJson,
    AcpJsonRpc,
    PlainText,
}

impl StreamProtocol {
    /// Returns `true` when the wire protocol requires a bidirectional JSON-RPC `stdin` pipe.
    pub const fn uses_interactive_stdin(self) -> bool {
        matches!(self, Self::AcpJsonRpc | Self::ClaudeJson)
    }

    /// Returns `true` when the protocol codec supports mid-run stdin steering frames.
    pub const fn supports_live_steer(self) -> bool {
        matches!(self, Self::AcpJsonRpc | Self::ClaudeJson)
    }

    /// Honest 2-tier maturity classification for catalog/UI badges.
    pub const fn maturity_tier(self) -> &'static str {
        match self {
            Self::ClaudeJson | Self::CodexJson | Self::OpenCodeJson | Self::AcpJsonRpc => {
                "tier1_native"
            }
            Self::PlainText => "pty_best_effort",
        }
    }
}

/// Process lifecycle strategy for CLI harnesses.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CliTransportMode {
    #[default]
    OneShotArgv,
    WarmStdioAcp,
}

/// Environment wire style used when a CLI is routed through Custos local LLM gateway.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GatewayWireStyle {
    Anthropic,
    OpenAi,
    Gemini,
}

/// Headless invocation arguments mapping.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HeadlessArgs {
    /// `--print <instruction> --output-format stream-json --verbose --include-partial-messages`
    ClaudeCode,
    /// `exec --json <instruction>`
    Codex,
    /// `run --format json <instruction>`
    OpenCode,
    /// `run --text <instruction>`
    Goose,
    /// `--message <instruction> --yes-always`
    Aider,
    /// `-p <instruction>`
    DashP,
    /// `run <instruction>`
    RunPositional,
    /// `-- <instruction>`
    DoubleDash,
    /// `<instruction>`
    Positional,
}

/// Validates a CLI session/thread identifier so control characters, whitespace, or leading dashes
/// can never inject extra CLI flags into resumed harness invocations.
pub fn sanitize_resume_session_id(raw: Option<&str>) -> Option<&str> {
    let sid = raw?.trim();
    if sid.is_empty()
        || sid.len() > 256
        || sid.starts_with('-')
        || sid.chars().any(|c| c.is_control() || c.is_whitespace())
    {
        return None;
    }
    Some(sid)
}

impl HeadlessArgs {
    pub fn build_args(&self, instruction: &str) -> Vec<String> {
        self.build_args_resumable(instruction, None)
    }

    pub fn build_args_resumable(
        &self,
        instruction: &str,
        resume_session_id: Option<&str>,
    ) -> Vec<String> {
        let resume = sanitize_resume_session_id(resume_session_id);
        match self {
            Self::ClaudeCode => {
                let mut args = vec![
                    "--print".to_string(),
                    instruction.to_string(),
                    "--output-format".to_string(),
                    "stream-json".to_string(),
                    "--verbose".to_string(),
                    "--include-partial-messages".to_string(),
                ];
                if let Some(sid) = resume {
                    args.push("--resume".to_string());
                    args.push(sid.to_string());
                }
                args
            }
            Self::Codex => {
                if let Some(sid) = resume {
                    vec![
                        "exec".to_string(),
                        "resume".to_string(),
                        "--json".to_string(),
                        "--skip-git-repo-check".to_string(),
                        sid.to_string(),
                        instruction.to_string(),
                    ]
                } else {
                    vec![
                        "exec".to_string(),
                        "--json".to_string(),
                        "--full-auto".to_string(),
                        "--skip-git-repo-check".to_string(),
                        instruction.to_string(),
                    ]
                }
            }
            Self::OpenCode => {
                let mut args = vec![
                    "run".to_string(),
                    "--format".to_string(),
                    "json".to_string(),
                ];
                if let Some(sid) = resume {
                    args.push("--session".to_string());
                    args.push(sid.to_string());
                }
                args.push(instruction.to_string());
                args
            }
            Self::Goose => vec![
                "run".to_string(),
                "--text".to_string(),
                instruction.to_string(),
            ],
            Self::Aider => vec![
                "--message".to_string(),
                instruction.to_string(),
                "--yes-always".to_string(),
                "--no-pretty".to_string(),
                "--no-stream".to_string(),
            ],
            Self::DashP => vec!["-p".to_string(), instruction.to_string()],
            Self::RunPositional => vec!["run".to_string(), instruction.to_string()],
            Self::DoubleDash => vec!["--".to_string(), instruction.to_string()],
            Self::Positional => vec![instruction.to_string()],
        }
    }

    pub fn apply(&self, cmd: &mut tokio::process::Command, instruction: &str) {
        self.apply_resumable(cmd, instruction, None);
    }

    pub fn apply_resumable(
        &self,
        cmd: &mut tokio::process::Command,
        instruction: &str,
        resume_session_id: Option<&str>,
    ) {
        cmd.args(self.build_args_resumable(instruction, resume_session_id));
    }
}

/// Declarative argv-array command template (never shell-concatenated).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ArgsTemplate {
    pub argv: Vec<String>,
    #[serde(default)]
    pub resume_argv: Option<Vec<String>>,
}

impl ArgsTemplate {
    /// Renders an argv vector using allowlisted `{prompt}` and `{session_id}` placeholders.
    pub fn render(&self, instruction: &str, resume_session_id: Option<&str>) -> Vec<String> {
        let safe_sid = sanitize_resume_session_id(resume_session_id);
        let template = match (safe_sid, &self.resume_argv) {
            (Some(_), Some(res)) => res,
            _ => &self.argv,
        };
        template
            .iter()
            .map(|tok| {
                let with_prompt = tok.replace("{prompt}", instruction);
                if let Some(sid) = safe_sid {
                    with_prompt.replace("{session_id}", sid)
                } else {
                    with_prompt
                }
            })
            .collect()
    }
}

/// Declarative specification for an agent CLI or native harness.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HarnessSpec {
    pub id: String,
    pub name: String,
    pub desc: String,
    pub bins: String,
    pub launch_cmd: String,
    pub headless: HeadlessArgs,
    pub protocol: StreamProtocol,
    pub mediation: ToolMediationLevel,
    pub cost: CostVisibility,
    pub maturity: HarnessMaturity,
    #[serde(default)]
    pub supports_steer: bool,
    #[serde(default)]
    pub args_template: Option<ArgsTemplate>,
    #[serde(default)]
    pub transport_mode: CliTransportMode,
    #[serde(default)]
    pub state_dirs: Vec<String>,
    #[serde(default)]
    pub gateway_wire: Option<GatewayWireStyle>,
}

impl HarnessSpec {
    pub const fn uses_interactive_stdin(&self) -> bool {
        self.supports_steer || self.protocol.uses_interactive_stdin()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_headless_args_generation() {
        assert_eq!(
            HeadlessArgs::ClaudeCode.build_args("hi"),
            vec![
                "--print",
                "hi",
                "--output-format",
                "stream-json",
                "--verbose",
                "--include-partial-messages"
            ]
        );
        assert_eq!(
            HeadlessArgs::Codex.build_args("hi"),
            vec![
                "exec",
                "--json",
                "--full-auto",
                "--skip-git-repo-check",
                "hi"
            ]
        );
        assert_eq!(
            HeadlessArgs::OpenCode.build_args("hi"),
            vec!["run", "--format", "json", "hi"]
        );
        assert_eq!(
            HeadlessArgs::Goose.build_args("hi"),
            vec!["run", "--text", "hi"]
        );
        assert_eq!(
            HeadlessArgs::Aider.build_args("hi"),
            vec![
                "--message",
                "hi",
                "--yes-always",
                "--no-pretty",
                "--no-stream"
            ]
        );
        assert_eq!(HeadlessArgs::DashP.build_args("hi"), vec!["-p", "hi"]);
        assert_eq!(
            HeadlessArgs::RunPositional.build_args("hi"),
            vec!["run", "hi"]
        );
        assert_eq!(HeadlessArgs::DoubleDash.build_args("hi"), vec!["--", "hi"]);
        assert_eq!(HeadlessArgs::Positional.build_args("hi"), vec!["hi"]);
    }

    #[test]
    fn test_resumable_args_generation_and_token_validation() {
        assert_eq!(
            HeadlessArgs::ClaudeCode.build_args_resumable("next", Some("sess_123")),
            vec![
                "--print",
                "next",
                "--output-format",
                "stream-json",
                "--verbose",
                "--include-partial-messages",
                "--resume",
                "sess_123"
            ]
        );
        assert_eq!(
            HeadlessArgs::Codex.build_args_resumable("next", Some("thr-456")),
            vec![
                "exec",
                "resume",
                "--json",
                "--skip-git-repo-check",
                "thr-456",
                "next"
            ]
        );
        assert_eq!(
            HeadlessArgs::OpenCode.build_args_resumable("next", Some("ses_789")),
            vec!["run", "--format", "json", "--session", "ses_789", "next"]
        );

        // Unsafe / flag-injection / control-char session IDs are rejected cleanly
        for unsafe_id in ["", "   ", "--evil-flag", "bad\nid", "bad id", "bad\0id"] {
            assert_eq!(sanitize_resume_session_id(Some(unsafe_id)), None);
            assert_eq!(
                HeadlessArgs::ClaudeCode.build_args_resumable("hi", Some(unsafe_id)),
                HeadlessArgs::ClaudeCode.build_args("hi")
            );
        }
    }

    #[test]
    fn test_args_template_renders_argv_safely() {
        let tpl = ArgsTemplate {
            argv: vec!["--prompt".into(), "{prompt}".into(), "--json".into()],
            resume_argv: Some(vec![
                "--resume".into(),
                "{session_id}".into(),
                "--prompt".into(),
                "{prompt}".into(),
            ]),
        };
        assert_eq!(
            tpl.render("hello; rm -rf /", None),
            vec!["--prompt", "hello; rm -rf /", "--json"]
        );
        assert_eq!(
            tpl.render("next", Some("sess_99")),
            vec!["--resume", "sess_99", "--prompt", "next"]
        );
        assert_eq!(
            tpl.render("next", Some("--inject")),
            vec!["--prompt", "next", "--json"]
        );
    }
}
