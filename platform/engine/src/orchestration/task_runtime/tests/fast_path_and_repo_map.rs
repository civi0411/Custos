use super::*;
use async_trait::async_trait;
use custos_contracts::contracts::workspace::{WorkspaceProvider, WorkspaceRepository};
use custos_contracts::contracts::workspace_files::WorkspaceFilesPort;
use custos_contracts::inference::{ModelPort, ModelResponse, ProviderRequest};
use custos_contracts::{
    DirtyManifest, ExecutionWorkspace, StartRunCommand, WorkspaceDiffSummary, WorkspaceFileContent,
    WorkspaceFileDiff, WorkspaceFileEntry, WorkspaceFileSearchResult, WorkspaceFileTree,
    WorkspaceId, WorkspaceKind, WriteWorkspaceFileParams,
};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;

struct ZeroCallCapturingModel {
    calls: AtomicUsize,
    systems: Mutex<Vec<Option<String>>>,
}

impl ZeroCallCapturingModel {
    fn new() -> Self {
        Self {
            calls: AtomicUsize::new(0),
            systems: Mutex::new(Vec::new()),
        }
    }
}

#[async_trait]
impl ModelPort for ZeroCallCapturingModel {
    fn provider_id(&self) -> &str {
        "capturing-model"
    }

    async fn generate(&self, req: &ProviderRequest) -> Result<ModelResponse, DomainError> {
        self.calls.fetch_add(1, Ordering::SeqCst);
        self.systems.lock().unwrap().push(req.system.clone());
        Ok(
            ModelResponse::text("deliberative reply", "capturing-model", 25).with_usage(
                Some(15),
                Some(10),
                Some(25),
            ),
        )
    }
}

#[tokio::test]
async fn fast_path_slash_commands_complete_in_zero_tokens_for_model_and_native() {
    let model = Arc::new(ZeroCallCapturingModel::new());
    let harness_calls = Arc::new(Mutex::new(Vec::new()));
    let harness = Arc::new(RecordingHarness {
        id: "claude-code".into(),
        calls: harness_calls.clone(),
    });
    let runtime = TaskRuntime::new()
        .with_model(model.clone())
        .with_harness(harness);

    // 1. Model-mode `/help` resolves in 0 tokens with 0 model invocations
    let handle = runtime
        .start_run(
            StartRunCommand::new("task_fp_model", "actor_user")
                .with_session_id("sess_fp")
                .with_preferred_mode("model")
                .with_prompt("  /help  "),
        )
        .await
        .unwrap();
    assert_eq!(handle.status, RunStatus::Completed);
    assert!(handle
        .output
        .as_deref()
        .unwrap_or("")
        .contains("/workbenches"));
    assert_eq!(model.calls.load(Ordering::SeqCst), 0);

    let replay = runtime
        .live_runs()
        .replay("sess_fp", &handle.run_id, 0)
        .unwrap();
    assert!(replay.snapshot.text.contains("/workbenches"));

    let runs = runtime.active_runs.read().await;
    let run = runs.get(&handle.run_id).unwrap();
    assert_eq!(run.metadata["fast_path"]["matched"], true);
    assert_eq!(run.metadata["fast_path"]["command_kind"], "help");
    assert_eq!(run.metadata["fast_path"]["tokens_used"], 0);
    assert_eq!(run.metadata["usage"]["input_tokens"], 0);
    assert_eq!(run.metadata["usage"]["output_tokens"], 0);
    assert_eq!(run.metadata["usage"]["total_tokens"], 0);
    drop(runs);

    // 2. Native-mode `/ping` resolves in 0 tokens with 0 subprocess invocations
    let native_handle = runtime
        .start_run(
            StartRunCommand::new("task_fp_native", "actor_user")
                .with_preferred_mode("native")
                .with_workspace_root("/tmp/fp-native")
                .with_prompt("/ping"),
        )
        .await
        .unwrap();
    assert_eq!(native_handle.status, RunStatus::Completed);
    assert!(native_handle
        .output
        .as_deref()
        .unwrap_or("")
        .contains("pong"));
    assert!(harness_calls.lock().unwrap().is_empty());

    // 3. Non-slash `"git status"` and `look_around:` actors MUST NOT be hijacked by FastPath
    let passthrough = runtime
        .start_run(
            StartRunCommand::new("task_fp_passthrough", "actor_user")
                .with_preferred_mode("native")
                .with_workspace_root("/tmp/fp-native")
                .with_prompt("git status"),
        )
        .await
        .unwrap();
    assert_eq!(passthrough.status, RunStatus::Completed);
    assert_eq!(harness_calls.lock().unwrap().len(), 1);

    let look_around = runtime
        .start_run(
            StartRunCommand::new("task_fp_lookaround", "look_around:bot")
                .with_session_id("sess_la")
                .with_preferred_mode("model")
                .with_prompt("/help"),
        )
        .await
        .unwrap();
    assert_eq!(look_around.status, RunStatus::Completed);
    assert_eq!(model.calls.load(Ordering::SeqCst), 1);
}

struct InMemWorkspaceRepo(Mutex<HashMap<WorkspaceId, ExecutionWorkspace>>);

#[async_trait]
impl WorkspaceRepository for InMemWorkspaceRepo {
    async fn save_workspace(&self, ws: &ExecutionWorkspace) -> Result<(), DomainError> {
        self.0.lock().unwrap().insert(ws.id.clone(), ws.clone());
        Ok(())
    }
    async fn get_workspace(
        &self,
        id: &WorkspaceId,
    ) -> Result<Option<ExecutionWorkspace>, DomainError> {
        Ok(self.0.lock().unwrap().get(id).cloned())
    }
    async fn list_workspaces(&self) -> Result<Vec<ExecutionWorkspace>, DomainError> {
        Ok(self.0.lock().unwrap().values().cloned().collect())
    }
    async fn update_workspace_status(
        &self,
        id: &WorkspaceId,
        status: custos_contracts::WorkspaceStatus,
    ) -> Result<(), DomainError> {
        if let Some(ws) = self.0.lock().unwrap().get_mut(id) {
            ws.status = status;
        }
        Ok(())
    }
    async fn delete_workspace(&self, id: &WorkspaceId) -> Result<(), DomainError> {
        self.0.lock().unwrap().remove(id);
        Ok(())
    }
}

struct NoopWorkspaceProvider;

#[async_trait]
impl WorkspaceProvider for NoopWorkspaceProvider {
    async fn validate(&self, _kind: &WorkspaceKind, _path: &str) -> Result<(), DomainError> {
        Ok(())
    }
    async fn provision(&self, _workspace: &ExecutionWorkspace) -> Result<(), DomainError> {
        Ok(())
    }
    async fn setup(&self, _ws: &ExecutionWorkspace, _s: Option<&str>) -> Result<(), DomainError> {
        Ok(())
    }
    async fn inspect_dirty(&self, _ws: &ExecutionWorkspace) -> Result<DirtyManifest, DomainError> {
        Ok(DirtyManifest::default())
    }
    async fn recover(&self, _ws: &ExecutionWorkspace) -> Result<bool, DomainError> {
        Ok(true)
    }
    async fn teardown(&self, _ws: &ExecutionWorkspace) -> Result<(), DomainError> {
        Ok(())
    }
}

struct CountingFilesPort {
    tree_calls: AtomicUsize,
    entries: Vec<WorkspaceFileEntry>,
    contents: HashMap<String, String>,
}

#[async_trait]
impl WorkspaceFilesPort for CountingFilesPort {
    async fn get_file_tree(
        &self,
        ws: &ExecutionWorkspace,
        _relative_dir: Option<&str>,
        _max_depth: Option<usize>,
    ) -> Result<WorkspaceFileTree, DomainError> {
        self.tree_calls.fetch_add(1, Ordering::SeqCst);
        Ok(WorkspaceFileTree {
            workspace_id: ws.id.clone(),
            root_path: ws.path.clone(),
            relative_dir: None,
            entries: self.entries.clone(),
            total_files: self.entries.len(),
            total_dirs: 0,
            truncated: false,
        })
    }

    async fn read_file(
        &self,
        ws: &ExecutionWorkspace,
        relative_path: &str,
        _max_bytes: Option<usize>,
    ) -> Result<WorkspaceFileContent, DomainError> {
        let content = self
            .contents
            .get(relative_path)
            .cloned()
            .ok_or_else(|| DomainError::Validation("missing".into()))?;
        Ok(WorkspaceFileContent::text(
            ws.id.clone(),
            relative_path,
            content,
            false,
        ))
    }

    async fn write_file(
        &self,
        _: &ExecutionWorkspace,
        _: WriteWorkspaceFileParams,
    ) -> Result<WorkspaceFileContent, DomainError> {
        unimplemented!()
    }
    async fn get_diff(
        &self,
        _: &ExecutionWorkspace,
        _: Option<bool>,
    ) -> Result<WorkspaceDiffSummary, DomainError> {
        unimplemented!()
    }
    async fn get_file_diff(
        &self,
        _: &ExecutionWorkspace,
        _: &str,
        _: Option<bool>,
    ) -> Result<WorkspaceFileDiff, DomainError> {
        unimplemented!()
    }
    async fn stage_file(&self, _: &ExecutionWorkspace, _: &str) -> Result<(), DomainError> {
        unimplemented!()
    }
    async fn unstage_file(&self, _: &ExecutionWorkspace, _: &str) -> Result<(), DomainError> {
        unimplemented!()
    }
    async fn discard_file(&self, _: &ExecutionWorkspace, _: &str) -> Result<(), DomainError> {
        unimplemented!()
    }
    async fn commit(&self, _: &ExecutionWorkspace, _: &str) -> Result<String, DomainError> {
        unimplemented!()
    }
    async fn create_dir(&self, _: &ExecutionWorkspace, _: &str) -> Result<String, DomainError> {
        unimplemented!()
    }
    async fn rename_entry(
        &self,
        _: &ExecutionWorkspace,
        _: &str,
        _: &str,
    ) -> Result<(String, String), DomainError> {
        unimplemented!()
    }
    async fn delete_entry(&self, _: &ExecutionWorkspace, _: &str) -> Result<String, DomainError> {
        unimplemented!()
    }
    async fn search_files(
        &self,
        _: &ExecutionWorkspace,
        _: &str,
        _: bool,
        _: usize,
    ) -> Result<WorkspaceFileSearchResult, DomainError> {
        unimplemented!()
    }
}

#[tokio::test]
async fn prefix_cached_repo_map_stays_byte_stable_across_turns() {
    let repo = Arc::new(InMemWorkspaceRepo(Mutex::new(HashMap::new())));
    let ws_coord = Arc::new(crate::workspace::WorkspaceCoordinator::new(
        repo,
        Arc::new(NoopWorkspaceProvider),
    ));
    let ws = ws_coord
        .create_workspace(crate::workspace::CreateWorkspaceRequest {
            name: "repo-map-ws".into(),
            kind: WorkspaceKind::Git {
                repo_path: "/repos/custos".into(),
                branch: "main".into(),
                base_commit: Some("abc1234".into()),
            },
            path: "/worktrees/repo-map-ws".into(),
            lineage: None,
            owner_task_id: None,
            metadata: None,
            setup_script: None,
        })
        .await
        .unwrap();

    let mut contents = HashMap::new();
    contents.insert(
        "src/lib.rs".into(),
        "pub struct KernelCore {\n    id: String,\n}\npub fn boot_kernel() {}\n".into(),
    );
    contents.insert(
        "ui/src/daemon_client.ts".into(),
        "export class DaemonClient {\n  connect() {}\n}\nexport async function fetchRun() {}\n"
            .into(),
    );
    let files_port = Arc::new(CountingFilesPort {
        tree_calls: AtomicUsize::new(0),
        entries: vec![
            WorkspaceFileEntry::new("src/lib.rs", "lib.rs", false, 120),
            WorkspaceFileEntry::new("ui/src/daemon_client.ts", "daemon_client.ts", false, 140),
        ],
        contents,
    });
    let model = Arc::new(ZeroCallCapturingModel::new());
    let runtime = TaskRuntime::new()
        .with_model(model.clone())
        .with_workspace_coordinator(ws_coord)
        .with_files_port(files_port.clone());

    let mut cmd1 = StartRunCommand::new("task_rm_1", "actor_user")
        .with_preferred_mode("model")
        .with_prompt("Audit daemon_client connection flow");
    cmd1.workspace_id = Some(ws.id.0.clone());
    runtime.start_run(cmd1).await.unwrap();

    let mut cmd2 = StartRunCommand::new("task_rm_1", "actor_user")
        .with_preferred_mode("model")
        .with_prompt("Follow-up turn with completely different focus text");
    cmd2.workspace_id = Some(ws.id.0.clone());
    runtime.start_run(cmd2).await.unwrap();

    assert_eq!(files_port.tree_calls.load(Ordering::SeqCst), 1);
    let captured = model.systems.lock().unwrap();
    assert_eq!(captured.len(), 2);
    let sys1 = captured[0].as_ref().unwrap();
    let sys2 = captured[1].as_ref().unwrap();
    assert!(sys1.contains("[Repository Structural Map]"));
    assert!(sys1.contains("ui/src/daemon_client.ts: export class DaemonClient"));
    assert!(sys1.contains("src/lib.rs: pub struct KernelCore"));
    assert_eq!(
        sys1, sys2,
        "System prefix must remain 100% byte-identical across turns"
    );
}
