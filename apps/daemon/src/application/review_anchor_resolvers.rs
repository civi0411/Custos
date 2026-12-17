//! Concrete `AnchorResolver` implementations for Coding, Research, Quant, and Assistant.

use super::review_anchor::{
    resolve_sandboxed_path, AnchorResolver, ResolvedAnchorContext, ResolverContext,
};
use custos_contracts::{CanonicalPodId, CausalAnchorSelector};
use std::path::Path;

fn read_line_window(path: &Path, start_line: u32, end_line: u32) -> String {
    let Ok(raw) = std::fs::read_to_string(path) else {
        return String::new();
    };
    let lines: Vec<&str> = raw.lines().collect();
    if lines.is_empty() {
        return String::new();
    }
    let lo = start_line.saturating_sub(3).max(1) as usize - 1;
    let hi = (end_line as usize + 2).min(lines.len());
    lines[lo..hi]
        .iter()
        .enumerate()
        .map(|(i, l)| format!("{}: {}", lo + i + 1, l))
        .collect::<Vec<_>>()
        .join("\n")
}

pub(super) struct CodingAnchorResolver;
#[async_trait::async_trait]
impl AnchorResolver for CodingAnchorResolver {
    fn pod_id(&self) -> CanonicalPodId {
        CanonicalPodId::Coding
    }

    async fn resolve_context(
        &self,
        ctx: &ResolverContext<'_>,
        parent_root: Option<&Path>,
        selector: &CausalAnchorSelector,
    ) -> Result<ResolvedAnchorContext, String> {
        let CausalAnchorSelector::CodeRange {
            rel_path,
            start_line,
            end_line,
            ..
        } = selector
        else {
            return Err("CodingAnchorResolver only supports CodeRange".into());
        };
        let excerpt = if let Some(root) = parent_root {
            let safe = resolve_sandboxed_path(root, rel_path)?;
            read_line_window(&safe, *start_line, *end_line)
        } else {
            String::new()
        };
        let blame_summary = ctx
            .store
            .file_snapshots()
            .list_blame_hunks_for_path(rel_path)
            .ok()
            .and_then(|hunks| hunks.into_iter().next())
            .map(|h| format!("turn={} prompt={}", h.turn_id, h.prompt_snippet));
        Ok(ResolvedAnchorContext {
            title: format!("{rel_path}:{start_line}-{end_line}"),
            excerpt,
            linked_urn: None,
            blame_summary,
            workbench_id: CanonicalPodId::Coding.as_str().into(),
        })
    }
}

pub(super) struct ResearchAnchorResolver;
#[async_trait::async_trait]
impl AnchorResolver for ResearchAnchorResolver {
    fn pod_id(&self) -> CanonicalPodId {
        CanonicalPodId::Research
    }

    async fn resolve_context(
        &self,
        ctx: &ResolverContext<'_>,
        _parent_root: Option<&Path>,
        selector: &CausalAnchorSelector,
    ) -> Result<ResolvedAnchorContext, String> {
        match selector {
            CausalAnchorSelector::ResearchClaim {
                claim_id,
                source_hash,
                start_byte,
                end_byte,
            } => {
                #[allow(unused_mut)]
                let mut claim_detail: Option<(String, String)> = None;
                #[cfg(feature = "custos-workbench-research")]
                if let Some(ref repo) = ctx.research_repo {
                    if let Ok(Some(claim)) = repo.get_claim(claim_id) {
                        claim_detail = Some((
                            format!("Claim [{}]: {}", format!("{:?}", claim.level), claim.id),
                            format!(
                                "{} (confidence={:.2}, sources={})",
                                claim.statement,
                                claim.confidence_score,
                                claim.evidence_links.len()
                            ),
                        ));
                    }
                }
                let (title, excerpt) = claim_detail.unwrap_or_else(|| {
                    (
                        format!("Research Claim {claim_id}"),
                        format!(
                            "Claim `{claim_id}` (source_hash={source_hash}, bytes={start_byte}..{end_byte})"
                        ),
                    )
                });
                Ok(ResolvedAnchorContext {
                    title,
                    excerpt,
                    linked_urn: Some(format!("urr://research/claim/{claim_id}")),
                    blame_summary: None,
                    workbench_id: CanonicalPodId::Research.as_str().into(),
                })
            }
            CausalAnchorSelector::FigurePin {
                artifact_id,
                version,
                x_ratio_milli,
                y_ratio_milli,
            } => {
                let art_info = ctx
                    .store
                    .sovereign_spine()
                    .get_artifact_version(artifact_id, Some(*version))
                    .ok()
                    .flatten()
                    .map(|a| format!("{} (v{})", a.title, a.version))
                    .unwrap_or_else(|| format!("{artifact_id} v{version}"));
                Ok(ResolvedAnchorContext {
                    title: format!("Figure Pin on {art_info}"),
                    excerpt: format!(
                        "Pinned region ({:.1}%, {:.1}%) on artifact `{artifact_id}` v{version}",
                        *x_ratio_milli as f64 / 10.0,
                        *y_ratio_milli as f64 / 10.0,
                    ),
                    linked_urn: Some(format!("urr://research/artifact/{artifact_id}")),
                    blame_summary: None,
                    workbench_id: CanonicalPodId::Research.as_str().into(),
                })
            }
            _ => Err("ResearchAnchorResolver expects ResearchClaim or FigurePin".into()),
        }
    }
}

pub(super) struct QuantAnchorResolver;
#[async_trait::async_trait]
impl AnchorResolver for QuantAnchorResolver {
    fn pod_id(&self) -> CanonicalPodId {
        CanonicalPodId::Quant
    }

    async fn resolve_context(
        &self,
        ctx: &ResolverContext<'_>,
        _parent_root: Option<&Path>,
        selector: &CausalAnchorSelector,
    ) -> Result<ResolvedAnchorContext, String> {
        let CausalAnchorSelector::QuantMetric {
            strategy_id,
            tearsheet_id,
            metric_key,
            slice_range,
        } = selector
        else {
            return Err("QuantAnchorResolver expects QuantMetric".into());
        };
        let slice_note = slice_range
            .map(|(a, b)| format!(" (bars {a}..{b})"))
            .unwrap_or_default();
        #[allow(unused_mut)]
        let mut excerpt = format!(
            "Strategy `{strategy_id}`, tearsheet `{tearsheet_id}`, metric `{metric_key}`{slice_note}"
        );
        #[cfg(feature = "custos-workbench-quant")]
        if let Some(ref quant) = ctx.quant_port {
            if let Ok(Some(strat)) = quant.get_strategy(strategy_id).await {
                if let Ok(Some(sheet)) = quant.get_latest_tearsheet(strategy_id, "").await {
                    excerpt = format!(
                        "Strategy `{}` ({}) · Sharpe {:.3} · MaxDD {:.2}% · Return {:.2}% · metric `{metric_key}`{slice_note}",
                        strat.name,
                        strat.symbol,
                        sheet.annualized_sharpe,
                        sheet.max_drawdown * 100.0,
                        sheet.total_return * 100.0,
                    );
                } else {
                    excerpt = format!(
                        "Strategy `{}` ({}) · tearsheet `{tearsheet_id}` · metric `{metric_key}`{slice_note}",
                        strat.name, strat.symbol
                    );
                }
            }
        }
        let _ = ctx;
        Ok(ResolvedAnchorContext {
            title: format!("Quant {metric_key}{slice_note}"),
            excerpt,
            linked_urn: Some(format!("urr://quant/strategy/{strategy_id}")),
            blame_summary: None,
            workbench_id: CanonicalPodId::Quant.as_str().into(),
        })
    }
}

pub(super) struct AssistantAnchorResolver;
#[async_trait::async_trait]
impl AnchorResolver for AssistantAnchorResolver {
    fn pod_id(&self) -> CanonicalPodId {
        CanonicalPodId::Assistant
    }

    async fn resolve_context(
        &self,
        ctx: &ResolverContext<'_>,
        _parent_root: Option<&Path>,
        selector: &CausalAnchorSelector,
    ) -> Result<ResolvedAnchorContext, String> {
        match selector {
            CausalAnchorSelector::AssistantDraft {
                draft_id,
                start_offset,
                end_offset,
                ..
            } => {
                #[allow(unused_mut)]
                let mut detail: Option<(String, String)> = None;
                #[cfg(feature = "custos-workbench-assistant")]
                if let Some(ref repo) = ctx.assistant_repo {
                    if let Ok(Some(draft)) = repo.get_draft_sync(draft_id) {
                        detail = Some((
                            format!("Draft: {}", draft.title),
                            draft.content.chars().take(600).collect(),
                        ));
                    }
                }
                let (title, excerpt) = detail.unwrap_or_else(|| {
                    (
                        format!("Draft {draft_id}"),
                        format!(
                            "Draft `{draft_id}` span {:?}..{:?}",
                            start_offset.unwrap_or(0),
                            end_offset.unwrap_or(0)
                        ),
                    )
                });
                Ok(ResolvedAnchorContext {
                    title,
                    excerpt,
                    linked_urn: Some(format!("urr://assistant/draft/{draft_id}")),
                    blame_summary: None,
                    workbench_id: CanonicalPodId::Assistant.as_str().into(),
                })
            }
            CausalAnchorSelector::ArtifactSpan {
                artifact_id,
                version,
                start_offset,
                end_offset,
                exact_text,
            } => {
                let wb = ctx
                    .store
                    .sovereign_spine()
                    .get_artifact_version(artifact_id, Some(*version))
                    .ok()
                    .flatten()
                    .and_then(|a| a.workbench_id)
                    .and_then(|w| CanonicalPodId::from_alias(&w))
                    .unwrap_or(CanonicalPodId::Assistant);
                Ok(ResolvedAnchorContext {
                    title: format!("Artifact `{artifact_id}` v{version}"),
                    excerpt: if exact_text.is_empty() {
                        format!("Span {start_offset}..{end_offset}")
                    } else {
                        exact_text.chars().take(600).collect()
                    },
                    linked_urn: Some(format!("urr://{}/artifact/{artifact_id}", wb.as_str())),
                    blame_summary: None,
                    workbench_id: wb.as_str().into(),
                })
            }
            _ => Err("AssistantAnchorResolver expects AssistantDraft or ArtifactSpan".into()),
        }
    }
}
