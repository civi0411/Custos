use std::sync::Arc;

use custos_engine::session::SessionManager;
use custos_engine::TaskService;
use custos_protocol::local_api::ApiRequest;

use crate::LocalApiDispatcher;

#[tokio::test]
async fn workspaces_delete_refuses_physical_deletion_of_primary_workspace_root() {
    let temp = tempfile::tempdir().unwrap();
    let primary_dir = temp.path().join("primary_repo");
    let sentinel = primary_dir.join("README.md");

    let store = Arc::new(custos_storage::SqliteTaskStore::new_in_memory().unwrap());
    let tasks = Arc::new(TaskService::new(store.clone()));
    let sessions = Arc::new(SessionManager::with_store(store.clone()));
    let bridge = Arc::new(custos_engine::bridge::BridgeService::new(
        sessions.clone(),
        tasks.clone(),
    ));
    let coordinator = Arc::new(custos_engine::workspace::WorkspaceCoordinator::new(
        store.clone(),
        Arc::new(custos_integrations::workspace::LocalWorkspaceProvider::new()),
    ));
    let api = LocalApiDispatcher::new(tasks, sessions, bridge)
        .with_sqlite_store(store)
        .with_workspace(coordinator.clone());

    let path_str = primary_dir.to_string_lossy().to_string();
    let created = api
        .handle_request(ApiRequest::new(
            "ws-create-primary",
            crate::custos_local_api::METHOD_WORKSPACES_CREATE,
            serde_json::json!({
                "name": "primary-repo",
                "kind": { "type": "folder", "path": path_str },
                "path": path_str
            }),
        ))
        .await;
    assert!(created.is_success(), "{:?}", created.error);
    let ws_id = created.result.unwrap()["id"].as_str().unwrap().to_string();
    std::fs::write(&sentinel, "# Do not delete me\n").unwrap();

    // Even if client attempts to inject ephemeral: true via update, physical delete MUST fail
    let _ = api
        .handle_request(ApiRequest::new(
            "ws-update-ephemeral",
            "v1.workspaces.update",
            serde_json::json!({
                "workspace_id": ws_id,
                "metadata": { "ephemeral": true }
            }),
        ))
        .await;

    let del_resp = api
        .handle_request(ApiRequest::new(
            "ws-del-phys",
            "v1.workspaces.delete",
            serde_json::json!({
                "workspace_id": ws_id,
                "delete_physical": true,
                "force": true
            }),
        ))
        .await;
    assert!(!del_resp.is_success());
    assert!(del_resp
        .error
        .unwrap_or_default()
        .contains("Refusing physical deletion of primary workspace"));
    assert!(
        sentinel.exists(),
        "primary workspace files must remain intact"
    );
    assert!(
        coordinator
            .get_workspace(&custos_contracts::WorkspaceId::new(&ws_id))
            .await
            .unwrap()
            .is_some(),
        "primary workspace record must not be deleted when physical deletion is refused"
    );
}
