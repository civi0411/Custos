//! Zero-I/O Rebase- & Squash-Resistant Causal Blame (`Agent Blame`) & Semantic Review Units.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CanonicalPodId {
    #[serde(alias = "engineering")]
    Coding,
    #[serde(alias = "copilot")]
    Assistant,
    Research,
    Quant,
}

/// Legacy alias kept internal to causal blame callers; prefer `crate::identity::CanonicalWorkbenchId`
/// (`copilot | engineering | research | quant`) for new APIs and `CanonicalPodId` for pod-keyed storage.

impl CanonicalPodId {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Coding => "coding",
            Self::Assistant => "assistant",
            Self::Research => "research",
            Self::Quant => "quant",
        }
    }

    pub const fn ui_workbench_id(self) -> &'static str {
        match self {
            Self::Coding => "engineering",
            Self::Assistant => "copilot",
            Self::Research => "research",
            Self::Quant => "quant",
        }
    }

    pub fn from_alias(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "coding" | "engineering" | "code" => Some(Self::Coding),
            "assistant" | "copilot" | "chat" => Some(Self::Assistant),
            "research" => Some(Self::Research),
            "quant" => Some(Self::Quant),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum CausalAnchorSelector {
    CodeRange {
        rel_path: String,
        start_line: u32,
        end_line: u32,
        #[serde(default)]
        block_hash: u64,
    },
    ResearchClaim {
        claim_id: String,
        #[serde(default)]
        source_hash: String,
        #[serde(default)]
        start_byte: usize,
        #[serde(default)]
        end_byte: usize,
    },
    QuantMetric {
        strategy_id: String,
        tearsheet_id: String,
        metric_key: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        slice_range: Option<(usize, usize)>,
    },
    AssistantDraft {
        draft_id: String,
        #[serde(default)]
        payload_digest: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        start_offset: Option<usize>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        end_offset: Option<usize>,
    },
    ArtifactSpan {
        artifact_id: String,
        version: u32,
        start_offset: usize,
        end_offset: usize,
        #[serde(default)]
        exact_text: String,
    },
    FigurePin {
        artifact_id: String,
        version: u32,
        x_ratio_milli: u32,
        y_ratio_milli: u32,
    },
}

impl CausalAnchorSelector {
    pub fn pod_id(&self) -> CanonicalPodId {
        match self {
            Self::CodeRange { .. } => CanonicalPodId::Coding,
            Self::ResearchClaim { .. } | Self::FigurePin { .. } => CanonicalPodId::Research,
            Self::QuantMetric { .. } => CanonicalPodId::Quant,
            Self::AssistantDraft { .. } | Self::ArtifactSpan { .. } => CanonicalPodId::Assistant,
        }
    }

    pub fn requires_git_worktree(&self) -> bool {
        matches!(self, Self::CodeRange { .. })
    }

    pub fn canonical_label(&self) -> String {
        match self {
            Self::CodeRange {
                rel_path,
                start_line,
                end_line,
                ..
            } => {
                format!("{rel_path}:{start_line}-{end_line}")
            }
            Self::ResearchClaim { claim_id, .. } => format!("claim:{claim_id}"),
            Self::QuantMetric {
                strategy_id,
                metric_key,
                ..
            } => {
                format!("quant:{strategy_id}:{metric_key}")
            }
            Self::AssistantDraft { draft_id, .. } => format!("draft:{draft_id}"),
            Self::ArtifactSpan {
                artifact_id,
                version,
                ..
            } => {
                format!("artifact:{artifact_id}@v{version}")
            }
            Self::FigurePin {
                artifact_id,
                version,
                x_ratio_milli,
                y_ratio_milli,
            } => {
                format!("figure:{artifact_id}@v{version}({x_ratio_milli},{y_ratio_milli})")
            }
        }
    }
}

/// Backward-compatible reader for legacy free-form `anchor_json` rows in SQLite.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum StoredAnchor {
    Typed(CausalAnchorSelector),
    Legacy(serde_json::Value),
}

impl StoredAnchor {
    pub fn as_typed(&self) -> Option<&CausalAnchorSelector> {
        match self {
            Self::Typed(sel) => Some(sel),
            Self::Legacy(_) => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CausalBlameHunk {
    pub id: String,
    pub session_id: String,
    pub turn_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tool_call_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub author_model: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub author_persona_id: Option<String>,
    pub rel_path: String,
    pub start_line: u32,
    pub end_line: u32,
    pub normalized_line_hashes: Vec<u64>,
    #[serde(default)]
    pub ctx_before_hashes: Vec<u64>,
    #[serde(default)]
    pub ctx_after_hashes: Vec<u64>,
    pub prompt_snippet: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BlameMatchTier {
    Exact,
    ShiftedContext,
    FuzzyWindow,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BlameResolution {
    pub hunk: CausalBlameHunk,
    pub match_tier: BlameMatchTier,
    pub matched_line: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ReviewUnitPriority {
    TrustAndAuthority = 0,
    TestIntegrity = 1,
    BehaviorChange = 2,
    RefactorAndFormatting = 3,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SemanticReviewUnit {
    pub id: String,
    pub rel_path: String,
    pub symbol_name: String,
    pub priority: ReviewUnitPriority,
    pub start_line: u32,
    pub end_line: u32,
    #[serde(default)]
    pub tampering_flags: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub blame_turn_id: Option<String>,
    pub diff_excerpt: String,
}

/// Deterministic 64-bit FNV-1a hash of whitespace-normalized source line.
pub fn normalize_line_hash(line: &str) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    let mut prev_space = true;
    for b in line.trim().bytes() {
        let is_ws = b.is_ascii_whitespace();
        if is_ws {
            if !prev_space {
                hash ^= b' ' as u64;
                hash = hash.wrapping_mul(0x0100_0000_01b3);
                prev_space = true;
            }
        } else {
            hash ^= b as u64;
            hash = hash.wrapping_mul(0x0100_0000_01b3);
            prev_space = false;
        }
    }
    hash
}

/// Input envelope for extracting `CausalBlameHunk` records from a turn edit.
pub struct BlameExtractInput<'a> {
    pub session_id: &'a str,
    pub turn_id: &'a str,
    pub tool_call_id: Option<&'a str>,
    pub author_model: Option<&'a str>,
    pub author_persona_id: Option<&'a str>,
    pub rel_path: &'a str,
    pub before_text: &'a str,
    pub after_text: &'a str,
    pub prompt_snippet: &'a str,
    pub created_at: i64,
}

/// Extracts `CausalBlameHunk` records from a `before` / `after` file pair for a given turn.
pub fn extract_blame_hunks(input: &BlameExtractInput<'_>) -> Vec<CausalBlameHunk> {
    let before_lines: Vec<&str> = input.before_text.lines().collect();
    let after_lines: Vec<&str> = input.after_text.lines().collect();
    let before_hashes: std::collections::HashSet<u64> = before_lines
        .iter()
        .map(|l| normalize_line_hash(l))
        .collect();

    let mut hunks = Vec::new();
    let mut i = 0usize;
    while i < after_lines.len() {
        let h = normalize_line_hash(after_lines[i]);
        if !before_hashes.contains(&h) && !after_lines[i].trim().is_empty() {
            let start_idx = i;
            let mut line_hashes = Vec::new();
            while i < after_lines.len()
                && (!before_hashes.contains(&normalize_line_hash(after_lines[i]))
                    || after_lines[i].trim().is_empty())
            {
                if !after_lines[i].trim().is_empty() {
                    line_hashes.push(normalize_line_hash(after_lines[i]));
                }
                i += 1;
                if line_hashes.len() >= 64 {
                    break;
                }
            }
            if !line_hashes.is_empty() {
                let ctx_before: Vec<u64> = after_lines[start_idx.saturating_sub(2)..start_idx]
                    .iter()
                    .map(|l| normalize_line_hash(l))
                    .collect();
                let after_end = (i + 2).min(after_lines.len());
                let ctx_after: Vec<u64> = after_lines[i..after_end]
                    .iter()
                    .map(|l| normalize_line_hash(l))
                    .collect();
                hunks.push(CausalBlameHunk {
                    id: crate::ids::new_id("blame"),
                    session_id: input.session_id.to_string(),
                    turn_id: input.turn_id.to_string(),
                    tool_call_id: input.tool_call_id.map(str::to_string),
                    author_model: input.author_model.map(str::to_string),
                    author_persona_id: input.author_persona_id.map(str::to_string),
                    rel_path: input.rel_path.to_string(),
                    start_line: (start_idx + 1) as u32,
                    end_line: i as u32,
                    normalized_line_hashes: line_hashes,
                    ctx_before_hashes: ctx_before,
                    ctx_after_hashes: ctx_after,
                    prompt_snippet: input.prompt_snippet.chars().take(240).collect(),
                    created_at: input.created_at,
                });
            }
        } else {
            i += 1;
        }
    }
    hunks
}

/// 3-tier rebase/squash-resistant line blame resolver: Exact -> ShiftedContext -> FuzzyWindow.
pub fn resolve_line_blame(
    rel_path: &str,
    line_1based: u32,
    file_lines: &[&str],
    hunks: &[CausalBlameHunk],
) -> Option<BlameResolution> {
    let idx = usize::try_from(line_1based.checked_sub(1)?).ok()?;
    let target_line = *file_lines.get(idx)?;
    let target_hash = normalize_line_hash(target_line);

    let candidates: Vec<&CausalBlameHunk> =
        hunks.iter().filter(|h| h.rel_path == rel_path).collect();

    // Tier 1: Exact position & line hash match (newest first)
    for h in candidates.iter().rev() {
        if line_1based >= h.start_line
            && line_1based <= h.end_line
            && h.normalized_line_hashes.contains(&target_hash)
        {
            return Some(BlameResolution {
                hunk: (*h).clone(),
                match_tier: BlameMatchTier::Exact,
                matched_line: line_1based,
            });
        }
    }

    // Tier 2: Rebase/shift-tolerant match via line hash + adjacent context hash
    let cur_before: Vec<u64> = file_lines[idx.saturating_sub(2)..idx]
        .iter()
        .map(|l| normalize_line_hash(l))
        .collect();
    let cur_after: Vec<u64> = file_lines[(idx + 1)..(idx + 3).min(file_lines.len())]
        .iter()
        .map(|l| normalize_line_hash(l))
        .collect();

    for h in candidates.iter().rev() {
        if !h.normalized_line_hashes.contains(&target_hash) {
            continue;
        }
        let ctx_ok = h.ctx_before_hashes.iter().any(|c| cur_before.contains(c))
            || h.ctx_after_hashes.iter().any(|c| cur_after.contains(c));
        if ctx_ok {
            return Some(BlameResolution {
                hunk: (*h).clone(),
                match_tier: BlameMatchTier::ShiftedContext,
                matched_line: line_1based,
            });
        }
    }

    // Tier 3: Squash/conflict-edit tolerant 3-line window overlap (>= 2 matching hashes)
    let win_start = idx.saturating_sub(1);
    let win_end = (idx + 2).min(file_lines.len());
    let window_hashes: Vec<u64> = file_lines[win_start..win_end]
        .iter()
        .map(|l| normalize_line_hash(l))
        .collect();

    for h in candidates.iter().rev() {
        let overlap = window_hashes
            .iter()
            .filter(|wh| h.normalized_line_hashes.contains(wh))
            .count();
        if overlap >= 2
            || (h.normalized_line_hashes.len() == 1 && h.normalized_line_hashes[0] == target_hash)
        {
            return Some(BlameResolution {
                hunk: (*h).clone(),
                match_tier: BlameMatchTier::FuzzyWindow,
                matched_line: line_1based,
            });
        }
    }

    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blame_survives_rebase_line_shift_and_squash_edit() {
        let before = "fn a() {}\nfn b() {}\n";
        let after = "fn a() {}\nfn new_logic() {\n    let x = 42;\n    compute(x);\n}\nfn b() {}\n";
        let hunks = extract_blame_hunks(&BlameExtractInput {
            session_id: "sess_1",
            turn_id: "turn_9",
            tool_call_id: Some("call_1"),
            author_model: Some("claude-sonnet"),
            author_persona_id: Some("coder"),
            rel_path: "src/lib.rs",
            before_text: before,
            after_text: after,
            prompt_snippet: "Implement new_logic",
            created_at: 1_700_000_000,
        });
        assert_eq!(hunks.len(), 1);

        // Simulate git rebase shifting lines down by 40 lines + squash minor edit
        let mut rebased: Vec<&str> = vec!["// header"; 40];
        rebased.extend([
            "fn a() {}",
            "fn new_logic() {",
            "    let x = 42;",
            "    compute_v2(x);",
            "}",
            "fn b() {}",
        ]);
        let resolved = resolve_line_blame("src/lib.rs", 43, &rebased, &hunks).unwrap();
        assert_eq!(resolved.hunk.turn_id, "turn_9");
        assert_eq!(resolved.match_tier, BlameMatchTier::ShiftedContext);
    }
}
