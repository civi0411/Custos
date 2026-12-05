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
    let sandbox = Arc::new(custos_integrations::sandbox::SovereignDeveloperAdapter::new(
        std::env::temp_dir(),
    ));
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
        .authorize(&look_ctx, "read_file", &serde_json::json!({ "path": "Cargo.toml" }))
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
        .authorize(&look_ctx, "bash", &serde_json::json!({ "command": "echo hi" }))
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
