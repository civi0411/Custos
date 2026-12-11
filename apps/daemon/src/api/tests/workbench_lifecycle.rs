use super::super::*;
use custos_engine::bridge::BridgeService;
use custos_engine::session::SessionManager;
use custos_engine::CreateTask;
use custos_engine::TaskService;
use std::sync::Arc;

#[cfg(all(
    feature = "custos-workbench-assistant",
    feature = "custos-workbench-quant"
))]
#[tokio::test]
async fn test_zero_footprint_workbench_sqlite_isolation_uninstall_and_purge() {
    let temp = tempfile::tempdir().unwrap();
    let db_path = temp.path().join("custos.db");
    let store = Arc::new(custos_storage::SqliteTaskStore::new(db_path.to_str().unwrap()).unwrap());

    // 1. Fresh file-backed store has ZERO wb_quant.sqlite / wb_research.sqlite files on disk
    let quant_db = store.db().workbench_db_path("quant").unwrap();
    let research_db = store.db().workbench_db_path("research").unwrap();
    assert!(
        !quant_db.exists(),
        "Uninstalled quant must consume 0 DB bytes"
    );
    assert!(
        !research_db.exists(),
        "Uninstalled research must consume 0 DB bytes"
    );
    assert_eq!(
        store.packages().list_enabled_components().unwrap(),
        vec!["assistant".to_string()]
    );

    let service = Arc::new(TaskService::new(store.clone()));
    let sessions = Arc::new(SessionManager::new());
    let bridge = Arc::new(BridgeService::new(sessions.clone(), service.clone()));
    let pack_registry = Arc::new(custos_engine::create_pack_registry_from_inventory(&[
        "assistant",
    ]));
    let dispatcher = LocalApiDispatcher::new(service, sessions, bridge)
        .with_pack_registry(pack_registry)
        .with_sqlite_store(store.clone());

    assert!(!dispatcher.has_quant());
    assert!(!quant_db.exists());

    // 1b. Fresh DB reports 'bundled_ready' (never auto-enabled on empty DB)
    let inv_initial = dispatcher
        .handle_request(ApiRequest {
            id: "inv_init".into(),
            method: "packages.list_inventory".into(),
            params: serde_json::json!({}),
        })
        .await;
    assert!(inv_initial.is_success(), "{:?}", inv_initial.error);
    let quant_init = inv_initial.result.unwrap()["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|i| i["component_id"] == "quant")
        .cloned()
        .expect("quant in inventory");
    assert_eq!(quant_init["availability"], "bundled_ready");
    assert!(!dispatcher.has_quant());

    // 2. Enabling bundled 'quant' activates in-place -> creates wb_quant.sqlite without copying binary blobs
    let enable_resp = dispatcher
        .handle_request(ApiRequest {
            id: "en_q".into(),
            method: "packages.enable".into(),
            params: serde_json::json!({ "component_id": "quant" }),
        })
        .await;
    assert!(
        enable_resp.is_success(),
        "Enable failed: {:?}",
        enable_resp.error
    );
    assert!(dispatcher.has_quant());
    assert!(
        quant_db.exists(),
        "wb_quant.sqlite must be created upon activation"
    );
    assert!(
        !research_db.exists(),
        "wb_research.sqlite must remain absent"
    );

    // 3. Uninstall with purge_data=true -> releases RAM, unregisters module, deletes wb_quant.sqlite
    let uninstall_resp = dispatcher
        .handle_request(ApiRequest {
            id: "uninst_q".into(),
            method: "packages.uninstall".into(),
            params: serde_json::json!({ "component_id": "quant", "purge_data": true }),
        })
        .await;
    assert!(
        uninstall_resp.is_success(),
        "Uninstall failed: {:?}",
        uninstall_resp.error
    );
    assert!(!dispatcher.has_quant());
    assert!(
        !quant_db.exists(),
        "Purge must remove wb_quant.sqlite completely"
    );

    // 4. Reopening store (simulating daemon restart) must NOT resurrect uninstalled 'quant'
    drop(dispatcher);
    drop(store);
    let reopened =
        Arc::new(custos_storage::SqliteTaskStore::new(db_path.to_str().unwrap()).unwrap());
    assert_eq!(
        reopened.packages().list_enabled_components().unwrap(),
        vec!["assistant".to_string()]
    );

    let reopened_service = Arc::new(TaskService::new(reopened.clone()));
    let reopened_sessions = Arc::new(SessionManager::new());
    let reopened_bridge = Arc::new(BridgeService::new(
        reopened_sessions.clone(),
        reopened_service.clone(),
    ));
    let reopened_dispatcher =
        LocalApiDispatcher::new(reopened_service, reopened_sessions, reopened_bridge)
            .with_pack_registry(Arc::new(
                custos_engine::create_pack_registry_from_inventory(&["assistant"]),
            ))
            .with_sqlite_store(reopened.clone());
    let inv_after = reopened_dispatcher
        .handle_request(ApiRequest {
            id: "inv_q_after".into(),
            method: "packages.list_inventory".into(),
            params: serde_json::json!({}),
        })
        .await;
    assert!(inv_after.is_success(), "{:?}", inv_after.error);
    let quant_item = inv_after.result.unwrap()["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|i| i["component_id"] == "quant")
        .cloned()
        .expect("quant row in inventory");
    assert_eq!(quant_item["availability"], "not_installed");
    assert!(!reopened_dispatcher.has_quant());
    assert!(!reopened
        .packages()
        .list_enabled_components()
        .unwrap()
        .contains(&"quant".to_string()));
}

#[cfg(all(
    feature = "custos-workbench-assistant",
    feature = "custos-workbench-coding"
))]
#[tokio::test]
async fn test_disable_and_uninstall_block_when_workbench_task_is_running() {
    let _reg_guard = crate::api::MODULE_REGISTRY_TEST_LOCK.lock().await;
    let store = Arc::new(custos_storage::SqliteTaskStore::new_in_memory().unwrap());
    let service = Arc::new(TaskService::new(store.clone()));
    let sessions = Arc::new(SessionManager::new());
    let bridge = Arc::new(BridgeService::new(sessions.clone(), service.clone()));
    let pack_registry = Arc::new(custos_engine::create_pack_registry_from_inventory(&[
        "assistant",
    ]));
    let dispatcher = LocalApiDispatcher::new(service.clone(), sessions, bridge)
        .with_pack_registry(pack_registry)
        .with_sqlite_store(store.clone());

    let en = dispatcher
        .handle_request(ApiRequest::new(
            "en_coding",
            "packages.enable",
            serde_json::json!({ "component_id": "coding" }),
        ))
        .await;
    assert!(en.is_success(), "{:?}", en.error);

    let (task, _) = service
        .execute_create(CreateTask {
            title: "Build release binary".into(),
            metadata: Some(serde_json::json!({ "pack_id": "coding" })),
            contract: None,
        })
        .await
        .unwrap();
    for target in ["queued", "running"] {
        let adv = dispatcher
            .handle_request(ApiRequest::new(
                target,
                "v1.tasks.advance",
                serde_json::json!({ "task_id": task.id, "target_status": target }),
            ))
            .await;
        assert!(adv.is_success(), "{target}: {:?}", adv.error);
    }

    let dis_blocked = dispatcher
        .handle_request(ApiRequest::new(
            "dis_blocked",
            "packages.disable",
            serde_json::json!({ "component_id": "coding" }),
        ))
        .await;
    assert!(!dis_blocked.is_success());
    assert!(dis_blocked
        .error
        .as_deref()
        .unwrap_or("")
        .contains("is running"));

    let uninst_blocked = dispatcher
        .handle_request(ApiRequest::new(
            "uninst_blocked",
            "packages.uninstall",
            serde_json::json!({ "component_id": "coding" }),
        ))
        .await;
    assert!(!uninst_blocked.is_success());
    assert!(uninst_blocked
        .error
        .as_deref()
        .unwrap_or("")
        .contains("is running"));

    let cancel = dispatcher
        .handle_request(ApiRequest::new(
            "cancel_t",
            "v1.tasks.cancel",
            serde_json::json!({ "task_id": task.id, "reason": "done" }),
        ))
        .await;
    assert!(cancel.is_success(), "{:?}", cancel.error);
    let dis_ok = dispatcher
        .handle_request(ApiRequest::new(
            "dis_ok",
            "packages.disable",
            serde_json::json!({ "component_id": "coding" }),
        ))
        .await;
    assert!(dis_ok.is_success(), "{:?}", dis_ok.error);

    // W1 Isolation: disabled coding pack must leave ModuleRegistry, template catalog, and candidate RPCs locked.
    assert!(!custos_engine::ModuleRegistry::global().has("coding"));

    let tpls_disabled = dispatcher
        .handle_request(ApiRequest::new(
            "tpls_disabled",
            "v1.personas.templates.list",
            serde_json::json!({}),
        ))
        .await;
    assert!(tpls_disabled.is_success(), "{:?}", tpls_disabled.error);
    let list_disabled = tpls_disabled.result.unwrap()["templates"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    assert!(
        !list_disabled.iter().any(|t| t["workbench"] == "coding"),
        "disabled coding templates must not leak: {list_disabled:?}"
    );
    assert!(list_disabled.iter().any(|t| t["role_tier"] == "boss"));

    let spawn_denied = dispatcher
        .handle_request(ApiRequest::new(
            "spawn_denied",
            "v1.workspaces.candidates.spawn",
            serde_json::json!({ "workspace_id": "ws-none", "prompt": "hi" }),
        ))
        .await;
    assert!(!spawn_denied.is_success());
    assert!(spawn_denied
        .error
        .as_deref()
        .unwrap_or("")
        .contains("pack_disabled"));

    let reenable_ok = dispatcher
        .handle_request(ApiRequest::new(
            "enable_ok",
            "packages.enable",
            serde_json::json!({ "component_id": "coding" }),
        ))
        .await;
    assert!(reenable_ok.is_success(), "{:?}", reenable_ok.error);
    assert!(custos_engine::ModuleRegistry::global().has("coding"));
}
