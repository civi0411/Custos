#[cfg(test)]
mod tests {
    use crate::api::{
        ApiRequest, LocalApiDispatcher, METHOD_ARTIFACTS_GET, METHOD_ARTIFACTS_KV_GET,
        METHOD_ARTIFACTS_KV_SET, METHOD_ARTIFACTS_LIST, METHOD_ARTIFACTS_LIST_SCOPED,
        METHOD_ARTIFACTS_SAVE_VERSION,
    };
    use crate::tool_executor::boss_delegation::enforce_persona_workbench_access;
    use crate::tool_executor::DaemonGovernedToolExecutor;
    use custos_contracts::conversation::session::WorkbenchId;
    use custos_contracts::oi::{builtin_superbot_templates, AgentPersonaProfile};
    use custos_contracts::{DomainError, Task};
    use custos_engine::agent::runtime_port::InvocationContext;
    use custos_engine::{BridgeService, ModuleRegistry, SessionManager, TaskService};
    use custos_integrations::sandbox::SovereignDeveloperAdapter;
    use custos_storage::{FsArtifactStore, SqliteTaskStore};
    use std::sync::Arc;

    fn persona_with_wb(id: &str, wb: &str) -> AgentPersonaProfile {
        let mut profile = builtin_superbot_templates()
            .into_iter()
            .find(|t| t.role_tier == custos_contracts::oi::PersonaRoleTier::Specialist)
            .expect("at least one specialist template")
            .into_profile(None, None);
        profile.id = id.into();
        profile.default_workbench = WorkbenchId::new(wb);
        profile.acts_for.allowed_workbenches = vec![WorkbenchId::new(wb)];
        profile
    }

    #[test]
    fn publish_artifact_is_unlocked_for_all_workbench_personas() {
        for wb in ["coding", "quant", "assistant", "copilot", "research"] {
            let profile = persona_with_wb(&format!("bot-{wb}"), wb);
            assert!(
                enforce_persona_workbench_access(&profile, "publish_artifact").is_ok(),
                "publish_artifact should be allowed for workbench '{wb}'"
            );
        }
    }

    struct TestCodingModule;
    impl custos_contracts::contributions::pack::WorkbenchModule for TestCodingModule {
        fn id(&self) -> &'static str {
            "coding"
        }
        fn pack(&self) -> Arc<dyn custos_contracts::contributions::pack::DomainPack> {
            custos_workbench_assistant::AssistantModule::new().pack()
        }
        fn register_skills(
            &self,
            _registry: &mut dyn custos_contracts::contributions::skill::SkillSink,
        ) {
        }
        fn artifact_domains(&self) -> &'static [&'static str] {
            &["coding.component", "coding.patch"]
        }
    }

    #[tokio::test]
    async fn publish_artifact_cas_roundtrip_validation_and_l4_degradation() {
        let _reg_guard = crate::api::MODULE_REGISTRY_TEST_LOCK.lock().await;
        let dir = tempfile::tempdir().unwrap();
        let store = Arc::new(SqliteTaskStore::new_in_memory().unwrap());
        let cas = Arc::new(FsArtifactStore::new(dir.path().join("cas")));
        let kernel = Arc::new(custos_engine::task::TrustedKernel::new(store.clone()));
        let sandbox = Arc::new(SovereignDeveloperAdapter::new(dir.path().to_path_buf()));

        let mut task = Task::new("t-art-1".into(), "Coding UI task".into());
        task.metadata = serde_json::json!({
            "pack_id": "coding",
            "workspace_id": "ws_alpha",
            "conversation_session_id": "ses_alpha",
        });
        store.tasks().save_task(&task).unwrap();

        if ModuleRegistry::global().get("coding").is_none() {
            ModuleRegistry::global().register(Arc::new(TestCodingModule));
        }

        let exec = DaemonGovernedToolExecutor::new(sandbox, kernel, store.outbox().clone())
            .with_sqlite_store(store.clone())
            .with_cas(cas.clone());

        let ctx = InvocationContext {
            task_id: "t-art-1".into(),
            run_id: "run_coding_1".into(),
            actor: "persona:coding-bot".into(),
            scope: None,
        };

        // 1. Valid publish v1 (slim echo omits raw content, CAS stores bytes)
        let v1_out = exec
            .execute_publish_artifact(
                &ctx,
                &serde_json::json!({
                    "artifact_id": "hero-card",
                    "title": "Hero Card",
                    "kind": "react",
                    "domain": "coding.component",
                    "language": "tsx",
                    "content": "export default function HeroCard() { return <div>v1</div>; }",
                }),
            )
            .await
            .unwrap();
        assert_eq!(v1_out["version"], 1);
        assert_eq!(v1_out["domain"], "coding.component");
        assert_eq!(v1_out["workbench_id"], "coding");
        assert!(v1_out.get("content").is_none());

        // Hash is pinned via artifact_lineage for reaper preservation
        let h1 = v1_out["cas_sha256"].as_str().unwrap().to_string();
        assert!(store
            .shared_capabilities()
            .list_pinned_content_hashes()
            .unwrap()
            .contains(&h1));

        // 2. Law L4: unregistered/disabled pod domain degrades cleanly to domain=None
        let v2_out = exec
            .execute_publish_artifact(
                &ctx,
                &serde_json::json!({
                    "artifact_id": "hero-card",
                    "title": "Hero Card",
                    "kind": "react",
                    "domain": "uninstalled_pod.widget",
                    "content": "export default function HeroCard() { return <div>v2</div>; }",
                }),
            )
            .await
            .unwrap();
        assert_eq!(v2_out["version"], 2);
        assert!(v2_out["domain"].is_null());
        assert!(v2_out["domain_warning"].as_str().is_some());

        // 3. Oversized (> 1 MiB) and unknown kind are rejected
        let too_big =
            "x".repeat(crate::tool_executor::publish_artifact::MAX_ARTIFACT_CONTENT_BYTES + 1);
        assert!(matches!(
            exec.execute_publish_artifact(
                &ctx,
                &serde_json::json!({ "title": "Big", "kind": "markdown", "content": too_big })
            )
            .await,
            Err(DomainError::Validation(_))
        ));
        assert!(matches!(
            exec.execute_publish_artifact(
                &ctx,
                &serde_json::json!({ "title": "Bad", "kind": "exe", "content": "hi" })
            )
            .await,
            Err(DomainError::Validation(_))
        ));

        // 4. RPC roundtrip: v1.artifacts.get by id, list_scoped, save_version (human edit)
        let task_svc = Arc::new(TaskService::new(store.clone()));
        let session_mgr = Arc::new(SessionManager::new());
        let dispatcher = LocalApiDispatcher::new(
            task_svc.clone(),
            session_mgr.clone(),
            Arc::new(BridgeService::new(session_mgr, task_svc)),
        )
        .with_sqlite_store(store.clone())
        .with_cas(cas.clone());

        let get_v2 = dispatcher
            .handle_request(ApiRequest {
                id: "1".into(),
                method: METHOD_ARTIFACTS_GET.into(),
                params: serde_json::json!({ "artifact_id": "hero-card" }),
            })
            .await;
        assert!(get_v2.error.is_none(), "{:?}", get_v2.error);
        let res_v2 = get_v2.result.unwrap();
        assert_eq!(res_v2["version"], 2);
        assert!(res_v2["content"].as_str().unwrap().contains("v2"));
        assert_eq!(res_v2["versions"].as_array().unwrap().len(), 2);

        let save_v3 = dispatcher
            .handle_request(ApiRequest {
                id: "2".into(),
                method: METHOD_ARTIFACTS_SAVE_VERSION.into(),
                params: serde_json::json!({
                    "artifact_id": "hero-card",
                    "expected_version": 2,
                    "content": "export default function HeroCard() { return <div>v3-human</div>; }"
                }),
            })
            .await;
        assert!(save_v3.error.is_none(), "{:?}", save_v3.error);
        assert_eq!(
            save_v3.result.as_ref().unwrap()["artifact"]["author"],
            "human"
        );
        assert_eq!(save_v3.result.as_ref().unwrap()["artifact"]["version"], 3);
        let hydrated_v3 = dispatcher
            .handle_request(ApiRequest {
                id: "hydrate-v3".into(),
                method: METHOD_ARTIFACTS_GET.into(),
                params: serde_json::json!({
                    "artifact_id": save_v3.result.as_ref().unwrap()["artifact"]["artifact_id"],
                    "version": 3,
                }),
            })
            .await;
        assert!(hydrated_v3.error.is_none(), "{:?}", hydrated_v3.error);
        let hydrated_v3 = hydrated_v3.result.unwrap();
        assert_eq!(hydrated_v3["version"], 3);
        assert!(hydrated_v3["content"]
            .as_str()
            .unwrap()
            .contains("v3-human"));
        assert_eq!(hydrated_v3["versions"].as_array().unwrap().len(), 3);
        let stale_save = dispatcher
            .handle_request(ApiRequest {
                id: "3".into(),
                method: METHOD_ARTIFACTS_SAVE_VERSION.into(),
                params: serde_json::json!({
                    "artifact_id": "hero-card",
                    "expected_version": 2,
                    "content": "stale edit"
                }),
            })
            .await;
        assert!(stale_save.error.is_some());

        let scoped = dispatcher
            .handle_request(ApiRequest {
                id: "3".into(),
                method: METHOD_ARTIFACTS_LIST_SCOPED.into(),
                params: serde_json::json!({ "workspace_id": "ws_alpha" }),
            })
            .await;
        let items = scoped.result.unwrap()["artifacts"]
            .as_array()
            .unwrap()
            .clone();
        assert_eq!(items.len(), 1);
        assert_eq!(items[0]["version"], 3);

        // KV state RPC roundtrip + quota check
        let kv_set = dispatcher
            .handle_request(ApiRequest {
                id: "kv1".into(),
                method: METHOD_ARTIFACTS_KV_SET.into(),
                params: serde_json::json!({
                    "artifact_id": "hero-card",
                    "key": "filter",
                    "value_json": "{\"sort\":\"desc\"}"
                }),
            })
            .await;
        assert!(kv_set.error.is_none(), "{:?}", kv_set.error);
        let kv_get = dispatcher
            .handle_request(ApiRequest {
                id: "kv2".into(),
                method: METHOD_ARTIFACTS_KV_GET.into(),
                params: serde_json::json!({ "artifact_id": "hero-card", "key": "filter" }),
            })
            .await;
        assert_eq!(kv_get.result.unwrap()["value_json"], "{\"sort\":\"desc\"}");

        // 5. Child-run deliverables query & existing v1.artifacts.list compatibility
        let run_artifacts = store
            .sovereign_spine()
            .list_artifact_versions_by_run("run_coding_1")
            .unwrap();
        assert!(!run_artifacts.is_empty());

        let legacy_list = dispatcher
            .handle_request(ApiRequest {
                id: "4".into(),
                method: METHOD_ARTIFACTS_LIST.into(),
                params: serde_json::json!({ "limit": 20 }),
            })
            .await;
        assert!(legacy_list.error.is_none(), "{:?}", legacy_list.error);
        assert!(!legacy_list.result.unwrap().as_array().unwrap().is_empty());

        let mut second_task = Task::new("t-art-2".into(), "Second workspace".into());
        second_task.metadata = serde_json::json!({"workspace_id": "ws_beta", "pack_id": "coding"});
        store.tasks().save_task(&second_task).unwrap();
        let second_ctx = InvocationContext {
            task_id: second_task.id,
            run_id: "run_coding_2".into(),
            ..ctx.clone()
        };
        let second_publish = exec.execute_publish_artifact(&second_ctx, &serde_json::json!({
            "artifact_id": "hero-card", "title": "Hero Card", "kind": "react",
            "content": "export default function HeroCard() { return <div>workspace beta</div>; }",
        })).await.unwrap();
        assert_ne!(second_publish["artifact_id"], v1_out["artifact_id"]);
        assert_eq!(second_publish["version"], 1);
        assert_eq!(
            store
                .sovereign_spine()
                .list_artifact_versions_scoped(&custos_contracts::ArtifactScopeFilter {
                    workspace_id: Some("ws_beta".into()),
                    ..Default::default()
                })
                .unwrap()
                .len(),
            1
        );

        // 6. Scope deletion cleans artifact_versions & unpins artifact_lineage
        let deleted = store
            .sovereign_spine()
            .delete_artifacts_by_scope(Some("ws_alpha"), None, None)
            .unwrap();
        assert!(deleted >= 3);
        let pinned_after = store
            .shared_capabilities()
            .list_pinned_content_hashes()
            .unwrap();
        assert!(!pinned_after.contains(&h1));
    }

    #[test]
    fn normalize_artifact_domain_preserves_legacy_aliases_for_active_modules() {
        let reg = ModuleRegistry::new();
        reg.register(Arc::new(custos_workbench_assistant::AssistantModule::new()));
        let (domain, warn) = crate::tool_executor::publish_artifact::resolve_enabled_domain(
            Some("copilot.draft"),
            &reg,
        );
        assert_eq!(domain.as_deref(), Some("assistant.draft"));
        assert!(warn.is_none());
    }
}
