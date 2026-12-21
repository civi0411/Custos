use super::*;
use async_trait::async_trait;
use custos_contracts::inference::{ModelPort, ModelResponse, ProviderRequest};
use custos_contracts::StartRunCommand;

struct MeasuredAccountModel;
#[async_trait]
impl ModelPort for MeasuredAccountModel {
    fn provider_id(&self) -> &str {
        "test"
    }
    async fn generate(&self, req: &ProviderRequest) -> Result<ModelResponse, DomainError> {
        assert_eq!(req.provider_account_id.as_deref(), Some("account-A"));
        assert_eq!(req.reasoning_effort.as_deref(), Some("ultra"));
        Ok(ModelResponse::text("answer", "ollama/test", 10).with_usage(Some(7), Some(3), Some(10)))
    }
}
#[tokio::test]
async fn measured_usage_and_account_are_persisted_with_model_run() {
    use crate::TrustedKernel;
    use custos_contracts::TaskStore;
    let store = Arc::new(custos_storage::SqliteTaskStore::new_in_memory().unwrap());
    let mut task = custos_contracts::Task::new("usage-task".into(), "Measured usage".into());
    task.metadata = serde_json::json!({"provider_account_id":"account-A"});
    store.save_task(&task).await.unwrap();
    let runtime = TaskRuntime::new()
        .with_kernel(Arc::new(TrustedKernel::new(store.clone())))
        .with_model(Arc::new(MeasuredAccountModel))
        .with_run_store(store.clone());
    let mut command = StartRunCommand::new(&task.id, "actor")
        .with_preferred_mode("model")
        .with_model("ollama/test")
        .with_prompt("hello");
    command.reasoning_effort = Some("ultra".into());
    command.provider_account_id = Some("account-A".into());
    let handle = runtime.start_run(command).await.unwrap();
    drop(runtime);
    let run = store.get_run(&handle.run_id).await.unwrap().unwrap();
    assert_eq!(run.metadata["provider_account_id"], "account-A");
    assert_eq!(run.metadata["usage"]["total_tokens"], 10);
    assert_eq!(run.metadata["usage"]["input_tokens"], 7);
    assert_eq!(run.metadata["requested_model"], "ollama/test");
    assert_eq!(run.metadata["reasoning_effort"], "ultra");
}

struct TestFailingModel;

#[async_trait]
impl ModelPort for TestFailingModel {
    fn provider_id(&self) -> &str {
        "test-fail"
    }

    async fn generate(&self, _req: &ProviderRequest) -> Result<ModelResponse, DomainError> {
        Err(DomainError::Validation(
            "Simulated model provider failure".into(),
        ))
    }
}

#[tokio::test]
async fn test_task_runtime_failed_model_turn_transitions_to_failed_and_releases_lock() {
    use crate::TrustedKernel;
    use custos_contracts::Task;
    use custos_contracts::TaskStore;
    use custos_storage::SqliteTaskStore;

    let store = Arc::new(SqliteTaskStore::new_in_memory().unwrap());
    let task = Task::new("task_fail_recover_01".into(), "Fail and retry task".into());
    store.save_task(&task).await.unwrap();

    let kernel = Arc::new(TrustedKernel::new(store.clone()));
    let model = Arc::new(TestFailingModel);
    let runtime = TaskRuntime::new()
        .with_kernel(kernel)
        .with_model(model)
        .with_run_store(store.clone());

    // First run fails due to model error
    let err = runtime
        .start_run(
            StartRunCommand::new(&task.id, "actor_user")
                .with_preferred_mode("model")
                .with_prompt("failing prompt"),
        )
        .await
        .expect_err("Should fail with model error");
    assert!(matches!(err, DomainError::Validation(_)));

    // Verify worker run in store is Failed, not left Active
    let wruns = store.list_worker_runs_for_task(&task.id).await.unwrap();
    assert_eq!(wruns.len(), 1);
    assert_eq!(wruns[0].status, RunStatus::Failed);

    let runs = store.list_runs_for_task(&task.id).await.unwrap();
    assert_eq!(runs.len(), 1);
    assert_eq!(runs[0].status, RunStatus::Failed);

    // Second run can immediately proceed without Conflict error
    let working_model = Arc::new(TestMockModel);
    let runtime2 = TaskRuntime::new()
        .with_model(working_model)
        .with_run_store(store.clone());

    let handle2 = runtime2
        .start_run(
            StartRunCommand::new(&task.id, "actor_user")
                .with_preferred_mode("model")
                .with_prompt("retry prompt"),
        )
        .await
        .expect("Retry turn should succeed without Conflict error");
    assert_eq!(handle2.status, RunStatus::Completed);
}

#[tokio::test]
async fn native_run_uses_requested_harness_and_workspace() {
    let alpha_calls = Arc::new(Mutex::new(Vec::new()));
    let beta_calls = Arc::new(Mutex::new(Vec::new()));
    let mut harnesses: HashMap<String, Arc<dyn AgentRuntimePort>> = HashMap::new();
    harnesses.insert(
        "alpha".into(),
        Arc::new(RecordingHarness {
            id: "alpha".into(),
            calls: alpha_calls.clone(),
        }),
    );
    harnesses.insert(
        "beta".into(),
        Arc::new(RecordingHarness {
            id: "beta".into(),
            calls: beta_calls.clone(),
        }),
    );

    let runtime = TaskRuntime::new().with_harnesses(harnesses, Some("alpha"));
    let command = StartRunCommand::new("task_native", "actor_user")
        .with_preferred_mode("native")
        .with_harness_id("beta")
        .with_workspace_root("/tmp/custos-native-test")
        .with_prompt("inspect the repository");

    let handle = runtime.start_run(command).await.unwrap();
    assert_eq!(handle.status, RunStatus::Completed);
    assert_eq!(handle.output.as_deref(), Some("beta completed"));
    assert!(alpha_calls.lock().unwrap().is_empty());
    assert_eq!(
        beta_calls.lock().unwrap().as_slice(),
        &[(
            "inspect the repository".to_string(),
            "/tmp/custos-native-test".to_string()
        )]
    );
}

#[tokio::test]
async fn test_terminal_run_evicts_from_active_maps_to_persistence() {
    use custos_contracts::Task;
    use custos_contracts::TaskStore;
    use custos_storage::SqliteTaskStore;

    let store = Arc::new(SqliteTaskStore::new_in_memory().unwrap());
    let task = Task::new("task_evict_01".into(), "Evict test".into());
    store.save_task(&task).await.unwrap();

    let model = Arc::new(TestMockModel);
    let runtime = TaskRuntime::new()
        .with_model(model)
        .with_run_store(store.clone());

    let cmd = StartRunCommand::new(&task.id, "actor_user")
        .with_preferred_mode("model")
        .with_prompt("Help me test eviction");

    let handle = runtime.start_run(cmd).await.unwrap();
    assert_eq!(handle.status, RunStatus::Completed);

    // Terminal run must be evicted from active memory
    let active = runtime.active_runs.read().await;
    assert!(
        active.get(&handle.run_id).is_none(),
        "Terminal run must not linger in active_runs"
    );
    drop(active);

    // But must be durably resolvable via checkpoint/run_store
    let checkpoint = runtime.checkpoint(&handle.run_id).await.unwrap();
    assert_eq!(checkpoint.task_id, task.id);
}

#[tokio::test]
async fn test_tool_receipt_not_reexecuted_double_execution_prevention() {
    use custos_contracts::contracts::harness::{
        AgentRuntimePort, HarnessProfile, ToolMediationLevel,
    };
    use custos_contracts::{
        Action, ActionLifecycleState, Assurance, ContextPack, RiskLevel, WorkerRun,
    };
    use std::sync::atomic::{AtomicUsize, Ordering};

    let execution_count = Arc::new(AtomicUsize::new(0));
    let exec_count_clone = execution_count.clone();

    struct ReceiptEmittingHarness {
        exec_count: Arc<AtomicUsize>,
    }

    #[async_trait::async_trait]
    impl AgentRuntimePort for ReceiptEmittingHarness {
        fn harness_id(&self) -> &str {
            "receipt-harness"
        }
        fn profile(&self) -> HarnessProfile {
            HarnessProfile::new("receipt-harness", ToolMediationLevel::CustosMediated)
        }
        async fn execute_turn(
            &self,
            worker_run: &WorkerRun,
            _ctx: &ContextPack,
        ) -> Result<Vec<custos_contracts::ActionIntent>, DomainError> {
            self.exec_count.fetch_add(1, Ordering::SeqCst);
            let mut intent = Action::new(
                "act_executed".into(),
                "write_file".into(),
                "target.txt".into(),
                serde_json::json!({}),
                RiskLevel::Low,
            );
            intent.task_id = Some(worker_run.task_id.clone());
            intent.assurance = Assurance::CustosMediated;
            // Pre-mark as Receipt (already executed by GovernedToolExecutor in agent loop)
            intent.lifecycle_state = ActionLifecycleState::Receipt;
            Ok(vec![intent])
        }
    }

    let store = Arc::new(custos_storage::SqliteTaskStore::new_in_memory().unwrap());
    let task = custos_contracts::Task::new("task_receipt_01".into(), "Receipt Test".into());
    custos_contracts::TaskStore::save_task(&*store, &task)
        .await
        .unwrap();

    let harness = Arc::new(ReceiptEmittingHarness {
        exec_count: exec_count_clone,
    });
    let runtime = TaskRuntime::new()
        .with_harness(harness)
        .with_run_store(store);

    let cmd = StartRunCommand::new(&task.id, "actor_user")
        .with_preferred_mode("native")
        .with_harness_id("receipt-harness")
        .with_workspace_root("/tmp/custos-receipt-test");

    let handle = runtime.start_run(cmd).await.unwrap();
    assert_eq!(handle.status, RunStatus::Completed);
    // Harness executed once in loop
    assert_eq!(execution_count.load(Ordering::SeqCst), 1);
    // Intent had lifecycle_state = Receipt so it was NOT double-executed outside loop
}

#[tokio::test]
async fn test_task_runtime_execute_candidate_race() {
    use custos_contracts::{CandidateRaceSpec, ModelCandidateConfig};
    let runtime = TaskRuntime::new();
    let candidates = vec![
        ModelCandidateConfig::new("cand_a", "model_alpha", "mock_harness"),
        ModelCandidateConfig::new("cand_b", "model_beta", "mock_harness"),
    ];
    let spec = CandidateRaceSpec::new("task_race_e2e", "ws_test_01", candidates);

    let result = runtime.execute_candidate_race(spec).await;
    assert!(result.is_err());
}

#[tokio::test]
async fn model_turn_structured_messages_block_masking_checkpoint_and_budget() {
    use crate::execution::runtime_port::{GovernedToolExecutor, InvocationContext, ToolResult};
    use custos_contracts::inference::{ProviderEvent, TokenUsage, ToolCall};
    use custos_contracts::{ArtifactKind, ArtifactRef, CasPort, TaskStore};

    #[derive(Default)]
    struct MemCas(Mutex<HashMap<String, Vec<u8>>>);
    #[async_trait]
    impl CasPort for MemCas {
        async fn put(&self, data: &[u8], mime: Option<String>) -> Result<ArtifactRef, DomainError> {
            let hash = custos_contracts::digest(data);
            self.0.lock().unwrap().insert(hash.clone(), data.to_vec());
            let mut r = ArtifactRef::new(
                format!("cas_{hash}"),
                ArtifactKind::DiagnosticLog,
                hash,
                "cas".into(),
                data.len() as u64,
            );
            r.mime = mime;
            Ok(r)
        }
        async fn get(&self, hash: &str) -> Result<Option<Vec<u8>>, DomainError> {
            Ok(self.0.lock().unwrap().get(hash).cloned())
        }
        async fn exists(&self, hash: &str) -> Result<bool, DomainError> {
            Ok(self.0.lock().unwrap().contains_key(hash))
        }
    }

    struct MaskingTestExecutor;
    #[async_trait]
    impl GovernedToolExecutor for MaskingTestExecutor {
        async fn authorize(
            &self,
            _ctx: &InvocationContext,
            _name: &str,
            _params: &serde_json::Value,
        ) -> Result<(), DomainError> {
            Ok(())
        }
        async fn execute(
            &self,
            _ctx: &InvocationContext,
            name: &str,
            args: &serde_json::Value,
        ) -> Result<ToolResult, DomainError> {
            if name == "ask_user" {
                return Ok(ToolResult::PendingApproval {
                    attempt_id: "att_hitl_1".into(),
                });
            }
            let r = args.get("r").and_then(|v| v.as_u64()).unwrap_or(0);
            Ok(ToolResult::Success(serde_json::json!({
                "round": r,
                "blob": format!("R{r}_").repeat(500),
            })))
        }
        async fn dynamic_tools_for_actor(&self, _actor: &str) -> Vec<serde_json::Value> {
            vec![serde_json::json!({"function": {"name": "read_file"}})]
        }
    }

    struct MultiRoundInspectingModel {
        seen_requests: Arc<Mutex<Vec<ProviderRequest>>>,
    }
    #[async_trait]
    impl ModelPort for MultiRoundInspectingModel {
        fn provider_id(&self) -> &str {
            "inspect"
        }
        async fn generate(&self, _req: &ProviderRequest) -> Result<ModelResponse, DomainError> {
            Ok(ModelResponse::text("unused", "inspect", 1))
        }
        async fn stream(
            &self,
            req: &ProviderRequest,
        ) -> Result<custos_contracts::inference::EventReceiver<ProviderEvent>, DomainError>
        {
            self.seen_requests.lock().unwrap().push(req.clone());
            let (mut tx, rx) = futures::channel::mpsc::channel(4);
            let round = req.span_num;
            let req_id = req.request_id.clone();
            let has_tools = req.tools.is_some();
            tokio::spawn(async move {
                use futures::SinkExt;
                if round <= 3 && has_tools {
                    let _ = tx
                        .send(ProviderEvent::tool_call(
                            &req_id,
                            vec![ToolCall {
                                call_id: format!("call_r{round}"),
                                name: "read_file".into(),
                                arguments: serde_json::json!({"r": round}),
                            }],
                        ))
                        .await;
                } else if round == 4 && has_tools {
                    let _ = tx
                        .send(ProviderEvent::tool_call(
                            &req_id,
                            vec![ToolCall {
                                call_id: "call_ask".into(),
                                name: "ask_user".into(),
                                arguments: serde_json::json!({"q": "proceed?"}),
                            }],
                        ))
                        .await;
                } else {
                    let _ = tx
                        .send(ProviderEvent::chunk(&req_id, "final synthesis"))
                        .await;
                }
                let _ = tx
                    .send(ProviderEvent::completed(
                        &req_id,
                        Some(format!("step-{round}")),
                        Some(TokenUsage {
                            input_tokens: Some(100),
                            output_tokens: Some(20),
                            cached_read_tokens: Some(80),
                            cache_write_tokens: Some(10),
                        }),
                    ))
                    .await;
            });
            Ok(custos_contracts::inference::EventReceiver::from_receiver(
                rx,
            ))
        }
    }

    let store = Arc::new(custos_storage::SqliteTaskStore::new_in_memory().unwrap());
    let cas = Arc::new(MemCas::default());
    let seen = Arc::new(Mutex::new(Vec::new()));
    let runtime = TaskRuntime::new()
        .with_model(Arc::new(MultiRoundInspectingModel {
            seen_requests: seen.clone(),
        }))
        .with_tool_executor(Arc::new(MaskingTestExecutor))
        .with_cas(cas.clone())
        .with_run_store(store.clone());

    let task = custos_contracts::Task::new("t_mask".into(), "Masking & HITL".into());
    store.save_task(&task).await.unwrap();

    let mut cmd = StartRunCommand::new(&task.id, "persona:coder")
        .with_preferred_mode("model")
        .with_room_id("room-eng")
        .with_prompt("Analyze files");
    cmd.persona_id = Some("coder".into());
    cmd.system_prompt = Some("SOVEREIGN_PERSONA_SYS".into());

    let handle = runtime.start_run(cmd).await.unwrap();
    assert_eq!(handle.status, RunStatus::Suspended);

    let reqs = seen.lock().unwrap().clone();
    assert_eq!(reqs.len(), 4);
    assert_eq!(reqs[0].system.as_deref(), Some("SOVEREIGN_PERSONA_SYS"));
    assert_eq!(reqs[0].prompt_cache_key.as_deref(), Some("room-eng"));

    // At round 4 (`round >= 4 && round % 2 == 0`), rounds 1 & 2 (>1200 chars) are masked via CAS,
    // while round 3 remains unmasked!
    let r4_msgs_str = serde_json::to_string(reqs[3].messages.as_ref().unwrap()).unwrap();
    assert!(r4_msgs_str.contains("round 1) -> cas://"));
    assert!(r4_msgs_str.contains("round 2) -> cas://"));
    assert!(r4_msgs_str.contains("R3_R3_"));
    assert!(!cas.0.lock().unwrap().is_empty());

    let suspended_run = store.get_run(&handle.run_id).await.unwrap().unwrap();
    let dispatches = suspended_run.metadata["context_dispatches"]
        .as_array()
        .unwrap();
    assert_eq!(dispatches.len(), reqs.len());
    let last = dispatches.last().unwrap();
    assert_eq!(last["attempt_id"], reqs[3].request_id);
    assert_eq!(last["state"], "adapter_accepted");
    let expected = serde_json::json!({
        "prompt": reqs[3].prompt,
        "messages": reqs[3].messages,
        "system": reqs[3].system,
        "tools": reqs[3].tools,
    });
    assert_eq!(
        last["digest"],
        format!(
            "sha256:{}",
            custos_contracts::digest(expected.to_string().as_bytes())
        )
    );
    assert_eq!(suspended_run.metadata["cached_read_tokens"], 320);
    assert_eq!(suspended_run.metadata["cache_write_tokens"], 40);
    let saved_ckpt: Vec<serde_json::Value> =
        serde_json::from_value(suspended_run.metadata["checkpoint_messages"].clone()).unwrap();
    assert!(saved_ckpt.len() >= 8);

    // Now test TALE budget cap + checkpoint seeding on a follow-up task!
    seen.lock().unwrap().clear();
    let task2 = custos_contracts::Task::new("t_budget".into(), "Budget test".into());
    store.save_task(&task2).await.unwrap();
    let mut cmd2 = StartRunCommand::new(&task2.id, "persona:coder")
        .with_preferred_mode("model")
        .with_prompt("User approved: yes");
    cmd2.allocated_budget_tokens = Some(110); // Round 1 uses 120 > 110 -> Round 2 disables tools!
    cmd2.checkpoint_messages = Some(saved_ckpt.clone());

    let handle2 = runtime.start_run(cmd2).await.unwrap();
    assert_eq!(handle2.status, RunStatus::Completed);
    let reqs2 = seen.lock().unwrap().clone();
    assert_eq!(reqs2.len(), 2);
    assert_eq!(
        reqs2[0].messages.as_ref().unwrap().len(),
        saved_ckpt.len() + 1
    );
    assert!(reqs2[1].tools.is_none(), "synthesis turn must omit tools");
    let run2 = store.get_run(&handle2.run_id).await.unwrap().unwrap();
    assert_eq!(run2.metadata["budget_exhausted"], true);
}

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
