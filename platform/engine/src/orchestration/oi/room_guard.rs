//! 5-Layer Group Room Anti-Loop Shield & Markdown-aware `@mention` parser.

use custos_contracts::oi::{CUSTOS_QUIET_MARKER, DEFAULT_MAX_HANDOFF_DEPTH};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RoomGuardVerdict {
    Allow { targets: Vec<String> },
    SuppressQuiet,
    RejectLoop(&'static str),
}

pub struct GroupMentionParser;

impl GroupMentionParser {
    /// Extracts `@persona_id` mentions outside fenced code blocks, inline code,
    /// blockquotes, and file paths (`@/src/...`). Bans `@everyone`.
    pub fn parse_mentions(content: &str, known_persona_ids: &[String]) -> Vec<String> {
        let mut mentions = Vec::new();
        let mut in_fence = false;

        for line in content.lines() {
            let trimmed = line.trim_start();
            if trimmed.starts_with("```") {
                in_fence = !in_fence;
                continue;
            }
            if in_fence || trimmed.starts_with('>') {
                continue;
            }
            let stripped = strip_inline_code(line);
            for token in stripped.split_whitespace() {
                let clean = token.trim_matches(|c: char| {
                    matches!(c, ',' | '.' | ':' | ';' | '!' | '?' | ')' | '(')
                });
                if let Some(rest) = clean.strip_prefix('@') {
                    if rest.is_empty()
                        || rest.eq_ignore_ascii_case("everyone")
                        || rest.contains('/')
                    {
                        continue;
                    }
                    if let Some(matched) = known_persona_ids
                        .iter()
                        .find(|id| id.eq_ignore_ascii_case(rest))
                    {
                        if !mentions.contains(matched) {
                            mentions.push(matched.clone());
                        }
                    }
                }
            }
        }
        mentions
    }

    pub fn is_quiet_response(content: &str) -> bool {
        content.contains(CUSTOS_QUIET_MARKER)
    }

    pub fn evaluate_handoff(
        content: &str,
        sender_persona_id: Option<&str>,
        known_persona_ids: &[String],
        current_depth: u8,
    ) -> RoomGuardVerdict {
        if Self::is_quiet_response(content) {
            return RoomGuardVerdict::SuppressQuiet;
        }
        if current_depth >= DEFAULT_MAX_HANDOFF_DEPTH {
            return RoomGuardVerdict::RejectLoop("max handoff depth (4) reached");
        }
        let mut targets = Self::parse_mentions(content, known_persona_ids);
        // Ban self-mention
        if let Some(sender) = sender_persona_id {
            targets.retain(|t| !t.eq_ignore_ascii_case(sender));
        }
        RoomGuardVerdict::Allow { targets }
    }

    /// Bounded peer handoff evaluation with Bounded Repair Cycle:
    /// allows up to `2` visits per bot (`count < 2`) when `max_depth >= 2` so `Coder -> Reviewer -> Coder`
    /// iterative repair works naturally, while halting infinite ping-pong deterministically at `count >= 2`
    /// or `current_depth >= effective_max`.
    pub fn evaluate_handoff_guarded(
        content: &str,
        sender_persona_id: Option<&str>,
        known_persona_ids: &[String],
        current_depth: u8,
        max_depth: u8,
        visited_senders: &[String],
    ) -> RoomGuardVerdict {
        if Self::is_quiet_response(content) {
            return RoomGuardVerdict::SuppressQuiet;
        }
        let effective_max = max_depth.clamp(1, DEFAULT_MAX_HANDOFF_DEPTH);
        if current_depth >= effective_max {
            return RoomGuardVerdict::RejectLoop("max handoff depth reached");
        }
        let mut targets = Self::parse_mentions(content, known_persona_ids);
        if let Some(sender) = sender_persona_id {
            targets.retain(|t| !t.eq_ignore_ascii_case(sender));
        }
        let max_visits_per_bot = if effective_max >= 2 { 2usize } else { 1usize };
        let had_peer_targets = !targets.is_empty();
        targets.retain(|t| {
            let visit_count = visited_senders
                .iter()
                .filter(|visited| visited.eq_ignore_ascii_case(t))
                .count();
            visit_count < max_visits_per_bot
        });
        if targets.is_empty() && had_peer_targets {
            return RoomGuardVerdict::RejectLoop("ping-pong handoff blocked by tabu guard");
        }
        RoomGuardVerdict::Allow { targets }
    }
}

fn strip_inline_code(line: &str) -> String {
    let mut out = String::with_capacity(line.len());
    let mut in_code = false;
    for ch in line.chars() {
        if ch == '`' {
            in_code = !in_code;
        } else if !in_code {
            out.push(ch);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parser_ignores_code_blocks_paths_and_everyone() {
        let known = vec!["bug-hunter".into(), "ci-watch".into()];
        let msg = "Check `@ci-watch` and @/src/main.rs and @everyone\n```\n@ci-watch\n```\n> @ci-watch\nPlease @bug-hunter look at this.";
        let parsed = GroupMentionParser::parse_mentions(msg, &known);
        assert_eq!(parsed, vec!["bug-hunter".to_string()]);
    }

    #[test]
    fn guard_enforces_depth_and_self_mention_and_quiet() {
        let known = vec!["bug-hunter".into(), "ci-watch".into()];
        assert_eq!(
            GroupMentionParser::evaluate_handoff("[[CUSTOS_QUIET]]", None, &known, 0),
            RoomGuardVerdict::SuppressQuiet
        );
        assert_eq!(
            GroupMentionParser::evaluate_handoff("@ci-watch", None, &known, 4),
            RoomGuardVerdict::RejectLoop("max handoff depth (4) reached")
        );
        assert_eq!(
            GroupMentionParser::evaluate_handoff(
                "@bug-hunter @ci-watch",
                Some("bug-hunter"),
                &known,
                1
            ),
            RoomGuardVerdict::Allow {
                targets: vec!["ci-watch".into()]
            }
        );
        // Bounded repair cycle: 1st return visit (`Coder -> Reviewer -> Coder`, count == 1) is allowed when max_depth >= 2.
        assert_eq!(
            GroupMentionParser::evaluate_handoff_guarded(
                "@bug-hunter please fix the failing assertion",
                Some("ci-watch"),
                &known,
                1,
                4,
                &["bug-hunter".into(), "ci-watch".into()],
            ),
            RoomGuardVerdict::Allow {
                targets: vec!["bug-hunter".into()]
            }
        );
        // 3rd visit (`count >= 2`) is deterministically halted to prevent infinite ping-pong.
        assert_eq!(
            GroupMentionParser::evaluate_handoff_guarded(
                "@bug-hunter still broken",
                Some("ci-watch"),
                &known,
                3,
                4,
                &[
                    "bug-hunter".into(),
                    "ci-watch".into(),
                    "bug-hunter".into(),
                    "ci-watch".into(),
                ],
            ),
            RoomGuardVerdict::RejectLoop("ping-pong handoff blocked by tabu guard")
        );
        assert_eq!(
            GroupMentionParser::evaluate_handoff_guarded(
                "@ci-watch",
                Some("bug-hunter"),
                &known,
                3,
                3,
                &["bug-hunter".into()],
            ),
            RoomGuardVerdict::RejectLoop("max handoff depth reached")
        );
    }
}
