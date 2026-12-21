use super::*;
#[tokio::test]
async fn outbox_dispatch_auto_resumes_suspended_studio_session_run() {
    let store = Arc::new(custos_storage::SqliteTaskStore::new_in_memory().unwrap());
    let task_service = Arc::new(TaskService::new(store.clone()));
    let session_manager = Arc::new(SessionManager::with_store(store.clone()));
    let bridge = Arc::new(BridgeService::new(
        session_manager.clone(),
        task_service.clone(),
    ));
    let runtime = Arc::new(
        custos_engine::workflow::TaskRuntime::new()
            .with_run_store(store.clone())
            .with_model(Arc::new(
                custos_integrations::cloud::fake::FakeProvider::with_default_text(
                    "test",
                    "Continued assistant response",
                ),
            )),
    );
    let dispatcher =
        LocalApiDispatcher::for_test(task_service.clone(), session_manager.clone(), bridge)
            .with_sqlite_store(store.clone())
            .with_outbox(Arc::new(store.outbox().clone()))
            .with_workflow(runtime);

    let session = session_manager
        .create_session(custos_contracts::SessionMode::Assisted)
        .await;
    let task = task_service
        .create_task("Studio suspended turn".into())
        .await
        .unwrap();

    // Persist a Suspended Studio run bound to `session.id` (no persona_id)
    let mut suspended_run = custos_contracts::Run::new(task.id.clone(), 1);
    suspended_run
        .transition(custos_contracts::RunStatus::Active)
        .unwrap();
    suspended_run
        .transition(custos_contracts::RunStatus::Suspended)
        .unwrap();
    suspended_run.metadata = serde_json::json!({
        "session_id": session.id.to_string(),
        "requested_model": "gpt-4.1",
    });
    store.runs().save_run(&mut suspended_run).unwrap();

    let created = dispatcher
        .handle_request(ApiRequest::new(
            "ob-create-resume",
            METHOD_ASSISTANT_OUTBOX_CREATE,
            serde_json::json!({
                "task_id": task.id,
                "action_type": "automation_schedule_job",
                "recipient": "sandbox://automation_schedule_job",
                "payload": { "name": "Resume fixture", "prompt": "Resume the suspended session", "interval_secs": 3600 },
            }),
        ))
        .await;
    assert!(created.is_success());
    let entry_id = created.result.unwrap()["id"].as_str().unwrap().to_string();

    // Approve with auto_dispatch: true exercises both auto_dispatch and Studio auto-resume
    let dispatched = dispatcher
        .handle_request(ApiRequest::new(
            "ob-approve-resume",
            METHOD_ASSISTANT_OUTBOX_APPROVE,
            serde_json::json!({ "id": entry_id, "auto_dispatch": true }),
        ))
        .await;
    assert!(dispatched.is_success(), "{:?}", dispatched.error);
    let res = dispatched.result.unwrap();
    assert_eq!(res["status"], "receipted");
    assert_eq!(res["resumed_session_id"], session.id.to_string());
    let resumed_run_id = res["resumed_run_id"]
        .as_str()
        .expect("resumed_run_id present");
    assert!(!resumed_run_id.is_empty());

    let updated_prev = store.runs().get_run(&suspended_run.id).unwrap().unwrap();
    assert_eq!(updated_prev.status, custos_contracts::RunStatus::Completed);
}

#[tokio::test]
async fn outbox_receipt_write_failure_keeps_dispatch_fenced() {
    assert_receipt_write_failure_keeps_dispatch_fenced(false).await;
}

#[tokio::test]
async fn triage_receipt_write_failure_keeps_dispatch_fenced() {
    assert_receipt_write_failure_keeps_dispatch_fenced(true).await;
}

async fn assert_receipt_write_failure_keeps_dispatch_fenced(triage: bool) {
    use custos_engine::contracts::storage::{OutboxPort, OutboxStatus};

    let store = Arc::new(custos_storage::SqliteTaskStore::new_in_memory().unwrap());
    let service = Arc::new(TaskService::new(store.clone()));
    let sessions = Arc::new(SessionManager::with_store(store.clone()));
    let bridge = Arc::new(BridgeService::new(sessions.clone(), service.clone()));
    let outbox = Arc::new(store.outbox().clone());
    let dispatcher = LocalApiDispatcher::for_test(service, sessions, bridge)
        .with_sqlite_store(store.clone())
        .with_outbox(outbox.clone());
    let created = dispatcher
        .handle_request(ApiRequest::new(
            "create",
            METHOD_ASSISTANT_OUTBOX_CREATE,
            serde_json::json!({
                "action_type": "automation_schedule_job",
                "recipient": "sandbox://automation_schedule_job",
                "payload": { "name": "Receipt failure fixture", "prompt": "Check receipt", "interval_secs": 3600 }
            }),
        ))
        .await;
    assert!(created.is_success(), "{:?}", created.error);
    let item = created.result.unwrap();
    let id = item["id"].as_str().unwrap();
    store
        .writer_arc()
        .lock()
        .unwrap()
        .execute_batch(
            "CREATE TRIGGER reject_outbox_receipt BEFORE UPDATE OF receipt_json ON outbox_entries
         BEGIN SELECT RAISE(ABORT, 'injected receipt write failure'); END;",
        )
        .unwrap();
    let mut events = dispatcher.kernel.event_bus.subscribe();
    let response = if triage {
        store.writer_arc().lock().unwrap().execute_batch(
            "INSERT INTO personas (id, name, role, default_workbench, memory_scope, allowed_triggers_json, acts_for_policy_json, created_at, updated_at)
             VALUES ('receipt-fixture', 'Receipt fixture', 'assistant', 'assistant', 'receipt-fixture', '[]', '{}', datetime('now'), datetime('now'));",
        ).unwrap();
        let now = chrono::Utc::now().to_rfc3339();
        let item: custos_contracts::oi::PersonaItem = serde_json::from_value(serde_json::json!({
            "id": "receipt-triage-item",
            "persona_id": "receipt-fixture",
            "bucket": "needs_you",
            "kind": "permit_approval",
            "title": "Receipt settlement fixture",
            "summary": "Verify that triage cannot redispatch an uncertain effect",
            "source_ref": {"source_kind": "outbox_entry", "source_id": id},
            "created_at": now,
            "updated_at": now,
        }))
        .unwrap();
        store.personas().upsert_item_sync(&item).unwrap();
        let response = dispatcher
            .handle_request(ApiRequest::new(
                "triage-approve",
                custos_protocol::local_api::METHOD_PERSONAS_ITEMS_RESOLVE,
                serde_json::json!({"item_id": item.id, "decision": "accept"}),
            ))
            .await;
        let persisted = custos_contracts::PersonaTriagePort::get_item(store.personas(), &item.id)
            .await
            .unwrap()
            .unwrap();
        assert!(persisted.resolved_at.is_none());
        response
    } else {
        dispatcher
            .handle_request(ApiRequest::new(
                "approve",
                METHOD_ASSISTANT_OUTBOX_APPROVE,
                serde_json::json!({"id": id, "auto_dispatch": true}),
            ))
            .await
    };
    let error = response
        .error
        .expect("settlement must report the storage error");
    assert!(error.contains("External effect completed"), "{error}");
    assert!(error.contains("injected receipt write failure"), "{error}");
    let stored = outbox.get(id).await.unwrap().unwrap();
    assert_eq!(stored.status, OutboxStatus::Dispatching);
    assert!(stored.receipt.is_none());
    while let Ok(event) = events.try_recv() {
        if let crate::api::contexts::DaemonBroadcastEvent::OutboxUpdated {
            id: event_id,
            status,
        } = event
        {
            assert!(event_id != id || status != "receipted");
        }
    }
    let retry = dispatcher
        .handle_request(ApiRequest::new(
            "new-request",
            METHOD_ASSISTANT_OUTBOX_DISPATCH,
            serde_json::json!({"id": id}),
        ))
        .await;
    assert!(!retry.is_success());
}
