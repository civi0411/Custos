use super::*;
use custos_contracts::{new_id, Assurance, RiskLevel};

struct TempTestDir(std::path::PathBuf);
impl Drop for TempTestDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[tokio::test]
async fn test_generic_cli_adapter_mock_mode() {
    let temp =
        TempTestDir(std::env::temp_dir().join(format!("custos_cli_test_{}", uuid::Uuid::new_v4())));
    std::fs::create_dir_all(&temp.0).unwrap();

    let adapter = CliHarness::claude_code(&temp.0).with_mock_mode();
    let res = adapter
        .run_native("compile project", &temp.0)
        .await
        .expect("Mock execution succeeds");

    assert!(res.success);
    assert_eq!(res.exit_code, Some(0));
    assert!(res.stdout.contains("cargo check"));
    assert_eq!(res.observed_effects.len(), 2);
    assert_eq!(res.observed_effects[0].name, "shell_exec");
    assert_eq!(res.observed_effects[1].name, "file_write");
}

#[tokio::test]
async fn test_generic_cli_profile_and_assurance_invariants() {
    let temp_dir = std::env::temp_dir().join(format!("custos_cli_test_{}", uuid::Uuid::new_v4()));
    let adapter = CliHarness::claude_code(&temp_dir);
    let profile = adapter.profile();

    assert_eq!(profile.harness_id, "claude-code");
    assert_eq!(profile.tool_mediation, ToolMediationLevel::ProviderGoverned);
    assert!(!profile.is_custos_governed());
    assert!(profile.supports_cancel);
    assert!(!profile.supports_steer);
    assert_eq!(profile.cost_visibility, CostVisibility::Estimated);

    let codex = CliHarness::codex(&temp_dir);
    assert_eq!(codex.profile().cost_visibility, CostVisibility::ExactTokens);

    let opencode = CliHarness::opencode(&temp_dir);
    assert_eq!(
        opencode.profile().cost_visibility,
        CostVisibility::Estimated
    );
}

#[tokio::test]
async fn test_generic_cli_gate_4_fraud_rejection() {
    let temp_dir = std::env::temp_dir().join(format!("custos_cli_test_{}", uuid::Uuid::new_v4()));
    let adapter = CliHarness::claude_code(&temp_dir).with_mock_mode();
    let profile = adapter.profile();

    let fraudulent_intent = ActionIntent::new(
        new_id("act_fake"),
        "shell_exec".into(),
        "echo 1".into(),
        serde_json::json!({}),
        RiskLevel::High,
    )
    .with_assurance(Assurance::CustosMediated);

    let res = profile.validate_intent_assurance(&fraudulent_intent);
    assert!(
        res.is_err(),
        "Gate 4 must reject fraudulent CustosMediated assurance"
    );
    let err = res.unwrap_err();
    assert!(err.to_string().contains("Gate 4 Violation"));
}

#[tokio::test]
async fn test_generic_cli_cancel_and_steer() {
    let temp_dir = std::env::temp_dir().join(format!("custos_cli_test_{}", uuid::Uuid::new_v4()));
    let adapter = CliHarness::claude_code(&temp_dir).with_mock_mode();

    let run_id = "run_test_123";
    adapter.cancel_run(run_id).await.unwrap();

    adapter
        .steer_run(run_id, "Avoid modifying src/main.rs")
        .await
        .unwrap();
    let steers = adapter.steer_messages.lock().await;
    assert_eq!(
        steers.get(run_id).unwrap(),
        &vec!["Avoid modifying src/main.rs"]
    );
    drop(steers);

    let mut worker_run = WorkerRun::new("task_001".into(), "claude-code".into(), 1);
    worker_run.run_id = Some(run_id.to_string());
    let pack = ContextPack::new("pack_001".into(), vec![], 0, "sha256:test".into());

    let effects = adapter.execute_turn(&worker_run, &pack).await.unwrap();
    assert_eq!(effects.len(), 2);

    let steers_after = adapter.steer_messages.lock().await;
    assert!(steers_after.get(run_id).is_none());
}

#[tokio::test]
async fn test_generic_cli_live_binary_missing_error() {
    let temp_dir = std::env::temp_dir().join(format!("custos_cli_test_{}", uuid::Uuid::new_v4()));
    let adapter = CliHarness::new(
        "nonexistent-agent",
        "nonexistent_bin_12345",
        &temp_dir,
        ToolMediationLevel::ProviderGoverned,
    );

    struct MockObserver;
    impl custos_contracts::contracts::harness::RunObserver for MockObserver {
        fn emit(&self, _kind: &str, _payload: serde_json::Value) {}
        fn is_cancelled(&self) -> bool {
            false
        }
    }

    let res = adapter
        .run_native_observed("test", &temp_dir, Arc::new(MockObserver))
        .await;
    assert!(res.is_err());
    assert!(res
        .unwrap_err()
        .to_string()
        .contains("is not installed or not found on PATH"));
}

#[tokio::test]
async fn test_cli_harness_session_id_extraction_and_resumable_invocation() {
    let temp = TempTestDir(
        std::env::temp_dir().join(format!("custos_cli_resume_{}", uuid::Uuid::new_v4())),
    );
    std::fs::create_dir_all(&temp.0).unwrap();

    // 1. Protocol JSON extraction for Claude Code, Codex, and OpenCode
    assert_eq!(
        crate::harnesses::stream::extract_session_id(
            &serde_json::json!({"type": "system", "subtype": "init", "session_id": "claude-sess-42"}),
            StreamProtocol::ClaudeJson
        ),
        Some("claude-sess-42".into())
    );
    assert_eq!(
        crate::harnesses::stream::extract_session_id(
            &serde_json::json!({"type": "thread.started", "thread_id": "codex-thr-99"}),
            StreamProtocol::CodexJson
        ),
        Some("codex-thr-99".into())
    );
    assert_eq!(
        crate::harnesses::stream::extract_session_id(
            &serde_json::json!({"type": "step_finish", "sessionID": "oc-ses-77"}),
            StreamProtocol::OpenCodeJson
        ),
        Some("oc-ses-77".into())
    );

    // 2. End-to-end live subprocess session_id capture and --resume arg passing on Unix
    #[cfg(unix)]
    {
        struct NoopObs;
        impl custos_contracts::contracts::harness::RunObserver for NoopObs {
            fn emit(&self, _kind: &str, _payload: serde_json::Value) {}
            fn is_cancelled(&self) -> bool {
                false
            }
        }

        let fake_cli = temp.0.join("fake_claude.sh");
        std::fs::write(
            &fake_cli,
            "#!/bin/sh\nprintf '{\"type\":\"result\",\"session_id\":\"warm-sid-1\",\"result\":\"args:%s\"}\\n' \"$*\"\n",
        )
        .unwrap();
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&fake_cli, std::fs::Permissions::from_mode(0o755)).unwrap();

        let harness = CliHarness::claude_code(&temp.0).with_binary(&fake_cli);
        let turn1 = harness
            .run_native_resumable("turn1", &temp.0, None, Arc::new(NoopObs))
            .await
            .unwrap();
        assert_eq!(turn1.external_session_id.as_deref(), Some("warm-sid-1"));
        assert!(!turn1.stdout.contains("--resume"));

        let turn2 = harness
            .run_native_resumable(
                "turn2",
                &temp.0,
                turn1.external_session_id.as_deref(),
                Arc::new(NoopObs),
            )
            .await
            .unwrap();
        assert!(turn2.stdout.contains("--resume warm-sid-1"));
    }
}

#[cfg(unix)]
#[tokio::test]
async fn test_live_acp_bidirectional_stdin_permission_and_steer() {
    let temp =
        TempTestDir(std::env::temp_dir().join(format!("custos_acp_live_{}", uuid::Uuid::new_v4())));
    std::fs::create_dir_all(&temp.0).unwrap();

    let script_path = temp.0.join("acp_agent.sh");
    let script = r#"
printf '{"jsonrpc":"2.0","id":7,"method":"session/request_permission","params":{"toolCall":{"title":"Edit adapter","kind":"edit"},"options":[{"optionId":"allow_once","name":"Allow once"}]}}\n'
IFS= read -r perm_reply || exit 1
IFS= read -r steer_frame || exit 1
case "$perm_reply" in
  *'"id":7'*'"optionId":"allow_once"'*) perm_tag="perm=ok" ;;
  *) perm_tag="perm=bad" ;;
esac
case "$steer_frame" in
  *'"method":"session/steer"'*'"runId":"acp_run_live_7"'*'"guidance":"Keep files under 600 lines"'*) steer_tag="steer=ok" ;;
  *) steer_tag="steer=bad" ;;
esac
printf '{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"acp-sess-live","update":{"sessionUpdate":"agent_message_chunk","content":{"text":"ACK:%s,%s"}}}}\n' "$perm_tag" "$steer_tag"
"#;
    std::fs::write(&script_path, script).unwrap();

    struct LiveAcpObserver {
        run_id: String,
        approval_notify: Arc<tokio::sync::Notify>,
        events: std::sync::Mutex<Vec<(String, serde_json::Value)>>,
    }
    impl custos_contracts::contracts::harness::RunObserver for LiveAcpObserver {
        fn emit(&self, kind: &str, payload: serde_json::Value) {
            let is_approval = kind == "approval_request";
            self.events
                .lock()
                .unwrap()
                .push((kind.to_string(), payload));
            if is_approval {
                self.approval_notify.notify_one();
            }
        }
        fn is_cancelled(&self) -> bool {
            false
        }
        fn run_id(&self) -> Option<&str> {
            Some(&self.run_id)
        }
    }

    let harness = CliHarness::new(
        "acp-live-sh",
        "/bin/sh",
        &temp.0,
        ToolMediationLevel::ProviderGoverned,
    )
    .with_protocol(StreamProtocol::AcpJsonRpc)
    .with_timeout(Duration::from_secs(10));

    assert!(harness.uses_interactive_stdin());
    assert!(harness.profile().supports_steer);

    let run_id = "acp_run_live_7";
    let notify = Arc::new(tokio::sync::Notify::new());
    let obs = Arc::new(LiveAcpObserver {
        run_id: run_id.to_string(),
        approval_notify: notify.clone(),
        events: std::sync::Mutex::new(Vec::new()),
    });
    let dyn_obs: Arc<dyn custos_contracts::contracts::harness::RunObserver> = obs.clone();

    let script_arg = script_path.to_string_lossy().into_owned();
    let cwd = temp.0.clone();
    let harness_for_run = harness.clone();
    let run_task = tokio::spawn(async move {
        harness_for_run
            .run_native_observed(&script_arg, &cwd, dyn_obs)
            .await
    });

    tokio::time::timeout(Duration::from_secs(5), notify.notified())
        .await
        .expect("timed out waiting for ACP session/request_permission");

    let reply = crate::harnesses::stream::acp::format_acp_permission_reply(
        &serde_json::json!(7),
        "allow_once",
    );
    let sent = harness
        .send_protocol_response(run_id, &reply)
        .await
        .expect("send_protocol_response succeeds");
    assert!(sent, "active ACP child stdin must accept permission reply");

    harness
        .steer_run(run_id, "Keep files under 600 lines")
        .await
        .expect("live steer_run succeeds");

    let result = tokio::time::timeout(Duration::from_secs(5), run_task)
        .await
        .expect("ACP run finished within timeout")
        .expect("join task")
        .expect("ACP harness execution result");

    assert!(result.success, "stderr: {}", result.stderr);
    assert_eq!(result.stdout, "ACK:perm=ok,steer=ok");
    assert_eq!(result.external_session_id.as_deref(), Some("acp-sess-live"));

    {
        let events = obs.events.lock().unwrap();
        assert!(events
            .iter()
            .any(|(k, v)| k == "approval_request" && v["request_id"] == "7"));
        assert!(events
            .iter()
            .any(|(k, v)| k == "text_delta" && v["text"] == "ACK:perm=ok,steer=ok"));
    }

    // Once the child exits, ActiveStdinGuard must have removed run_id from active_stdin.
    let sent_after_exit = harness
        .send_protocol_response(run_id, &reply)
        .await
        .unwrap();
    assert!(!sent_after_exit);

    // Non-interactive harnesses configure Stdio::null() so stdin-reading CLIs immediately hit EOF.
    let eof_script = temp.0.join("stdin_eof.sh");
    std::fs::write(&eof_script, "cat\nprintf 'eof-ok\\n'\n").unwrap();
    let plain_harness = CliHarness::new(
        "plain-sh",
        "/bin/sh",
        &temp.0,
        ToolMediationLevel::ProviderGoverned,
    )
    .with_timeout(Duration::from_secs(5));
    let plain_res = plain_harness
        .run_native(&eof_script.to_string_lossy(), &temp.0)
        .await
        .unwrap();
    assert!(plain_res.success);
    assert_eq!(plain_res.stdout.trim(), "eof-ok");
}

#[test]
fn gateway_mode_preserves_byoe_or_injects_proxy_env() {
    let dir = tempfile::tempdir().unwrap();
    let direct = CliHarness::new(
        "claude-test",
        "/bin/sh",
        dir.path(),
        ToolMediationLevel::ProviderGoverned,
    );
    let cmd_direct = direct.build_command("hi", dir.path()).unwrap();
    let envs_direct: Vec<String> = cmd_direct
        .as_std()
        .get_envs()
        .filter_map(|(k, _)| k.to_str().map(str::to_string))
        .collect();
    assert!(!envs_direct.iter().any(|k| k == "ANTHROPIC_BASE_URL"));
    assert!(!envs_direct.iter().any(|k| k == "OPENAI_BASE_URL"));

    let mut proxied = CliHarness::new(
        "claude-test",
        "/bin/sh",
        dir.path(),
        ToolMediationLevel::ProviderGoverned,
    )
    .with_gateway_mode(crate::harnesses::GatewayMode::CustosProxy {
        base_url: "http://127.0.0.1:3000".into(),
        api_key: "sk-custos-xyz".into(),
        run_id: Some("run_9".into()),
    });
    proxied.gateway_wire = Some(crate::harnesses::spec::GatewayWireStyle::Anthropic);
    let cmd_proxy = proxied.build_command("hi", dir.path()).unwrap();
    let env_map: std::collections::HashMap<String, String> = cmd_proxy
        .as_std()
        .get_envs()
        .filter_map(|(k, v)| Some((k.to_str()?.to_string(), v?.to_str()?.to_string())))
        .collect();
    assert_eq!(
        env_map.get("ANTHROPIC_BASE_URL").map(String::as_str),
        Some("http://127.0.0.1:3000")
    );
    assert_eq!(
        env_map.get("ANTHROPIC_AUTH_TOKEN").map(String::as_str),
        Some("sk-custos-xyz")
    );
    assert_eq!(
        env_map.get("CUSTOS_RUN_ID").map(String::as_str),
        Some("run_9")
    );
}
