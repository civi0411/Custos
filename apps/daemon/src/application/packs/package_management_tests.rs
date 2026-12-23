use super::*;

#[tokio::test]
async fn enable_reports_workbench_storage_initialization_failure_and_rolls_back_enabled_state() {
    let profile = tempfile::tempdir().unwrap();
    let db_path = profile.path().join("custos.db");
    let store = std::sync::Arc::new(
        custos_storage::SqliteTaskStore::new(db_path.to_str().unwrap()).unwrap(),
    );
    store
        .packages()
        .commit_installed("coding", "0.1.0", "any", None, "bundled://coding/0.1.0")
        .unwrap();
    std::fs::create_dir_all(profile.path().join("workbenches/wb_coding.sqlite")).unwrap();

    let tasks = std::sync::Arc::new(custos_engine::TaskService::new(store.clone()));
    let sessions = std::sync::Arc::new(custos_engine::session::SessionManager::with_store(
        store.clone(),
    ));
    let bridge = std::sync::Arc::new(custos_engine::bridge::BridgeService::new(
        sessions.clone(),
        tasks.clone(),
    ));
    let dispatcher =
        LocalApiDispatcher::new(tasks, sessions, bridge).with_sqlite_store(store.clone());
    let response = dispatcher
        .handle_request(ApiRequest::new(
            "enable-coding-failure",
            "v1.packages.enable",
            serde_json::json!({ "component_id": "coding" }),
        ))
        .await;

    assert!(!response.is_success());
    assert!(response
        .error
        .as_deref()
        .unwrap_or_default()
        .contains("Workbench was not activated"));
    let enabled = store.packages().list_enabled_components().unwrap();
    assert!(!enabled.iter().any(|component| component == "coding"));
    assert!(!dispatcher.workbenches.pack_registry.has_pack("coding"));
}

#[test]
fn lazy_cluster_activation_failure_keeps_workbench_hibernated_and_unregistered() {
    let profile = tempfile::tempdir().unwrap();
    let db_path = profile.path().join("custos.db");
    let store = std::sync::Arc::new(
        custos_storage::SqliteTaskStore::new(db_path.to_str().unwrap()).unwrap(),
    );
    store
        .packages()
        .commit_installed("coding", "0.1.0", "any", None, "bundled://coding/0.1.0")
        .unwrap();
    store.packages().enable("coding").unwrap();
    std::fs::create_dir_all(profile.path().join("workbenches/wb_coding.sqlite")).unwrap();

    let tasks = std::sync::Arc::new(custos_engine::TaskService::new(store.clone()));
    let sessions = std::sync::Arc::new(custos_engine::session::SessionManager::with_store(
        store.clone(),
    ));
    let bridge = std::sync::Arc::new(custos_engine::bridge::BridgeService::new(
        sessions.clone(),
        tasks.clone(),
    ));
    let dispatcher = LocalApiDispatcher::new(tasks, sessions, bridge).with_sqlite_store(store);

    assert!(dispatcher.workbenches.is_hibernated("coding"));
    dispatcher.ensure_workbench_awake("coding");
    assert!(dispatcher.workbenches.is_hibernated("coding"));
    assert!(!dispatcher.workbenches.pack_registry.has_pack("coding"));
}
