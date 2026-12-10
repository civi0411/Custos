//! Versioned Sovereign Stage artifact RPCs (`v1.artifacts.get` by ID,
//! `v1.artifacts.list_scoped`, `v1.artifacts.save_version`).
//! Remains strictly domain-blind (Law L1).

use super::super::shared_capabilities::LocalApiDispatcher;
use crate::api::*;
use crate::tool_executor::publish_artifact::MAX_ARTIFACT_CONTENT_BYTES;
use custos_contracts::{ArtifactLineageNode, ArtifactScopeFilter, ArtifactVersionRecord};

impl LocalApiDispatcher {
    pub(crate) async fn handle_artifact_versions(&self, req: ApiRequest) -> ApiResponse {
        match req.method.as_str() {
            METHOD_ARTIFACTS_LIST_SCOPED => self.handle_list_scoped_artifacts(req).await,
            METHOD_ARTIFACTS_SAVE_VERSION => self.handle_save_artifact_version(req).await,
            METHOD_ARTIFACTS_KV_GET => self.handle_get_artifact_kv(req).await,
            METHOD_ARTIFACTS_KV_SET => self.handle_set_artifact_kv(req).await,
            other => {
                ApiResponse::error(req.id, format!("Unknown artifact version method: {other}"))
            }
        }
    }

    pub(crate) async fn load_artifact_cas_text(
        &self,
        cas_sha256: &str,
    ) -> Result<Option<String>, String> {
        let cas = self.resolve_cas_store();
        match cas.get(cas_sha256).await {
            Ok(Some(bytes)) => match String::from_utf8(bytes) {
                Ok(text) => Ok(Some(text)),
                Err(e) => Err(format!("Artifact content is not valid UTF-8: {e}")),
            },
            Ok(None) => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }

    pub(crate) async fn handle_get_artifact_by_id(&self, req: ApiRequest) -> ApiResponse {
        let Some(store) = self.kernel.sqlite_store.as_ref() else {
            return ApiResponse::error(req.id, "SqliteTaskStore is not configured on daemon");
        };
        let Some(artifact_id) = req
            .params
            .get("artifact_id")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return ApiResponse::error(req.id, "Missing or empty 'artifact_id'");
        };
        let requested_version = req
            .params
            .get("version")
            .and_then(|v| v.as_u64())
            .map(|v| v as u32);

        let spine = store.sovereign_spine();
        let rec = match spine.get_artifact_version(artifact_id, requested_version) {
            Ok(Some(r)) => r,
            Ok(None) => {
                return ApiResponse::error(req.id, format!("Artifact '{artifact_id}' not found"))
            }
            Err(e) => return ApiResponse::error(req.id, e.to_string()),
        };

        let content = match self.load_artifact_cas_text(&rec.cas_sha256).await {
            Ok(Some(c)) => c,
            Ok(None) => {
                return ApiResponse::error(
                    req.id,
                    format!(
                        "CAS payload missing for artifact '{artifact_id}' v{}",
                        rec.version
                    ),
                )
            }
            Err(e) => return ApiResponse::error(req.id, e),
        };

        let versions = spine
            .list_artifact_versions_for_id(artifact_id)
            .unwrap_or_default();
        let structured = rec
            .structured_json
            .as_deref()
            .and_then(|s| serde_json::from_str::<serde_json::Value>(s).ok());

        ApiResponse::success(
            req.id,
            serde_json::json!({
                "artifact_id": rec.artifact_id,
                "artifact_path": rec.artifact_path,
                "version": rec.version,
                "title": rec.title,
                "kind": rec.kind,
                "domain": rec.domain,
                "language": rec.language,
                "mime": rec.mime,
                "cas_sha256": rec.cas_sha256,
                "size_bytes": rec.size_bytes,
                "content": content,
                "structured": structured,
                "digest": rec.digest,
                "source_urr": rec.source_urr,
                "workbench_id": rec.workbench_id,
                "workspace_id": rec.workspace_id,
                "task_id": rec.task_id,
                "room_id": rec.room_id,
                "session_id": rec.session_id,
                "run_id": rec.run_id,
                "author": rec.author,
                "author_persona_id": rec.author_persona_id,
                "created_at": rec.created_at,
                "versions": versions,
            }),
        )
    }

    async fn handle_list_scoped_artifacts(&self, req: ApiRequest) -> ApiResponse {
        let Some(store) = self.kernel.sqlite_store.as_ref() else {
            return ApiResponse::error(req.id, "SqliteTaskStore is not configured on daemon");
        };
        let s_opt = |key: &str| {
            req.params
                .get(key)
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
        };
        let filter = ArtifactScopeFilter {
            workbench_id: s_opt("workbench_id"),
            workspace_id: s_opt("workspace_id"),
            task_id: s_opt("task_id"),
            room_id: s_opt("room_id"),
            session_id: s_opt("session_id"),
            limit: req
                .params
                .get("limit")
                .and_then(|v| v.as_u64())
                .unwrap_or(50) as usize,
        };
        match store
            .sovereign_spine()
            .list_artifact_versions_scoped(&filter)
        {
            Ok(items) => ApiResponse::success(req.id, serde_json::json!({ "artifacts": items })),
            Err(e) => ApiResponse::error(req.id, e.to_string()),
        }
    }

    async fn handle_save_artifact_version(&self, req: ApiRequest) -> ApiResponse {
        let Some(store) = self.kernel.sqlite_store.as_ref() else {
            return ApiResponse::error(req.id, "SqliteTaskStore is not configured on daemon");
        };
        let Some(artifact_id) = req
            .params
            .get("artifact_id")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return ApiResponse::error(req.id, "Missing or empty 'artifact_id'");
        };
        let Some(content) = req.params.get("content").and_then(|v| v.as_str()) else {
            return ApiResponse::error(req.id, "Missing 'content'");
        };
        if content.trim().is_empty() || content.len() > MAX_ARTIFACT_CONTENT_BYTES {
            return ApiResponse::error(
                req.id,
                format!("Content must be non-empty and <= {MAX_ARTIFACT_CONTENT_BYTES} bytes"),
            );
        }

        let spine = store.sovereign_spine();
        let latest = match spine.get_artifact_version(artifact_id, None) {
            Ok(Some(r)) => r,
            Ok(None) => {
                return ApiResponse::error(req.id, format!("Artifact '{artifact_id}' not found"))
            }
            Err(e) => return ApiResponse::error(req.id, e.to_string()),
        };

        let cas = self.resolve_cas_store();
        let cas_ref = match cas.put(content.as_bytes(), latest.mime.clone()).await {
            Ok(r) => r,
            Err(e) => return ApiResponse::error(req.id, e.to_string()),
        };
        let next_ver = latest.version.saturating_add(1);
        let now_ts = chrono::Utc::now().timestamp();

        if let Err(e) = store
            .shared_capabilities()
            .record_artifact_lineage(&ArtifactLineageNode {
                artifact_path: latest.artifact_path.clone(),
                version: next_ver,
                content_hash: cas_ref.hash.clone(),
                produced_by_run_id: latest.run_id.clone(),
                parent_version_hash: Some(latest.cas_sha256.clone()),
                timestamp: now_ts,
            })
        {
            return ApiResponse::error(req.id, e.to_string());
        }

        let title = req
            .params
            .get("title")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(&latest.title)
            .to_string();

        let next_rec = ArtifactVersionRecord {
            artifact_id: latest.artifact_id.clone(),
            version: next_ver,
            artifact_path: latest.artifact_path.clone(),
            kind: latest.kind.clone(),
            domain: latest.domain.clone(),
            title,
            language: latest.language.clone(),
            mime: latest.mime.clone(),
            cas_sha256: cas_ref.hash.clone(),
            size_bytes: content.len() as u64,
            structured_json: latest.structured_json.clone(),
            digest: latest.digest.clone(),
            source_urr: latest.source_urr.clone(),
            profile_id: latest.profile_id.clone(),
            project_id: latest.project_id.clone(),
            workspace_id: latest.workspace_id.clone(),
            session_id: latest.session_id.clone(),
            task_id: latest.task_id.clone(),
            room_id: latest.room_id.clone(),
            run_id: latest.run_id.clone(),
            workbench_id: latest.workbench_id.clone(),
            author: "human".into(),
            author_persona_id: None,
            created_at: now_ts,
        };
        if let Err(e) = spine.insert_artifact_version(&next_rec) {
            return ApiResponse::error(req.id, e.to_string());
        }

        ApiResponse::success(
            req.id,
            serde_json::json!({
                "artifact": next_rec,
                "content": content,
            }),
        )
    }

    async fn handle_get_artifact_kv(&self, req: ApiRequest) -> ApiResponse {
        let Some(store) = self.kernel.sqlite_store.as_ref() else {
            return ApiResponse::error(req.id, "SqliteTaskStore not configured");
        };
        let aid = req
            .params
            .get("artifact_id")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let key = req.params.get("key").and_then(|v| v.as_str()).unwrap_or("");
        match store.sovereign_spine().get_artifact_kv(aid, key) {
            Ok(val) => ApiResponse::success(req.id, serde_json::json!({ "value_json": val })),
            Err(e) => ApiResponse::error(req.id, e.to_string()),
        }
    }

    async fn handle_set_artifact_kv(&self, req: ApiRequest) -> ApiResponse {
        let Some(store) = self.kernel.sqlite_store.as_ref() else {
            return ApiResponse::error(req.id, "SqliteTaskStore not configured");
        };
        let aid = req
            .params
            .get("artifact_id")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let key = req.params.get("key").and_then(|v| v.as_str()).unwrap_or("");
        let value_json = req
            .params
            .get("value_json")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        match store
            .sovereign_spine()
            .set_artifact_kv(aid, key, value_json)
        {
            Ok(()) => ApiResponse::success(req.id, serde_json::json!({ "saved": true })),
            Err(e) => ApiResponse::error(req.id, e.to_string()),
        }
    }
}
