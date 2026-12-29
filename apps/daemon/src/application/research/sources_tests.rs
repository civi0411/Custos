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

#[tokio::test]
async fn test_research_sources_api_scopes_by_study_id() {
    use std::sync::Arc;
    let store = Arc::new(SqliteTaskStore::new_in_memory().unwrap());
    let task_service = Arc::new(TaskService::new(store.clone()));
    let session_manager = Arc::new(SessionManager::with_store(store.clone()));
    let bridge_service = Arc::new(BridgeService::new(
        session_manager.clone(),
        task_service.clone(),
    ));
    let repo = Arc::new(custos_workbench_research::ResearchRepository::from_raw(
        store.db().writer_arc(),
    ));
    let dispatcher =
        LocalApiDispatcher::new(task_service, session_manager, bridge_service).with_research(repo);

    for (id, sid) in [("src-a", "study-a"), ("src-b", "study-b")] {
        let resp = dispatcher
            .handle_research_sources(ApiRequest::new(
                id,
                METHOD_RESEARCH_SOURCES_SAVE,
                serde_json::json!({
                    "id": id,
                    "study_id": sid,
                    "source_type": "paper",
                    "title": format!("Paper {sid}"),
                    "authors": ["Alice"],
                    "content_hash": "h",
                    "verified": false,
                    "created_at": 100
                }),
            ))
            .await;
        assert!(resp.is_success(), "{:?}", resp.error);
    }

    let list_a = dispatcher
        .handle_research_sources(ApiRequest::new(
            "list-a",
            METHOD_RESEARCH_SOURCES_LIST,
            serde_json::json!({ "study_id": "study-a" }),
        ))
        .await;
    assert!(list_a.is_success(), "{:?}", list_a.error);
    let arr = list_a.result.unwrap();
    assert_eq!(arr.as_array().unwrap().len(), 1);
    assert_eq!(arr[0]["id"], "src-a");
}
