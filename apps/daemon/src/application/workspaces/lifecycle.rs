//! Workspace lifecycle use cases: create, get, list, archive, recover, inspect dirty, pick folder, steer.

use crate::api::*;
use custos_contracts::{ExecutionWorkspace, TerminalPort, WorkspaceId, WorkspaceKind};
use custos_engine::workspace::CreateWorkspaceRequest;

fn is_primary_workspace_root(ws: &ExecutionWorkspace) -> bool {
    match &ws.kind {
        WorkspaceKind::Git { repo_path, .. } => {
            let target = std::path::Path::new(&ws.path);
            let repo = std::path::Path::new(repo_path);
            target == repo
                || ws.path.trim_end_matches(['/', '\\']) == repo_path.trim_end_matches(['/', '\\'])
                || matches!(
                    (target.canonicalize(), repo.canonicalize()),
                    (Ok(a), Ok(b)) if a == b
                )
        }
        WorkspaceKind::Folder { .. } => ws.lineage.parent_workspace_id.is_none(),
        WorkspaceKind::RemoteSsh { .. } => true,
    }
}

impl LocalApiDispatcher {
    pub(crate) async fn handle_workspaces_lifecycle(&self, req: ApiRequest) -> ApiResponse {
        match req.method.as_str() {
            METHOD_WORKSPACES_CREATE => {
                let coordinator = match self.env.workspace.as_ref() {
                    Some(c) => c,
                    None => {
                        return ApiResponse::error(
                            req.id,
                            "WorkspaceCoordinator not configured on daemon",
                        )
                    }
                };
                let owner_task_id = req
                    .params
                    .get("owner_task_id")
                    .or_else(|| req.params.get("task_id"))
                    .and_then(|v| v.as_str())
                    .map(ToString::to_string);
                let params: CreateWorkspaceApiRequest = match serde_json::from_value(req.params) {
                    Ok(p) => p,
                    Err(e) => return ApiResponse::error(req.id, format!("Invalid params: {e}")),
                };
                let create_req = CreateWorkspaceRequest {
                    name: params.name,
                    kind: params.kind,
                    path: params.path,
                    lineage: params.lineage,
                    owner_task_id,
                    metadata: params.metadata,
                    setup_script: params.setup_script,
                };
                match coordinator.create_workspace(create_req).await {
                    Ok(ws) => {
                        if let Some(store) = self.kernel.sqlite_store.as_ref() {
                            let project_id = ws
                                .metadata
                                .get("project_id")
                                .and_then(|v| v.as_str())
                                .map(str::trim)
                                .filter(|s| !s.is_empty())
                                .map(str::to_string)
                                .unwrap_or_else(|| format!("proj_{}", ws.id.as_str()));
                            let now_ts = chrono::Utc::now().timestamp();
                            let _ = store.sovereign_spine().upsert_project(
                                &custos_storage::ProjectRecord {
                                    id: project_id,
                                    name: ws.name.clone(),
                                    root_path: (!ws.path.is_empty()).then(|| ws.path.clone()),
                                    created_at: now_ts,
                                    updated_at: now_ts,
                                },
                            );
                        }
                        match serde_json::to_value(&ws) {
                            Ok(val) => ApiResponse::success(req.id, val),
                            Err(e) => ApiResponse::error(req.id, e.to_string()),
                        }
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_WORKSPACES_GET => {
                let coordinator = match self.env.workspace.as_ref() {
                    Some(c) => c,
                    None => {
                        return ApiResponse::error(
                            req.id,
                            "WorkspaceCoordinator not configured on daemon",
                        )
                    }
                };
                let ws_id = match req.params.get("workspace_id").and_then(|v| v.as_str()) {
                    Some(id) => WorkspaceId::new(id),
                    None => return ApiResponse::error(req.id, "Missing workspace_id param"),
                };
                match coordinator.get_workspace(&ws_id).await {
                    Ok(Some(ws)) => match serde_json::to_value(&ws) {
                        Ok(val) => ApiResponse::success(req.id, val),
                        Err(e) => ApiResponse::error(req.id, e.to_string()),
                    },
                    Ok(None) => ApiResponse::error(req.id, format!("Workspace {ws_id} not found")),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_WORKSPACES_LIST => {
                let coordinator = match self.env.workspace.as_ref() {
                    Some(c) => c,
                    None => {
                        return ApiResponse::error(
                            req.id,
                            "WorkspaceCoordinator not configured on daemon",
                        )
                    }
                };
                match coordinator.list_workspaces().await {
                    Ok(list) => match serde_json::to_value(&list) {
                        Ok(val) => ApiResponse::success(req.id, val),
                        Err(e) => ApiResponse::error(req.id, e.to_string()),
                    },
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_WORKSPACES_ARCHIVE => {
                let coordinator = match self.env.workspace.as_ref() {
                    Some(c) => c,
                    None => {
                        return ApiResponse::error(
                            req.id,
                            "WorkspaceCoordinator not configured on daemon",
                        )
                    }
                };
                let params: ArchiveWorkspaceApiRequest = match serde_json::from_value(req.params) {
                    Ok(p) => p,
                    Err(e) => return ApiResponse::error(req.id, format!("Invalid params: {e}")),
                };
                let ws_id = WorkspaceId::new(params.workspace_id);
                match coordinator
                    .archive_workspace_with_force(&ws_id, params.delete_physical, params.force)
                    .await
                {
                    Ok(()) => ApiResponse::success(req.id, serde_json::json!({ "archived": true })),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.workspaces.delete" | "v1.workspaces.remove" => {
                let Some(coordinator) = self.env.workspace.as_ref() else {
                    return ApiResponse::error(
                        req.id,
                        "WorkspaceCoordinator not configured on daemon",
                    );
                };
                let delete_physical = req
                    .params
                    .get("delete_physical")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                let force = req
                    .params
                    .get("force")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                let mut ids: Vec<String> = req
                    .params
                    .get("workspace_ids")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|v| v.as_str().map(str::to_string))
                            .collect()
                    })
                    .unwrap_or_default();
                if let Some(single) = req
                    .params
                    .get("workspace_id")
                    .or_else(|| req.params.get("id"))
                    .and_then(|v| v.as_str())
                {
                    if !single.trim().is_empty() && !ids.iter().any(|x| x == single) {
                        ids.push(single.to_string());
                    }
                }
                if ids.is_empty() {
                    return ApiResponse::error(req.id, "Missing workspace_id or workspace_ids");
                }

                if delete_physical {
                    for raw_id in &ids {
                        let ws_id = WorkspaceId::new(raw_id.clone());
                        match coordinator.get_workspace(&ws_id).await {
                            Ok(Some(ws)) if is_primary_workspace_root(&ws) => {
                                return ApiResponse::error(
                                    req.id,
                                    format!(
                                        "Refusing physical deletion of primary workspace '{}'",
                                        ws.name
                                    ),
                                );
                            }
                            Ok(_) => {}
                            Err(e) => return ApiResponse::error(req.id, e.to_string()),
                        }
                    }
                }

                let mut deleted_ids = Vec::new();
                for raw_id in &ids {
                    if let Ok(sessions) = self.env.terminal.list_sessions(Some(raw_id)).await {
                        for sess in sessions {
                            let _ = self.env.terminal.terminate(&sess.id).await;
                        }
                    }
                    let ws_id = WorkspaceId::new(raw_id.clone());
                    match coordinator
                        .delete_workspace_with_force(&ws_id, delete_physical, force)
                        .await
                    {
                        Ok(true) => {
                            if let Some(store) = self.kernel.sqlite_store.as_ref() {
                                let _ = store.sovereign_spine().delete_artifacts_by_scope(
                                    Some(raw_id),
                                    None,
                                    None,
                                );
                            }
                            deleted_ids.push(raw_id.clone());
                        }
                        Ok(false) => {}
                        Err(e) => return ApiResponse::error(req.id, e.to_string()),
                    }
                }
                ApiResponse::success(
                    req.id,
                    serde_json::json!({
                        "deleted": true,
                        "deleted_ids": deleted_ids,
                    }),
                )
            }
            "v1.workspaces.update" => {
                let Some(coordinator) = self.env.workspace.as_ref() else {
                    return ApiResponse::error(
                        req.id,
                        "WorkspaceCoordinator not configured on daemon",
                    );
                };
                let Some(raw_id) = req
                    .params
                    .get("workspace_id")
                    .or_else(|| req.params.get("id"))
                    .and_then(|v| v.as_str())
                else {
                    return ApiResponse::error(req.id, "Missing workspace_id parameter");
                };
                let name = req.params.get("name").and_then(|v| v.as_str());
                let mut metadata = req.params.get("metadata").cloned();
                if let Some(serde_json::Value::Object(ref mut map)) = metadata {
                    map.remove("ephemeral");
                }
                match coordinator
                    .rename_workspace(&WorkspaceId::new(raw_id), name, metadata)
                    .await
                {
                    Ok(ws) => match serde_json::to_value(&ws) {
                        Ok(val) => ApiResponse::success(req.id, val),
                        Err(e) => ApiResponse::error(req.id, e.to_string()),
                    },
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_WORKSPACES_INSPECT_DIRTY => {
                let coordinator = match self.env.workspace.as_ref() {
                    Some(c) => c,
                    None => {
                        return ApiResponse::error(
                            req.id,
                            "WorkspaceCoordinator not configured on daemon",
                        )
                    }
                };
                let ws_id = match req
                    .params
                    .get("workspace_id")
                    .or_else(|| req.params.get("id"))
                    .and_then(|v| v.as_str())
                {
                    Some(id) => WorkspaceId::new(id),
                    None => return ApiResponse::error(req.id, "Missing workspace_id parameter"),
                };
                match coordinator.inspect_dirty(&ws_id).await {
                    Ok(dirty) => match serde_json::to_value(&dirty) {
                        Ok(val) => ApiResponse::success(req.id, val),
                        Err(e) => ApiResponse::error(req.id, e.to_string()),
                    },
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_WORKSPACES_RECOVER => {
                let coordinator = match self.env.workspace.as_ref() {
                    Some(c) => c,
                    None => {
                        return ApiResponse::error(
                            req.id,
                            "WorkspaceCoordinator not configured on daemon",
                        )
                    }
                };
                let target_id = req
                    .params
                    .get("workspace_id")
                    .or_else(|| req.params.get("id"))
                    .and_then(|v| v.as_str());

                match target_id {
                    Some(id) => {
                        let ws_id = WorkspaceId::new(id);
                        match coordinator.recover_workspace(&ws_id).await {
                            Ok(ws) => match serde_json::to_value(&ws) {
                                Ok(val) => ApiResponse::success(req.id, val),
                                Err(e) => ApiResponse::error(req.id, e.to_string()),
                            },
                            Err(e) => ApiResponse::error(req.id, e.to_string()),
                        }
                    }
                    None => match coordinator.reconcile_all().await {
                        Ok(recovered) => match serde_json::to_value(&recovered) {
                            Ok(val) => ApiResponse::success(req.id, val),
                            Err(e) => ApiResponse::error(req.id, e.to_string()),
                        },
                        Err(e) => ApiResponse::error(req.id, e.to_string()),
                    },
                }
            }
            METHOD_WORKSPACES_PICK_FOLDER => {
                let purpose = req.params.get("purpose").and_then(|v| v.as_str());
                let picked = custos_integrations::host::workspace::pick_folder(purpose).await;
                ApiResponse::success(req.id, serde_json::json!({ "path": picked }))
            }
            METHOD_WORKSPACES_AGENT_STEER => {
                let guidance = match req
                    .params
                    .get("guidance")
                    .or_else(|| req.params.get("instruction"))
                    .and_then(|v| v.as_str())
                {
                    Some(g) if !g.trim().is_empty() => g,
                    _ => {
                        return ApiResponse::error(
                            req.id,
                            "Missing guidance or instruction parameter",
                        )
                    }
                };
                let harness_id = req.params.get("harness_id").and_then(|v| v.as_str());
                let run_id = req.params.get("run_id").and_then(|v| v.as_str());

                if let (Some(h_id), Some(r_id)) = (harness_id, run_id) {
                    match self.env.harnesses.steer(h_id, r_id, guidance).await {
                        Ok(()) => {
                            ApiResponse::success(req.id, serde_json::json!({"steered": true}))
                        }
                        Err(err) => {
                            ApiResponse::error(req.id, format!("Failed to steer harness: {err}"))
                        }
                    }
                } else if let Some(r_id) = run_id {
                    let mut steered = false;
                    for desc in self.env.harnesses.list() {
                        if self
                            .env
                            .harnesses
                            .steer(&desc.id, r_id, guidance)
                            .await
                            .is_ok()
                        {
                            steered = true;
                            break;
                        }
                    }
                    if steered {
                        ApiResponse::success(req.id, serde_json::json!({"steered": true}))
                    } else {
                        ApiResponse::error(
                            req.id,
                            "Workspace steering is unavailable: this workspace is not bound to an active harness run",
                        )
                    }
                } else {
                    ApiResponse::error(
                        req.id,
                        "Workspace steering is unavailable: missing run_id or harness_id parameter",
                    )
                }
            }
            unknown => ApiResponse::error(req.id, format!("Unknown lifecycle method: {unknown}")),
        }
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use custos_integrations::workspace::LocalWorkspaceProvider;
    use custos_storage::SqliteTaskStore;
    use std::sync::Arc;

    #[tokio::test]
    async fn lifecycle_group_test_without_dispatcher() {
        let store = Arc::new(SqliteTaskStore::new_in_memory().unwrap());
        let provider = Arc::new(LocalWorkspaceProvider::new());
        let coordinator = WorkspaceCoordinator::new(store, provider);

        let list = coordinator.list_workspaces().await.unwrap();
        assert_eq!(list.len(), 0);

        let tmp = tempfile::tempdir().unwrap();
        let ws_path = tmp.path().join("lifecycle_test_ws");
        let create_req = CreateWorkspaceRequest {
            name: "lifecycle-test".to_string(),
            kind: custos_contracts::WorkspaceKind::Folder {
                path: ws_path.to_string_lossy().to_string(),
            },
            path: ws_path.to_string_lossy().to_string(),
            lineage: None,
            owner_task_id: None,
            metadata: None,
            setup_script: None,
        };
        let created = coordinator.create_workspace(create_req).await.unwrap();
        assert_eq!(created.name, "lifecycle-test");

        let fetched = coordinator.get_workspace(&created.id).await.unwrap();
        assert!(fetched.is_some());
        assert_eq!(fetched.unwrap().id, created.id);

        let updated_list = coordinator.list_workspaces().await.unwrap();
        assert_eq!(updated_list.len(), 1);

        coordinator
            .archive_workspace_with_force(&created.id, true, true)
            .await
            .unwrap();
        let after_archive = coordinator.get_workspace(&created.id).await.unwrap();
        assert!(after_archive.is_some());
        assert_eq!(
            after_archive.unwrap().status,
            custos_contracts::WorkspaceStatus::Archived
        );
    }
}
