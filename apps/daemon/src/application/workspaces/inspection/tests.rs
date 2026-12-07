use custos_contracts::{
    ExecutionWorkspace, WorkspaceId, WorkspaceKind, WorkspaceStatus, WriteWorkspaceFileParams,
};
use custos_engine::contracts::workspace_files::WorkspaceFilesPort;
use custos_integrations::workspace::LocalWorkspaceFilesAdapter;

#[tokio::test]
async fn inspection_group_test_without_dispatcher() {
    let tmp = tempfile::tempdir().unwrap();
    let mut ws = ExecutionWorkspace::new(
        WorkspaceId::new("ws-test-inspect"),
        "test-inspect",
        WorkspaceKind::Folder {
            path: tmp.path().to_string_lossy().to_string(),
        },
        tmp.path().to_string_lossy().to_string(),
    );
    ws.status = WorkspaceStatus::Ready;

    let coordinator = LocalWorkspaceFilesAdapter::new();

    // Write a test file
    let write_params =
        WriteWorkspaceFileParams::new(ws.id.clone(), "hello.txt", "Hello, inspection!".to_string());
    let write_res = coordinator.write_file(&ws, write_params).await.unwrap();
    assert_eq!(write_res.content.len(), 18);

    // Read it back
    let content = coordinator.read_file(&ws, "hello.txt", None).await.unwrap();
    assert_eq!(content.content, "Hello, inspection!");

    // Get file tree
    let tree = coordinator.get_file_tree(&ws, None, None).await.unwrap();
    assert!(tree.entries.iter().any(|e| e.path == "hello.txt"));
}

#[tokio::test]
async fn workspace_file_ops_crud_and_search_enforce_sandbox() {
    use crate::api::{ApiRequest, LocalApiDispatcher};
    use std::sync::Arc;

    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().to_path_buf();
    let root_str = root.to_string_lossy().to_string();
    let seed_ws = ExecutionWorkspace::new(
        WorkspaceId::new("ws-seed"),
        "seed",
        WorkspaceKind::Folder {
            path: root_str.clone(),
        },
        root_str.clone(),
    );
    let seed_files = LocalWorkspaceFilesAdapter::new();
    for (rel, body) in [
        (".git/config", "[core]\n"),
        ("node_modules/pkg/index.js", "NEEDLE_IGNORED\n"),
        ("binary.bin", "\x00\x01NEEDLE_BINARY\n"),
    ] {
        seed_files
            .write_file(
                &seed_ws,
                WriteWorkspaceFileParams::new(seed_ws.id.clone(), rel, body),
            )
            .await
            .unwrap();
    }

    let store = Arc::new(custos_storage::SqliteTaskStore::new_in_memory().unwrap());
    let tasks = Arc::new(custos_engine::TaskService::new(store.clone()));
    let sessions = Arc::new(custos_engine::SessionManager::with_store(store.clone()));
    let bridge = Arc::new(custos_engine::bridge::BridgeService::new(
        sessions.clone(),
        tasks.clone(),
    ));
    let ws_coord = Arc::new(custos_engine::workspace::WorkspaceCoordinator::new(
        store.clone(),
        Arc::new(custos_integrations::workspace::LocalWorkspaceProvider::new()),
    ));
    let api = LocalApiDispatcher::new(tasks, sessions, bridge)
        .with_sqlite_store(store)
        .with_workspace(ws_coord);

    let ws_resp = api
        .handle_request(ApiRequest::new(
            "ws-1",
            "v1.workspaces.create",
            serde_json::json!({
                "name": "file-ops-ws",
                "kind": { "type": "folder", "path": root_str },
                "path": root_str,
            }),
        ))
        .await;
    assert!(ws_resp.is_success());
    let ws_id = ws_resp.result.unwrap()["id"].as_str().unwrap().to_string();

    // 1. create_dir
    let mkdir = api
        .handle_request(ApiRequest::new(
            "mk-1",
            "v1.workspace.files.create_dir",
            serde_json::json!({ "workspace_id": ws_id, "path": "src/utils" }),
        ))
        .await;
    assert!(mkdir.is_success(), "{:?}", mkdir.error);
    assert!(root.join("src/utils").is_dir());

    // Traversal must be rejected
    let escape = api
        .handle_request(ApiRequest::new(
            "mk-bad",
            "v1.workspace.files.create_dir",
            serde_json::json!({ "workspace_id": ws_id, "path": "../outside" }),
        ))
        .await;
    assert!(!escape.is_success());

    // Write file, then rename
    let write_helper = api
        .handle_request(ApiRequest::new(
            "wr-1",
            "v1.workspace.files.write",
            serde_json::json!({
                "workspace_id": ws_id,
                "path": "src/utils/helper.ts",
                "content": "export const NEEDLE_TOKEN = 42;\n",
            }),
        ))
        .await;
    assert!(write_helper.is_success(), "{:?}", write_helper.error);
    let ren = api
        .handle_request(ApiRequest::new(
            "ren-1",
            "v1.workspace.files.rename",
            serde_json::json!({
                "workspace_id": ws_id,
                "from_path": "src/utils/helper.ts",
                "to_path": "src/core/renamed.ts",
            }),
        ))
        .await;
    assert!(ren.is_success(), "{:?}", ren.error);
    assert!(!root.join("src/utils/helper.ts").exists());
    assert!(root.join("src/core/renamed.ts").is_file());

    // Search finds renamed.ts (case-insensitive) and skips node_modules + binary
    let search = api
        .handle_request(ApiRequest::new(
            "srch-1",
            "v1.workspace.files.search",
            serde_json::json!({ "workspace_id": ws_id, "query": "needle" }),
        ))
        .await;
    assert!(search.is_success(), "{:?}", search.error);
    let sres = search.result.unwrap();
    let matches = sres["matches"].as_array().unwrap();
    assert_eq!(matches.len(), 1);
    assert_eq!(matches[0]["path"], "src/core/renamed.ts");
    assert_eq!(matches[0]["line"], 1);
    assert_eq!(sres["truncated"], false);

    // Protecting .git and workspace root from deletion
    for protected in [".", ".git", ".git/config"] {
        let bad_del = api
            .handle_request(ApiRequest::new(
                "del-bad",
                "v1.workspace.files.delete",
                serde_json::json!({ "workspace_id": ws_id, "path": protected }),
            ))
            .await;
        assert!(!bad_del.is_success(), "expected block on {protected}");
    }
    assert!(root.join(".git/config").is_file());

    // Valid delete
    let ok_del = api
        .handle_request(ApiRequest::new(
            "del-ok",
            "v1.workspace.files.delete",
            serde_json::json!({ "workspace_id": ws_id, "path": "src/core/renamed.ts" }),
        ))
        .await;
    assert!(ok_del.is_success(), "{:?}", ok_del.error);
    assert!(!root.join("src/core/renamed.ts").exists());
}
