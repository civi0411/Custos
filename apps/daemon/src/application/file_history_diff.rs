//! Turn-range file history diff (`v1.sessions.file_history.diff`) with binary & size guards.

use crate::api::{ApiRequest, ApiResponse};
use custos_contracts::CasPort;
use custos_storage::FsArtifactStore;
use std::collections::BTreeMap;

const MAX_TEXT_BYTES: usize = 512 * 1024;
const MAX_DIFF_LINES: usize = 2000;

fn is_binary_bytes(bytes: &[u8]) -> bool {
    bytes.iter().take(8192).any(|&b| b == 0)
}

fn render_line_diff(before: &str, after: &str, budget: &mut usize) -> (String, bool) {
    use similar::{ChangeTag, TextDiff};
    let diff = TextDiff::from_lines(before, after);
    let mut out = String::new();
    let mut truncated = false;
    for group in diff.grouped_ops(3) {
        if *budget == 0 {
            truncated = true;
            break;
        }
        let mut wrote_header = false;
        for op in &group {
            for change in diff.iter_changes(op) {
                let sign = match change.tag() {
                    ChangeTag::Delete => '-',
                    ChangeTag::Insert => '+',
                    ChangeTag::Equal => ' ',
                };
                if !wrote_header {
                    let old_start = op.old_range().start + 1;
                    let new_start = op.new_range().start + 1;
                    out.push_str(&format!(
                        "@@ -{},{} +{},{} @@\n",
                        old_start,
                        op.old_range().len(),
                        new_start,
                        op.new_range().len()
                    ));
                    wrote_header = true;
                }
                if *budget == 0 {
                    truncated = true;
                    break;
                }
                *budget -= 1;
                out.push(sign);
                out.push_str(change.value());
                if !change.missing_newline() && !change.value().ends_with('\n') {
                    out.push('\n');
                }
            }
            if truncated {
                break;
            }
        }
        if truncated {
            break;
        }
    }
    (out, truncated)
}

pub(crate) async fn handle_file_history_diff(
    req: ApiRequest,
    store: &custos_storage::SqliteTaskStore,
) -> ApiResponse {
    let Some(session_id) = req
        .params
        .get("session_id")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    else {
        return ApiResponse::error(req.id, "'session_id' is required");
    };
    let from_turn = req
        .params
        .get("from_turn_id")
        .and_then(|v| v.as_str())
        .map(str::trim);
    let to_turn = req
        .params
        .get("to_turn_id")
        .and_then(|v| v.as_str())
        .map(str::trim);
    let rel_filter = req
        .params
        .get("rel_path")
        .and_then(|v| v.as_str())
        .map(str::trim);

    let snapshots = match store.file_snapshots().list_for_session(session_id) {
        Ok(s) => s,
        Err(e) => return ApiResponse::error(req.id, e.to_string()),
    };

    let start_idx = from_turn
        .and_then(|id| snapshots.iter().position(|s| s.turn_id == id))
        .unwrap_or(0);
    let end_idx = to_turn
        .and_then(|id| snapshots.iter().rposition(|s| s.turn_id == id))
        .unwrap_or_else(|| snapshots.len().saturating_sub(1));

    let mut per_file: BTreeMap<String, (Option<String>, Option<String>)> = BTreeMap::new();
    if !snapshots.is_empty() && start_idx <= end_idx {
        for snap in &snapshots[start_idx..=end_idx] {
            if let Some(filter) = rel_filter.filter(|f| !f.is_empty()) {
                if snap.rel_path != filter {
                    continue;
                }
            }
            per_file
                .entry(snap.rel_path.clone())
                .and_modify(|e| e.1 = snap.after_hash.clone())
                .or_insert_with(|| (snap.before_hash.clone(), snap.after_hash.clone()));
        }
    }

    let cas = FsArtifactStore::new(
        custos_protocol::profile::ProfileResolver::from_env()
            .profile_dir()
            .join("cas"),
    );
    let mut budget = MAX_DIFF_LINES;
    let mut files = Vec::new();
    let mut any_truncated = false;

    for (rel_path, (before_hash, after_hash)) in per_file {
        if before_hash == after_hash {
            continue;
        }
        let before_bytes = match before_hash.as_deref() {
            Some(h) => CasPort::get(&cas, h)
                .await
                .ok()
                .flatten()
                .unwrap_or_default(),
            None => Vec::new(),
        };
        let after_bytes = match after_hash.as_deref() {
            Some(h) => CasPort::get(&cas, h)
                .await
                .ok()
                .flatten()
                .unwrap_or_default(),
            None => Vec::new(),
        };
        if before_bytes.len() > MAX_TEXT_BYTES
            || after_bytes.len() > MAX_TEXT_BYTES
            || is_binary_bytes(&before_bytes)
            || is_binary_bytes(&after_bytes)
        {
            files.push(serde_json::json!({
                "rel_path": rel_path,
                "status": "binary_or_too_large",
                "before_sha256": before_hash,
                "after_sha256": after_hash,
            }));
            continue;
        }
        let before_text = String::from_utf8_lossy(&before_bytes);
        let after_text = String::from_utf8_lossy(&after_bytes);
        let (diff, truncated) = render_line_diff(&before_text, &after_text, &mut budget);
        any_truncated |= truncated;
        files.push(serde_json::json!({
            "rel_path": rel_path,
            "status": if truncated { "truncated" } else { "modified" },
            "before_sha256": before_hash,
            "after_sha256": after_hash,
            "diff": diff,
        }));
    }

    ApiResponse::success(
        req.id,
        serde_json::json!({ "files": files, "truncated": any_truncated }),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn binary_and_budget_guards_work() {
        assert!(is_binary_bytes(b"ELF\x00binary"));
        assert!(!is_binary_bytes(b"fn main() {}\n"));
        let mut budget = 2;
        let (diff, truncated) = render_line_diff("a\nb\nc\n", "x\ny\nz\n", &mut budget);
        assert!(truncated);
        assert_eq!(diff.lines().count(), 3);
    }

    #[test]
    fn lcs_diff_does_not_corrupt_unchanged_tail_on_top_insert() {
        let before = "line1\nline2\nline3\nline4\nline5\n";
        let after = "inserted_top\nline1\nline2\nline3\nline4\nline5\n";
        let mut budget = 200;
        let (diff, truncated) = render_line_diff(before, after, &mut budget);
        assert!(!truncated);
        assert!(diff.contains("+inserted_top"));
        assert!(!diff.contains("-line4"));
        assert!(!diff.contains("+line4"));
    }
}
