//! Versioned Sovereign Stage artifact RPCs (`v1.artifacts.get` by ID,
//! `v1.artifacts.list_scoped`, `v1.artifacts.save_version`).
//! Remains strictly domain-blind (Law L1).

use super::super::shared_capabilities::LocalApiDispatcher;
use crate::api::*;
use crate::tool_executor::publish_artifact::MAX_ARTIFACT_CONTENT_BYTES;
use custos_contracts::{new_id, ArtifactScopeFilter, ArtifactVersionRecord};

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
                return ApiResponse::error(req.id, format!("Artifact '{artifact_id}' not found"));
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
                );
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
        let Some(expected_version) = req
            .params
            .get("expected_version")
            .and_then(serde_json::Value::as_u64)
            .and_then(|version| u32::try_from(version).ok())
        else {
            return ApiResponse::error(req.id, "Missing or invalid 'expected_version'");
        };
        if content.trim().is_empty() || content.len() > MAX_ARTIFACT_CONTENT_BYTES {
            return ApiResponse::error(
                req.id,
                format!("Content must be non-empty and <= {MAX_ARTIFACT_CONTENT_BYTES} bytes"),
            );
        }

        let spine = store.sovereign_spine();
        let base = match spine.get_artifact_version(artifact_id, Some(expected_version)) {
            Ok(Some(record)) => record,
            Ok(None) => {
                return ApiResponse::error(
                    req.id,
                    format!("Artifact '{artifact_id}' v{expected_version} not found"),
                );
            }
            Err(error) => return ApiResponse::error(req.id, error.to_string()),
        };
        let title = req
            .params
            .get("title")
            .and_then(|value| value.as_str())
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .unwrap_or(&base.title)
            .to_string();
        let expected_hash = custos_contracts::digest(content.as_bytes());
        let publication_id = match req
            .params
            .get("publication_id")
            .and_then(|value| value.as_str())
            .map(str::trim)
            .filter(|value| !value.is_empty())
        {
            Some(publication_id) if publication_id.len() <= 200 => publication_id.to_string(),
            Some(_) => return ApiResponse::error(req.id, "publication_id exceeds 200 bytes"),
            None => match req
                .params
                .get("command_id")
                .and_then(|value| value.as_str())
                .map(str::trim)
                .filter(|value| !value.is_empty())
            {
                Some(command_id) => format!(
                    "caspub_{}",
                    custos_contracts::digest(format!("artifact-save:{command_id}").as_bytes())
                ),
                None => new_id("caspub"),
            },
        };

        if let Some((receipt, _parent_hash)) =
            match spine.get_artifact_publication_receipt(&publication_id) {
                Ok(receipt) => receipt,
                Err(error) => return ApiResponse::error(req.id, error.to_string()),
            }
        {
            if receipt.artifact_id != artifact_id
                || receipt.version != expected_version.saturating_add(1)
                || receipt.cas_sha256 != expected_hash
                || receipt.title != title
                || receipt.author != "human"
            {
                return ApiResponse::error(
                    req.id,
                    format!("Artifact publication ID '{publication_id}' was reused with different content or scope"),
                );
            }
            return ApiResponse::success(
                req.id,
                serde_json::json!({
                    "artifact": receipt,
                    "content": content,
                    "publication_id": publication_id,
                }),
            );
        }

        let head = match spine.get_artifact_version(artifact_id, None) {
            Ok(Some(record)) => record,
            Ok(None) => {
                return ApiResponse::error(req.id, format!("Artifact '{artifact_id}' not found"));
            }
            Err(error) => return ApiResponse::error(req.id, error.to_string()),
        };
        if head.version != expected_version {
            return ApiResponse::error(
                req.id,
                format!("Artifact changed since version {expected_version} was opened"),
            );
        }

        let cas = self.resolve_cas_store();
        if let Err(error) =
            spine.begin_cas_publication(&publication_id, &expected_hash, content.len() as u64)
        {
            return ApiResponse::error(req.id, error.to_string());
        }
        let cas_ref = match cas.put(content.as_bytes(), base.mime.clone()).await {
            Ok(r) => r,
            Err(e) => return ApiResponse::error(req.id, e.to_string()),
        };
        if cas_ref.hash != expected_hash {
            return ApiResponse::error(req.id, "CAS returned a digest that does not match content");
        }
        let now_ts = chrono::Utc::now().timestamp();

        let digest_text = crate::tool_executor::publish_artifact::build_default_digest(
            &title, &base.kind, content,
        );

        let next_rec = ArtifactVersionRecord {
            artifact_id: base.artifact_id.clone(),
            version: 0,
            artifact_path: base.artifact_path.clone(),
            kind: base.kind.clone(),
            domain: base.domain.clone(),
            title,
            language: base.language.clone(),
            mime: base.mime.clone(),
            cas_sha256: cas_ref.hash.clone(),
            size_bytes: content.len() as u64,
            structured_json: None,
            digest: Some(digest_text),
            source_urr: base.source_urr.clone(),
            profile_id: base.profile_id.clone(),
            project_id: base.project_id.clone(),
            workspace_id: base.workspace_id.clone(),
            session_id: base.session_id.clone(),
            task_id: base.task_id.clone(),
            room_id: base.room_id.clone(),
            run_id: base.run_id.clone(),
            workbench_id: base.workbench_id.clone(),
            author: "human".into(),
            author_persona_id: None,
            created_at: now_ts,
        };
        let next_rec = match spine.append_prepared_artifact_version(
            next_rec,
            &publication_id,
            Some(expected_version),
        ) {
            Ok((record, _parent_hash)) => record,
            Err(error) => return ApiResponse::error(req.id, error.to_string()),
        };

        ApiResponse::success(
            req.id,
            serde_json::json!({
                "artifact": next_rec,
                "content": content,
                "publication_id": publication_id,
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
