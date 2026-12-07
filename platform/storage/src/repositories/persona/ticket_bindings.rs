use super::PersonaRepository;
use custos_contracts::oi::{PersonaTicketBinding, TicketBindingStatus, TicketChannelKind};
use custos_contracts::DomainError;
use rusqlite::{params, OptionalExtension};

impl PersonaRepository {
    pub fn insert_ticket_binding_sync(
        &self,
        binding: &PersonaTicketBinding,
    ) -> Result<(), DomainError> {
        let conn = self.db.lock()?;
        conn.execute(
            "INSERT INTO persona_ticket_bindings
             (id, persona_id, channel_kind, thread_key, root_request_id, task_id,
              revision_id, active_run_id, depth, status, send_key, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
            params![
                &binding.id,
                &binding.persona_id,
                binding.channel_kind.as_str(),
                &binding.thread_key,
                &binding.root_request_id,
                &binding.task_id,
                binding.revision_id.as_deref(),
                binding.active_run_id.as_deref(),
                binding.depth as i64,
                binding.status.as_str(),
                &binding.send_key,
                &binding.created_at,
                &binding.updated_at,
            ],
        )
        .map_err(|e| DomainError::Validation(format!("Failed to insert ticket binding: {e}")))?;
        Ok(())
    }

    pub fn find_binding_by_send_key_sync(
        &self,
        send_key: &str,
    ) -> Result<Option<PersonaTicketBinding>, DomainError> {
        let conn = self.db.reader()?;
        let row = conn
            .query_row(
                "SELECT id, persona_id, channel_kind, thread_key, root_request_id, task_id,
                        revision_id, active_run_id, depth, status, send_key, created_at, updated_at
                 FROM persona_ticket_bindings WHERE send_key = ?1",
                params![send_key],
                decode_binding_row,
            )
            .optional()
            .map_err(|e| DomainError::Validation(format!("Failed to query ticket binding: {e}")))?;
        row.transpose()
    }

    pub fn update_binding_status_sync(
        &self,
        binding_id: &str,
        status: TicketBindingStatus,
        active_run_id: Option<&str>,
    ) -> Result<(), DomainError> {
        let conn = self.db.lock()?;
        let now = chrono::Utc::now().to_rfc3339();
        conn.execute(
            "UPDATE persona_ticket_bindings
             SET status = ?2, active_run_id = COALESCE(?3, active_run_id), updated_at = ?4
             WHERE id = ?1",
            params![binding_id, status.as_str(), active_run_id, &now],
        )
        .map_err(|e| DomainError::Validation(format!("Failed to update ticket binding: {e}")))?;
        Ok(())
    }
}

fn decode_binding_row(
    row: &rusqlite::Row<'_>,
) -> rusqlite::Result<Result<PersonaTicketBinding, DomainError>> {
    let channel_raw: String = row.get(2)?;
    let status_raw: String = row.get(9)?;
    let depth_raw: i64 = row.get(8)?;

    let channel_kind = match channel_raw.as_str() {
        "direct" => TicketChannelKind::Direct,
        "room" => TicketChannelKind::Room,
        "cron" => TicketChannelKind::Cron,
        "webhook" => TicketChannelKind::Webhook,
        "git_commit" => TicketChannelKind::GitCommit,
        "look_around" => TicketChannelKind::LookAround,
        other => {
            return Ok(Err(DomainError::Validation(format!(
                "Invalid channel_kind: {other}"
            ))))
        }
    };
    let status = match status_raw.as_str() {
        "pending_approval" => TicketBindingStatus::PendingApproval,
        "running" => TicketBindingStatus::Running,
        "waiting" => TicketBindingStatus::Waiting,
        "completed" => TicketBindingStatus::Completed,
        "failed" => TicketBindingStatus::Failed,
        "stopped" => TicketBindingStatus::Stopped,
        other => {
            return Ok(Err(DomainError::Validation(format!(
                "Invalid binding status: {other}"
            ))))
        }
    };

    Ok(Ok(PersonaTicketBinding {
        id: row.get(0)?,
        persona_id: row.get(1)?,
        channel_kind,
        thread_key: row.get(3)?,
        root_request_id: row.get(4)?,
        task_id: row.get(5)?,
        revision_id: row.get(6)?,
        active_run_id: row.get(7)?,
        depth: depth_raw.max(0) as u8,
        status,
        send_key: row.get(10)?,
        created_at: row.get(11)?,
        updated_at: row.get(12)?,
    }))
}
