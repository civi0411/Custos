use super::*;
#[tokio::test]
async fn native_turn_resumable_session_and_journal_fallback() {
    use custos_contracts::{Session, SessionId, SessionJournalEntry, SessionMode};

    type SeenNativeCalls = Vec<(String, Option<String>)>;
    struct ResumableTestHarness {
        seen: Arc<Mutex<SeenNativeCalls>>,
    }
    #[async_trait]
    impl AgentRuntimePort for ResumableTestHarness {
        fn harness_id(&self) -> &str {
            "claude-cli"
        }
        fn profile(&self) -> HarnessProfile {
            HarnessProfile::new("claude-cli", ToolMediationLevel::ProviderGoverned)
        }
        async fn execute_turn(
            &self,
            _wrun: &WorkerRun,
            _ctx: &ContextPack,
        ) -> Result<Vec<ActionIntent>, DomainError> {
            Ok(vec![])
        }
        async fn run_native_resumable(
            &self,
            instruction: &str,
            _cwd: &Path,
            resume_session_id: Option<&str>,
            _observer: Arc<dyn custos_contracts::contracts::harness::RunObserver>,
        ) -> Result<HarnessExecutionResult, DomainError> {
            self.seen.lock().unwrap().push((
                instruction.to_string(),
                resume_session_id.map(str::to_string),
            ));
            Ok(HarnessExecutionResult {
                success: true,
                exit_code: Some(0),
                stdout: "resumed-ok".into(),
                stderr: String::new(),
                observed_effects: vec![],
                mediation_level: ToolMediationLevel::ProviderGoverned,
                external_session_id: Some("ext-sess-99".into()),
            })
        }
    }

    let store = Arc::new(custos_storage::SqliteTaskStore::new_in_memory().unwrap());
    let sid = SessionId::new("sess-native-1");
    store
        .save_session(&Session::new(sid.clone(), SessionMode::Assisted))
        .await
        .unwrap();
    store
        .append_journal(&SessionJournalEntry {
            entry_id: None,
            session_id: sid.clone(),
            entry_type: "user_message".into(),
            entry_data: "prior turn question".into(),
            occurred_at: "2026-10-11T00:00:00Z".into(),
        })
        .await
        .unwrap();

    let seen = Arc::new(Mutex::new(Vec::new()));
    let runtime = TaskRuntime::new()
        .with_harness(Arc::new(ResumableTestHarness { seen: seen.clone() }))
        .with_session_store(store.clone())
        .with_run_store(store.clone());

    let t1 = custos_contracts::Task::new("t_nat_1".into(), "Native 1".into());
    let t2 = custos_contracts::Task::new("t_nat_2".into(), "Native 2".into());
    custos_contracts::TaskStore::save_task(&*store, &t1)
        .await
        .unwrap();
    custos_contracts::TaskStore::save_task(&*store, &t2)
        .await
        .unwrap();

    // Turn 1: no external_session_id -> compiles journal history!
    let mut cmd1 = StartRunCommand::new(&t1.id, "actor_user")
        .with_preferred_mode("native")
        .with_harness_id("claude-cli")
        .with_workspace_root("/tmp")
        .with_session_id(sid.0.clone())
        .with_prompt("second turn question");
    cmd1.domain_context_overlay = Some("Research provenance".into());
    let h1 = runtime.start_run(cmd1).await.unwrap();
    assert!(seen.lock().unwrap()[0]
        .0
        .contains("Workbench context:\nResearch provenance"));
    let r1 = store.get_run(&h1.run_id).await.unwrap().unwrap();
    assert_eq!(r1.metadata["external_session_id"], "ext-sess-99");
    assert_eq!(
        r1.metadata["native_history_projection"]["mode"],
        "local_journal"
    );

    // Turn 2: external_session_id provided -> passes raw prompt + resume_session_id!
    let mut cmd2 = StartRunCommand::new(&t2.id, "actor_user")
        .with_preferred_mode("native")
        .with_harness_id("claude-cli")
        .with_workspace_root("/tmp")
        .with_session_id(sid.0.clone())
        .with_prompt("third turn question");
    cmd2.external_session_id = Some("ext-sess-99".into());
    let h2 = runtime.start_run(cmd2).await.unwrap();
    let r2 = store.get_run(&h2.run_id).await.unwrap().unwrap();
    assert_eq!(
        r2.metadata["native_history_projection"]["visible_to_custos"],
        false
    );

    let calls = seen.lock().unwrap().clone();
    assert_eq!(calls.len(), 2);
    assert!(calls[0].0.contains("prior turn question"));
    let dispatch = &r1.metadata["context_dispatches"][0];
    assert_eq!(dispatch["state"], "adapter_returned");
    assert_eq!(dispatch["external_history_visible"], false);
    let expected = serde_json::json!({ "prompt": calls[0].0 });
    assert_eq!(
        dispatch["digest"],
        format!(
            "sha256:{}",
            custos_contracts::digest(expected.to_string().as_bytes())
        )
    );
    assert_eq!(calls[0].1, None);
    assert_eq!(calls[1].0, "third turn question");
    assert_eq!(calls[1].1.as_deref(), Some("ext-sess-99"));
}
