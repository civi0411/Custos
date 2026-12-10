//! Workspaces application use cases organized by domain submodules:
//! - lifecycle: create, get, list, archive, recover, inspect dirty, pick folder, steer
//! - inspection: detect, file tree, read, write, diff, git status/switch/fetch/account
//! - changes: candidates spawn, compare, integrate
//! - github: accounts, login, auth status, viewer

pub mod changes;
pub mod github;
pub mod inspection;
pub mod lifecycle;

use crate::api::*;

impl LocalApiDispatcher {
    pub(crate) async fn handle_workspaces(&self, req: ApiRequest) -> ApiResponse {
        match req.method.as_str() {
            METHOD_WORKSPACES_CREATE
            | METHOD_WORKSPACES_GET
            | METHOD_WORKSPACES_LIST
            | METHOD_WORKSPACES_ARCHIVE
            | "v1.workspaces.delete"
            | "v1.workspaces.remove"
            | "v1.workspaces.update"
            | METHOD_WORKSPACES_INSPECT_DIRTY
            | METHOD_WORKSPACES_RECOVER
            | METHOD_WORKSPACES_PICK_FOLDER
            | METHOD_WORKSPACES_AGENT_STEER => self.handle_workspaces_lifecycle(req).await,

            METHOD_WORKSPACES_DETECT
            | METHOD_WORKSPACE_FILES_TREE
            | METHOD_WORKSPACE_FILES_READ
            | METHOD_WORKSPACE_FILES_WRITE
            | METHOD_WORKSPACE_FILES_CREATE_DIR
            | METHOD_WORKSPACE_FILES_RENAME
            | METHOD_WORKSPACE_FILES_DELETE
            | METHOD_WORKSPACE_FILES_SEARCH
            | METHOD_WORKSPACE_DIFF
            | METHOD_WORKSPACE_FILE_DIFF
            | METHOD_WORKSPACE_GIT_STAGE
            | METHOD_WORKSPACE_GIT_UNSTAGE
            | METHOD_WORKSPACE_GIT_DISCARD
            | METHOD_WORKSPACE_GIT_COMMIT
            | METHOD_GIT_REPOSITORY
            | METHOD_GIT_SWITCH
            | METHOD_GIT_FETCH
            | METHOD_GIT_PULL
            | METHOD_GIT_PUSH
            | METHOD_GIT_ACCOUNT
            | METHOD_GIT_GITHUB => self.handle_workspaces_inspection(req).await,

            METHOD_WORKSPACES_CANDIDATES_SPAWN
            | METHOD_WORKSPACES_CANDIDATES_COMPARE
            | METHOD_WORKSPACES_CANDIDATES_RACE
            | METHOD_WORKSPACES_INTEGRATE => self.handle_workspaces_changes(req).await,

            METHOD_GITHUB_ACCOUNTS
            | METHOD_GITHUB_LOGIN
            | METHOD_GITHUB_AUTH_STATUS
            | METHOD_GITHUB_VIEWER
            | METHOD_GITHUB_OVERVIEW
            | METHOD_GITHUB_REPOS_LIST
            | METHOD_GITHUB_REPOS_CLONE
            | METHOD_GITHUB_PRS_LIST
            | METHOD_GITHUB_PRS_CREATE
            | METHOD_GITHUB_ISSUES_LIST
            | METHOD_GITHUB_RUNS_LIST
            | METHOD_GITHUB_GIT_IDENTITY_SET
            | METHOD_GITHUB_ACTIVATE_DEFAULTS => self.handle_workspaces_github(req).await,

            #[cfg(feature = "custos-workbench-coding")]
            "v1.workspaces.symbol_index.rank" => self.handle_workspace_symbol_index_rank(req).await,
            #[cfg(not(feature = "custos-workbench-coding"))]
            "v1.workspaces.symbol_index.rank" => ApiResponse::error(
                req.id,
                "pack_disabled: Domain 'coding' is not installed or disabled under lite profile",
            ),

            unknown => ApiResponse::error(req.id, format!("Unknown method: {unknown}")),
        }
    }

    #[cfg(feature = "custos-workbench-coding")]
    async fn handle_workspace_symbol_index_rank(&self, req: ApiRequest) -> ApiResponse {
        use custos_contracts::pipeline::WorkbenchDataPod;
        use sha2::{Digest, Sha256};

        if let Err(denied) = self.require_pack_enabled("coding", &req.id) {
            return denied;
        }
        let workspace_id = match req.params.get("workspace_id").and_then(|v| v.as_str()) {
            Some(id) if !id.trim().is_empty() => id,
            _ => return ApiResponse::error(req.id, "Missing workspace_id parameter"),
        };
        let focus = req
            .params
            .get("focus_query")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let top_k = req
            .params
            .get("top_k")
            .and_then(|v| v.as_u64())
            .unwrap_or(12)
            .clamp(1, 64) as usize;

        let Some(ref coord) = self.env.workspace else {
            return ApiResponse::error(req.id, "WorkspaceCoordinator not configured");
        };
        let ws_id = custos_contracts::WorkspaceId(workspace_id.to_string());
        let ws = match coord.get_workspace(&ws_id).await {
            Ok(Some(ws)) => ws,
            Ok(None) => return ApiResponse::error(req.id, "Workspace not found"),
            Err(e) => return ApiResponse::error(req.id, e.to_string()),
        };
        let ds_store = match self.open_dataset_store_for("coding") {
            Ok(s) => s,
            Err(e) => return ApiResponse::error(req.id, e.to_string()),
        };
        let pod = custos_workbench_coding::CodingSymbolPod::open(
            ds_store.pod_dir().to_path_buf(),
            512 * 1024 * 1024,
        );
        let mut index = match pod.load_or_create() {
            Ok(i) => i,
            Err(e) => return ApiResponse::error(req.id, e.to_string()),
        };
        let tree = match self.env.files.get_file_tree(&ws, None, Some(3)).await {
            Ok(t) => t,
            Err(e) => return ApiResponse::error(req.id, e.to_string()),
        };
        let mut snapshot_files = Vec::new();
        let mut fresh_blobs = 0usize;
        let mut cached_blobs = 0usize;
        for entry in tree.entries.iter().filter(|e| !e.is_dir).take(200) {
            if ![".rs", ".ts", ".tsx", ".py", ".go", ".js"]
                .iter()
                .any(|ext| entry.path.ends_with(ext))
            {
                continue;
            }
            let Ok(file) = self
                .env
                .files
                .read_file(&ws, &entry.path, Some(32_768))
                .await
            else {
                continue;
            };
            if file.is_binary {
                continue;
            }
            let blob_hash = format!("{:x}", Sha256::digest(file.content.as_bytes()));
            if index.index_blob_if_missing(&blob_hash, &entry.path, &file.content) {
                fresh_blobs += 1;
            } else {
                cached_blobs += 1;
            }
            snapshot_files.push((entry.path.clone(), blob_hash));
        }
        if fresh_blobs > 0 {
            let _ = pod.persist(&index);
        }
        let ranked: Vec<serde_json::Value> = index
            .rank_relevant_files(&snapshot_files, focus, top_k)
            .into_iter()
            .map(|(path, score, signatures)| {
                serde_json::json!({
                    "path": path,
                    "score": score,
                    "signatures": signatures,
                })
            })
            .collect();
        let fp = pod.footprint();
        ApiResponse::success(
            req.id,
            serde_json::json!({
                "workspace_id": workspace_id,
                "fresh_blobs": fresh_blobs,
                "cached_blobs": cached_blobs,
                "total_indexed_blobs": index.blob_count(),
                "index_bytes": fp.index_bytes,
                "ranked": ranked,
            }),
        )
    }
}
