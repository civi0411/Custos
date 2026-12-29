//! Research sources, passage anchors, claims, and lineage use cases.

use crate::api::*;
use custos_workbench_research::{PassageAnchor, ResearchClaim, SourceRecord};

impl LocalApiDispatcher {
    pub(crate) async fn handle_research_sources(&self, req: ApiRequest) -> ApiResponse {
        match req.method.as_str() {
            METHOD_RESEARCH_SOURCES_LIST => {
                let Some(research) = self.research_repo() else {
                    return ApiResponse::error(
                        req.id,
                        "ResearchRepository not configured on daemon",
                    );
                };
                let study_id = req
                    .params
                    .get("study_id")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty());
                let listed = study_id.map_or_else(
                    || research.list_sources(),
                    |sid| research.list_sources_for_study(sid),
                );
                match listed.and_then(|s| {
                    serde_json::to_value(&s)
                        .map_err(|e| custos_contracts::DomainError::Validation(e.to_string()))
                }) {
                    Ok(val) => ApiResponse::success(req.id, val),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_RESEARCH_SOURCES_SAVE => {
                let research = match self.research_repo() {
                    Some(r) => r,
                    None => {
                        return ApiResponse::error(
                            req.id,
                            "ResearchRepository not configured on daemon",
                        )
                    }
                };
                let save_study_id = req
                    .params
                    .get("study_id")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_string);
                let mut src: SourceRecord = match serde_json::from_value(req.params) {
                    Ok(s) => s,
                    Err(e) => {
                        return ApiResponse::error(req.id, format!("Invalid source payload: {e}"))
                    }
                };
                const MAX_SOURCE_FILE_BYTES: u64 = 32 * 1024 * 1024;
                let file_bytes = match src
                    .local_path
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                {
                    Some(p) => {
                        if std::path::Path::new(p)
                            .components()
                            .any(|c| matches!(c, std::path::Component::ParentDir))
                        {
                            return ApiResponse::error(
                                req.id,
                                "Invalid local_path: parent directory '..' traversal is not permitted",
                            );
                        }
                        let Some(coordinator) = self.env.workspace.as_ref() else {
                            return ApiResponse::error(
                                req.id,
                                "WorkspaceCoordinator not configured; local_path requires a registered workspace",
                            );
                        };
                        let workspaces = match coordinator.list_workspaces().await {
                            Ok(ws) => ws,
                            Err(e) => return ApiResponse::error(req.id, e.to_string()),
                        };
                        let mut matched: Option<(String, Vec<u8>)> = None;
                        for ws in workspaces {
                            if !ws.is_ready() {
                                continue;
                            }
                            match self
                                .env
                                .files
                                .read_contained_file_bytes(&ws, p, MAX_SOURCE_FILE_BYTES)
                                .await
                            {
                                Ok(Some(found)) => {
                                    matched = Some(found);
                                    break;
                                }
                                Ok(None) => continue,
                                Err(e) => return ApiResponse::error(req.id, e.to_string()),
                            }
                        }
                        let Some((canonical_path, bytes)) = matched else {
                            return ApiResponse::error(
                                req.id,
                                "Source local_path must reside inside a registered workspace",
                            );
                        };
                        src.local_path = Some(canonical_path);
                        Some(bytes)
                    }
                    None => {
                        src.local_path = None;
                        None
                    }
                };
                let pdf_ocr_route = if file_bytes
                    .as_deref()
                    .is_some_and(|b| b.starts_with(b"%PDF-"))
                {
                    let (vision_ready, tess_ready) =
                        custos_integrations::local::sidecar::probe_pdf_ocr_capabilities().await;
                    file_bytes.as_deref().map(|b| {
                        super::synthesis_audit::inspect_pdf_ocr_route(b, vision_ready, tess_ready)
                    })
                } else {
                    None
                };
                let src = match custos_workbench_research::source_draft_with_bytes(
                    src,
                    file_bytes.as_deref(),
                ) {
                    Ok(src) => src,
                    Err(e) => return ApiResponse::error(req.id, e),
                };
                let prev_hash = research.get_source_hash(&src.id).ok().flatten();
                let save_result = match save_study_id.as_deref() {
                    Some(sid) => research.save_source_in_study(&src, sid),
                    None => research.save_source(&src),
                };
                match save_result {
                    Ok(()) => {
                        let mut downgraded_claims = 0usize;
                        let mut stale_reviews = 0usize;
                        if prev_hash.as_deref().is_some_and(|h| h != src.content_hash) {
                            downgraded_claims =
                                research.downgrade_claims_for_source(&src.id).unwrap_or(0);
                            if let Some(shared) = self.workbenches.shared_capabilities.as_ref() {
                                if let Ok(reviews) = shared.list_reviews(None, Some(&src.id)) {
                                    for rev in reviews {
                                        if rev.is_fresh && shared.mark_review_stale(&rev.id).is_ok()
                                        {
                                            stale_reviews += 1;
                                        }
                                    }
                                }
                            }
                        }
                        let src_vec_text = format!(
                            "{} {}",
                            src.title,
                            src.abstract_text.as_deref().unwrap_or("")
                        );
                        self.sync_research_vector_entry(
                            &format!("src:{}", src.id),
                            Some(&src_vec_text),
                        )
                        .await;
                        let _ = self.kernel.event_bus.send(
                            crate::api::contexts::DaemonBroadcastEvent::DomainDataUpdated {
                                workbench_id: "research".into(),
                                topic: "sources".into(),
                                workspace_id: None,
                                task_id: None,
                                actor: None,
                            },
                        );
                        ApiResponse::success(
                            req.id,
                            serde_json::json!({
                                "saved": true,
                                "id": src.id,
                                "downgraded_claims": downgraded_claims,
                                "stale_reviews": stale_reviews,
                                "ocr_route": pdf_ocr_route,
                            }),
                        )
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_RESEARCH_ANCHORS_LIST => {
                let research = match self.research_repo() {
                    Some(r) => r,
                    None => {
                        return ApiResponse::error(
                            req.id,
                            "ResearchRepository not configured on daemon",
                        )
                    }
                };
                let source_id = match req.params.get("source_id").and_then(|v| v.as_str()) {
                    Some(id) => id,
                    None => return ApiResponse::error(req.id, "Missing source_id parameter"),
                };
                match research.list_anchors_for_source(source_id) {
                    Ok(anchors) => match serde_json::to_value(&anchors) {
                        Ok(val) => ApiResponse::success(req.id, val),
                        Err(e) => ApiResponse::error(req.id, e.to_string()),
                    },
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_RESEARCH_ANCHORS_SAVE => {
                let research = match self.research_repo() {
                    Some(r) => r,
                    None => {
                        return ApiResponse::error(
                            req.id,
                            "ResearchRepository not configured on daemon",
                        )
                    }
                };
                let anchor: PassageAnchor = match serde_json::from_value(req.params) {
                    Ok(a) => a,
                    Err(e) => {
                        return ApiResponse::error(req.id, format!("Invalid anchor payload: {e}"))
                    }
                };
                let anchor = match custos_workbench_research::passage_draft(anchor) {
                    Ok(anchor) => anchor,
                    Err(e) => return ApiResponse::error(req.id, e),
                };
                match research.list_sources() {
                    Ok(sources) if sources.iter().any(|s| s.id == anchor.source_id) => {}
                    Ok(_) => return ApiResponse::error(req.id, "Passage source does not exist"),
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                }
                let prev_hash = research.get_anchor_hash(&anchor.id).ok().flatten();
                match research.save_anchor(&anchor) {
                    Ok(()) => {
                        let mut downgraded_claims = 0usize;
                        let mut stale_reviews = 0usize;
                        if prev_hash
                            .as_deref()
                            .is_some_and(|h| h != anchor.passage_hash)
                        {
                            downgraded_claims = research
                                .downgrade_claims_for_anchor(&anchor.id)
                                .unwrap_or(0);
                            if let Some(shared) = self.workbenches.shared_capabilities.as_ref() {
                                for target in [&anchor.id, &anchor.source_id] {
                                    if let Ok(reviews) = shared.list_reviews(None, Some(target)) {
                                        for rev in reviews {
                                            if rev.is_fresh
                                                && shared.mark_review_stale(&rev.id).is_ok()
                                            {
                                                stale_reviews += 1;
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        self.sync_research_vector_entry(
                            &format!("anc:{}", anchor.id),
                            Some(&anchor.exact_text),
                        )
                        .await;
                        let _ = self.kernel.event_bus.send(
                            crate::api::contexts::DaemonBroadcastEvent::DomainDataUpdated {
                                workbench_id: "research".into(),
                                topic: "anchors".into(),
                                workspace_id: None,
                                task_id: None,
                                actor: None,
                            },
                        );
                        ApiResponse::success(
                            req.id,
                            serde_json::json!({
                                "saved": true,
                                "id": anchor.id,
                                "downgraded_claims": downgraded_claims,
                                "stale_reviews": stale_reviews,
                            }),
                        )
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_RESEARCH_CLAIMS_LIST => {
                let research = match self.research_repo() {
                    Some(r) => r,
                    None => {
                        return ApiResponse::error(
                            req.id,
                            "ResearchRepository not configured on daemon",
                        )
                    }
                };
                match research.list_claims() {
                    Ok(claims) => match serde_json::to_value(&claims) {
                        Ok(val) => ApiResponse::success(req.id, val),
                        Err(e) => ApiResponse::error(req.id, e.to_string()),
                    },
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_RESEARCH_CLAIMS_SAVE => {
                let research = match self.research_repo() {
                    Some(r) => r,
                    None => {
                        return ApiResponse::error(
                            req.id,
                            "ResearchRepository not configured on daemon",
                        )
                    }
                };
                let claim: ResearchClaim = match serde_json::from_value(req.params) {
                    Ok(c) => c,
                    Err(e) => {
                        return ApiResponse::error(req.id, format!("Invalid claim payload: {e}"))
                    }
                };
                let claim = match custos_workbench_research::claim_draft(claim) {
                    Ok(claim) => claim,
                    Err(e) => return ApiResponse::error(req.id, e),
                };
                match research.save_claim(&claim) {
                    Ok(()) => {
                        let _ = self.kernel.event_bus.send(
                            crate::api::contexts::DaemonBroadcastEvent::DomainDataUpdated {
                                workbench_id: "research".into(),
                                topic: "claims".into(),
                                workspace_id: None,
                                task_id: None,
                                actor: None,
                            },
                        );
                        ApiResponse::success(
                            req.id,
                            serde_json::json!({ "saved": true, "id": claim.id }),
                        )
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_RESEARCH_LINEAGE_LIST => {
                let shared = match self.workbenches.shared_capabilities.as_ref() {
                    Some(s) => s,
                    None => {
                        return ApiResponse::error(
                            req.id,
                            "SharedCapabilitiesRepository not configured on daemon",
                        )
                    }
                };
                let artifact_path = match req.params.get("artifact_path").and_then(|v| v.as_str()) {
                    Some(path) => path,
                    None => return ApiResponse::error(req.id, "Missing artifact_path parameter"),
                };
                match shared.list_artifact_lineage(artifact_path) {
                    Ok(lineage) => match serde_json::to_value(&lineage) {
                        Ok(val) => ApiResponse::success(req.id, val),
                        Err(e) => ApiResponse::error(req.id, e.to_string()),
                    },
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            unknown => ApiResponse::error(
                req.id,
                format!("Unknown research sources method: {unknown}"),
            ),
        }
    }
}

#[cfg(test)]
#[path = "sources_tests.rs"]
pub(crate) mod tests;
