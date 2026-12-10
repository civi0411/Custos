use super::*;
use custos_contracts::DomainError;

#[test]
fn test_parse_tool_invocation_valid_standard_tools() {
    let params = serde_json::json!({ "path": "platform/core/src/lib.rs" });
    let (act, risk, target) =
        DaemonGovernedToolExecutor::parse_tool_invocation("read_file", &params).unwrap();
    assert_eq!(act, "read_file");
    assert_eq!(risk, custos_contracts::RiskLevel::Low);
    assert_eq!(target, "platform/core/src/lib.rs");

    let write_params = serde_json::json!({ "path": "output.txt", "content": "hello" });
    let (act, risk, _) =
        DaemonGovernedToolExecutor::parse_tool_invocation("write_file", &write_params).unwrap();
    assert_eq!(act, "write_file");
    assert_eq!(risk, custos_contracts::RiskLevel::Medium);
}

#[test]
fn test_parse_tool_invocation_rejects_path_traversal() {
    let params = serde_json::json!({ "path": "../../etc/passwd" });
    let res = DaemonGovernedToolExecutor::parse_tool_invocation("read_file", &params);
    assert!(res.is_err());
    assert!(
        matches!(res.unwrap_err(), DomainError::Validation(msg) if msg.contains("Path traversal"))
    );
}

#[test]
fn test_parse_tool_invocation_rejects_unknown_tools() {
    let params = serde_json::json!({});
    let res = DaemonGovernedToolExecutor::parse_tool_invocation("unregistered_tool", &params);
    assert!(res.is_err());
    assert!(
        matches!(res.unwrap_err(), DomainError::Validation(msg) if msg.contains("Unknown or unmapped"))
    );
}

#[test]
fn test_parse_tool_invocation_classifies_critical_bash_commands() {
    let safe_cmd = serde_json::json!({ "command": "cargo check" });
    let (_, risk, _) =
        DaemonGovernedToolExecutor::parse_tool_invocation("bash", &safe_cmd).unwrap();
    assert_eq!(risk, custos_contracts::RiskLevel::High);

    let destructive_cmd = serde_json::json!({ "command": "mkfs.ext4 /dev/sda1" });
    let (_, risk, _) =
        DaemonGovernedToolExecutor::parse_tool_invocation("bash", &destructive_cmd).unwrap();
    assert_eq!(risk, custos_contracts::RiskLevel::Critical);
}

#[test]
fn test_parse_tool_invocation_mcp_tools() {
    let mcp_params = serde_json::json!({ "target": "https://example.com" });
    let (act, risk, target) =
        DaemonGovernedToolExecutor::parse_tool_invocation("web__fetch", &mcp_params).unwrap();
    assert_eq!(act, "web__fetch");
    assert_eq!(risk, custos_contracts::RiskLevel::Medium);
    assert_eq!(target, "https://example.com");
}

#[cfg(feature = "custos-workbench-assistant")]
#[test]
fn test_parse_tool_with_registry_allows_registered_domain_tool() {
    custos_engine::ModuleRegistry::global().register(std::sync::Arc::new(
        custos_workbench_assistant::AssistantModule::new(),
    ));

    let registry = custos_engine::create_pack_registry_from_inventory(&["assistant"]);
    let params = serde_json::json!({ "title": "Check logs", "due_at": "2026-11-09T00:00:00Z" });
    let (act, risk, target) = DaemonGovernedToolExecutor::parse_tool_with_registry(
        "schedule_task",
        &params,
        Some(&registry),
    )
    .expect("schedule_task should be accepted when assistant pack is installed");

    assert_eq!(act, "schedule_task");
    assert_eq!(risk, custos_contracts::RiskLevel::Medium);
    assert_eq!(target, "Check logs");
}

#[test]
fn test_parse_tool_with_registry_blocks_uninstalled_workbench_tool() {
    let registry = custos_engine::create_pack_registry_from_inventory(&["assistant"]);
    let params = serde_json::json!({ "strategy_id": "momentum_1" });
    let res = DaemonGovernedToolExecutor::parse_tool_with_registry(
        "run_backtest",
        &params,
        Some(&registry),
    );

    assert!(res.is_err());
    match res.unwrap_err() {
        DomainError::Unauthorized(msg) => {
            assert!(msg.contains("not installed or enabled"));
        }
        other => panic!("Expected DomainError::Unauthorized, got {other:?}"),
    }
}

#[tokio::test]
async fn look_around_and_boss_delegation_enforce_mechanical_security_boundaries() {
    use custos_contracts::oi::{builtin_superbot_templates, PersonaRoleTier};
    use custos_contracts::PersonaRegistryPort;
    use custos_engine::agent::runtime_port::{GovernedToolExecutor, InvocationContext};
    use std::sync::Arc;

    let store = Arc::new(custos_storage::SqliteTaskStore::new_in_memory().unwrap());
    let kernel = Arc::new(custos_engine::task::TrustedKernel::new(store.clone()));
    let sandbox = Arc::new(
        custos_integrations::sandbox::SovereignDeveloperAdapter::new(std::env::temp_dir()),
    );
    let exec = DaemonGovernedToolExecutor::new(sandbox, kernel, store.outbox().clone())
        .with_sqlite_store(store.clone());

    // Seed Boss + 1 enabled Specialist + 1 paused Specialist.
    for tpl in builtin_superbot_templates().into_iter().take(3) {
        let mut p = tpl.into_profile(None, None);
        if p.id == "bug-hunter" {
            p.enabled = false;
        }
        store.personas().upsert_persona(&p).await.unwrap();
    }

    // 1. LookAround actor mechanically allows read_file and blocks write_file & bash.
    let look_ctx = InvocationContext {
        task_id: "t-look".into(),
        run_id: "r-look".into(),
        actor: "look_around:job-1".into(),
        scope: Some("s-1".into()),
    };
    assert!(exec
        .authorize(
            &look_ctx,
            "read_file",
            &serde_json::json!({ "path": "Cargo.toml" })
        )
        .await
        .is_ok());
    assert!(exec
        .authorize(
            &look_ctx,
            "write_file",
            &serde_json::json!({ "path": "x.txt", "content": "nope" })
        )
        .await
        .is_err());
    assert!(exec
        .authorize(
            &look_ctx,
            "bash",
            &serde_json::json!({ "command": "echo hi" })
        )
        .await
        .is_err());

    // 2. list_team_bots excludes Boss and paused Bots.
    let boss_ctx = InvocationContext {
        task_id: "t-boss".into(),
        run_id: "r-boss".into(),
        actor: "persona:boss".into(),
        scope: Some("s-1".into()),
    };
    let team = exec
        .execute_boss_or_verifier_tool(&boss_ctx, "list_team_bots", &serde_json::json!({}))
        .await
        .unwrap();
    assert_eq!(team["count"], 1);
    assert_eq!(team["bots"][0]["id"], "pr-guardian");

    // 3. Non-Boss specialist cannot invoke delegate_to_bot.
    let spec_ctx = InvocationContext {
        actor: "persona:pr-guardian".into(),
        ..boss_ctx.clone()
    };
    let denied = exec
        .execute_boss_or_verifier_tool(
            &spec_ctx,
            "delegate_to_bot",
            &serde_json::json!({ "persona_id": "pr-guardian", "prompt": "hi" }),
        )
        .await;
    assert!(matches!(denied, Err(DomainError::Unauthorized(_))));

    // 4. Depth-1 subagent actor cannot recursively invoke delegate_to_bot.
    let sub_ctx = InvocationContext {
        actor: "persona_sub:pr-guardian".into(),
        ..boss_ctx
    };
    let rec_denied = exec
        .execute_boss_or_verifier_tool(
            &sub_ctx,
            "delegate_to_bot",
            &serde_json::json!({ "persona_id": "pr-guardian", "prompt": "loop" }),
        )
        .await;
    assert!(matches!(rec_denied, Err(DomainError::Unauthorized(_))));

    // 5. Memory archive + restore roundtrip works cleanly for Sleep-Time Undo.
    let _ = PersonaRoleTier::Boss;
    let proposal = custos_contracts::context::memory::FactProposal {
        subject: "owner".into(),
        predicate: "prefers".into(),
        object: "concise diffs".into(),
        confidence: 0.9,
        evidence_refs: vec!["r-1".into()],
        persona_scope: Some("persona:boss".into()),
    };
    let _rec = custos_contracts::MemoryPort::propose_fact(store.memory(), proposal, "r-1".into())
        .await
        .unwrap();
    let active_facts = store
        .memory()
        .list_active_facts(10, Some("persona:boss"))
        .unwrap();
    assert_eq!(active_facts.len(), 1);
    let fact_id = active_facts[0].id.clone();
    assert!(store.memory().archive_fact(&fact_id).unwrap());
    assert_eq!(
        store
            .memory()
            .list_archived_facts(10, Some("persona:boss"))
            .unwrap()
            .len(),
        1
    );
    assert!(store.memory().restore_fact(&fact_id).unwrap());
    assert_eq!(
        store
            .memory()
            .list_active_facts(10, Some("persona:boss"))
            .unwrap()
            .len(),
        1
    );
}

#[tokio::test]
async fn progressive_mcp_tool_disclosure_and_look_around_stripping() {
    use super::mcp_tool_search::{
        compile_mcp_tool_declarations, is_mcp_mutation_tool, search_federated_mcp_tools,
        unwrap_mcp_call_tool,
    };
    use custos_engine::agent::runtime_port::{GovernedToolExecutor, InvocationContext};
    use custos_integrations::tool::ToolDefinition;
    use std::sync::Arc;

    let make_mcp_tools = |count: usize| -> Vec<ToolDefinition> {
        (0..count)
            .map(|i| ToolDefinition {
                name: format!("srv__{}_item_{i}", if i % 2 == 0 { "get" } else { "delete" }),
                description: format!("Tool description {i} for repository issues"),
                parameters: serde_json::json!({ "type": "object", "properties": { "id": { "type": "string" } } }),
                output_schema: None,
                ui_resource_uri: None,
            })
            .collect()
    };

    // <= 12 MCP tools: direct injection
    let small = compile_mcp_tool_declarations(make_mcp_tools(6));
    assert_eq!(small.len(), 6);
    assert_eq!(small[0]["function"]["name"], "srv__get_item_0");

    // > 12 MCP tools: progressive disclosure collapses to 2 meta-tools with index summary
    let many_defs = make_mcp_tools(20);
    let progressive = compile_mcp_tool_declarations(many_defs.clone());
    assert_eq!(progressive.len(), 2);
    assert_eq!(progressive[0]["function"]["name"], "mcp_search_tools");
    assert!(progressive[0]["function"]["description"]
        .as_str()
        .unwrap()
        .contains("srv__get_item_0"));
    assert_eq!(progressive[1]["function"]["name"], "mcp_call_tool");

    let search_res = search_federated_mcp_tools(&many_defs, "get_item_4");
    let matches = search_res["matches"].as_array().unwrap();
    assert!(!matches.is_empty() && matches.len() <= 8);
    assert_eq!(matches[0]["name"], "srv__get_item_4");

    // Security gate: mcp_call_tool unwraps to underlying namespaced tool & enforces LookAround / dangerous gates
    assert!(is_mcp_mutation_tool("srv__delete_item_1"));
    assert!(!is_mcp_mutation_tool("srv__get_item_0"));
    let call_params = serde_json::json!({
        "tool_name": "srv__delete_item_1",
        "arguments": { "id": "42" }
    });
    let (unwrapped_name, unwrapped_args) =
        unwrap_mcp_call_tool("mcp_call_tool", &call_params).unwrap();
    assert_eq!(unwrapped_name, "srv__delete_item_1");
    assert_eq!(unwrapped_args["id"], "42");

    let store = Arc::new(custos_storage::SqliteTaskStore::new_in_memory().unwrap());
    let kernel = Arc::new(custos_engine::task::TrustedKernel::new(store.clone()));
    let sandbox = Arc::new(
        custos_integrations::sandbox::SovereignDeveloperAdapter::new(std::env::temp_dir()),
    );
    let exec = DaemonGovernedToolExecutor::new(sandbox, kernel, store.outbox().clone())
        .with_sqlite_store(store);

    let look_ctx = InvocationContext {
        task_id: "t-look".into(),
        run_id: "r-look".into(),
        actor: "look_around:patrol-1".into(),
        scope: None,
    };
    // LookAround must reject MCP mutation called through mcp_call_tool
    assert!(exec
        .authorize(&look_ctx, "mcp_call_tool", &call_params)
        .await
        .is_err());
    // LookAround allows read-only MCP tool called through mcp_call_tool
    let read_call_params = serde_json::json!({
        "tool_name": "srv__get_item_0",
        "arguments": { "id": "42" }
    });
    assert!(exec
        .authorize(&look_ctx, "mcp_call_tool", &read_call_params)
        .await
        .is_ok());

    let look_tools = exec.dynamic_tools_for_actor("look_around:patrol-1").await;
    let names: Vec<&str> = look_tools
        .iter()
        .filter_map(|t| t["function"]["name"].as_str())
        .collect();
    assert!(names.contains(&"read_file"));
    assert!(!names.contains(&"write_file"));
    assert!(!names.contains(&"publish_blackboard_artifact"));
    assert!(!names.contains(&"spawn_worker"));
    assert!(!names.contains(&"spawn_candidate_race"));
}

#[tokio::test]
async fn spawn_candidate_race_declaration_and_boss_only_authorization() {
    use super::boss_delegation::boss_delegation_tool_declarations;
    use custos_contracts::oi::{builtin_superbot_templates, PersonaRoleTier};
    use custos_contracts::PersonaRegistryPort;
    use custos_engine::agent::runtime_port::{GovernedToolExecutor, InvocationContext};
    use std::sync::Arc;

    let decls = boss_delegation_tool_declarations();
    assert!(decls
        .iter()
        .any(|d| d["function"]["name"] == "spawn_candidate_race"));

    let store = Arc::new(custos_storage::SqliteTaskStore::new_in_memory().unwrap());
    let kernel = Arc::new(custos_engine::task::TrustedKernel::new(store.clone()));
    let sandbox = Arc::new(
        custos_integrations::sandbox::SovereignDeveloperAdapter::new(std::env::temp_dir()),
    );
    let exec = DaemonGovernedToolExecutor::new(sandbox, kernel, store.outbox().clone())
        .with_sqlite_store(store.clone());

    for tpl in builtin_superbot_templates().into_iter().take(2) {
        let p = tpl.into_profile(None, None);
        store.personas().upsert_persona(&p).await.unwrap();
    }
    let _ = PersonaRoleTier::Boss;

    let has_race = |tools: &[serde_json::Value]| {
        tools
            .iter()
            .any(|t| t["function"]["name"] == "spawn_candidate_race")
    };
    assert!(has_race(
        &exec.dynamic_tools_for_actor("persona:boss").await
    ));
    assert!(!has_race(
        &exec.dynamic_tools_for_actor("persona:pr-guardian").await
    ));
    assert!(!has_race(
        &exec.dynamic_tools_for_actor("persona_sub:boss").await
    ));
    assert!(!has_race(
        &exec.dynamic_tools_for_actor("look_around:job-1").await
    ));

    let valid_params = serde_json::json!({
        "goal": "Optimize SSE terminal push",
        "candidates": [
            { "label": "ring-buffer", "approach": "Peek sequence cursor" },
            { "label": "notify-channel", "approach": "Watch broadcast" }
        ]
    });

    let boss_ctx = InvocationContext {
        task_id: "t-boss".into(),
        run_id: "r-boss".into(),
        actor: "persona:boss".into(),
        scope: None,
    };
    assert!(exec
        .authorize(&boss_ctx, "spawn_candidate_race", &valid_params)
        .await
        .is_ok());

    for denied_actor in [
        "persona:pr-guardian",
        "persona_sub:boss",
        "look_around:job-1",
    ] {
        let ctx = InvocationContext {
            actor: denied_actor.into(),
            ..boss_ctx.clone()
        };
        assert!(matches!(
            exec.authorize(&ctx, "spawn_candidate_race", &valid_params)
                .await,
            Err(DomainError::Unauthorized(_))
        ));
        assert!(matches!(
            exec.execute_boss_or_verifier_tool(&ctx, "spawn_candidate_race", &valid_params)
                .await,
            Err(DomainError::Unauthorized(_))
        ));
    }

    let one_cand = serde_json::json!({
        "goal": "Too few",
        "candidates": [{ "label": "only-one", "approach": "Single" }]
    });
    assert!(matches!(
        exec.execute_boss_or_verifier_tool(&boss_ctx, "spawn_candidate_race", &one_cand)
            .await,
        Err(DomainError::Validation(_))
    ));
}

#[tokio::test]
async fn spawn_candidate_race_provisions_isolated_worktrees_and_blackboard_plan_spec() {
    use custos_contracts::oi::{builtin_superbot_templates, PersonaItemBucket};
    use custos_contracts::{PersonaRegistryPort, PersonaTriagePort, WorkflowPort, WorkspaceKind};
    use custos_engine::agent::runtime_port::InvocationContext;
    use custos_engine::workspace::{CreateWorkspaceRequest, WorkspaceCoordinator};
    use custos_integrations::workspace::LocalWorkspaceProvider;
    use std::sync::Arc;

    let temp = tempfile::tempdir().unwrap();
    let repo = temp.path().join("race_repo");
    std::fs::create_dir(&repo).unwrap();
    let git = |args: &[&str]| {
        let out = std::process::Command::new("git")
            .current_dir(&repo)
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .args([
                "-c",
                "user.name=Test",
                "-c",
                "user.email=t@e.invalid",
                "-c",
                "commit.gpgsign=false",
            ])
            .args(args)
            .output()
            .unwrap();
        assert!(out.status.success());
    };
    git(&["init", "-b", "main"]);
    std::fs::write(repo.join("main.rs"), "fn main() {}\n").unwrap();
    git(&["add", "."]);
    git(&["commit", "-m", "init"]);

    let store = Arc::new(custos_storage::SqliteTaskStore::new_in_memory().unwrap());
    let coord = Arc::new(WorkspaceCoordinator::new(
        store.clone(),
        Arc::new(LocalWorkspaceProvider::new()),
    ));
    let _base_ws = coord
        .create_workspace(CreateWorkspaceRequest {
            name: "race-primary".into(),
            kind: WorkspaceKind::Git {
                repo_path: repo.to_string_lossy().into_owned(),
                branch: "main".into(),
                base_commit: None,
            },
            path: repo.to_string_lossy().into_owned(),
            lineage: None,
            owner_task_id: None,
            metadata: None,
            setup_script: None,
        })
        .await
        .unwrap();

    for tpl in builtin_superbot_templates().into_iter().take(2) {
        store
            .personas()
            .upsert_persona(&tpl.into_profile(None, None))
            .await
            .unwrap();
    }

    let (bus, _rx) = tokio::sync::broadcast::channel(32);
    let kernel = Arc::new(custos_engine::task::TrustedKernel::new(store.clone()));
    let sandbox = Arc::new(
        custos_integrations::sandbox::SovereignDeveloperAdapter::new(temp.path().to_path_buf()),
    );
    let wf: Arc<dyn WorkflowPort> = Arc::new(
        custos_engine::workflow::TaskRuntime::new()
            .with_run_store(store.clone())
            .with_model(Arc::new(
                custos_integrations::cloud::fake::FakeProvider::with_default_text(
                    "test",
                    "Candidate finished.",
                ),
            )),
    );
    let exec = DaemonGovernedToolExecutor::new(sandbox, kernel, store.outbox().clone())
        .with_sqlite_store(store.clone())
        .with_workspace_coordinator(coord)
        .with_event_bus(bus);
    exec.attach_workflow(&wf);

    let ctx = InvocationContext {
        task_id: "task_parent_race".into(),
        run_id: "run_parent_race".into(),
        actor: "persona:boss".into(),
        scope: None,
    };
    let out = exec
        .execute_boss_or_verifier_tool(
            &ctx,
            "spawn_candidate_race",
            &serde_json::json!({
                "goal": "Implement zero-copy frame parser",
                "candidates": [
                    { "label": "Nom Parser", "approach": "Combinator slice parser", "persona_id": "pr-guardian" },
                    { "label": "Handrolled FSM", "approach": "Byte state machine" }
                ]
            }),
        )
        .await
        .unwrap();

    assert_eq!(out["status"], "racing");
    let race_id = out["race_group_id"].as_str().unwrap();
    assert!(race_id.starts_with("race"));
    let cands = out["candidates"].as_array().unwrap();
    assert_eq!(cands.len(), 2);
    assert!(cands[0]["branch"].as_str().unwrap().starts_with("race/"));
    assert!(cands[1]["branch"].as_str().unwrap().starts_with("race/"));
    assert_ne!(cands[0]["workspace_id"], cands[1]["workspace_id"]);

    let items = store
        .personas()
        .list_items(Some("boss"), None)
        .await
        .unwrap();
    assert_eq!(items.len(), 2);
    for item in &items {
        assert_eq!(item.payload_json["race_group_id"], race_id);
        assert!(matches!(
            item.bucket,
            PersonaItemBucket::Working | PersonaItemBucket::UpNext | PersonaItemBucket::Handled
        ));
    }

    let bb = crate::application::personas::blackboard::list_blackboard_artifacts_sync(
        &store,
        Some("task_parent_race"),
        None,
        Some("plan_spec"),
        10,
    )
    .unwrap();
    assert_eq!(bb.len(), 1);
    assert!(bb[0]["title"].as_str().unwrap().contains("Candidate Race"));
}

#[test]
fn test_view_image_parsing_and_traversal_guard() {
    let valid_path = serde_json::json!({ "image_path": "screenshots/ui.png" });
    let (act, risk, target) =
        DaemonGovernedToolExecutor::parse_tool_invocation("view_image", &valid_path).unwrap();
    assert_eq!(act, "view_image");
    assert_eq!(risk, custos_contracts::RiskLevel::Low);
    assert_eq!(target, "screenshots/ui.png");

    let traversal = serde_json::json!({ "path": "../secret.png" });
    let err =
        DaemonGovernedToolExecutor::parse_tool_invocation("view_image", &traversal).unwrap_err();
    assert!(
        matches!(err, DomainError::Validation(ref msg) if msg.contains("Path traversal")),
        "expected path traversal rejection, got: {err:?}"
    );
}
