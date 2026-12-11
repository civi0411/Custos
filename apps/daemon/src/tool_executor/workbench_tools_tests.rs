//! End-to-end unit & integration tests for Wave 1–3 workbench co-creation tools,
//! SSE `DomainDataUpdated` emissions, and Ring 2 Hexagonal Port adapters.

use super::*;
use crate::api::contexts::DaemonBroadcastEvent;
use custos_engine::agent::runtime_port::{GovernedToolExecutor, InvocationContext, ToolResult};
use std::sync::Arc;

#[tokio::test]
async fn test_save_draft_in_place_and_notebook_upsert_with_domain_sse() {
    let dir = tempfile::tempdir().unwrap();
    let db_path = dir.path().join("custos_wb_tools_test.db");
    let store = Arc::new(custos_storage::SqliteTaskStore::new(&db_path.to_string_lossy()).unwrap());
    let kernel = Arc::new(custos_engine::task::TrustedKernel::new(store.clone()));
    let task_service = Arc::new(custos_engine::TaskService::new(store.clone()));
    let (task, _) = task_service
        .execute_create(custos_engine::CreateTask {
            title: "Co-Creation Draft & Notebook Test".into(),
            metadata: None,
            contract: None,
        })
        .await
        .unwrap();

    let (bus, mut rx) = tokio::sync::broadcast::channel(32);
    let sandbox = Arc::new(
        custos_integrations::sandbox::SovereignDeveloperAdapter::new(dir.path().to_path_buf()),
    );
    let exec = DaemonGovernedToolExecutor::new(sandbox, kernel, store.outbox().clone())
        .with_sqlite_store(store.clone())
        .with_event_bus(bus);

    let ctx = InvocationContext {
        task_id: task.id.clone(),
        run_id: "run_wb_test".into(),
        actor: "daemon_user".into(),
        scope: Some("sess_wb_01".into()),
    };

    // 1. save_draft creates a draft & emits DomainDataUpdated("assistant", "drafts")
    let create_res = exec
        .execute(
            &ctx,
            "save_draft",
            &serde_json::json!({
                "title": "Q4 Weekly Update",
                "content": "Initial draft content.",
                "kind": "email",
                "recipient": "team@custos.local"
            }),
        )
        .await
        .unwrap();
    let create_json: serde_json::Value = match create_res {
        ToolResult::Success(output) => output,
        other => panic!("unexpected result: {other:?}"),
    };
    let draft_id = create_json["draft_id"].as_str().unwrap().to_string();
    assert_eq!(create_json["updated_in_place"], serde_json::json!(false));

    let ev1 = rx.recv().await.unwrap();
    assert!(
        matches!(ev1, DaemonBroadcastEvent::DomainDataUpdated { ref workbench_id, ref topic, .. } if workbench_id == "assistant" && topic == "drafts"),
        "expected assistant/drafts SSE event, got {ev1:?}"
    );

    // 2. save_draft with draft_id updates in-place (same ID, updated content)
    let edit_res = exec
        .execute(
            &ctx,
            "save_draft",
            &serde_json::json!({
                "draft_id": draft_id,
                "content": "Refined concise executive summary."
            }),
        )
        .await
        .unwrap();
    let edit_json: serde_json::Value = match edit_res {
        ToolResult::Success(output) => output,
        other => panic!("unexpected result: {other:?}"),
    };
    assert_eq!(edit_json["updated_in_place"], serde_json::json!(true));
    assert_eq!(edit_json["draft_id"], serde_json::json!(draft_id));

    let _ = rx.recv().await.unwrap();

    // 3. notebook_upsert_cell inserts cell and updates in-place with incremented cell_version
    let nb_create = exec
        .execute(
            &ctx,
            "notebook_upsert_cell",
            &serde_json::json!({
                "cell_type": "code",
                "source": "x = 1 / 0"
            }),
        )
        .await
        .unwrap();
    let nb_json: serde_json::Value = match nb_create {
        ToolResult::Success(output) => output,
        other => panic!("unexpected result: {other:?}"),
    };
    let cell_id = nb_json["cell"]["id"].as_str().unwrap().to_string();
    assert_eq!(nb_json["cell"]["cell_version"], serde_json::json!(1));

    let ev_nb = rx.recv().await.unwrap();
    assert!(
        matches!(ev_nb, DaemonBroadcastEvent::DomainDataUpdated { ref workbench_id, ref topic, .. } if workbench_id == "research" && topic == "notebook"),
        "expected research/notebook SSE event, got {ev_nb:?}"
    );

    let nb_fix = exec
        .execute(
            &ctx,
            "notebook_upsert_cell",
            &serde_json::json!({
                "cell_id": cell_id,
                "source": "x = 42"
            }),
        )
        .await
        .unwrap();
    let nb_fix_json: serde_json::Value = match nb_fix {
        ToolResult::Success(output) => output,
        other => panic!("unexpected result: {other:?}"),
    };
    assert_eq!(nb_fix_json["cell"]["cell_version"], serde_json::json!(2));

    let list_res = exec
        .execute(&ctx, "notebook_list_cells", &serde_json::json!({}))
        .await
        .unwrap();
    let list_json: serde_json::Value = match list_res {
        ToolResult::Success(output) => output,
        other => panic!("unexpected result: {other:?}"),
    };
    assert_eq!(list_json["count"], serde_json::json!(1));
    assert_eq!(list_json["cells"][0]["source"], serde_json::json!("x = 42"));
}

#[cfg(all(
    feature = "custos-workbench-assistant",
    feature = "custos-workbench-coding",
    feature = "custos-workbench-research",
    feature = "custos-workbench-quant"
))]
#[tokio::test]
async fn test_four_pack_co_creation_ports_and_tools() {
    use crate::api::LocalApiDispatcher;
    use custos_contracts::{DomainPack, WorkspaceKind};
    use custos_engine::bridge::BridgeService;
    use custos_engine::session::SessionManager;
    use custos_engine::workspace::{CreateWorkspaceRequest, WorkspaceCoordinator};
    use custos_engine::TaskService;
    use custos_integrations::workspace::LocalWorkspaceProvider;

    let dir = tempfile::tempdir().unwrap();
    let db_path = dir.path().join("custos_four_packs.db");
    let store = Arc::new(custos_storage::SqliteTaskStore::new(&db_path.to_string_lossy()).unwrap());
    LocalApiDispatcher::ensure_default_modules_registered();

    let ws_root = dir.path().join("repo");
    std::fs::create_dir(&ws_root).unwrap();
    std::fs::write(ws_root.join("lib.rs"), "pub fn core_alpha() {}\n").unwrap();
    let coord = Arc::new(WorkspaceCoordinator::new(
        store.clone(),
        Arc::new(LocalWorkspaceProvider::new()),
    ));
    let ws = coord
        .create_workspace(CreateWorkspaceRequest {
            name: "demo-repo".into(),
            kind: WorkspaceKind::Folder {
                path: ws_root.to_string_lossy().into_owned(),
            },
            path: ws_root.to_string_lossy().into_owned(),
            lineage: None,
            owner_task_id: None,
            metadata: None,
            setup_script: None,
        })
        .await
        .unwrap();

    let task_service = Arc::new(TaskService::new(store.clone()));
    let session_manager = Arc::new(SessionManager::with_store(store.clone()));
    let bridge_service = Arc::new(BridgeService::new(
        session_manager.clone(),
        task_service.clone(),
    ));
    let _reg_guard = crate::api::MODULE_REGISTRY_TEST_LOCK.lock().await;
    crate::api::LocalApiDispatcher::ensure_default_modules_registered();
    let pack_registry = Arc::new(custos_engine::create_default_pack_registry());

    struct StubFeedPort;
    #[async_trait::async_trait]
    impl custos_workbench_quant::PublicMarketFeedPort for StubFeedPort {
        async fn fetch_public_bars(
            &self,
            symbol: &str,
            timeframe: &str,
            _limit: usize,
        ) -> Result<custos_workbench_quant::PublicMarketFeedBatch, custos_contracts::DomainError>
        {
            Ok(custos_workbench_quant::PublicMarketFeedBatch {
                symbol: symbol.to_string(),
                timeframe: timeframe.to_string(),
                source: "stub_feed".to_string(),
                bars: vec![
                    custos_workbench_quant::services::OhlcvBarDto {
                        timestamp: 1_700_000_000,
                        open: 100.0,
                        high: 102.0,
                        low: 99.0,
                        close: 101.0,
                        volume: 1000.0,
                    },
                    custos_workbench_quant::services::OhlcvBarDto {
                        timestamp: 1_700_086_400,
                        open: 101.0,
                        high: 103.0,
                        low: 100.5,
                        close: 102.5,
                        volume: 1200.0,
                    },
                ],
            })
        }
    }

    let dispatcher = LocalApiDispatcher::new(task_service, session_manager, bridge_service)
        .with_pack_registry(pack_registry.clone())
        .with_workspace(coord)
        .with_public_market_feed(Arc::new(StubFeedPort))
        .with_sqlite_store(store);

    for comp in ["coding", "research", "quant"] {
        let resp = dispatcher
            .handle_request(crate::api::ApiRequest {
                id: format!("en_{comp}"),
                method: "packages.enable".into(),
                params: serde_json::json!({ "component_id": comp }),
            })
            .await;
        assert!(resp.is_success(), "enable {comp} failed: {:?}", resp.error);
    }

    // 1. Assistant automation_schedule_job & compile_domain_context
    let ast_pack = dispatcher
        .workbenches
        .pack_registry
        .get_pack("assistant")
        .unwrap();
    let sched = ast_pack
        .execute_tool(
            "automation_schedule_job",
            &serde_json::json!({
                "name": "Morning Digest",
                "prompt": "Summarize drafts & pending approvals",
                "interval_secs": 3600
            }),
        )
        .await
        .unwrap();
    assert_eq!(sched["saved"], serde_json::json!(true));
    let listed = ast_pack
        .execute_tool("automation_list_jobs", &serde_json::json!({}))
        .await
        .unwrap();
    assert!(!listed.as_array().unwrap().is_empty());
    assert!(ast_pack
        .compile_domain_context(None, "")
        .await
        .unwrap()
        .contains("[Assistant Domain Context]"));

    // 2. Coding coding_rank_symbols & compile_domain_context
    let coding_pack = dispatcher
        .workbenches
        .pack_registry
        .get_pack("engineering")
        .unwrap();
    let ranked = coding_pack
        .execute_tool(
            "coding_rank_symbols",
            &serde_json::json!({ "workspace_id": ws.id.0, "focus_query": "core_alpha" }),
        )
        .await
        .unwrap();
    assert!(!ranked["ranked_files"].as_array().unwrap().is_empty());
    assert!(coding_pack
        .compile_domain_context(Some(&ws.id.0), "")
        .await
        .unwrap()
        .contains("[Coding Domain Context]"));

    // 3. Research recipe + synthesis proposal
    let res_pack = dispatcher
        .workbenches
        .pack_registry
        .get_pack("research")
        .unwrap();
    let recipe = res_pack
        .execute_tool(
            "research_save_recipe",
            &serde_json::json!({ "name": "Eval Benchmark", "command": "python eval.py" }),
        )
        .await
        .unwrap();
    assert_eq!(recipe["saved"], serde_json::json!(true));
    let synth = res_pack
        .execute_tool(
            "research_save_synthesis_proposal",
            &serde_json::json!({ "title": "Retrieval Study", "summary": "Verified 2x speedup" }),
        )
        .await
        .unwrap();
    assert_eq!(synth["saved"], serde_json::json!(true));

    // 4. Quant quant_market_fetch_public + PIT universe save
    let quant_pack: Arc<dyn DomainPack> = dispatcher
        .workbenches
        .pack_registry
        .get_pack("quant")
        .unwrap();
    let fetched = quant_pack
        .execute_tool(
            "quant_market_fetch_public",
            &serde_json::json!({ "symbol": "AAPL", "timeframe": "1d", "limit": 50 }),
        )
        .await
        .unwrap();
    assert_eq!(fetched["stored_bars"], serde_json::json!(2));
    let univ = quant_pack
        .execute_tool(
            "quant_pit_universe_save",
            &serde_json::json!({
                "universe_code": "US_TECH",
                "symbols": ["AAPL", "NVDA"],
                "snapshot_ts": 1_700_000_000
            }),
        )
        .await
        .unwrap();
    assert_eq!(univ["saved"], serde_json::json!(true));
}

#[tokio::test]
async fn test_present_workbench_view_actor_mutation_and_access_gates() {
    use custos_contracts::oi::builtin_superbot_templates;

    let dir = tempfile::tempdir().unwrap();
    let db_path = dir.path().join("custos_symbiosis_test.db");
    let store = Arc::new(custos_storage::SqliteTaskStore::new(&db_path.to_string_lossy()).unwrap());
    let kernel = Arc::new(custos_engine::task::TrustedKernel::new(store.clone()));
    let task_service = Arc::new(custos_engine::TaskService::new(store.clone()));
    let (task, _) = task_service
        .execute_create(custos_engine::CreateTask {
            title: "Symbiosis & Present View Test".into(),
            metadata: None,
            contract: None,
        })
        .await
        .unwrap();

    let (bus, mut rx) = tokio::sync::broadcast::channel(32);
    let sandbox = Arc::new(
        custos_integrations::sandbox::SovereignDeveloperAdapter::new(dir.path().to_path_buf()),
    );
    let exec = DaemonGovernedToolExecutor::new(sandbox, kernel, store.outbox().clone())
        .with_sqlite_store(store.clone())
        .with_event_bus(bus);

    let ctx = InvocationContext {
        task_id: task.id.clone(),
        run_id: "run_sym_test".into(),
        actor: "persona:alpha-scout".into(),
        scope: Some("sess_sym_01".into()),
    };

    let _ = exec
        .execute(
            &ctx,
            "present_workbench_view",
            &serde_json::json!({
                "workbench_id": "quant",
                "tab": "tearsheet",
                "resource_id": "strat_1"
            }),
        )
        .await
        .unwrap();
    let ev = rx.recv().await.unwrap();
    assert!(
        matches!(
            ev,
            DaemonBroadcastEvent::PresentWorkbenchSurface {
                ref workbench_id,
                ref tab,
                ref actor,
                ..
            } if workbench_id == "quant" && tab == "tearsheet" && actor.as_deref() == Some("persona:alpha-scout")
        ),
        "expected PresentWorkbenchSurface with actor, got {ev:?}"
    );

    let templates = builtin_superbot_templates();
    assert!(templates.iter().any(|t| t.id == "risk-sentinel"));
    assert!(templates.iter().any(|t| t.id == "execution-desk"));
    assert!(templates.iter().any(|t| t.id == "experiment-runner"));
    assert!(templates.iter().any(|t| t.id == "integrity-reviewer"));

    let quant_tpl = templates.iter().find(|t| t.id == "risk-sentinel").unwrap();
    let quant_profile = quant_tpl.into_profile(None, None);
    assert!(super::boss_delegation::enforce_persona_workbench_access(
        &quant_profile,
        "quant_strategy_sweep"
    )
    .is_ok());
    assert!(super::boss_delegation::enforce_persona_workbench_access(
        &quant_profile,
        "notebook_upsert_cell"
    )
    .is_err());
    assert!(super::boss_delegation::enforce_persona_workbench_access(
        &quant_profile,
        "coding_rank_symbols"
    )
    .is_err());
    assert!(super::boss_delegation::enforce_persona_workbench_access(
        &quant_profile,
        "list_drafts"
    )
    .is_err());
}

#[tokio::test]
async fn strict_approval_policy_requires_grant_before_execution() {
    use super::DaemonGovernedToolExecutor;
    use custos_contracts::{DomainError, KernelPort};
    use custos_engine::agent::runtime_port::{GovernedToolExecutor, InvocationContext};
    use std::sync::Arc;

    let store = Arc::new(custos_storage::SqliteTaskStore::new_in_memory().unwrap());
    let kernel = Arc::new(custos_engine::task::TrustedKernel::new(store.clone()));
    let sandbox = Arc::new(
        custos_integrations::sandbox::SovereignDeveloperAdapter::new(std::env::temp_dir()),
    );
    let exec = DaemonGovernedToolExecutor::new(sandbox, kernel.clone(), store.outbox().clone())
        .with_sqlite_store(store.clone());

    store
        .set_settings(&std::collections::HashMap::from([(
            "security.approval_policy".to_string(),
            "strict".to_string(),
        )]))
        .unwrap();

    let ctx = InvocationContext {
        task_id: "t-strict".into(),
        run_id: "r-strict".into(),
        actor: "user".into(),
        scope: Some("s-strict".into()),
    };

    let denied = exec
        .authorize(
            &ctx,
            "read_file",
            &serde_json::json!({ "path": "Cargo.toml" }),
        )
        .await;
    assert!(
        matches!(denied, Err(DomainError::Conflict(ref msg)) if msg.contains("strict")),
        "expected Conflict under strict policy, got: {denied:?}"
    );

    kernel
        .grant_capability("t-strict", "user", "read_file")
        .await
        .unwrap();

    assert!(exec
        .authorize(
            &ctx,
            "read_file",
            &serde_json::json!({ "path": "Cargo.toml" })
        )
        .await
        .is_ok());
}
