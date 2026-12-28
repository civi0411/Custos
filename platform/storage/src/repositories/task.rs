use crate::connection::DbConnection;
use custos_contracts::kernel::{TaskEvent, TaskSnapshotImported};
use custos_contracts::{DomainError, Task, TaskStatus};
use rusqlite::{params, Connection, OptionalExtension};

#[derive(Clone)]
pub struct TaskRepository {
    db: DbConnection,
}

impl TaskRepository {
    pub fn new(db: DbConnection) -> Self {
        Self { db }
    }

    pub fn get_task(&self, task_id: &str) -> Result<Option<Task>, DomainError> {
        let conn = self.db.lock()?;
        Self::read_task(&conn, task_id)
    }

    fn map_task_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<Task> {
        let status_str: String = row.get(2)?;
        let status = match status_str.as_str() {
            "draft" => TaskStatus::Draft,
            "queued" => TaskStatus::Queued,
            "running" => TaskStatus::Running,
            "blocked" => TaskStatus::Blocked,
            "succeeded" => TaskStatus::Succeeded,
            "failed" => TaskStatus::Failed,
            _ => TaskStatus::Cancelled,
        };

        let created_at_str: String = row.get(4)?;
        let updated_at_str: String = row.get(5)?;
        let meta_str: String = row.get(6)?;
        let contract_json: Option<String> = row.get(7)?;
        let state_version = row.get::<_, i64>(8).unwrap_or(0).max(0) as u64;
        let active_revision_json: Option<String> = row.get(9)?;
        let revision_history_json: Option<String> = row.get(10)?;
        let active_contract_revision_json: Option<String> = row.get(11)?;

        let created_at = chrono::DateTime::parse_from_rfc3339(&created_at_str)
            .map(|dt| dt.with_timezone(&chrono::Utc))
            .unwrap_or_else(|_| chrono::Utc::now());

        let updated_at = chrono::DateTime::parse_from_rfc3339(&updated_at_str)
            .map(|dt| dt.with_timezone(&chrono::Utc))
            .unwrap_or_else(|_| chrono::Utc::now());

        let metadata = serde_json::from_str(&meta_str).unwrap_or(serde_json::json!({}));
        fn parse_opt<T: serde::de::DeserializeOwned>(
            col: usize,
            raw: Option<String>,
        ) -> rusqlite::Result<Option<T>> {
            raw.map(|v| serde_json::from_str(&v))
                .transpose()
                .map_err(|error| {
                    rusqlite::Error::FromSqlConversionFailure(
                        col,
                        rusqlite::types::Type::Text,
                        Box::new(error),
                    )
                })
        }

        Ok(Task {
            id: row.get(0)?,
            title: row.get(1)?,
            status,
            epoch: row.get::<_, i64>(3)? as u64,
            state_version,
            active_revision: parse_opt(9, active_revision_json)?,
            revision_history: parse_opt(10, revision_history_json)?.unwrap_or_default(),
            created_at,
            updated_at,
            contract: parse_opt(7, contract_json)?,
            active_contract_revision: parse_opt(11, active_contract_revision_json)?,
            metadata,
        })
    }

    fn read_task(connection: &Connection, task_id: &str) -> Result<Option<Task>, DomainError> {
        let mut stmt = connection
            .prepare(
                "SELECT id, title, status, epoch, created_at, updated_at, metadata, contract_json,
                        state_version, active_revision_json, revision_history_json, active_contract_revision_json
                 FROM tasks WHERE id = ?1",
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        match stmt.query_row(params![task_id], Self::map_task_row) {
            Ok(t) => Ok(Some(t)),
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
            Err(e) => Err(DomainError::Validation(e.to_string())),
        }
    }

    pub fn save_task(&self, task: &Task) -> Result<(), DomainError> {
        let conn = self.db.lock()?;
        Self::write_task(&conn, task)
    }

    pub fn save_task_with_event(&self, task: &Task, event: &TaskEvent) -> Result<(), DomainError> {
        self.save_task_with_event_and_command(task, event, None)
    }

    pub fn save_task_with_event_and_command(
        &self,
        task: &Task,
        event: &TaskEvent,
        command_completion: Option<(&str, &str)>,
    ) -> Result<(), DomainError> {
        if task.id != event.task_id() {
            return Err(DomainError::InvariantViolation(
                "task snapshot and event IDs do not match".into(),
            ));
        }
        let event_json = serde_json::to_string(event)
            .map_err(|error| DomainError::Validation(error.to_string()))?;
        let event_sequence = i64::try_from(event.sequence()).map_err(|_| {
            DomainError::InvariantViolation(
                "task event sequence exceeds SQLite integer range".into(),
            )
        })?;
        let mut conn = self.db.lock()?;
        let transaction = conn
            .transaction()
            .map_err(|error| DomainError::Validation(error.to_string()))?;
        let existing: Option<String> = transaction
            .query_row(
                "SELECT event_json FROM task_events WHERE task_id = ?1 AND sequence = ?2",
                params![event.task_id(), event_sequence],
                |row| row.get(0),
            )
            .optional()
            .map_err(|error| DomainError::Validation(error.to_string()))?;
        if let Some(existing) = existing {
            if existing == event_json {
                if let Some((cmd_id, res_json)) = command_completion {
                    transaction.execute(
                        "UPDATE command_ledger SET state = 'completed', result_json = ?2 WHERE command_id = ?1 AND state = 'pending'",
                        params![cmd_id, res_json],
                    ).map_err(|error| DomainError::Validation(error.to_string()))?;
                }
                transaction
                    .commit()
                    .map_err(|error| DomainError::Validation(error.to_string()))?;
                return Ok(());
            }
            return Err(DomainError::Conflict(format!(
                "Task event sequence {} already contains a different event",
                event.sequence()
            )));
        }

        // A database upgraded from snapshot-only persistence has no creation event.
        // Seed its existing state exactly once before appending the first new transition.
        let journal_count: i64 = transaction
            .query_row(
                "SELECT COUNT(*) FROM task_events WHERE task_id = ?1",
                params![event.task_id()],
                |row| row.get(0),
            )
            .map_err(|error| DomainError::Validation(error.to_string()))?;
        if journal_count == 0 && event.event_type() != "task_created" {
            if let Some(previous) = Self::read_task(&transaction, event.task_id())? {
                let expected_sequence = previous.epoch.checked_add(1).ok_or_else(|| {
                    DomainError::InvariantViolation("task epoch exhausted".into())
                })?;
                if event.sequence() != expected_sequence {
                    return Err(DomainError::Conflict(format!(
                        "first journaled transition must follow snapshot epoch {}, got {}",
                        previous.epoch,
                        event.sequence()
                    )));
                }
                let imported = TaskEvent::SnapshotImported(TaskSnapshotImported { task: previous });
                let imported_sequence = i64::try_from(imported.sequence()).map_err(|_| {
                    DomainError::InvariantViolation(
                        "imported task sequence exceeds SQLite integer range".into(),
                    )
                })?;
                let imported_json = serde_json::to_string(&imported)
                    .map_err(|error| DomainError::Validation(error.to_string()))?;
                transaction
                    .execute(
                        "INSERT INTO task_events (task_id, sequence, event_type, event_json) VALUES (?1, ?2, ?3, ?4)",
                        params![imported.task_id(), imported_sequence, imported.event_type(), imported_json],
                    )
                    .map_err(|error| DomainError::Validation(error.to_string()))?;
            }
        }

        if event.event_type() == "task_created" && event.sequence() != 0 {
            return Err(DomainError::InvariantViolation(
                "task creation event must use sequence zero".into(),
            ));
        }
        if task.epoch != event.sequence() {
            return Err(DomainError::InvariantViolation(
                "task snapshot epoch does not match event sequence".into(),
            ));
        }

        Self::write_task(&transaction, task)?;
        transaction
            .execute(
                "INSERT INTO task_events (task_id, sequence, event_type, event_json) VALUES (?1, ?2, ?3, ?4)",
                params![event.task_id(), event_sequence, event.event_type(), event_json],
            )
            .map_err(|error| DomainError::Validation(error.to_string()))?;

        if let Some((cmd_id, res_json)) = command_completion {
            transaction.execute(
                "UPDATE command_ledger SET state = 'completed', result_json = ?2 WHERE command_id = ?1 AND state = 'pending'",
                params![cmd_id, res_json],
            ).map_err(|error| DomainError::Validation(error.to_string()))?;
        }

        transaction
            .commit()
            .map_err(|error| DomainError::Validation(error.to_string()))
    }

    pub fn get_task_events(&self, task_id: &str) -> Result<Vec<TaskEvent>, DomainError> {
        let conn = self.db.lock()?;
        let mut statement = conn
            .prepare(
                "SELECT sequence, event_json FROM task_events WHERE task_id = ?1 ORDER BY sequence",
            )
            .map_err(|error| DomainError::Validation(error.to_string()))?;
        let rows = statement
            .query_map(params![task_id], |row| {
                Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
            })
            .map_err(|error| DomainError::Validation(error.to_string()))?;
        let mut events = Vec::new();
        for row in rows {
            let (sequence, json) =
                row.map_err(|error| DomainError::Validation(error.to_string()))?;
            let event: TaskEvent = serde_json::from_str(&json)
                .map_err(|error| DomainError::Validation(format!("Invalid task event: {error}")))?;
            if event.task_id() != task_id || event.sequence() != sequence as u64 {
                return Err(DomainError::InvariantViolation(
                    "task event index does not match serialized event".into(),
                ));
            }
            events.push(event);
        }
        Ok(events)
    }

    fn write_task(connection: &Connection, task: &Task) -> Result<(), DomainError> {
        let active_rev_json = task
            .active_revision
            .as_ref()
            .map(serde_json::to_string)
            .transpose()
            .map_err(|error| DomainError::Validation(error.to_string()))?;
        let history_json = serde_json::to_string(&task.revision_history)
            .map_err(|error| DomainError::Validation(error.to_string()))?;
        let contract_rev_json = task
            .active_contract_revision
            .as_ref()
            .map(serde_json::to_string)
            .transpose()
            .map_err(|error| DomainError::Validation(error.to_string()))?;

        let affected = connection
            .execute(
                "INSERT INTO tasks (
                    id, title, status, epoch, created_at, updated_at, metadata, contract_json,
                    state_version, active_revision_json, revision_history_json, active_contract_revision_json
                 )
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
                 ON CONFLICT(id) DO UPDATE SET
                 title=excluded.title, status=excluded.status, epoch=excluded.epoch,
                 updated_at=excluded.updated_at, metadata=excluded.metadata,
                 contract_json=excluded.contract_json,
                 state_version=excluded.state_version,
                 active_revision_json=excluded.active_revision_json,
                 revision_history_json=excluded.revision_history_json,
                 active_contract_revision_json=excluded.active_contract_revision_json
                 WHERE excluded.epoch > tasks.epoch
                    OR (excluded.epoch = tasks.epoch AND excluded.state_version >= tasks.state_version)",
                params![
                    task.id,
                    task.title,
                    task.status.to_string(),
                    task.epoch as i64,
                    task.created_at.to_rfc3339(),
                    task.updated_at.to_rfc3339(),
                    task.metadata.to_string(),
                    task.contract
                        .as_ref()
                        .map(serde_json::to_string)
                        .transpose()
                        .map_err(|error| DomainError::Validation(error.to_string()))?,
                    task.state_version as i64,
                    active_rev_json,
                    history_json,
                    contract_rev_json,
                ],
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        if affected == 0 {
            return Err(DomainError::Conflict(format!(
                "Stale task write for '{}' (epoch={}, state_version={})",
                task.id, task.epoch, task.state_version
            )));
        }
        Ok(())
    }

    pub fn count_tasks(&self) -> Result<usize, DomainError> {
        let conn = self.db.reader()?;
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM tasks", [], |row| row.get(0))
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(count.max(0) as usize)
    }

    pub fn list_tasks(&self) -> Result<Vec<Task>, DomainError> {
        let conn = self.db.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, title, status, epoch, created_at, updated_at, metadata, contract_json,
                        state_version, active_revision_json, revision_history_json, active_contract_revision_json
                 FROM tasks ORDER BY created_at DESC",
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        let rows = stmt
            .query_map([], Self::map_task_row)
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        let mut tasks = Vec::new();
        for r in rows {
            tasks.push(r.map_err(|e| DomainError::Validation(e.to_string()))?);
        }
        Ok(tasks)
    }
}

#[cfg(test)]
mod s0_task_cas_tests {
    use super::*;
    use crate::SqliteTaskStore;
    use custos_contracts::{ContractEvidence, CriterionSpec, EvidenceKind, TaskContract};

    #[test]
    fn task_roundtrip_preserves_revisions_and_rejects_stale_epoch() {
        let store = SqliteTaskStore::new_in_memory().unwrap();
        let mut task = Task::new("t_s0".into(), "Task S0".into());
        task.status = TaskStatus::Blocked;
        task.epoch = 1;
        task.state_version = 2;
        task.contract = Some(TaskContract {
            pack_id: "coding".into(),
            name: "Verify".into(),
            description: "Check".into(),
            required_capabilities: vec![],
            evidence_requirements: vec![ContractEvidence {
                kind: EvidenceKind::TestResult,
                required: true,
            }],
        });
        task.active_contract_revision = Some(custos_contracts::TaskContractRevision {
            revision: 1,
            pack_id: "coding".into(),
            name: "Verify".into(),
            description: "Check".into(),
            required_capabilities: vec![],
            criteria: vec![CriterionSpec {
                criterion_id: "A".into(),
                pack: "coding".into(),
                rubric: "Unit".into(),
                required_evidence: vec![ContractEvidence {
                    kind: EvidenceKind::TestResult,
                    required: true,
                }],
            }],
            evidence_requirements: vec![ContractEvidence {
                kind: EvidenceKind::TestResult,
                required: true,
            }],
            created_at: chrono::Utc::now(),
        });
        store.tasks().save_task(&task).unwrap();

        let got = store.tasks().get_task("t_s0").unwrap().unwrap();
        assert_eq!(got.state_version, 2);
        assert!(got.active_contract_revision.is_some());
        let listed = store.tasks().list_tasks().unwrap();
        assert_eq!(listed[0].state_version, 2);
        assert!(listed[0].active_contract_revision.is_some());

        let mut stale = got.clone();
        stale.status = TaskStatus::Running;
        stale.epoch = 0;
        stale.state_version = 0;
        assert!(matches!(
            store.tasks().save_task(&stale),
            Err(DomainError::Conflict(_))
        ));
        assert_eq!(
            store.tasks().get_task("t_s0").unwrap().unwrap().status,
            TaskStatus::Blocked
        );
    }
}
