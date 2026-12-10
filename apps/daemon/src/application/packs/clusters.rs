//! Workbench cluster status, placement footprint, and on-demand hibernation RPCs.

use super::super::*;
use custos_contracts::contributions::pack::{ClusterFootprintSnapshot, ClusterPlacement};

impl LocalApiDispatcher {
    pub(crate) async fn handle_clusters(&self, req: ApiRequest) -> ApiResponse {
        match req.method.as_str() {
            "clusters.list" | "v1.clusters.list" | "custos.clusters.list" => {
                let store = match self.kernel.sqlite_store.as_ref() {
                    Some(s) => s,
                    None => return ApiResponse::error(req.id, "SqliteTaskStore not configured"),
                };
                let items = match store.packages().list_inventory() {
                    Ok(v) => v,
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                };
                let mut snapshots = Vec::with_capacity(items.len());
                for item in items {
                    let is_enabled = (item.state == "builtin" || item.state == "installed")
                        && item.enabled_in_profile.as_deref() != Some("0");
                    let breakdown = super::workbench_storage::workbench_storage_breakdown(
                        store,
                        &item.component_id,
                    );
                    let quota_bytes = custos_engine::ModuleRegistry::global()
                        .get(&item.component_id)
                        .map(|m| m.storage_manifest().default_quota_bytes)
                        .unwrap_or(0);
                    let placement = if let Some(ref installed_path) = item.installed_path {
                        let base = std::path::Path::new(installed_path);
                        let worker_bin = base.join("bin").join("custos-worker");
                        let flat_bin = base.join("custos-worker");
                        if worker_bin.is_file() {
                            ClusterPlacement::LocalSidecar {
                                binary_path: worker_bin.display().to_string(),
                            }
                        } else if flat_bin.is_file() {
                            ClusterPlacement::LocalSidecar {
                                binary_path: flat_bin.display().to_string(),
                            }
                        } else {
                            ClusterPlacement::Embedded
                        }
                    } else {
                        ClusterPlacement::Embedded
                    };
                    let runtime_loaded = self.is_cluster_runtime_loaded(&item.component_id);
                    snapshots.push(ClusterFootprintSnapshot {
                        workbench_id: item.component_id,
                        state: item.state,
                        is_enabled,
                        runtime_loaded,
                        placement,
                        sqlite_bytes: breakdown.sqlite_bytes,
                        dataset_bytes: breakdown.dataset_bytes,
                        index_bytes: breakdown.index_bytes,
                        total_bytes: breakdown.total_bytes,
                        quota_bytes,
                    });
                }
                match serde_json::to_value(&snapshots) {
                    Ok(val) => ApiResponse::success(req.id, serde_json::json!({ "clusters": val })),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "clusters.hibernate" | "v1.clusters.hibernate" | "custos.clusters.hibernate" => {
                let workbench_id = match req
                    .params
                    .get("workbench_id")
                    .or_else(|| req.params.get("component_id"))
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                {
                    Some(id) => id,
                    None => return ApiResponse::error(req.id, "Missing 'workbench_id' parameter"),
                };
                let canonical = match workbench_id {
                    "coding" => "engineering",
                    other => other,
                };
                self.release_workbench_resources(canonical).await;
                self.release_workbench_resources(workbench_id).await;
                if let Some(store) = self.kernel.sqlite_store.as_ref() {
                    store.db().checkpoint_workbench_sqlite(workbench_id);
                }
                ApiResponse::success(
                    req.id,
                    serde_json::json!({
                        "status": "hibernated",
                        "workbench_id": workbench_id,
                        "runtime_loaded": self.is_cluster_runtime_loaded(workbench_id),
                    }),
                )
            }
            unknown => ApiResponse::error(req.id, format!("Unknown method: {unknown}")),
        }
    }

    fn is_cluster_runtime_loaded(&self, workbench_id: &str) -> bool {
        if self.workbenches.is_hibernated(workbench_id) {
            return false;
        }
        match workbench_id {
            #[cfg(feature = "custos-workbench-quant")]
            "quant" => self
                .workbenches
                .quant
                .read()
                .map(|g| g.is_some())
                .unwrap_or(false),
            #[cfg(feature = "custos-workbench-research")]
            "research" => self
                .workbenches
                .research
                .read()
                .map(|g| g.is_some())
                .unwrap_or(false),
            #[cfg(feature = "custos-workbench-assistant")]
            "assistant" | "copilot" => self
                .workbenches
                .assistant
                .read()
                .map(|g| g.is_some())
                .unwrap_or(false),
            "coding" | "engineering" => self.workbenches.pack_registry.has_pack("engineering"),
            other => self.workbenches.pack_registry.has_pack(other),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use custos_storage::SqliteTaskStore;
    use std::sync::Arc;

    #[tokio::test]
    async fn clusters_list_and_hibernate_report_footprints_and_release_runtime() {
        let store = Arc::new(SqliteTaskStore::new_in_memory().unwrap());
        let task_service = Arc::new(TaskService::new(store.clone()));
        let session_manager = Arc::new(SessionManager::with_store(store.clone()));
        let bridge_service = Arc::new(BridgeService::new(
            session_manager.clone(),
            task_service.clone(),
        ));
        let dispatcher = LocalApiDispatcher::new(task_service, session_manager, bridge_service)
            .with_sqlite_store(store);

        let list_res = dispatcher
            .handle_request(ApiRequest::new(
                "c1",
                "v1.clusters.list",
                serde_json::json!({}),
            ))
            .await;
        assert!(list_res.is_success(), "{:?}", list_res.error);
        let clusters = list_res.result.unwrap()["clusters"]
            .as_array()
            .cloned()
            .unwrap_or_default();
        assert!(!clusters.is_empty());

        let hib_res = dispatcher
            .handle_request(ApiRequest::new(
                "c2",
                "v1.clusters.hibernate",
                serde_json::json!({ "workbench_id": "research" }),
            ))
            .await;
        assert!(hib_res.is_success(), "{:?}", hib_res.error);
        assert_eq!(hib_res.result.unwrap()["status"], "hibernated");
    }
}
