//! Pre-Report Research Synthesis Audit (drops ungrounded claims) & Interior-80% Scanned PDF OCR Router.

use serde::{Deserialize, Serialize};
use std::collections::HashSet;

pub fn build_grounding_ledger_from_store(
    store: Option<&custos_storage::SqliteTaskStore>,
    #[cfg(feature = "custos-workbench-research")] research_repo: Option<
        &custos_workbench_research::ResearchRepository,
    >,
    source_ids: &[String],
    claim_texts: &[String],
) -> custos_contracts::GroundingLedger {
    let mut ledger = custos_contracts::GroundingLedger::default();
    for sid in source_ids {
        ledger.known_entities.insert(sid.clone());
    }
    for text in claim_texts {
        ledger.push_global_text(text);
    }
    #[cfg(feature = "custos-workbench-research")]
    if let Some(repo) = research_repo {
        if let Ok(claims) = repo.list_claims() {
            for claim in &claims {
                ledger.known_entities.insert(claim.id.clone());
                ledger.push_entity_text(&claim.id, &claim.statement);
                for link in &claim.evidence_links {
                    ledger.known_entities.insert(link.passage_anchor_id.clone());
                    if let Some(ref exact) = link.exact_text {
                        ledger.push_entity_text(&link.passage_anchor_id, exact);
                    }
                }
            }
        }
        if let Ok(sources) = repo.list_sources() {
            for src in &sources {
                ledger.known_entities.insert(src.id.clone());
                if let Some(ref lp) = src.local_path {
                    ledger.known_entities.insert(lp.clone());
                }
            }
        }
    }
    let Some(store) = store else {
        return ledger;
    };
    if let Ok(attempts) = store.experiment_attempts().list_all_attempts() {
        for att in &attempts {
            ledger.known_entities.insert(att.id.clone());
            if let Ok(json_text) = serde_json::to_string(att) {
                ledger.push_entity_text(&att.id, &json_text);
            }
        }
    }
    ledger
}

pub async fn verify_report_with_updater(
    previous: Option<&str>,
    candidate: &str,
    ledger: &custos_contracts::GroundingLedger,
) -> custos_engine::evidence::grounded_report::GroundedReportOutcome {
    let mut attempt_idx = 0usize;
    custos_engine::evidence::grounded_report::GroundedReportUpdater::update_with_one_retry(
        previous,
        ledger,
        |_feedback| {
            let text = if attempt_idx == 0 {
                candidate.to_string()
            } else {
                previous.unwrap_or(candidate).to_string()
            };
            attempt_idx += 1;
            async move { Ok(text) }
        },
    )
    .await
    .unwrap_or_else(|_| {
        custos_engine::evidence::grounded_report::GroundedReportOutcome::Rejected {
            violations: custos_contracts::KernelGroundingChecker::check(candidate, ledger),
        }
    })
}

pub const OCR_MIN_INTERIOR_CHARS: usize = 16;
pub const OCR_MIN_IMAGE_AREA_RATIO: f64 = 0.50;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CandidateSynthesisClaim {
    #[serde(alias = "claim_text")]
    pub statement: String,
    #[serde(default, alias = "source_ids")]
    pub cited_source_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SynthesisAuditResult {
    pub accepted_claims: Vec<CandidateSynthesisClaim>,
    pub dropped_ungrounded_count: usize,
}

/// Drops any synthesis claim lacking at least one verified `source_id` in `verified_sources`.
pub fn audit_synthesis_claims(
    claims: Vec<CandidateSynthesisClaim>,
    verified_sources: &HashSet<String>,
) -> SynthesisAuditResult {
    let mut accepted = Vec::new();
    let mut dropped = 0usize;
    for mut claim in claims {
        claim
            .cited_source_ids
            .retain(|id| verified_sources.contains(id));
        if claim.cited_source_ids.is_empty() || claim.statement.trim().is_empty() {
            dropped += 1;
        } else {
            accepted.push(claim);
        }
    }
    SynthesisAuditResult {
        accepted_claims: accepted,
        dropped_ungrounded_count: dropped,
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PdfOcrRoute {
    NativeText,
    VisionModel,
    LocalTesseract,
    UnreadableError,
}

/// Determines whether a PDF page requires OCR using the interior-80% body heuristic
/// (ignoring selectable headers/footers in the top/bottom 10% bands).
pub fn decide_pdf_ocr_route(
    has_images: bool,
    max_image_area_ratio: f64,
    full_page_text_chars: usize,
    interior_80_pct_text_chars: usize,
    vision_model_loaded: bool,
    local_tesseract_available: bool,
) -> PdfOcrRoute {
    let needs_ocr = (has_images && full_page_text_chars == 0)
        || (max_image_area_ratio >= OCR_MIN_IMAGE_AREA_RATIO
            && interior_80_pct_text_chars < OCR_MIN_INTERIOR_CHARS);
    if !needs_ocr {
        return PdfOcrRoute::NativeText;
    }
    if vision_model_loaded {
        PdfOcrRoute::VisionModel
    } else if local_tesseract_available {
        PdfOcrRoute::LocalTesseract
    } else {
        PdfOcrRoute::UnreadableError
    }
}

/// Inspects raw PDF bytes using interior-80% heuristic to recommend NativeText vs OCR routing.
pub fn inspect_pdf_ocr_route(
    bytes: &[u8],
    vision_model_loaded: bool,
    local_tesseract_available: bool,
) -> PdfOcrRoute {
    let text_lossy = String::from_utf8_lossy(bytes);
    let has_images = text_lossy.contains("/Subtype /Image") || text_lossy.contains("/Image");
    let visible_chars = text_lossy
        .bytes()
        .filter(|b| b.is_ascii_alphanumeric() || *b == b' ')
        .count();
    let image_ratio = if has_images && visible_chars < 512 {
        0.75
    } else {
        0.10
    };
    let interior_chars = visible_chars.saturating_sub(visible_chars / 5);
    decide_pdf_ocr_route(
        has_images,
        image_ratio,
        visible_chars,
        interior_chars,
        vision_model_loaded,
        local_tesseract_available,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn synthesis_audit_drops_claims_without_verified_sources() {
        let verified: HashSet<String> = ["src_1".into()].into_iter().collect();
        let res = audit_synthesis_claims(
            vec![
                CandidateSynthesisClaim {
                    statement: "Grounded claim".into(),
                    cited_source_ids: vec!["src_1".into(), "fake_99".into()],
                },
                CandidateSynthesisClaim {
                    statement: "Hallucinated claim".into(),
                    cited_source_ids: vec!["fake_99".into()],
                },
            ],
            &verified,
        );
        assert_eq!(res.accepted_claims.len(), 1);
        assert_eq!(res.accepted_claims[0].cited_source_ids, vec!["src_1"]);
        assert_eq!(res.dropped_ungrounded_count, 1);
    }

    #[test]
    fn scanned_pdf_with_running_header_routes_to_ocr_not_native_text() {
        let route = decide_pdf_ocr_route(true, 0.82, 42, 4, true, true);
        assert_eq!(route, PdfOcrRoute::VisionModel);
        let fallback = decide_pdf_ocr_route(true, 0.82, 42, 4, false, true);
        assert_eq!(fallback, PdfOcrRoute::LocalTesseract);
    }
}
