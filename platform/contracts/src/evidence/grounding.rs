//! Zero-I/O Kernel Numeric & Tag Grounding Checker (`checked()`).
//!
//! Prevents AI synthesis, tearsheet summaries, and delegation proofs from fabricating metrics,
//! misattributing numbers across runs/strategies, or inventing `<run>`/`<file>` references.

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct GroundedNumber {
    pub raw: String,
    pub value: f64,
    pub places: u32,
    pub exp: i32,
    pub is_percent: bool,
    pub is_plain_small_int: bool,
}

impl GroundedNumber {
    pub fn half_ulp(&self) -> f64 {
        0.5 * 10_f64.powi(self.exp - (self.places as i32))
    }

    pub fn matches(&self, known: &GroundedNumber) -> bool {
        if !self.value.is_finite() || !known.value.is_finite() {
            return false;
        }
        let tol = self.half_ulp() + 1e-9 * known.value.abs();
        if (self.value - known.value).abs() <= tol {
            return true;
        }
        if self.is_percent && !known.is_percent {
            return (self.value - known.value * 100.0).abs() <= tol;
        }
        if !self.is_percent && known.is_percent {
            return (self.value * 100.0 - known.value).abs() <= tol * 100.0;
        }
        false
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct GroundingLedger {
    pub global_numbers: Vec<GroundedNumber>,
    pub by_entity: BTreeMap<String, Vec<GroundedNumber>>,
    pub known_entities: BTreeSet<String>,
    pub known_files: BTreeSet<String>,
    pub step_series: BTreeMap<(String, String), Vec<(f64, f64)>>,
}

impl GroundingLedger {
    pub fn push_global_text(&mut self, text: &str) {
        self.global_numbers.extend(parse_numbers(text));
    }

    pub fn push_entity_text(&mut self, entity_id: impl Into<String>, text: &str) {
        let id = entity_id.into();
        self.known_entities.insert(id.clone());
        let nums = parse_numbers(text);
        self.global_numbers.extend(nums.iter().cloned());
        self.by_entity.entry(id).or_default().extend(nums);
    }

    pub fn push_entity_metric(&mut self, entity_id: impl Into<String>, value: f64) {
        if !value.is_finite() {
            return;
        }
        let id = entity_id.into();
        self.known_entities.insert(id.clone());
        let g = GroundedNumber {
            raw: value.to_string(),
            value,
            places: 6,
            exp: 0,
            is_percent: false,
            is_plain_small_int: false,
        };
        self.global_numbers.push(g.clone());
        self.by_entity.entry(id).or_default().push(g);
    }

    /// Linearly interpolates `(step, value)` for `entity_id` and `metric_key` at exact `step`.
    pub fn parent_at(&self, entity_id: &str, metric_key: &str, step: f64) -> Option<f64> {
        let pts = self
            .step_series
            .get(&(entity_id.to_string(), metric_key.to_string()))?;
        if pts.is_empty() || !step.is_finite() {
            return None;
        }
        if step < pts[0].0 || step > pts[pts.len() - 1].0 {
            return None;
        }
        for w in pts.windows(2) {
            let (x0, y0) = w[0];
            let (x1, y1) = w[1];
            if (x0 - step).abs() <= 1e-12 {
                return Some(y0);
            }
            if step <= x1 {
                if (x1 - x0).abs() <= 1e-12 {
                    return Some(y1);
                }
                return Some(y0 + (y1 - y0) * (step - x0) / (x1 - x0));
            }
        }
        pts.last().map(|p| p.1)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GroundingViolationKind {
    UnseenNumber,
    MisattributedEntityMetric,
    UnknownEntityTag,
    UnknownFileTag,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GroundingViolation {
    pub kind: GroundingViolationKind,
    pub token: String,
    pub detail: String,
}

pub struct KernelGroundingChecker;

impl KernelGroundingChecker {
    pub fn check(body: &str, ledger: &GroundingLedger) -> Vec<GroundingViolation> {
        let mut violations = Vec::new();

        // 1. Tag checks: <run .../>, <entity .../>, <claim .../>, <artifact .../>, <metric .../>, <file .../>
        for tag in extract_self_closing_tags(body) {
            match tag.name.as_str() {
                "run" | "entity" | "claim" | "artifact" | "metric" => {
                    let id_opt = tag.attrs.get("id").or_else(|| tag.attrs.get("strategy"));
                    if let Some(id) = id_opt {
                        if !ledger.known_entities.contains(id) {
                            violations.push(GroundingViolation {
                                kind: GroundingViolationKind::UnknownEntityTag,
                                token: id.clone(),
                                detail: format!("Referenced unknown {} id '{}'", tag.name, id),
                            });
                            continue;
                        }
                        if let Some(label) = tag.attrs.get("label") {
                            let entity_nums = ledger.by_entity.get(id);
                            for num in parse_numbers(label) {
                                if num.is_plain_small_int {
                                    continue;
                                }
                                let matched = entity_nums
                                    .is_some_and(|list| list.iter().any(|k| num.matches(k)));
                                if !matched {
                                    violations.push(GroundingViolation {
                                        kind: GroundingViolationKind::MisattributedEntityMetric,
                                        token: num.raw.clone(),
                                        detail: format!(
                                            "Label number '{}' on {} '{}' is not in that entity's measurements",
                                            num.raw, tag.name, id
                                        ),
                                    });
                                }
                            }
                        }
                    }
                }
                "file" => {
                    if let Some(path) = tag.attrs.get("path") {
                        if !ledger.known_files.contains(path) {
                            violations.push(GroundingViolation {
                                kind: GroundingViolationKind::UnknownFileTag,
                                token: path.clone(),
                                detail: format!("Referenced unknown file path '{path}'"),
                            });
                        }
                    }
                }
                _ => {}
            }
        }

        // 2. Prose number checks (outside XML-style tags)
        let prose = strip_tags(body);
        for num in parse_numbers(&prose) {
            if num.is_plain_small_int {
                continue;
            }
            if !ledger.global_numbers.iter().any(|k| num.matches(k)) {
                violations.push(GroundingViolation {
                    kind: GroundingViolationKind::UnseenNumber,
                    token: num.raw.clone(),
                    detail: format!("Number '{}' does not match any grounded input", num.raw),
                });
            }
        }

        violations
    }
}

/// Parses standalone numeric literals from text, ignoring numbers glued to identifiers (`run_1042`, `v2`).
pub fn parse_numbers(text: &str) -> Vec<GroundedNumber> {
    let bytes = text.as_bytes();
    let len = bytes.len();
    let mut i = 0usize;
    let mut out = Vec::new();

    while i < len {
        let b = bytes[i];
        let starts_num = b.is_ascii_digit()
            || ((b == b'-' || b == b'+') && i + 1 < len && bytes[i + 1].is_ascii_digit());
        if !starts_num {
            i += 1;
            continue;
        }
        // Reject identifier-glued prefixes such as `run_1042` or `v2` or `sha256:89`
        if i > 0 {
            let prev = bytes[i - 1];
            if prev.is_ascii_alphanumeric() || prev == b'_' || prev == b':' {
                while i < len && (bytes[i].is_ascii_alphanumeric() || bytes[i] == b'_') {
                    i += 1;
                }
                continue;
            }
        }
        let start = i;
        if bytes[i] == b'-' || bytes[i] == b'+' {
            i += 1;
        }
        let mut clean = String::new();
        if bytes[start] == b'-' {
            clean.push('-');
        }
        while i < len && (bytes[i].is_ascii_digit() || bytes[i] == b',') {
            if bytes[i] != b',' {
                clean.push(bytes[i] as char);
            }
            i += 1;
        }
        let mut places = 0u32;
        if i < len && bytes[i] == b'.' && i + 1 < len && bytes[i + 1].is_ascii_digit() {
            clean.push('.');
            i += 1;
            while i < len && bytes[i].is_ascii_digit() {
                clean.push(bytes[i] as char);
                places += 1;
                i += 1;
            }
        }
        let mut exp = 0i32;
        if i < len && (bytes[i] == b'e' || bytes[i] == b'E') {
            let save = i;
            i += 1;
            let mut exp_str = String::new();
            if i < len && (bytes[i] == b'-' || bytes[i] == b'+') {
                exp_str.push(bytes[i] as char);
                i += 1;
            }
            let digit_start = i;
            while i < len && bytes[i].is_ascii_digit() {
                exp_str.push(bytes[i] as char);
                i += 1;
            }
            if i > digit_start {
                if let Ok(parsed_exp) = exp_str.parse::<i32>() {
                    exp = parsed_exp;
                    clean.push('e');
                    clean.push_str(&exp_str);
                } else {
                    i = save;
                }
            } else {
                i = save;
            }
        }
        let is_percent = i < len && bytes[i] == b'%';
        if is_percent {
            i += 1;
        }
        // Reject identifier-glued suffixes such as `1042px` or `12a`
        if i < len && (bytes[i].is_ascii_alphanumeric() || bytes[i] == b'_') {
            while i < len && (bytes[i].is_ascii_alphanumeric() || bytes[i] == b'_') {
                i += 1;
            }
            continue;
        }
        let raw_end = i;
        let raw = &text[start..raw_end];
        // Skip list markers like `1.` or `2)` at line/word boundaries
        let is_list_marker = places == 0
            && exp == 0
            && !is_percent
            && raw_end < len
            && (bytes[raw_end] == b'.' || bytes[raw_end] == b')');
        if is_list_marker {
            continue;
        }
        if let Ok(value) = clean.parse::<f64>() {
            let is_plain_small_int =
                places == 0 && exp == 0 && !is_percent && (0.0..=10.0).contains(&value.abs());
            out.push(GroundedNumber {
                raw: raw.to_string(),
                value,
                places,
                exp,
                is_percent,
                is_plain_small_int,
            });
        }
    }
    out
}

struct ParsedTag {
    name: String,
    attrs: BTreeMap<String, String>,
}

fn extract_self_closing_tags(body: &str) -> Vec<ParsedTag> {
    let mut tags = Vec::new();
    let mut rest = body;
    while let Some(open) = rest.find('<') {
        let after_open = &rest[open + 1..];
        let Some(close) = after_open.find('>') else {
            break;
        };
        let inner = after_open[..close].trim().trim_end_matches('/').trim();
        let mut parts = inner.splitn(2, char::is_whitespace);
        if let Some(name) = parts.next().filter(|n| !n.is_empty()) {
            let mut attrs = BTreeMap::new();
            if let Some(attr_str) = parts.next() {
                let mut s = attr_str;
                while let Some(eq) = s.find('=') {
                    let key = s[..eq].split_whitespace().last().unwrap_or("").to_string();
                    let after_eq = s[eq + 1..].trim_start();
                    if let Some(stripped) = after_eq.strip_prefix('"') {
                        if let Some(end_q) = stripped.find('"') {
                            attrs.insert(key, stripped[..end_q].to_string());
                            s = &stripped[end_q + 1..];
                            continue;
                        }
                    }
                    break;
                }
            }
            tags.push(ParsedTag {
                name: name.to_string(),
                attrs,
            });
        }
        rest = &after_open[close + 1..];
    }
    tags
}

fn strip_tags(body: &str) -> String {
    let mut out = String::with_capacity(body.len());
    let mut in_tag = false;
    for ch in body.chars() {
        match ch {
            '<' => in_tag = true,
            '>' if in_tag => {
                in_tag = false;
                out.push(' ');
            }
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checked_allows_half_ulp_rounding_percent_and_blocks_cross_run_misattribution() {
        let mut ledger = GroundingLedger::default();
        ledger.push_entity_text("run_1", "loss=0.4189 acc=0.851");
        ledger.push_entity_text("run_2", "loss=0.6120 acc=0.720");
        ledger.known_files.insert("src/train.py".into());

        let clean = "Run <run id=\"run_1\" label=\"loss 0.42, 85.1%\" /> in <file path=\"src/train.py\" /> beat run_1042.";
        assert!(KernelGroundingChecker::check(clean, &ledger).is_empty());

        let bad = "Run <run id=\"run_2\" label=\"loss 0.42\" /> reached 99.9% accuracy.";
        let errs = KernelGroundingChecker::check(bad, &ledger);
        assert!(errs
            .iter()
            .any(|e| e.kind == GroundingViolationKind::MisattributedEntityMetric));
        assert!(errs
            .iter()
            .any(|e| e.kind == GroundingViolationKind::UnseenNumber && e.token == "99.9%"));
    }

    #[test]
    fn parent_at_interpolates_linearly() {
        let mut ledger = GroundingLedger::default();
        ledger.step_series.insert(
            ("parent".into(), "loss".into()),
            vec![(0.0, 2.0), (100.0, 1.0)],
        );
        assert!((ledger.parent_at("parent", "loss", 25.0).unwrap() - 1.75).abs() < 1e-9);
        assert!(ledger.parent_at("parent", "loss", 150.0).is_none());
    }
}
