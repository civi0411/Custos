use crate::connection::DbConnection;
use custos_contracts::DomainError;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StorageStats {
    pub db_bytes: u64,
    pub freelist_bytes: u64,
    pub page_size: u64,
    pub sessions: u64,
    pub tasks: u64,
    pub runs: u64,
    pub persona_items: u64,
    pub command_ledger: u64,
    pub command_ledger_expired: u64,
    pub outbox_messages: u64,
    pub supervision_logs: u64,
    pub run_step_spans: u64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct StoragePruneOptions {
    #[serde(default)]
    pub prune_expired_commands: bool,
    #[serde(default)]
    pub prune_outbox_messages: bool,
    #[serde(default)]
    pub prune_terminal_tasks_older_than_days: Option<u32>,
    #[serde(default)]
    pub prune_sessions_older_than_days: Option<u32>,
    #[serde(default)]
    pub prune_telemetry_older_than_days: Option<u32>,
    #[serde(default)]
    pub vacuum: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct StoragePruneReport {
    pub commands_deleted: usize,
    pub outbox_messages_deleted: usize,
    pub tasks_deleted: usize,
    pub sessions_deleted: usize,
    pub telemetry_deleted: usize,
    pub vacuumed: bool,
    pub bytes_before: u64,
    pub bytes_after: u64,
}

#[derive(Clone)]
pub struct MaintenanceRepository {
    db: DbConnection,
}

impl MaintenanceRepository {
    pub fn new(db: DbConnection) -> Self {
        Self { db }
    }

    pub fn storage_stats(&self) -> Result<StorageStats, DomainError> {
        let conn = self.db.reader()?;
        let page_size: u64 = conn
            .query_row("PRAGMA page_size", [], |r| r.get::<_, i64>(0))
            .unwrap_or(4096) as u64;
        let page_count: u64 = conn
            .query_row("PRAGMA page_count", [], |r| r.get::<_, i64>(0))
            .unwrap_or(0) as u64;
        let freelist_count: u64 = conn
            .query_row("PRAGMA freelist_count", [], |r| r.get::<_, i64>(0))
            .unwrap_or(0) as u64;
        let count_tbl = |sql: &str| -> u64 {
            conn.query_row(sql, [], |r| r.get::<_, i64>(0))
                .unwrap_or(0)
                .max(0) as u64
        };
        let now_ms = chrono::Utc::now().timestamp_millis();
        let now_iso = chrono::Utc::now().to_rfc3339();
        let command_ledger_expired = conn
            .query_row(
                "SELECT COUNT(*) FROM command_ledger WHERE (expires_at_ms IS NOT NULL AND expires_at_ms <= ?1) OR expires_at <= ?2",
                params![now_ms, now_iso],
                |r| r.get::<_, i64>(0),
            )
            .unwrap_or(0)
            .max(0) as u64;

        Ok(StorageStats {
            db_bytes: page_count * page_size,
            freelist_bytes: freelist_count * page_size,
            page_size,
            sessions: count_tbl("SELECT COUNT(*) FROM sessions"),
            tasks: count_tbl("SELECT COUNT(*) FROM tasks"),
            runs: count_tbl("SELECT COUNT(*) FROM runs"),
            persona_items: count_tbl("SELECT COUNT(*) FROM persona_items"),
            command_ledger: count_tbl("SELECT COUNT(*) FROM command_ledger"),
            command_ledger_expired,
            outbox_messages: count_tbl("SELECT COUNT(*) FROM outbox_messages"),
            supervision_logs: count_tbl("SELECT COUNT(*) FROM supervision_logs"),
            run_step_spans: count_tbl("SELECT COUNT(*) FROM run_step_spans"),
        })
    }

    pub fn count_active_runs(&self) -> Result<u64, DomainError> {
        let conn = self.db.reader()?;
        let n: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM runs WHERE status IN ('Queued', 'Running', 'Active', 'queued', 'running', 'active')",
                [],
                |r| r.get(0),
            )
            .unwrap_or(0);
        Ok(n.max(0) as u64)
    }

    /// Reconciles orphaned `running` tasks and `working` persona items that have no live `runs`.
    /// Ephemeral chat/persona/scheduler tasks close as `succeeded` or `failed`; user tasks become `blocked` (Needs Review).
    pub fn reconcile_zombie_tasks(&self) -> Result<usize, DomainError> {
        let mut conn = self.db.lock()?;
        let tx = conn
            .transaction()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let now = chrono::Utc::now().to_rfc3339();

        let n1 = tx
            .execute(
                "UPDATE tasks
                 SET status = CASE
                     WHEN json_extract(metadata, '$.kind') = 'conversation_chat_turn'
                       OR json_extract(metadata, '$.turn_task') = 1
                       OR title LIKE 'Chat turn:%'
                       OR title LIKE 'Scheduled:%'
                       OR title LIKE '[%]%'
                       OR title LIKE 'Delegated to %'
                       OR json_extract(metadata, '$.persona_id') IS NOT NULL
                     THEN CASE
                         WHEN EXISTS (
                             SELECT 1 FROM runs r
                             WHERE r.task_id = tasks.id AND r.status IN ('Completed', 'completed', 'Succeeded', 'succeeded')
                         ) THEN 'succeeded'
                         ELSE 'failed'
                     END
                     ELSE 'blocked'
                 END,
                 updated_at = ?1
                 WHERE (
                     status = 'running'
                     OR (
                         status = 'blocked'
                         AND COALESCE(json_extract(metadata, '$.approval_required'), 0) NOT IN (1, '1', 'true')
                         AND (title LIKE '[%]%' OR title LIKE 'Delegated to %' OR json_extract(metadata, '$.persona_id') IS NOT NULL)
                     )
                 )
                   AND NOT EXISTS (
                       SELECT 1 FROM runs r
                       WHERE r.task_id = tasks.id
                         AND r.status IN ('Queued', 'Running', 'Active', 'queued', 'running', 'active')
                   )",
                params![now],
            )
            .unwrap_or(0);

        let _ = tx.execute(
            "UPDATE personas SET name = 'Morning Daily Brief' WHERE name = 'Morning Sovereign Brief'",
            [],
        );

        let n2 = tx
            .execute(
                "UPDATE persona_items
                 SET bucket = 'handled',
                     resolved_at = COALESCE(resolved_at, ?1),
                     updated_at = ?1
                 WHERE bucket = 'working'
                   AND (run_id IS NULL OR NOT EXISTS (
                       SELECT 1 FROM runs r
                       WHERE r.id = persona_items.run_id
                         AND r.status IN ('Queued', 'Running', 'Active', 'queued', 'running', 'active')
                   ))",
                params![now],
            )
            .unwrap_or(0);

        tx.commit()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(n1 + n2)
    }

    pub fn delete_task_cascade(&self, task_id: &str) -> Result<bool, DomainError> {
        let mut conn = self.db.lock()?;
        let tx = conn
            .transaction()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let deleted = delete_task_rows_in_tx(&tx, task_id)?;
        tx.commit()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(deleted > 0)
    }

    pub fn prune_storage(
        &self,
        opts: &StoragePruneOptions,
    ) -> Result<StoragePruneReport, DomainError> {
        let bytes_before = self.storage_stats().map(|s| s.db_bytes).unwrap_or(0);
        let mut report = StoragePruneReport {
            bytes_before,
            ..Default::default()
        };

        {
            let mut conn = self.db.lock()?;
            let now = chrono::Utc::now();
            let now_ms = now.timestamp_millis();
            let now_iso = now.to_rfc3339();

            if opts.prune_expired_commands {
                let cutoff_1d = (now - chrono::Duration::days(1)).to_rfc3339();
                report.commands_deleted = conn
                    .execute(
                        "DELETE FROM command_ledger WHERE (expires_at_ms IS NOT NULL AND expires_at_ms <= ?1) OR expires_at <= ?2 OR (state = 'completed' AND created_at <= ?3)",
                        params![now_ms, now_iso, cutoff_1d],
                    )
                    .unwrap_or(0);
            }

            if opts.prune_outbox_messages {
                let cutoff_30d_iso = (now - chrono::Duration::days(30)).to_rfc3339();
                let mut legacy_msgs = conn
                    .execute(
                        "DELETE FROM outbox_messages WHERE status NOT IN ('pending', 'approved', 'dispatching')",
                        [],
                    )
                    .unwrap_or(0);
                if let Some(days) = opts.prune_telemetry_older_than_days {
                    let cutoff_secs = (now - chrono::Duration::days(days as i64)).timestamp();
                    let cutoff_iso = (now - chrono::Duration::days(days as i64)).to_rfc3339();
                    legacy_msgs += conn
                        .execute(
                            "DELETE FROM outbox_messages WHERE status NOT IN ('pending', 'approved', 'dispatching') AND ((typeof(created_at) = 'integer' AND created_at <= ?1) OR (typeof(created_at) = 'text' AND created_at <= ?2))",
                            params![cutoff_secs, cutoff_iso],
                        )
                        .unwrap_or(0);
                }
                let _ = conn.execute(
                    "DELETE FROM effect_attempts WHERE status IN ('succeeded', 'failed', 'receipted') AND ended_at IS NOT NULL AND ended_at <= ?1",
                    params![cutoff_30d_iso],
                );
                let old_entries = conn
                    .execute(
                        "DELETE FROM outbox_entries WHERE status IN ('receipted', 'failed') AND created_at <= ?1",
                        params![cutoff_30d_iso],
                    )
                    .unwrap_or(0);
                report.outbox_messages_deleted = legacy_msgs + old_entries;
            }

            if let Some(days) = opts.prune_telemetry_older_than_days {
                let cutoff_ms = now_ms - (days as i64 * 86_400_000);
                let logs = conn
                    .execute(
                        "DELETE FROM supervision_logs WHERE timestamp_ms < ?1",
                        params![cutoff_ms],
                    )
                    .unwrap_or(0);
                let spans = conn
                    .execute(
                        "DELETE FROM run_step_spans WHERE started_at_ms < ?1",
                        params![cutoff_ms],
                    )
                    .unwrap_or(0);
                let errors = conn
                    .execute(
                        "DELETE FROM supervision_errors WHERE timestamp_ms < ?1",
                        params![cutoff_ms],
                    )
                    .unwrap_or(0);
                let findings = conn
                    .execute(
                        "DELETE FROM supervision_findings WHERE created_at_ms < ?1",
                        params![cutoff_ms],
                    )
                    .unwrap_or(0);
                let sup_runs = conn
                    .execute(
                        "DELETE FROM supervision_runs WHERE status != 'running' AND COALESCE(ended_at_ms, updated_at_ms, started_at_ms) < ?1",
                        params![cutoff_ms],
                    )
                    .unwrap_or(0);
                report.telemetry_deleted = logs + spans + errors + findings + sup_runs;
            }

            if let Some(days) = opts.prune_terminal_tasks_older_than_days {
                let cutoff_iso = (now - chrono::Duration::days(days as i64)).to_rfc3339();
                let task_ids: Vec<String> = {
                    let mut stmt = conn
                        .prepare(
                            "SELECT id FROM tasks WHERE status IN ('Completed', 'Succeeded', 'Failed', 'Cancelled', 'completed', 'succeeded', 'failed', 'cancelled') AND updated_at <= ?1",
                        )
                        .map_err(|e| DomainError::Validation(e.to_string()))?;
                    let rows: Vec<String> = stmt
                        .query_map(params![cutoff_iso], |r| r.get::<_, String>(0))
                        .map_err(|e| DomainError::Validation(e.to_string()))?
                        .filter_map(Result::ok)
                        .collect();
                    rows
                };
                if !task_ids.is_empty() {
                    let tx = conn
                        .transaction()
                        .map_err(|e| DomainError::Validation(e.to_string()))?;
                    for tid in &task_ids {
                        report.tasks_deleted += delete_task_rows_in_tx(&tx, tid)?;
                    }
                    tx.commit()
                        .map_err(|e| DomainError::Validation(e.to_string()))?;
                }
            }

            if let Some(days) = opts.prune_sessions_older_than_days {
                let cutoff_iso = (now - chrono::Duration::days(days as i64)).to_rfc3339();
                let session_ids: Vec<String> = {
                    let mut stmt = conn
                        .prepare(
                            "SELECT s.session_id FROM sessions s WHERE s.updated_at <= ?1 AND NOT EXISTS (SELECT 1 FROM persona_rooms r WHERE r.active_session_id = s.session_id)",
                        )
                        .map_err(|e| DomainError::Validation(e.to_string()))?;
                    let rows: Vec<String> = stmt
                        .query_map(params![cutoff_iso], |r| r.get::<_, String>(0))
                        .map_err(|e| DomainError::Validation(e.to_string()))?
                        .filter_map(Result::ok)
                        .collect();
                    rows
                };
                if !session_ids.is_empty() {
                    let tx = conn
                        .transaction()
                        .map_err(|e| DomainError::Validation(e.to_string()))?;
                    for sid in &session_ids {
                        report.sessions_deleted += delete_session_rows_in_tx(&tx, sid)?;
                    }
                    tx.commit()
                        .map_err(|e| DomainError::Validation(e.to_string()))?;
                }
            }

            if opts.vacuum {
                conn.execute_batch("VACUUM;")
                    .map_err(|e| DomainError::Validation(format!("VACUUM failed: {e}")))?;
                report.vacuumed = true;
            }
            let _ = conn.execute_batch(
                "PRAGMA incremental_vacuum(256); PRAGMA wal_checkpoint(TRUNCATE); PRAGMA optimize; PRAGMA shrink_memory;",
            );
        }

        report.bytes_after = self.storage_stats().map(|s| s.db_bytes).unwrap_or(0);
        Ok(report)
    }
}

pub(crate) fn delete_session_rows_in_tx(
    tx: &Connection,
    session_id: &str,
) -> Result<usize, DomainError> {
    for sql in [
        "UPDATE persona_rooms SET active_session_id = NULL WHERE active_session_id = ?1",
        "UPDATE artifact_annotations SET side_chat_session_id = NULL WHERE side_chat_session_id = ?1",
        "DELETE FROM note_versions WHERE note_id IN (SELECT id FROM notes WHERE session_id = ?1)",
        "DELETE FROM notebook_kernel_sessions WHERE session_id = ?1 OR session_id LIKE (?1 || '::%')",
        "DELETE FROM conv_archive_fts WHERE session_id = ?1",
        "UPDATE cas_blobs SET pin_count = MAX(0, pin_count - 1) WHERE sha256 IN (SELECT before_hash FROM session_file_snapshots WHERE session_id = ?1 AND before_hash IS NOT NULL UNION SELECT after_hash FROM session_file_snapshots WHERE session_id = ?1 AND after_hash IS NOT NULL)",
    ] {
        let _ = tx.execute(sql, params![session_id]);
    }
    for tbl in "notebook_cells assistant_drafts notes session_journal session_messages promotions attachments session_file_snapshots conv_archive_turns".split_whitespace() {
        let _ = tx.execute(&format!("DELETE FROM {tbl} WHERE session_id = ?1"), params![session_id]);
    }
    tx.execute(
        "DELETE FROM sessions WHERE session_id = ?1",
        params![session_id],
    )
    .map_err(|e| DomainError::Validation(e.to_string()))
}

fn delete_task_rows_in_tx(tx: &Connection, task_id: &str) -> Result<usize, DomainError> {
    // Detach any interactive sessions pointing to this task before deleting child rows.
    let _ = tx.execute(
        "UPDATE sessions SET attached_to = NULL WHERE attached_to = ?1",
        params![task_id],
    );
    let _ = tx.execute(
        "UPDATE sessions SET promoted_to = NULL WHERE promoted_to = ?1",
        params![task_id],
    );

    // Delete grandchild tables in strict FK dependency order before their parent rows.
    tx.execute(
        "DELETE FROM effect_attempts WHERE id IN (SELECT id FROM outbox_entries WHERE task_id = ?1) OR node_attempt_id IN (SELECT id FROM runs WHERE task_id = ?1)",
        params![task_id],
    )
    .map_err(|e| DomainError::Validation(e.to_string()))?;
    let _ = tx.execute(
        "DELETE FROM note_versions WHERE note_id IN (SELECT id FROM notes WHERE task_id = ?1)",
        params![task_id],
    );
    let _ = tx.execute(
        "DELETE FROM memory_fact_proposals WHERE worker_run_id IN (SELECT id FROM worker_runs WHERE task_id = ?1)",
        params![task_id],
    );
    let _ = tx.execute(
        "DELETE FROM reviewer_records WHERE (target_type = 'task' AND target_id = ?1) OR (target_type = 'run' AND target_id IN (SELECT id FROM runs WHERE task_id = ?1))",
        params![task_id],
    );
    let _ = tx.execute(
        "DELETE FROM node_placements WHERE revision_id IN (SELECT revision_id FROM workflow_revisions WHERE task_id = ?1)",
        params![task_id],
    );
    let _ = tx.execute(
        "DELETE FROM launch_attempts WHERE worker_run_id IN (SELECT id FROM worker_runs WHERE task_id = ?1)",
        params![task_id],
    );
    let _ = tx.execute(
        "DELETE FROM permits WHERE grant_id IN (SELECT id FROM grants WHERE task_id = ?1)",
        params![task_id],
    );
    for run_tbl in [
        "supervision_logs",
        "supervision_errors",
        "supervision_findings",
        "run_step_spans",
        "supervision_runs",
    ] {
        let _ = tx.execute(
            &format!(
                "DELETE FROM {run_tbl} WHERE run_id IN (SELECT id FROM runs WHERE task_id = ?1)"
            ),
            params![task_id],
        );
    }

    let _ = tx.execute(
        "DELETE FROM memory_facts_fts WHERE rowid IN (SELECT rowid FROM memory_facts WHERE task_id = ?1)",
        params![task_id],
    );
    let _ = tx.execute(
        "UPDATE cas_blobs SET pin_count = MAX(0, pin_count - 1) WHERE sha256 IN (SELECT cas_sha256 FROM artifact_lineage WHERE cas_sha256 IS NOT NULL AND artifact_path IN (SELECT artifact_path FROM artifact_versions WHERE task_id = ?1))",
        params![task_id],
    );
    let _ = tx.execute(
        "DELETE FROM artifact_kv_state WHERE artifact_id IN (SELECT artifact_id FROM artifact_versions WHERE task_id = ?1)",
        params![task_id],
    );
    let _ = tx.execute(
        "DELETE FROM artifact_lineage_edges WHERE EXISTS (SELECT 1 FROM artifact_versions v WHERE v.task_id = ?1 AND (artifact_lineage_edges.child_urr LIKE '%/artifact/' || v.artifact_id || '#%' OR artifact_lineage_edges.parent_urr LIKE '%/artifact/' || v.artifact_id || '#%'))",
        params![task_id],
    );
    let _ = tx.execute(
        "DELETE FROM artifact_lineage WHERE artifact_path IN (SELECT artifact_path FROM artifact_versions WHERE task_id = ?1)",
        params![task_id],
    );
    for tbl in "artifact_versions persona_room_messages persona_ticket_bindings persona_items blackboard_artifacts assistant_drafts notes memory_facts worker_runs dispatch_claims outbox_entries decision_records replan_records workflow_revisions runs spans continuation_packets task_leases approval_requests audit_log grants promotions attachments task_events".split_whitespace() {
        let _ = tx.execute(&format!("DELETE FROM {tbl} WHERE task_id = ?1"), params![task_id]);
    }
    tx.execute("DELETE FROM tasks WHERE id = ?1", params![task_id])
        .map_err(|e| DomainError::Validation(e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::StoragePruneOptions;
    use crate::SqliteTaskStore;
    use custos_contracts::Task;

    #[test]
    fn maintenance_prunes_expired_commands_outbox_and_cascades_task_delete() {
        let store = SqliteTaskStore::new_in_memory().unwrap();
        let task = Task::new("t-clean-1".into(), "Cleanable Task".into());
        store.tasks().save_task(&task).unwrap();
        {
            let conn = store.db.lock().unwrap();
            conn.execute(
                "INSERT INTO command_ledger (command_id, method, payload_digest, result_json, created_at, expires_at, state, expires_at_ms) VALUES ('c1', 'v1.system.metrics', 'd', '{}', '2020-01-01T00:00:00Z', '2020-01-02T00:00:00Z', 'completed', 1000)",
                [],
            ).unwrap();
            conn.execute(
                "INSERT INTO outbox_messages (id, topic, payload, status, created_at, retry_count) VALUES ('om_done', 'provider.models.probed', '{}', 'published', '2020-01-01T00:00:00Z', 0)",
                [],
            ).unwrap();
            conn.execute(
                "INSERT INTO outbox_messages (id, topic, payload, status, created_at, retry_count) VALUES ('om_pending', 'assistant.draft.saved', '{}', 'pending', '2020-01-01T00:00:00Z', 0)",
                [],
            ).unwrap();
        }
        let before = store.maintenance().storage_stats().unwrap();
        assert_eq!(before.command_ledger_expired, 1);
        assert_eq!(before.outbox_messages, 2);

        let rep = store
            .maintenance()
            .prune_storage(&StoragePruneOptions {
                prune_expired_commands: true,
                prune_outbox_messages: true,
                vacuum: true,
                ..Default::default()
            })
            .unwrap();
        assert_eq!(rep.commands_deleted, 1);
        assert_eq!(rep.outbox_messages_deleted, 1);
        assert_eq!(
            store.maintenance().storage_stats().unwrap().outbox_messages,
            1
        );
        assert!(rep.vacuumed);

        assert!(store
            .maintenance()
            .delete_task_cascade("t-clean-1")
            .unwrap());
        assert!(store.tasks().get_task("t-clean-1").unwrap().is_none());
    }

    #[test]
    fn maintenance_prunes_all_supervision_telemetry_tables_preserving_active_runs() {
        let store = SqliteTaskStore::new_in_memory().unwrap();
        {
            let conn = store.db.lock().unwrap();
            conn.execute(
                "INSERT INTO supervision_logs (id, run_id, timestamp_ms, level, message, metadata_json) VALUES ('l1', 'r1', 1000, 'info', 'old', '{}')",
                [],
            ).unwrap();
            conn.execute(
                "INSERT INTO run_step_spans (id, run_id, kind, name, status, started_at_ms, metadata_json) VALUES ('s1', 'r1', 'step', 'old', 'success', 1000, '{}')",
                [],
            ).unwrap();
            conn.execute(
                "INSERT INTO supervision_errors (id, run_id, error_type, message, agent, signature_hash, timestamp_ms) VALUES ('e1', 'r1', 'err', 'boom', 'bot', 'sig', 1000)",
                [],
            ).unwrap();
            conn.execute(
                "INSERT INTO supervision_findings (id, run_id, kind, severity, message, created_at_ms) VALUES ('f1', 'r1', 'stall', 'warning', 'slow', 1000)",
                [],
            ).unwrap();
            conn.execute(
                "INSERT INTO supervision_runs (run_id, agent, status, started_at_ms, ended_at_ms, usage_measurement_json, updated_at_ms) VALUES ('r1', 'bot', 'success', 900, 1000, '{}', 1000)",
                [],
            ).unwrap();
            conn.execute(
                "INSERT INTO supervision_runs (run_id, agent, status, started_at_ms, ended_at_ms, usage_measurement_json, updated_at_ms) VALUES ('r_live', 'bot', 'running', 900, NULL, '{}', 1000)",
                [],
            ).unwrap();
        }

        let rep = store
            .maintenance()
            .prune_storage(&StoragePruneOptions {
                prune_telemetry_older_than_days: Some(7),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(rep.telemetry_deleted, 5);

        let conn = store.db.lock().unwrap();
        let remaining_runs: i64 = conn
            .query_row("SELECT COUNT(*) FROM supervision_runs", [], |r| r.get(0))
            .unwrap();
        assert_eq!(remaining_runs, 1);
    }
}
