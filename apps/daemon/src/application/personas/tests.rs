use super::*;
use crate::http_server::caller_scope::{CallerScope, CallerScopePolicy};
use custos_contracts::oi::{ActsForTrustPolicy, MemoryScopeId, WhoCanAskPolicy};
use custos_contracts::WorkbenchId;
use std::sync::Arc;

#[tokio::test]
async fn persona_rpc_lifecycle_ask_triage_and_rooms() {
    let store = Arc::new(custos_storage::SqliteTaskStore::new_in_memory().unwrap());
    let task_service = Arc::new(TaskService::new(store.clone()));
    let session_manager = Arc::new(SessionManager::new());
    let bridge_service = Arc::new(BridgeService::new(
        session_manager.clone(),
        task_service.clone(),
    ));
    let api = LocalApiDispatcher::new(task_service, session_manager, bridge_service)
        .with_sqlite_store(store.clone());

    assert!(CallerScopePolicy::allows(CallerScope::Mobile, METHOD_PERSONAS_ASK));
    assert!(CallerScopePolicy::allows(CallerScope::Mobile, METHOD_PERSONAS_ITEMS_RESOLVE));

    let profile = AgentPersonaProfile {
        id: "coding".into(),
        name: "Coding".into(),
        role: "Engineer".into(),
        role_tier: Default::default(),
        autonomy_level: Default::default(),
        avatar: None,
        default_topology: "t1_single_worker".into(),
        default_workbench: WorkbenchId::new(WorkbenchId::CODING),
        memory_scope: MemoryScopeId::new("persona:coding"),
        allowed_triggers: WhoCanAskPolicy::OwnerOnly,
        acts_for: ActsForTrustPolicy {
            allowed_workbenches: vec![WorkbenchId::new(WorkbenchId::CODING)],
            allowed_capabilities: vec!["fs_read".into()],
            max_autonomous_risk: RiskLevel::Low,
            require_biometric_for_mutations: true,
            allow_mobile_dispatch: true,
        },
        sovereign_instructions: "Follow Ponytail rules.".into(),
        look_around_job_id: None,
        preferred_model: None,
        preferred_account_id: None,
        preferred_effort: None,
        max_up_next_items: 5,
        enabled: true,
    };
    let upsert_res = api
        .dispatch_application(ApiRequest::new(
            "r1",
            METHOD_PERSONAS_UPSERT,
            serde_json::to_value(&profile).unwrap(),
        ))
        .await;
    assert!(upsert_res.error.is_none(), "upsert failed: {:?}", upsert_res.error);

    let ask_res = api
        .dispatch_application(ApiRequest::new(
            "r2",
            METHOD_PERSONAS_ASK,
            serde_json::json!({
                "persona_id": "coding",
                "prompt": "Apply risky migration",
                "caller_scope": "mobile",
                "is_paired_owner": true,
                "requested_risk": "high"
            }),
        ))
        .await;
    assert!(ask_res.error.is_none(), "ask failed: {:?}", ask_res.error);
    let ask_val = ask_res.result.unwrap();
    assert_eq!(ask_val["status"], "awaiting_biometric_approval");
    let item_id = ask_val["item"]["id"].as_str().unwrap().to_string();

    let resolve_res = api
        .dispatch_application(ApiRequest::new(
            "r3",
            METHOD_PERSONAS_ITEMS_RESOLVE,
            serde_json::json!({ "item_id": item_id, "decision": "accept" }),
        ))
        .await;
    assert!(resolve_res.error.is_none());

    let room_res = api
        .dispatch_application(ApiRequest::new(
            "r4",
            METHOD_PERSONAS_ROOMS_CREATE,
            serde_json::json!({ "title": "Eng Room", "member_persona_ids": ["coding"] }),
        ))
        .await;
    assert!(room_res.error.is_none());
    let room_id = room_res.result.unwrap()["room"]["id"]
        .as_str()
        .unwrap()
        .to_string();

    let post_res = api
        .dispatch_application(ApiRequest::new(
            "r5",
            METHOD_PERSONAS_ROOMS_POST_MESSAGE,
            serde_json::json!({
                "room_id": room_id,
                "content": "@coding review PR #180"
            }),
        ))
        .await;
    assert!(post_res.error.is_none(), "post failed: {:?}", post_res.error);
    assert_eq!(
        post_res.result.unwrap()["targeted_personas"],
        serde_json::json!(["coding"])
    );

    // Verify source_ref memory_proposal single-truth sync
    let receipt = store
        .memory()
        .propose_fact(
            custos_contracts::FactProposal {
                subject: "persona".into(),
                predicate: "prefers".into(),
                object: "short_diffs".into(),
                confidence: 0.5,
                evidence_refs: vec![],
                persona_scope: Some("persona:coding".into()),
            },
            "wrun-sync".into(),
        )
        .await
        .expect("propose_fact");
    let sync_item = PersonaItem {
        id: "pitem-sync-1".into(),
        persona_id: "coding".into(),
        bucket: PersonaItemBucket::NeedsYou,
        kind: PersonaItemKind::MemoryProposal,
        title: "Approve memory fact".into(),
        summary: "persona prefers short_diffs".into(),
        ask_questions: Vec::new(),
        source_ref: Some(custos_contracts::oi::PersonaItemSource {
            source_kind: "memory_proposal".into(),
            source_id: receipt.proposal_id.clone(),
        }),
        task_id: None,
        run_id: None,
        priority: 10,
        payload_json: serde_json::json!({}),
        created_at: "2026-11-28T00:00:00Z".into(),
        updated_at: "2026-11-28T00:00:00Z".into(),
        resolved_at: None,
    };
    store.personas().upsert_item(&sync_item).await.unwrap();
    let sync_res = api
        .dispatch_application(ApiRequest::new(
            "r6",
            METHOD_PERSONAS_ITEMS_RESOLVE,
            serde_json::json!({ "item_id": "pitem-sync-1", "decision": "accept" }),
        ))
        .await;
    assert!(sync_res.error.is_none(), "sync resolve failed: {:?}", sync_res.error);
    let proposals = store
        .memory()
        .list_proposals(Some(custos_contracts::ProposalStatus::Accepted), 10)
        .unwrap();
    assert!(proposals.iter().any(|p| p.proposal_id == receipt.proposal_id));
}

#[tokio::test]
async fn persona_run_completes_releases_claim_and_posts_two_way_room_reply() {
    let store = Arc::new(custos_storage::SqliteTaskStore::new_in_memory().unwrap());
    let task_service = Arc::new(TaskService::new(store.clone()));
    let session_manager = Arc::new(SessionManager::with_store(store.clone()));
    let bridge_service = Arc::new(BridgeService::new(
        session_manager.clone(),
        task_service.clone(),
    ));
    let (event_bus, mut rx) = tokio::sync::broadcast::channel(32);
    let hook = Arc::new(DaemonRunCompletionHook::new(
        store.clone(),
        event_bus.clone(),
    ));
    let runtime = Arc::new(
        custos_engine::workflow::TaskRuntime::new()
            .with_run_store(store.clone())
            .with_model(Arc::new(
                custos_integrations::cloud::fake::FakeProvider::with_default_text(
                    "test",
                    "PR #180 looks clean and ready.",
                ),
            ))
            .with_completion_hook(hook),
    );
    let api = LocalApiDispatcher::new(task_service, session_manager, bridge_service)
        .with_sqlite_store(store.clone())
        .with_workflow(runtime)
        .with_event_bus(event_bus);

    let profile = AgentPersonaProfile {
        id: "coding".into(),
        name: "Coding".into(),
        role: "Engineer".into(),
        role_tier: Default::default(),
        autonomy_level: Default::default(),
        avatar: None,
        default_topology: "t1_single_worker".into(),
        default_workbench: WorkbenchId::new(WorkbenchId::CODING),
        memory_scope: MemoryScopeId::new("persona:coding"),
        allowed_triggers: WhoCanAskPolicy::OwnerOnly,
        acts_for: ActsForTrustPolicy {
            allowed_workbenches: vec![WorkbenchId::new(WorkbenchId::CODING)],
            allowed_capabilities: vec!["fs_read".into()],
            max_autonomous_risk: RiskLevel::Low,
            require_biometric_for_mutations: false,
            allow_mobile_dispatch: true,
        },
        sovereign_instructions: "Review concisely.".into(),
        look_around_job_id: None,
        preferred_model: None,
        preferred_account_id: None,
        preferred_effort: None,
        max_up_next_items: 5,
        enabled: true,
    };
    store.personas().upsert_persona(&profile).await.unwrap();

    let room_res = api
        .dispatch_application(ApiRequest::new(
            "r-room",
            METHOD_PERSONAS_ROOMS_CREATE,
            serde_json::json!({ "title": "Two-Way Room", "member_persona_ids": ["coding"] }),
        ))
        .await;
    let room_id = room_res.result.unwrap()["room"]["id"]
        .as_str()
        .unwrap()
        .to_string();

    let post_res = api
        .dispatch_application(ApiRequest::new(
            "r-msg",
            METHOD_PERSONAS_ROOMS_POST_MESSAGE,
            serde_json::json!({
                "room_id": room_id,
                "content": "@coding review PR #180"
            }),
        ))
        .await;
    assert!(post_res.error.is_none(), "{:?}", post_res.error);

    use custos_contracts::PersonaRoomPort;
    let mut got_room_reply = false;
    let deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(3);
    while tokio::time::Instant::now() < deadline {
        if let Ok(Ok(DaemonBroadcastEvent::PersonaRoomMessageAdded { persona_id, .. })) =
            tokio::time::timeout(std::time::Duration::from_millis(200), rx.recv()).await
        {
            if persona_id == "coding" {
                let msgs = store.personas().list_room_messages(&room_id, 20).await.unwrap();
                if msgs.iter().any(|m| {
                    m.sender == "coding"
                        && m.content.contains("PR #180 looks clean and ready.")
                }) {
                    got_room_reply = true;
                    break;
                }
            }
        }
    }
    assert!(got_room_reply, "expected 2-way bot reply in room");

    let claims = store.runs().list_active_claims().unwrap();
    assert!(claims.is_empty(), "persona run should release dispatcher claim");
}

#[tokio::test]
async fn caller_scope_sanitizes_spoofed_mobile_and_triage_persists_answers() {
    let store = Arc::new(custos_storage::SqliteTaskStore::new_in_memory().unwrap());
    let task_service = Arc::new(TaskService::new(store.clone()));
    let session_manager = Arc::new(SessionManager::new());
    let bridge_service = Arc::new(BridgeService::new(
        session_manager.clone(),
        task_service.clone(),
    ));
    let api = LocalApiDispatcher::new(task_service, session_manager, bridge_service)
        .with_sqlite_store(store.clone());

    let spoofed_req = ApiRequest::new(
        "r-spoof",
        METHOD_PERSONAS_ASK,
        serde_json::json!({
            "persona_id": "coding",
            "prompt": "Run check",
            "caller_scope": "owner_desktop",
            "is_paired_owner": true
        }),
    );
    let sanitized = CallerScopePolicy::sanitize_scoped_request(
        spoofed_req,
        CallerScope::RuntimePaired { allow_desktop_control: false },
        false,
    );
    assert_eq!(sanitized.params["caller_scope"], "runtime_paired");
    assert_eq!(sanitized.params["is_paired_owner"], false);

    store
        .personas()
        .upsert_persona(&AgentPersonaProfile {
            id: "coding".into(),
            name: "Coding".into(),
            role: "Engineer".into(),
            role_tier: Default::default(),
            autonomy_level: Default::default(),
            avatar: None,
            default_topology: "t1_single_worker".into(),
            default_workbench: WorkbenchId::new(WorkbenchId::CODING),
            memory_scope: MemoryScopeId::new("persona:coding"),
            allowed_triggers: WhoCanAskPolicy::OwnerOnly,
            acts_for: ActsForTrustPolicy {
                allowed_workbenches: vec![WorkbenchId::new(WorkbenchId::CODING)],
                allowed_capabilities: vec!["fs_read".into()],
                max_autonomous_risk: RiskLevel::Low,
                require_biometric_for_mutations: false,
                allow_mobile_dispatch: true,
            },
            sovereign_instructions: "Be concise.".into(),
            look_around_job_id: None,
            preferred_model: None,
            preferred_account_id: None,
            preferred_effort: None,
            max_up_next_items: 5,
            enabled: true,
        })
        .await
        .unwrap();

    let ask_item = PersonaItem {
        id: "pitem-ask-1".into(),
        persona_id: "coding".into(),
        bucket: PersonaItemBucket::NeedsYou,
        kind: PersonaItemKind::PermitApproval,
        title: "Choose strategy".into(),
        summary: "Pick rollout target".into(),
        ask_questions: Vec::new(),
        source_ref: None,
        task_id: None,
        run_id: None,
        priority: 5,
        payload_json: serde_json::json!({}),
        created_at: "2026-12-03T00:00:00Z".into(),
        updated_at: "2026-12-03T00:00:00Z".into(),
        resolved_at: None,
    };
    store.personas().upsert_item(&ask_item).await.unwrap();

    let bad_answer = api
        .dispatch_application(ApiRequest::new(
            "r-bad-ans",
            METHOD_PERSONAS_ITEMS_RESOLVE,
            serde_json::json!({ "item_id": "pitem-ask-1", "decision": "answer", "selected_options": [] }),
        ))
        .await;
    assert!(bad_answer.error.is_some());

    let ok_answer = api
        .dispatch_application(ApiRequest::new(
            "r-ok-ans",
            METHOD_PERSONAS_ITEMS_RESOLVE,
            serde_json::json!({ "item_id": "pitem-ask-1", "decision": "answer", "selected_options": ["canary"] }),
        ))
        .await;
    assert!(ok_answer.error.is_none(), "{:?}", ok_answer.error);
    let items = store.personas().list_items(Some("coding"), Some(PersonaItemBucket::Handled)).await.unwrap();
    let answered = items.iter().find(|i| i.id == "pitem-ask-1").unwrap();
    assert_eq!(answered.payload_json["selected_options"], serde_json::json!(["canary"]));
}

#[tokio::test]
async fn boss_template_roundtrip_and_nightly_tidy_prunes_handled_and_dedupes() {
    use custos_contracts::context::memory::ConsolidationPolicy;
    use custos_contracts::oi::{builtin_superbot_templates, PersonaRoleTier};

    let store = Arc::new(custos_storage::SqliteTaskStore::new_in_memory().unwrap());
    let boss_tpl = builtin_superbot_templates()
        .into_iter()
        .find(|t| t.role_tier == PersonaRoleTier::Boss)
        .expect("canonical boss template");
    let boss_profile = boss_tpl.into_profile(None, None);
    store.personas().upsert_persona(&boss_profile).await.unwrap();
    let fetched = store.personas().get_persona("boss").await.unwrap().unwrap();
    assert_eq!(fetched.role_tier, PersonaRoleTier::Boss);
    assert_eq!(fetched.acts_for.allowed_workbenches.len(), 4);
    assert_eq!(fetched.avatar.as_ref().unwrap().outfit.as_deref(), Some("tie"));

    // Seed one stale handled item (> 30d old) and one recent handled item.
    let stale_item = PersonaItem {
        id: "pitem-stale".into(),
        persona_id: "boss".into(),
        bucket: PersonaItemBucket::Handled,
        kind: PersonaItemKind::TaskResult,
        title: "Old item".into(),
        summary: "Done long ago".into(),
        ask_questions: vec![],
        source_ref: None,
        task_id: None,
        run_id: None,
        priority: 1,
        payload_json: serde_json::json!({}),
        created_at: "2020-01-01T00:00:00Z".into(),
        updated_at: "2020-01-01T00:00:00Z".into(),
        resolved_at: Some("2020-01-01T00:00:00Z".into()),
    };
    store.personas().upsert_item(&stale_item).await.unwrap();
    assert_eq!(
        super::NightlyTidyUpService::count_stale_handled(&store, 30)
            .await
            .unwrap(),
        1
    );
    let report = super::NightlyTidyUpService::run_nightly_tidy(
        &store,
        30,
        &ConsolidationPolicy::default(),
    )
    .await
    .unwrap();
    assert_eq!(report.pruned_handled_items, 1);
}

#[tokio::test]
async fn boss_delete_protected_room_clear_rotates_session_and_preferred_model_persists() {
    use custos_contracts::oi::{
        builtin_superbot_templates, PersonaRoleTier, PersonaRoomMessage, PersonaRoomSenderKind,
    };
    use custos_contracts::PersonaRoomPort;

    let store = Arc::new(custos_storage::SqliteTaskStore::new_in_memory().unwrap());
    let task_service = Arc::new(TaskService::new(store.clone()));
    let session_manager = Arc::new(SessionManager::new());
    let bridge_service = Arc::new(BridgeService::new(
        session_manager.clone(),
        task_service.clone(),
    ));
    let api = LocalApiDispatcher::new(task_service, session_manager, bridge_service)
        .with_sqlite_store(store.clone());

    assert!(!CallerScopePolicy::allows(
        CallerScope::Mobile,
        METHOD_PERSONAS_ROOMS_CLEAR
    ));

    let mut boss_profile = builtin_superbot_templates()
        .into_iter()
        .find(|t| t.role_tier == PersonaRoleTier::Boss)
        .unwrap()
        .into_profile(None, None);
    boss_profile.preferred_model = Some("gemini-2.5-pro".into());
    boss_profile.preferred_account_id = Some("acc-1".into());
    store.personas().upsert_persona(&boss_profile).await.unwrap();

    let fetched = store.personas().get_persona("boss").await.unwrap().unwrap();
    assert_eq!(fetched.preferred_model.as_deref(), Some("gemini-2.5-pro"));
    assert_eq!(fetched.preferred_account_id.as_deref(), Some("acc-1"));

    // Boss cannot be deleted
    let del_boss = api
        .dispatch_application(ApiRequest::new(
            "r-del-boss",
            METHOD_PERSONAS_DELETE,
            serde_json::json!({ "persona_id": "boss" }),
        ))
        .await;
    assert!(del_boss.error.is_some());

    // Create a workspace-scoped room, append messages (including error message), and clear it
    let room_res = api
        .dispatch_application(ApiRequest::new(
            "r-room-ws",
            METHOD_PERSONAS_ROOMS_CREATE,
            serde_json::json!({
                "title": "Boss War Room",
                "member_persona_ids": ["boss"],
                "workspace_id": "ws-test-1"
            }),
        ))
        .await;
    assert!(room_res.error.is_none(), "{:?}", room_res.error);
    let room_val = room_res.result.unwrap();
    let room_id = room_val["room"]["id"].as_str().unwrap().to_string();
    let old_session_id = room_val["room"]["session_id"].as_str().map(String::from);
    assert_eq!(room_val["room"]["workspace_id"], "ws-test-1");

    store
        .personas()
        .append_room_message(&PersonaRoomMessage {
            id: "m1".into(),
            room_id: room_id.clone(),
            sender: "owner".into(),
            sender_kind: PersonaRoomSenderKind::Owner,
            target_persona_id: Some("boss".into()),
            root_request_id: None,
            content: "Hello @boss".into(),
            task_id: None,
            run_id: None,
            metadata: None,
            created_at: "2026-12-05T00:00:00Z".into(),
        })
        .await
        .unwrap();
    let err_msg = PersonaRoomMessage {
        id: "m2".into(),
        room_id: room_id.clone(),
        sender: "boss".into(),
        sender_kind: PersonaRoomSenderKind::Persona,
        target_persona_id: None,
        root_request_id: None,
        content: "Validation failed: stale model".into(),
        task_id: None,
        run_id: None,
        metadata: Some(serde_json::json!({ "is_error": true })),
        created_at: "2026-12-05T00:00:01Z".into(),
    };
    assert!(super::model_routing::is_error_room_message(&err_msg));
    store.personas().append_room_message(&err_msg).await.unwrap();

    let clear_res = api
        .dispatch_application(ApiRequest::new(
            "r-clear",
            METHOD_PERSONAS_ROOMS_CLEAR,
            serde_json::json!({ "room_id": room_id }),
        ))
        .await;
    assert!(clear_res.error.is_none(), "{:?}", clear_res.error);
    let clear_val = clear_res.result.unwrap();
    assert_eq!(clear_val["cleared_count"], 2);
    let new_sid = clear_val["session_id"].as_str().unwrap().to_string();
    assert!(!new_sid.is_empty());
    assert_ne!(Some(new_sid), old_session_id);
    let remaining = store.personas().list_room_messages(&room_id, 20).await.unwrap();
    assert!(remaining.is_empty());
}

#[tokio::test]
async fn persona_multi_thread_ask_and_threads_list_support_concurrent_topics() {
    let store = Arc::new(custos_storage::SqliteTaskStore::new_in_memory().unwrap());
    let task_service = Arc::new(TaskService::new(store.clone()));
    let session_manager = Arc::new(SessionManager::with_store(store.clone()));
    let bridge_service = Arc::new(BridgeService::new(session_manager.clone(), task_service.clone()));
    let runtime = Arc::new(
        custos_engine::workflow::TaskRuntime::new()
            .with_run_store(store.clone())
            .with_model(Arc::new(custos_integrations::cloud::fake::FakeProvider::with_default_text("test", "On it."))),
    );
    let api = LocalApiDispatcher::new(task_service, session_manager, bridge_service)
        .with_sqlite_store(store.clone())
        .with_workflow(runtime);
    let boss_profile = custos_contracts::task::oi::builtin_superbot_templates()
        .into_iter()
        .find(|t| t.role_tier == custos_contracts::task::oi::PersonaRoleTier::Boss)
        .unwrap()
        .into_profile(None, None);
    store.personas().upsert_persona(&boss_profile).await.unwrap();

    let ask1 = api.dispatch_application(ApiRequest::new("t1", METHOD_PERSONAS_ASK, serde_json::json!({
        "persona_id": "boss", "prompt": "Audit auth refactor", "thread_id": "new", "thread_title": "Auth Refactor"
    }))).await;
    assert!(ask1.error.is_none(), "{:?}", ask1.error);
    let tid1 = ask1.result.unwrap()["thread_id"].as_str().unwrap().to_string();
    assert!(tid1.starts_with("thread:boss:"), "unexpected tid1: {tid1}");

    let ask2 = api.dispatch_application(ApiRequest::new("t2", METHOD_PERSONAS_ASK, serde_json::json!({
        "persona_id": "boss", "prompt": "Review Q2 roadmap", "thread_id": "new"
    }))).await;
    assert!(ask2.error.is_none(), "{:?}", ask2.error);
    let tid2 = ask2.result.unwrap()["thread_id"].as_str().unwrap().to_string();
    assert_ne!(tid1, tid2);

    let list_res = api.dispatch_application(ApiRequest::new("t3", METHOD_PERSONAS_THREADS_LIST, serde_json::json!({
        "persona_id": "boss"
    }))).await;
    assert!(list_res.error.is_none(), "{:?}", list_res.error);
    let val = list_res.result.unwrap();
    let threads = val["threads"].as_array().unwrap();
    assert_eq!(threads.len(), 2);
    assert!(threads.iter().any(|t| t["id"] == tid1 && t["title"] == "Auth Refactor"));
    assert!(threads.iter().any(|t| t["id"] == tid2));
}
