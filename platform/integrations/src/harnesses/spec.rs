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
        matches!(self, Self::AcpJsonRpc)
    }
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
}
