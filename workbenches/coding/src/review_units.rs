//! Semantic Diff Grouping into prioritized `SemanticReviewUnit`s for Coding Review Plane.

use crate::pipeline_invariant::detect_test_tampering;
use custos_contracts::{new_id, ReviewUnitPriority, SemanticReviewUnit};

fn is_trust_boundary_path(rel_path: &str) -> bool {
    let lower = rel_path.to_ascii_lowercase();
    lower.contains("migrations/")
        || lower.contains("/authority/")
        || lower.ends_with("cargo.toml")
        || lower.ends_with("package.json")
        || lower.contains(".github/workflows/")
}

fn is_test_path(rel_path: &str) -> bool {
    let lower = rel_path.to_ascii_lowercase();
    lower.contains("/tests/")
        || lower.ends_with("_test.rs")
        || lower.ends_with(".test.ts")
        || lower.ends_with(".test.tsx")
        || lower.ends_with("_test.py")
}

fn extract_symbol_from_hunk_header(header: &str, rel_path: &str) -> String {
    if let Some(idx) = header.find("@@") {
        let rest = &header[idx + 2..];
        if let Some(idx2) = rest.find("@@") {
            let ctx = rest[idx2 + 2..].trim();
            if !ctx.is_empty() {
                return ctx.chars().take(80).collect();
            }
        }
    }
    rel_path.rsplit('/').next().unwrap_or(rel_path).to_string()
}

fn parse_hunk_start_line(header: &str) -> u32 {
    for part in header.split_whitespace() {
        if let Some(plus) = part.strip_prefix('+') {
            let num = plus.split(',').next().unwrap_or("1");
            if let Ok(line) = num.parse::<u32>() {
                return line.max(1);
            }
        }
    }
    1
}

/// Groups a unified git diff into prioritized `SemanticReviewUnit`s (`TrustAndAuthority` > `TestIntegrity` > `BehaviorChange` > `RefactorAndFormatting`).
pub fn build_semantic_review_units(unified_diff: &str) -> Vec<SemanticReviewUnit> {
    let mut units = Vec::new();
    let mut current_path = String::new();
    let mut current_header = String::new();
    let mut current_body = Vec::<&str>::new();

    let flush =
        |units: &mut Vec<SemanticReviewUnit>, rel_path: &str, header: &str, body: &[&str]| {
            if rel_path.is_empty() || body.is_empty() {
                return;
            }
            let excerpt = body.join("\n");
            let tampering = detect_test_tampering(&excerpt);
            let has_unsafe_or_allow = body
                .iter()
                .any(|l| l.starts_with('+') && (l.contains("unsafe ") || l.contains("#[allow(")));
            let priority = if is_trust_boundary_path(rel_path) || has_unsafe_or_allow {
                ReviewUnitPriority::TrustAndAuthority
            } else if !tampering.is_empty() || is_test_path(rel_path) {
                ReviewUnitPriority::TestIntegrity
            } else if body
                .iter()
                .filter(|l| l.starts_with('+') || l.starts_with('-'))
                .all(|l| l[1..].trim().is_empty())
            {
                ReviewUnitPriority::RefactorAndFormatting
            } else {
                ReviewUnitPriority::BehaviorChange
            };
            let start_line = parse_hunk_start_line(header);
            let added_count = body.iter().filter(|l| l.starts_with('+')).count() as u32;
            units.push(SemanticReviewUnit {
                id: new_id("ru"),
                rel_path: rel_path.to_string(),
                symbol_name: extract_symbol_from_hunk_header(header, rel_path),
                priority,
                start_line,
                end_line: start_line.saturating_add(added_count.max(1) - 1),
                tampering_flags: tampering,
                blame_turn_id: None,
                diff_excerpt: excerpt.chars().take(1500).collect(),
            });
        };

    for line in unified_diff.lines() {
        if let Some(path) = line.strip_prefix("+++ b/") {
            flush(&mut units, &current_path, &current_header, &current_body);
            current_body.clear();
            current_header.clear();
            current_path = path.trim().to_string();
        } else if line.starts_with("@@ ") {
            flush(&mut units, &current_path, &current_header, &current_body);
            current_body.clear();
            current_header = line.to_string();
        } else if !current_header.is_empty()
            && !line.starts_with("--- ")
            && !line.starts_with("diff --git")
        {
            current_body.push(line);
        }
    }
    flush(&mut units, &current_path, &current_header, &current_body);
    units.sort_by_key(|u| (u.priority, u.rel_path.clone(), u.start_line));
    units
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn groups_and_prioritizes_trust_and_test_tampering_first() {
        let diff = "\
diff --git a/src/lib.rs b/src/lib.rs
--- a/src/lib.rs
+++ b/src/lib.rs
@@ -10,2 +10,3 @@ fn normal()
+    let y = 2;
diff --git a/migrations/0001.sql b/migrations/0001.sql
--- a/migrations/0001.sql
+++ b/migrations/0001.sql
@@ -1,1 +1,2 @@
+ALTER TABLE users ADD COLUMN role TEXT;
diff --git a/tests/auth.rs b/tests/auth.rs
--- a/tests/auth.rs
+++ b/tests/auth.rs
@@ -5,2 +5,3 @@
+#[ignore]
 fn auth_works() {}
";
        let units = build_semantic_review_units(diff);
        assert_eq!(units.len(), 3);
        assert_eq!(units[0].priority, ReviewUnitPriority::TrustAndAuthority);
        assert_eq!(units[1].priority, ReviewUnitPriority::TestIntegrity);
        assert!(!units[1].tampering_flags.is_empty());
        assert_eq!(units[2].priority, ReviewUnitPriority::BehaviorChange);
    }
}
