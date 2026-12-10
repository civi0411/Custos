//! Research sources, passage anchors, claims, and lineage use cases.

use crate::api::*;
use custos_workbench_research::{PassageAnchor, ResearchClaim, SourceRecord};

impl LocalApiDispatcher {
    pub(crate) async fn handle_research_sources(&self, req: ApiRequest) -> ApiResponse {
        match req.method.as_str() {
            METHOD_RESEARCH_SOURCES_LIST => {
                let research = match self.research_repo() {
                    Some(r) => r,
                    None => {
                        return ApiResponse::error(
                            req.id,
                            "ResearchRepository not configured on daemon",
                        )
                    }
                };
                match research.list_sources() {
                    Ok(sources) => match serde_json::to_value(&sources) {
                        Ok(val) => ApiResponse::success(req.id, val),
                        Err(e) => ApiResponse::error(req.id, e.to_string()),
                    },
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
                match research.save_source(&src) {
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
pub(crate) mod tests {
    use super::*;
    use custos_storage::SqliteTaskStore;
    use custos_workbench_research::ClaimGroundingLevel;

    #[tokio::test]
    async fn test_ingest_source_and_claim_transaction_rollback() {
        let store = SqliteTaskStore::new_in_memory().unwrap();
        let repo = custos_workbench_research::ResearchRepository::from_raw(store.db().writer_arc());

        // Baseline: no sources, no claims
        assert_eq!(repo.list_sources().unwrap().len(), 0);
        assert_eq!(repo.list_claims().unwrap().len(), 0);

        // 1. Success case: atomic insert of valid source and valid claim
        let source1 = SourceRecord {
            id: "src-1".to_string(),
            source_type: "paper".to_string(),
            title: "Valid Paper 1".to_string(),
            doi: Some("10.1234/paper1".to_string()),
            authors: vec!["Alice".to_string()],
            year: Some(2026),
            content_hash: "hash1".to_string(),
            local_path: None,
            verified: true,
            abstract_text: Some("Abstract 1".to_string()),
            full_text: None,
            created_at: 100,
        };
        let claim1 = ResearchClaim {
            id: "claim-1".to_string(),
            statement: "Claim 1 holds true".to_string(),
            level: ClaimGroundingLevel::L1Cited,
            confidence_score: 0.95,
            evidence_links: vec![],
            invariants: vec![],
            sealed_proof_uri: None,
            created_at: 100,
        };

        repo.ingest_source_and_claim_atomic(&source1, &claim1)
            .unwrap();
        assert_eq!(repo.list_sources().unwrap().len(), 1);
        assert_eq!(repo.list_claims().unwrap().len(), 1);

        // 2. Rollback case: valid source2 paired with an invalid claim (empty statement)
        let source2 = SourceRecord {
            id: "src-2-should-rollback".to_string(),
            source_type: "paper".to_string(),
            title: "Uncommitted Source".to_string(),
            doi: Some("10.1234/paper2".to_string()),
            authors: vec!["Bob".to_string()],
            year: Some(2026),
            content_hash: "hash2".to_string(),
            local_path: None,
            verified: false,
            abstract_text: None,
            full_text: None,
            created_at: 200,
        };

        let broken_claim = ResearchClaim {
            id: "claim-2".to_string(),
            statement: "".to_string(), // Triggers validation error during atomic ingestion
            level: ClaimGroundingLevel::L0Ungrounded,
            confidence_score: 0.1,
            evidence_links: vec![],
            invariants: vec![],
            sealed_proof_uri: None,
            created_at: 200,
        };

        let result = repo.ingest_source_and_claim_atomic(&source2, &broken_claim);
        assert!(
            result.is_err(),
            "Transaction should fail and abort on invalid claim"
        );

        // Verify Rollback: source2 was NOT committed to the database!
        let sources = repo.list_sources().unwrap();
        assert_eq!(
            sources.len(),
            1,
            "Only source1 should exist in the repository"
        );
        assert_eq!(sources[0].id, "src-1");
        assert!(!sources.iter().any(|s| s.id == "src-2-should-rollback"));

        let claims = repo.list_claims().unwrap();
        assert_eq!(
            claims.len(),
            1,
            "Only claim1 should exist in the repository"
        );
        assert_eq!(claims[0].id, "claim-1");
    }

    #[tokio::test]
    async fn test_research_sources_save_uses_workspace_files_port_containment() {
        use custos_contracts::WriteWorkspaceFileParams;
        use custos_engine::workspace::CreateWorkspaceRequest;
        use custos_integrations::workspace::LocalWorkspaceProvider;
        use std::sync::Arc;

        let store = Arc::new(SqliteTaskStore::new_in_memory().unwrap());
        let task_service = Arc::new(TaskService::new(store.clone()));
        let session_manager = Arc::new(SessionManager::with_store(store.clone()));
        let bridge_service = Arc::new(BridgeService::new(
            session_manager.clone(),
            task_service.clone(),
        ));
        let workspace_coord = Arc::new(WorkspaceCoordinator::new(
            store.clone(),
            Arc::new(LocalWorkspaceProvider::new()),
        ));
        let repo = Arc::new(custos_workbench_research::ResearchRepository::from_raw(
            store.db().writer_arc(),
        ));
        let dispatcher = LocalApiDispatcher::new(task_service, session_manager, bridge_service)
            .with_workspace(workspace_coord.clone())
            .with_research(repo.clone());

        let tmp = tempfile::tempdir().unwrap();
        let ws_dir = tmp.path().join("study_ws");
        let ws = workspace_coord
            .create_workspace(CreateWorkspaceRequest {
                name: "study_ws".into(),
                kind: custos_contracts::WorkspaceKind::Folder {
                    path: ws_dir.to_string_lossy().into_owned(),
                },
                path: ws_dir.to_string_lossy().into_owned(),
                lineage: None,
                owner_task_id: None,
                metadata: None,
                setup_script: None,
            })
            .await
            .unwrap();

        dispatcher
            .env
            .files
            .write_file(
                &ws,
                WriteWorkspaceFileParams {
                    workspace_id: ws.id.clone(),
                    path: "papers/quantum.txt".into(),
                    content: "Quantum error mitigation source text".into(),
                    create_parents: true,
                    overwrite: true,
                },
            )
            .await
            .unwrap();

        let traversal_resp = dispatcher
            .handle_research_sources(ApiRequest::new(
                "r-trav",
                METHOD_RESEARCH_SOURCES_SAVE,
                serde_json::json!({
                    "id": "src-trav",
                    "source_type": "paper",
                    "title": "Traversal Attempt",
                    "authors": ["Mallory"],
                    "content_hash": "h0",
                    "local_path": "../secret.txt",
                    "verified": false,
                    "created_at": 100
                }),
            ))
            .await;
        assert!(!traversal_resp.is_success());

        let outside_path = tmp.path().join("outside.txt");
        let outside_resp = dispatcher
            .handle_research_sources(ApiRequest::new(
                "r-out",
                METHOD_RESEARCH_SOURCES_SAVE,
                serde_json::json!({
                    "id": "src-out",
                    "source_type": "paper",
                    "title": "Outside Workspace",
                    "authors": ["Mallory"],
                    "content_hash": "h1",
                    "local_path": outside_path.to_string_lossy(),
                    "verified": false,
                    "created_at": 100
                }),
            ))
            .await;
        assert!(!outside_resp.is_success());

        let inside_file = ws_dir.join("papers/quantum.txt");
        let ok_resp = dispatcher
            .handle_research_sources(ApiRequest::new(
                "r-ok",
                METHOD_RESEARCH_SOURCES_SAVE,
                serde_json::json!({
                    "id": "src-contained",
                    "source_type": "paper",
                    "title": "Contained Paper",
                    "authors": ["Alice"],
                    "content_hash": "client-forged",
                    "local_path": inside_file.to_string_lossy(),
                    "verified": false,
                    "created_at": 100
                }),
            ))
            .await;
        assert!(
            ok_resp.is_success(),
            "Expected success: {:?}",
            ok_resp.error
        );
        let saved = repo.list_sources().unwrap();
        assert_eq!(saved.len(), 1);
        assert_eq!(saved[0].id, "src-contained");
        assert!(saved[0]
            .local_path
            .as_deref()
            .unwrap()
            .ends_with("quantum.txt"));
        assert!(saved[0].content_hash.starts_with("sha256:"));
    }
}
