use super::*;
use custos_contracts::oi::{
    builtin_superbot_templates, PersonaAskOption, PersonaAskQuestion, PersonaItemSource,
    PersonaRoleTier, PersonaRoomMessage, PersonaRoomSenderKind,
};
use custos_contracts::RunPort;
use std::sync::Arc;

#[tokio::test]
async fn governance_snapshot_quota_policy_blackboard_and_batch_resume() {
    let store = Arc::new(custos_storage::SqliteTaskStore::new_in_memory().unwrap());
    let task_service = Arc::new(TaskService::new(store.clone()));
    let session_manager = Arc::new(SessionManager::with_store(store.clone()));
    let bridge_service = Arc::new(BridgeService::new(
        session_manager.clone(),
        task_service.clone(),
    ));
    let (event_bus, mut rx) = tokio::sync::broadcast::channel(32);
    let runtime = Arc::new(
        custos_engine::workflow::TaskRuntime::new()
            .with_run_store(store.clone())
            .with_model(Arc::new(
                custos_integrations::cloud::fake::FakeProvider::with_default_text(
                    "test",
                    "Resumed with full context.",
                ),
            )),
    );
    let api = LocalApiDispatcher::new(task_service, session_manager, bridge_service)
        .with_sqlite_store(store.clone())
        .with_workflow(runtime)
        .with_event_bus(event_bus)
        .with_fleet_automation(Arc::new(store.fleet_automation().clone()));

    let boss = builtin_superbot_templates()
        .into_iter()
        .find(|t| t.role_tier == PersonaRoleTier::Boss)
        .unwrap()
        .into_profile(None, None);
    store.personas().upsert_persona(&boss).await.unwrap();

    // 1. Storage Quota Policy get/set
    let q_get = api
        .dispatch_application(ApiRequest::new(
            "q1",
            METHOD_SYSTEM_STORAGE_QUOTA_GET,
            serde_json::json!({}),
        ))
        .await;
    assert!(q_get.is_success(), "{:?}", q_get.error);
    let q_val = q_get.result.unwrap();
    assert_eq!(q_val["cas_quota_mb"], 2048);
    assert_eq!(q_val["worktree_ttl_hours"], 24);
    assert_eq!(q_val["idle_hibernate_minutes"], 10);

    let q_set = api
        .dispatch_application(ApiRequest::new(
            "q2",
            METHOD_SYSTEM_STORAGE_QUOTA_SET,
            serde_json::json!({
                "cas_quota_mb": 4096,
                "worktree_ttl_hours": 12,
                "idle_hibernate_minutes": 15
            }),
        ))
        .await;
    assert!(q_set.is_success(), "{:?}", q_set.error);
    assert_eq!(q_set.result.unwrap()["cas_quota_mb"], 4096);

    // 2. Typed Shared Blackboard publish + list + SSE event + spill_refs
    let bb_pub = api
        .dispatch_application(ApiRequest::new(
            "bb1",
            METHOD_BLACKBOARD_ARTIFACTS_PUBLISH,
            serde_json::json!({
                "kind": "interface_contract",
                "title": "Auth Token Schema",
                "summary": "JWT claims v2 with aud=custos",
                "content": "interface TokenClaims { sub: string; aud: 'custos'; }",
                "room_id": "dm:boss",
                "author_persona_id": "boss"
            }),
        ))
        .await;
    assert!(bb_pub.is_success(), "{:?}", bb_pub.error);
    let mut saw_bb_sse = false;
    while let Ok(ev) = rx.try_recv() {
        if matches!(ev, DaemonBroadcastEvent::BlackboardUpdated { ref kind, .. } if kind == "interface_contract")
        {
            saw_bb_sse = true;
        }
    }
    assert!(saw_bb_sse, "expected blackboard_updated SSE broadcast");

    let bb_list = api
        .dispatch_application(ApiRequest::new(
            "bb2",
            METHOD_BLACKBOARD_ARTIFACTS_LIST,
            serde_json::json!({ "room_id": "dm:boss" }),
        ))
        .await;
    assert_eq!(
        bb_list.result.unwrap()["artifacts"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    let spills = blackboard::load_blackboard_spill_refs(&store, None, Some("dm:boss"), 10);
    assert_eq!(spills.len(), 1);
    assert!(spills[0].contains("Auth Token Schema"));

    // 3. AgentPrune room transcript compaction (<= 6 messages, <= 12,000 chars)
    let msgs: Vec<PersonaRoomMessage> = (0..12)
        .map(|i| PersonaRoomMessage {
            id: format!("m-{i}"),
            room_id: "r1".into(),
            sender: "owner".into(),
            sender_kind: PersonaRoomSenderKind::Owner,
            target_persona_id: None,
            root_request_id: None,
            content: "x".repeat(3_000),
            task_id: None,
            run_id: None,
            metadata: None,
            created_at: "2026-12-07T00:00:00Z".into(),
        })
        .collect();
    let msg_refs: Vec<&PersonaRoomMessage> = msgs.iter().collect();
    let pruned = model_routing::format_pruned_room_transcript(&msg_refs, 6, 12_000);
    assert!(pruned.len() <= 6);
    assert!(pruned.join("\n").chars().count() <= 12_100);

    // 4. Persona Ask persists oi_explain + dual_ledger on run.metadata & splits system_prompt
    let ask_res = api
        .dispatch_application(ApiRequest::new(
            "ask1",
            METHOD_PERSONAS_ASK,
            serde_json::json!({
                "persona_id": "boss",
                "prompt": "Coordinate auth migration"
            }),
        ))
        .await;
    assert!(ask_res.is_success(), "{:?}", ask_res.error);
    let ask_val = ask_res.result.unwrap();
    assert!(
        ask_val["dual_ledger"]["allocated_budget_tokens"]
            .as_u64()
            .unwrap()
            > 0
    );
    let ask_run_id = ask_val["run_id"].as_str().unwrap();
    let persisted_run = store.runs().get_run(ask_run_id).unwrap().unwrap();
    assert!(persisted_run.metadata.get("dual_ledger").is_some());

    // 5. Batched HITL resolve coalesces 2 items in same (persona_id, room_id) into 1 continuation run
    let mut suspended_run =
        custos_contracts::Run::new(ask_val["task_id"].as_str().unwrap().to_string(), 1);
    suspended_run.metadata = serde_json::json!({
        "room_id": "dm:boss",
        "checkpoint_messages": [
            { "role": "user", "content": "Deploy service" },
            { "role": "assistant", "content": "Checking options" }
        ]
    });
    RunPort::save_run(store.as_ref(), &mut suspended_run)
        .await
        .unwrap();

    for idx in [1, 2] {
        let item = PersonaItem {
            id: format!("pitem-batch-{idx}"),
            persona_id: "boss".into(),
            bucket: PersonaItemBucket::NeedsYou,
            kind: PersonaItemKind::PermitApproval,
            title: format!("Question {idx}"),
            summary: "Select target".into(),
            ask_questions: vec![PersonaAskQuestion {
                id: format!("q{idx}"),
                prompt: "Which region?".into(),
                multi_select: false,
                options: vec![PersonaAskOption {
                    id: "us".into(),
                    label: "us-east".into(),
                    recommended: true,
                }],
            }],
            source_ref: Some(PersonaItemSource {
                source_kind: "ask_user".into(),
                source_id: format!("ask-{idx}"),
            }),
            task_id: Some(ask_val["task_id"].as_str().unwrap().to_string()),
            run_id: Some(suspended_run.id.clone()),
            priority: 100,
            payload_json: serde_json::json!({ "room_id": "dm:boss" }),
            created_at: "2026-12-07T00:00:00Z".into(),
            updated_at: "2026-12-07T00:00:00Z".into(),
            resolved_at: None,
        };
        store.personas().upsert_item(&item).await.unwrap();
    }

    let batch_res = api
        .dispatch_application(ApiRequest::new(
            "b1",
            METHOD_PERSONAS_ITEMS_BATCH_RESOLVE,
            serde_json::json!({
                "resolutions": [
                    { "item_id": "pitem-batch-1", "decision": "answer", "selected_options": ["us-east"] },
                    { "item_id": "pitem-batch-2", "decision": "answer", "selected_options": ["canary"] }
                ]
            }),
        ))
        .await;
    assert!(batch_res.is_success(), "{:?}", batch_res.error);
    let batch_val = batch_res.result.unwrap();
    assert_eq!(batch_val["resolved"].as_array().unwrap().len(), 2);
    assert_eq!(batch_val["continuation_runs"].as_array().unwrap().len(), 1);
    assert_eq!(
        batch_val["resolved"][0]["started_run_id"],
        batch_val["resolved"][1]["started_run_id"]
    );

    // 6. Coalesced Zero-Polling Governance Snapshot returns all 10 fields
    let snap_res = api
        .dispatch_application(ApiRequest::new(
            "snap1",
            METHOD_GOVERNANCE_SNAPSHOT,
            serde_json::json!({}),
        ))
        .await;
    assert!(snap_res.is_success(), "{:?}", snap_res.error);
    let snap = snap_res.result.unwrap();
    for key in [
        "pending_hooks",
        "bot_escalations",
        "bot_handled_items",
        "memory_proposals",
        "outbox_actions",
        "active_grants",
        "personas",
        "recent_runs",
        "automations",
        "global_metrics",
    ] {
        assert!(
            snap.get(key).is_some(),
            "missing governance snapshot key: {key}"
        );
    }

    // 7. Runtime storage reaper skips fresh files and respects quota policy
    let tmp = tempfile::tempdir().unwrap();
    let scratch = tmp.path().join("runtime").join("scratch");
    std::fs::create_dir_all(&scratch).unwrap();
    let fresh_file = scratch.join("fresh.txt");
    std::fs::write(&fresh_file, b"keep").unwrap();
    let reap = crate::bootstrap::reaper::reap_stale_runtime_storage(&store, tmp.path()).await;
    assert_eq!(reap.scratch_entries_removed, 0);
    assert!(fresh_file.exists());
}
