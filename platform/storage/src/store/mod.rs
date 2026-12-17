use crate::connection::DbConnection;
use crate::repositories::{
    AuthorityRepository, AttemptCollectionsRepository, BrowserRepository, CommandLedgerRepository,
    ContinuationRepository, ContinuityRepository, ConvArchiveRepository, DecisionRepository, ExperimentAttemptRepository, FileSnapshotRepository,
    FleetAutomationRepository, GatewayKeysRepository, MaintenanceRepository, McpServerRepository,
    MemoryRepository, MobilePairingRepository, OutboxRepository, PackageRepository,
    PersonaRepository, ProviderRepository, ReplanRepository, ReviewSubthreadsRepository,
    RunRepository, SessionRepository,
    SharedCapabilitiesRepository, SovereignSpineRepository, SpanRepository, TaskRepository,
    WorkflowRevisionRepository, WorkspaceRepository,
};
pub use custos_contracts::contracts::storage::{
    CommandAdmission, CommandLedgerEntry, CommandLedgerPort, DecisionPort, EffectLedgerPort,
    OutboxEntry, OutboxPort, OutboxStatus, ReplanPort, RunPort, WorkflowRevisionPort,
};
pub use custos_contracts::contracts::workspace::WorkspaceRepository as WorkspaceRepoPort;
pub use custos_contracts::kernel::{SessionStore, TaskEvent, TaskStore};
pub use custos_contracts::{
    ContinuationPacket, DecisionRecord, DispatchClaim, DomainError, ExecutionReceipt,
    ExecutionWorkspace, LaunchAttempt, NodePlacement, ReplanRecord, Run, Session, SessionId,
    SessionJournalEntry, Span, Task, WorkerRun, WorkflowRevision, WorkspaceId, WorkspaceStatus,
};

#[cfg(test)]
mod seed;
mod traits;

/// SQLite-backed persistent storage implementing TaskStore, SessionStore, OutboxPort, RunPort,
/// DecisionPort, WorkflowRevisionPort, and ReplanPort.
/// Manages tasks, execution spans, continuation packets, sessions, outbox, runs, decision records,
/// workflow revisions, and replans with WAL mode and foreign key integrity.
/// Alias representing the canonical SQLite persistent store for Custos
pub type CustosStore = SqliteTaskStore;

#[derive(Clone)]
pub struct SqliteTaskStore {
    pub(super) db: DbConnection,
    pub(super) task_repo: TaskRepository,
    pub(super) span_repo: SpanRepository,
    pub(super) continuation_repo: ContinuationRepository,
    pub(super) session_repo: SessionRepository,
    pub(super) outbox_repo: OutboxRepository,
    pub(super) run_repo: RunRepository,
    pub(super) decision_repo: DecisionRepository,
    pub(super) workflow_repo: WorkflowRevisionRepository,
    pub(super) replan_repo: ReplanRepository,
    pub(super) workspace_repo: WorkspaceRepository,
    pub(super) provider_repo: ProviderRepository,
    pub(super) browser_repo: BrowserRepository,
    pub(super) fleet_automation_repo: FleetAutomationRepository,
    pub(super) command_ledger_repo: CommandLedgerRepository,
    pub(super) experiment_attempt_repo: ExperimentAttemptRepository,
    pub(super) attempt_collection_repo: AttemptCollectionsRepository,
    pub(super) package_repo: PackageRepository,
    pub(super) shared_capabilities_repo: SharedCapabilitiesRepository,
    pub(super) memory_repo: MemoryRepository,
    pub(super) mcp_server_repo: McpServerRepository,
    pub(super) persona_repo: PersonaRepository,
    pub(super) mobile_pairing_repo: MobilePairingRepository,
    pub(super) authority_repo: AuthorityRepository,
    pub(super) maintenance_repo: MaintenanceRepository,
    pub(super) file_snapshot_repo: FileSnapshotRepository,
    pub(super) review_subthread_repo: ReviewSubthreadsRepository,
    pub(super) conv_archive_repo: ConvArchiveRepository,
    pub(super) gateway_keys_repo: GatewayKeysRepository,
    pub(super) continuity_repo: ContinuityRepository,
    pub(super) sovereign_spine_repo: SovereignSpineRepository,
}

impl SqliteTaskStore {
    fn from_db(db: DbConnection) -> Self {
        let task_repo = TaskRepository::new(db.clone());
        let span_repo = SpanRepository::new(db.clone());
        let continuation_repo = ContinuationRepository::new(db.clone());
        let session_repo = SessionRepository::new(db.clone());
        let outbox_repo = OutboxRepository::new(db.clone());
        let run_repo = RunRepository::new(db.clone());
        let decision_repo = DecisionRepository::new(db.clone());
        let workflow_repo = WorkflowRevisionRepository::new(db.clone());
        let replan_repo = ReplanRepository::new(db.clone());
        let workspace_repo = WorkspaceRepository::new(db.clone());
        let provider_repo = ProviderRepository::new(db.clone());
        let browser_repo = BrowserRepository::new(db.clone());
        let fleet_automation_repo = FleetAutomationRepository::new(db.clone());
        let command_ledger_repo = CommandLedgerRepository::new(db.clone());
        let experiment_attempt_repo = ExperimentAttemptRepository::new(db.writer_arc());
        let attempt_collection_repo = AttemptCollectionsRepository::new(db.clone());
        let package_repo = PackageRepository::new(db.clone());
        let shared_capabilities_repo = SharedCapabilitiesRepository::new(db.clone());
        let memory_repo = MemoryRepository::new(db.clone());
        let mcp_server_repo = McpServerRepository::new(db.clone());
        let persona_repo = PersonaRepository::new(db.clone());
        let mobile_pairing_repo = MobilePairingRepository::new(db.clone());
        let authority_repo = AuthorityRepository::new(db.clone());
        let maintenance_repo = MaintenanceRepository::new(db.clone());
        let file_snapshot_repo = FileSnapshotRepository::new(db.clone());
        let review_subthread_repo = ReviewSubthreadsRepository::new(db.clone());
        let conv_archive_repo = ConvArchiveRepository::new(db.clone());
        let gateway_keys_repo = GatewayKeysRepository::new(db.clone());
        let sovereign_spine_repo = SovereignSpineRepository::new(db.clone());
        let continuity_repo = ContinuityRepository::new(db.clone());
        Self {
            db,
            task_repo,
            span_repo,
            continuation_repo,
            session_repo,
            outbox_repo,
            run_repo,
            decision_repo,
            workflow_repo,
            replan_repo,
            workspace_repo,
            provider_repo,
            browser_repo,
            fleet_automation_repo,
            command_ledger_repo,
            experiment_attempt_repo,
            attempt_collection_repo,
            package_repo,
            shared_capabilities_repo,
            memory_repo,
            mcp_server_repo,
            persona_repo,
            mobile_pairing_repo,
            authority_repo,
            maintenance_repo,
            file_snapshot_repo,
            review_subthread_repo,
            conv_archive_repo,
            gateway_keys_repo,
            sovereign_spine_repo,
            continuity_repo,
        }
    }

    /// Opens an in-memory SQLite store with all migrations applied.
    pub fn new_in_memory() -> Result<Self, DomainError> {
        let db = DbConnection::open_in_memory()?;
        Ok(Self::from_db(db))
    }

    /// Opens a file-backed SQLite store at `path` with all migrations applied.
    pub fn new(path: &str) -> Result<Self, DomainError> {
        let db = DbConnection::open(path)?;
        Ok(Self::from_db(db))
    }

    pub fn db(&self) -> &DbConnection {
        &self.db
    }

    pub fn file_snapshots(&self) -> &FileSnapshotRepository {
        &self.file_snapshot_repo
    }

    pub fn review_subthreads(&self) -> &ReviewSubthreadsRepository {
        &self.review_subthread_repo
    }

    pub fn conv_archive(&self) -> &ConvArchiveRepository {
        &self.conv_archive_repo
    }

    pub fn gateway_keys(&self) -> &GatewayKeysRepository {
        &self.gateway_keys_repo
    }

    pub fn sovereign_spine(&self) -> &SovereignSpineRepository {
        &self.sovereign_spine_repo
    }

    pub fn continuity(&self) -> &ContinuityRepository {
        &self.continuity_repo
    }

    pub fn shared_capabilities(&self) -> &SharedCapabilitiesRepository {
        &self.shared_capabilities_repo
    }

    pub fn writer_arc(&self) -> std::sync::Arc<std::sync::Mutex<rusqlite::Connection>> {
        self.db.writer_arc()
    }

    pub fn packages(&self) -> &PackageRepository {
        &self.package_repo
    }

    pub fn experiment_attempts(&self) -> &ExperimentAttemptRepository {
        &self.experiment_attempt_repo
    }

    pub fn attempt_collections(&self) -> &AttemptCollectionsRepository {
        &self.attempt_collection_repo
    }

    pub fn outbox(&self) -> &OutboxRepository {
        &self.outbox_repo
    }

    pub fn tasks(&self) -> &TaskRepository {
        &self.task_repo
    }

    pub fn spans(&self) -> &SpanRepository {
        &self.span_repo
    }

    pub fn continuations(&self) -> &ContinuationRepository {
        &self.continuation_repo
    }

    pub fn sessions(&self) -> &SessionRepository {
        &self.session_repo
    }

    pub fn runs(&self) -> &RunRepository {
        &self.run_repo
    }

    pub fn supervision(&self) -> &RunRepository {
        &self.run_repo
    }

    pub fn reconcile_runs_on_startup(&self) -> Result<usize, DomainError> {
        self.run_repo.reconcile_runs_on_startup()
    }

    /// Reconciles all in-flight entities across outbox, runs, and attempts on daemon startup/recovery.
    pub fn reconcile_all_on_startup(
        &self,
    ) -> Result<custos_contracts::ReconciliationSummary, DomainError> {
        let _ = self
            .command_ledger_repo
            .reconcile_orphaned_inflight_commands(0)?;
        let outbox_reconciled = self.outbox_repo.reconcile_on_startup()?;
        let runs_reconciled = self.run_repo.reconcile_runs_on_startup()?;
        let attempts_reconciled = self
            .experiment_attempt_repo
            .reconcile_attempts_on_startup()?;
        Ok(custos_contracts::ReconciliationSummary {
            outbox_reconciled,
            runs_reconciled,
            attempts_reconciled,
        })
    }

    pub fn list_uncertain_runs(&self) -> Result<Vec<Run>, DomainError> {
        self.run_repo.list_uncertain_runs()
    }

    pub fn fence_claim(&self, claim_id: &str) -> Result<(), DomainError> {
        self.run_repo.fence_claim(claim_id)
    }

    pub fn decisions(&self) -> &DecisionRepository {
        &self.decision_repo
    }

    pub fn workflow_revisions(&self) -> &WorkflowRevisionRepository {
        &self.workflow_repo
    }

    pub fn replans(&self) -> &ReplanRepository {
        &self.replan_repo
    }

    pub fn workspaces(&self) -> &WorkspaceRepository {
        &self.workspace_repo
    }

    pub fn providers(&self) -> &ProviderRepository {
        &self.provider_repo
    }

    pub fn browser(&self) -> &BrowserRepository {
        &self.browser_repo
    }

    pub fn fleet_automation(&self) -> &FleetAutomationRepository {
        &self.fleet_automation_repo
    }

    pub fn command_ledger(&self) -> &CommandLedgerRepository {
        &self.command_ledger_repo
    }

    pub fn memory(&self) -> &MemoryRepository {
        &self.memory_repo
    }

    pub fn mcp_servers(&self) -> &McpServerRepository {
        &self.mcp_server_repo
    }

    pub fn personas(&self) -> &PersonaRepository {
        &self.persona_repo
    }

    pub fn maintenance(&self) -> &MaintenanceRepository {
        &self.maintenance_repo
    }

    /// Health check pinging SQLite to verify read/write availability and WAL consistency
    pub fn health_check(&self) -> Result<(), DomainError> {
        let conn = self.db.lock()?;
        let res: i64 = conn
            .query_row("SELECT 1", [], |row| row.get(0))
            .map_err(|e| DomainError::Validation(format!("SQLite health check failed: {e}")))?;
        if res == 1 {
            Ok(())
        } else {
            Err(DomainError::Validation(
                "SQLite health check returned unexpected value".into(),
            ))
        }
    }

    pub fn get_settings(&self) -> Result<std::collections::HashMap<String, String>, DomainError> {
        let conn = self.db.lock()?;
        let mut stmt = conn
            .prepare("SELECT key, value FROM daemon_settings")
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let rows = stmt
            .query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        let mut map = std::collections::HashMap::new();
        for r in rows {
            let (key, value) = r.map_err(|e| DomainError::Validation(e.to_string()))?;
            map.insert(key, value);
        }
        Ok(map)
    }

    pub fn set_settings(
        &self,
        settings: &std::collections::HashMap<String, String>,
    ) -> Result<(), DomainError> {
        if settings
            .keys()
            .any(|key| key.trim().is_empty() || key.len() > 128)
            || settings.values().any(|value| value.len() > 65_536)
        {
            return Err(DomainError::Validation(
                "Settings keys must be non-empty and <=128 bytes; values must be <=65536 bytes"
                    .into(),
            ));
        }
        let mut conn = self.db.lock()?;
        let tx = conn
            .transaction()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        for (key, value) in settings {
            tx.execute(
                "INSERT INTO daemon_settings (key, value, updated_at) VALUES (?1, ?2, datetime('now'))
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')",
                rusqlite::params![key, value],
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        }
        tx.commit()
            .map_err(|e| DomainError::Validation(e.to_string()))
    }

    pub fn set_setting(&self, key: &str, value: &str) -> Result<(), DomainError> {
        let conn = self.db.lock()?;
        conn.execute(
            "INSERT INTO daemon_settings (key, value, updated_at) VALUES (?1, ?2, datetime('now'))
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')",
            rusqlite::params![key, value],
        )
        .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(())
    }

    /// Lists all tasks ordered by creation time descending.
    pub fn list_tasks(&self) -> Result<Vec<Task>, DomainError> {
        self.task_repo.list_tasks()
    }

    pub fn mobile_pairing(&self) -> &MobilePairingRepository {
        &self.mobile_pairing_repo
    }

    pub fn authority(&self) -> &AuthorityRepository {
        &self.authority_repo
    }
}

#[cfg(test)]
mod tests;
