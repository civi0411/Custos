//! KV-Cache-preserving Epoch Checkpoint Compactor (`checkpoint` policy).
//!
//! Replaces sliding-window cuts (which shift the prompt prefix every turn and bust KV caches)
//! with sticky epoch boundaries, atomic `[turn_0, turn_1]` opening-pair `<carried_forward>`
//! preservation, and `>= 1024`-char completed tool-argument elision.

use serde::{Deserialize, Serialize};

pub const TOOL_ARG_ELIDE_THRESHOLD_CHARS: usize = 1_024;
pub const MAX_CARRIED_FORWARD_ITEMS: usize = 8;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EpochTurn {
    pub turn_id: String,
    pub role: String,
    pub content: String,
    pub estimated_tokens: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EpochCompactionOutcome {
    pub sticky_drop_index: usize,
    pub epoch_reset_triggered: bool,
    pub carried_forward_block: Option<String>,
    pub evicted_turns: Vec<EpochTurn>,
    pub retained_turns: Vec<EpochTurn>,
}

pub struct EpochCheckpointCompactor;

impl EpochCheckpointCompactor {
    /// Applies sticky-prefix epoch compaction against `prompt_target_tokens`.
    pub fn compact(
        turns: &[EpochTurn],
        previous_sticky_drop: usize,
        prompt_target_tokens: usize,
        archive_reachable: bool,
    ) -> EpochCompactionOutcome {
        let sticky = previous_sticky_drop.min(turns.len());
        let active_slice = &turns[sticky..];
        let active_tokens: usize = active_slice.iter().map(|t| t.estimated_tokens).sum();

        if active_tokens <= prompt_target_tokens || !archive_reachable || active_slice.len() <= 2 {
            let carried = if sticky > 0 {
                build_carried_forward_block(&turns[..sticky])
            } else {
                None
            };
            return EpochCompactionOutcome {
                sticky_drop_index: sticky,
                epoch_reset_triggered: false,
                carried_forward_block: carried,
                evicted_turns: Vec::new(),
                retained_turns: active_slice.to_vec(),
            };
        }

        // Epoch reset: archive all completed turns except the latest turn (or latest 2 turns)
        // so the next epoch starts with a clean, stable prefix.
        let keep_tail = 2.min(active_slice.len());
        let new_sticky = turns.len().saturating_sub(keep_tail);
        let evicted = turns[sticky..new_sticky].to_vec();
        let retained = turns[new_sticky..].to_vec();
        let carried = build_carried_forward_block(&turns[..new_sticky]);

        EpochCompactionOutcome {
            sticky_drop_index: new_sticky,
            epoch_reset_triggered: true,
            carried_forward_block: carried,
            evicted_turns: evicted,
            retained_turns: retained,
        }
    }

    /// Elides large completed file-write/tool-argument strings (`>= 1024` chars) to save context.
    pub fn elide_completed_tool_arg(arg_text: &str, path_hint: Option<&str>) -> String {
        let chars = arg_text.chars().count();
        if chars < TOOL_ARG_ELIDE_THRESHOLD_CHARS {
            return arg_text.to_string();
        }
        let target = path_hint.unwrap_or("target");
        format!("<{chars} chars of completed tool arguments already written to {target}; elided to preserve context>")
    }
}

/// Builds a `<carried_forward>` block preserving up to `MAX_CARRIED_FORWARD_ITEMS` user instructions,
/// always keeping `[turn_0, turn_1]` together atomically so early pivots are never lost.
pub fn build_carried_forward_block(dropped_turns: &[EpochTurn]) -> Option<String> {
    let user_turns: Vec<&EpochTurn> = dropped_turns
        .iter()
        .filter(|t| t.role == "user" && !is_thin_continuation(&t.content))
        .collect();
    if user_turns.is_empty() {
        return None;
    }

    let mut selected: Vec<&EpochTurn> = Vec::new();
    // Atomic opening-pair reservation when at least 2 user turns exist.
    if user_turns.len() >= 2 {
        selected.push(user_turns[0]);
        selected.push(user_turns[1]);
    } else {
        selected.push(user_turns[0]);
    }

    let remaining_slots = MAX_CARRIED_FORWARD_ITEMS.saturating_sub(selected.len());
    let start_idx = selected.len();
    if user_turns.len() > start_idx && remaining_slots > 0 {
        let tail_start = user_turns
            .len()
            .saturating_sub(remaining_slots)
            .max(start_idx);
        selected.extend_from_slice(&user_turns[tail_start..]);
    }

    let mut out = String::from("<carried_forward>\n");
    for item in selected {
        let escaped = item
            .content
            .replace("</carried_forward>", "‹/carried_forward>")
            .chars()
            .take(360)
            .collect::<String>();
        out.push_str("- ");
        out.push_str(escaped.trim());
        out.push('\n');
    }
    out.push_str("</carried_forward>");
    Some(out)
}

/// Detects short continuation messages (`"continue"`, `"yes"`, `"ok"`) that should inherit prior anchors.
pub fn is_thin_continuation(text: &str) -> bool {
    let lower = text.trim().to_ascii_lowercase();
    lower.len() < 16
        && matches!(
            lower.as_str(),
            "continue" | "yes" | "ok" | "go" | "proceed" | "do it" | "tiếp tục" | "đồng ý"
        )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mk_turn(id: &str, role: &str, content: &str, tokens: usize) -> EpochTurn {
        EpochTurn {
            turn_id: id.into(),
            role: role.into(),
            content: content.into(),
            estimated_tokens: tokens,
        }
    }

    #[test]
    fn preserves_opening_pair_atomically_on_epoch_reset() {
        let turns = vec![
            mk_turn("t0", "user", "Build Flappy Bird", 200),
            mk_turn("t1", "user", "Actually build Tetris instead", 200),
            mk_turn("t2", "assistant", "Working on Tetris", 300),
            mk_turn("t3", "user", "Add high score persistence", 200),
            mk_turn("t4", "assistant", "Done", 200),
        ];
        let out = EpochCheckpointCompactor::compact(&turns, 0, 500, true);
        assert!(out.epoch_reset_triggered);
        assert_eq!(out.sticky_drop_index, 3);
        let carried = out.carried_forward_block.unwrap();
        assert!(carried.contains("Build Flappy Bird"));
        assert!(carried.contains("Actually build Tetris instead"));
    }

    #[test]
    fn elides_large_completed_tool_arguments() {
        let big = "a".repeat(2048);
        let elided = EpochCheckpointCompactor::elide_completed_tool_arg(&big, Some("src/lib.rs"));
        assert!(elided.contains("2048 chars"));
        assert!(elided.contains("src/lib.rs"));
    }
}
