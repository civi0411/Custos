//! Immutable Corpus Evaluator & Grader Revision Registry RPCs (13 · Corpus/RFT).

use crate::api::*;

impl LocalApiDispatcher {
    pub(crate) async fn handle_evaluator_registry(&self, req: ApiRequest) -> ApiResponse {
        let Some(store) = self.kernel.sqlite_store.as_ref() else {
            return ApiResponse::error(req.id, "SqliteTaskStore not configured");
        };
        match req.method.as_str() {
            "v1.datasets.evaluators.register" => {
                let str_param = |key: &str| {
                    req.params
                        .get(key)
                        .and_then(|v| v.as_str())
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                };
                let (Some(revision_id), Some(kind), Some(spec_digest), Some(registered_by)) = (
                    str_param("revision_id"),
                    str_param("kind"),
                    str_param("spec_digest"),
                    str_param("registered_by"),
                ) else {
                    return ApiResponse::error(
                        req.id,
                        "revision_id, kind ('eval'|'grader'), spec_digest, and registered_by are required",
                    );
                };
                let description = req
                    .params
                    .get("description")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim();
                match store.db().register_evaluator_revision(
                    revision_id,
                    kind,
                    spec_digest,
                    description,
                    registered_by,
                ) {
                    Ok((replayed, registered_at)) => ApiResponse::success(
                        req.id,
                        serde_json::json!({
                            "revision_id": revision_id,
                            "kind": kind,
                            "spec_digest": spec_digest,
                            "registered_by": registered_by,
                            "registered_at": registered_at,
                            "replayed": replayed,
                        }),
                    ),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.datasets.evaluators.list" => {
                let kind_filter = req
                    .params
                    .get("kind")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty());
                match store.db().list_evaluator_revisions(kind_filter) {
                    Ok(items) => {
                        ApiResponse::success(req.id, serde_json::json!({ "items": items }))
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            _ => ApiResponse::error(req.id, format!("Unknown evaluator method: {}", req.method)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use custos_engine::session::SessionManager;
    use custos_engine::TaskService;
    use std::sync::Arc;

    #[tokio::test]
    async fn evaluator_registry_enforces_immutability_and_idempotent_replay() {
        let store = Arc::new(custos_storage::SqliteTaskStore::new_in_memory().unwrap());
        let service = Arc::new(TaskService::new(store.clone()));
        let sessions = Arc::new(SessionManager::new());
        let bridge = Arc::new(custos_engine::bridge::BridgeService::new(
            sessions.clone(),
            service.clone(),
        ));
        let dispatcher =
            LocalApiDispatcher::new(service, sessions, bridge).with_sqlite_store(store);

        let first = dispatcher
            .handle_request(ApiRequest {
                id: "ev-1".into(),
                method: "v1.datasets.evaluators.register".into(),
                params: serde_json::json!({
                    "revision_id": "eval-r1",
                    "kind": "eval",
                    "spec_digest": "sha256:aaa",
                    "registered_by": "human",
                }),
            })
            .await;
        assert!(first.is_success(), "{:?}", first.error);

        let replay = dispatcher
            .handle_request(ApiRequest {
                id: "ev-replay".into(),
                method: "v1.datasets.evaluators.register".into(),
                params: serde_json::json!({
                    "revision_id": "eval-r1",
                    "kind": "eval",
                    "spec_digest": "sha256:aaa",
                    "registered_by": "human",
                }),
            })
            .await;
        assert!(replay.is_success(), "{:?}", replay.error);
        assert_eq!(replay.result.unwrap()["replayed"], true);

        let conflict = dispatcher
            .handle_request(ApiRequest {
                id: "ev-conflict".into(),
                method: "v1.datasets.evaluators.register".into(),
                params: serde_json::json!({
                    "revision_id": "eval-r1",
                    "kind": "eval",
                    "spec_digest": "sha256:bbb",
                    "registered_by": "human",
                }),
            })
            .await;
        assert!(!conflict.is_success());

        let list = dispatcher
            .handle_request(ApiRequest {
                id: "ev-list".into(),
                method: "v1.datasets.evaluators.list".into(),
                params: serde_json::json!({ "kind": "eval" }),
            })
            .await;
        assert!(list.is_success(), "{:?}", list.error);
        assert_eq!(list.result.unwrap()["items"].as_array().unwrap().len(), 1);
    }
}
