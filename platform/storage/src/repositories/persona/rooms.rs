use super::PersonaRepository;
use custos_contracts::oi::{PersonaRoom, PersonaRoomMessage, PersonaRoomSenderKind};
use custos_contracts::{DomainError, WorkbenchId};
use rusqlite::{params, OptionalExtension};

/// Partial update specification for a [`PersonaRoom`].
#[derive(Debug, Clone, Default)]
pub struct PersonaRoomPatch<'a> {
    pub title: Option<&'a str>,
    pub member_persona_ids: Option<&'a [String]>,
    pub default_workbench: Option<&'a WorkbenchId>,
    pub workspace_id: Option<Option<&'a str>>,
    pub allow_bot_handoff: Option<bool>,
    pub max_handoff_depth: Option<u8>,
}

impl PersonaRepository {
    pub fn create_room_sync(&self, room: &PersonaRoom) -> Result<(), DomainError> {
        let conn = self.db.lock()?;
        let members_json = serde_json::to_string(&room.member_persona_ids)
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        conn.execute(
            "INSERT INTO persona_rooms
             (id, title, member_persona_ids_json, default_workbench, workspace_id, active_session_id, allow_bot_handoff, max_handoff_depth, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                &room.id,
                &room.title,
                &members_json,
                room.default_workbench.as_ref().map(|w| w.as_str()),
                room.workspace_id.as_deref().filter(|s| !s.trim().is_empty()),
                room.active_session_id.as_deref(),
                if room.allow_bot_handoff { 1i64 } else { 0i64 },
                i64::from(room.max_handoff_depth.clamp(1, 4)),
                &room.created_at,
                &room.updated_at,
            ],
        )
        .map_err(|e| DomainError::Validation(format!("Failed to create persona room: {e}")))?;
        Ok(())
    }

    pub fn get_room_sync(&self, room_id: &str) -> Result<Option<PersonaRoom>, DomainError> {
        let conn = self.db.reader()?;
        let row = conn
            .query_row(
                "SELECT id, title, member_persona_ids_json, default_workbench, active_session_id, allow_bot_handoff, max_handoff_depth, created_at, updated_at, workspace_id
                 FROM persona_rooms WHERE id = ?1",
                params![room_id],
                decode_room_row,
            )
            .optional()
            .map_err(|e| DomainError::Validation(format!("Failed to get persona room: {e}")))?;
        row.transpose()
    }

    pub fn list_rooms_sync(&self) -> Result<Vec<PersonaRoom>, DomainError> {
        let conn = self.db.reader()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, title, member_persona_ids_json, default_workbench, active_session_id, allow_bot_handoff, max_handoff_depth, created_at, updated_at, workspace_id
                 FROM persona_rooms ORDER BY updated_at DESC",
            )
            .map_err(|e| DomainError::Validation(format!("Failed to prepare persona rooms: {e}")))?;
        let rows = stmt
            .query_map([], decode_room_row)
            .map_err(|e| DomainError::Validation(format!("Failed to list persona rooms: {e}")))?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(|e| DomainError::Validation(e.to_string()))??);
        }
        Ok(out)
    }

    pub fn append_room_message_sync(&self, msg: &PersonaRoomMessage) -> Result<(), DomainError> {
        let mut conn = self.db.lock()?;
        let tx = conn
            .transaction()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let metadata_json = match &msg.metadata {
            Some(val) => {
                serde_json::to_string(val).map_err(|e| DomainError::Validation(e.to_string()))?
            }
            None => "{}".to_string(),
        };
        tx.execute(
            "INSERT INTO persona_room_messages
             (id, room_id, sender, sender_kind, target_persona_id, root_request_id, content, task_id, run_id, metadata_json, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
            params![
                &msg.id,
                &msg.room_id,
                &msg.sender,
                sender_kind_to_str(msg.sender_kind),
                msg.target_persona_id.as_deref(),
                msg.root_request_id.as_deref(),
                &msg.content,
                msg.task_id.as_deref(),
                msg.run_id.as_deref(),
                &metadata_json,
                &msg.created_at,
            ],
        )
        .map_err(|e| DomainError::Validation(format!("Failed to append room message: {e}")))?;
        tx.execute(
            "UPDATE persona_rooms SET updated_at = ?1 WHERE id = ?2",
            params![&msg.created_at, &msg.room_id],
        )
        .map_err(|e| DomainError::Validation(format!("Failed to touch room updated_at: {e}")))?;
        tx.commit()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(())
    }

    pub fn list_room_messages_sync(
        &self,
        room_id: &str,
        limit: usize,
    ) -> Result<Vec<PersonaRoomMessage>, DomainError> {
        let conn = self.db.reader()?;
        let limit_i64 = i64::try_from(limit.max(1)).unwrap_or(50);
        let mut stmt = conn
            .prepare(
                "SELECT id, room_id, sender, sender_kind, target_persona_id, root_request_id, content, task_id, run_id, metadata_json, created_at
                 FROM persona_room_messages
                 WHERE room_id = ?1
                 ORDER BY created_at DESC
                 LIMIT ?2",
            )
            .map_err(|e| DomainError::Validation(format!("Failed to prepare room messages: {e}")))?;
        let rows = stmt
            .query_map(params![room_id, limit_i64], |r| {
                let kind_raw: String = r.get(3)?;
                let meta_raw: Option<String> = r.get(9)?;
                let metadata = meta_raw
                    .as_deref()
                    .and_then(|s| serde_json::from_str::<serde_json::Value>(s).ok())
                    .filter(|v| !v.is_null() && v.as_object().is_none_or(|o| !o.is_empty()));
                Ok(PersonaRoomMessage {
                    id: r.get(0)?,
                    room_id: r.get(1)?,
                    sender: r.get(2)?,
                    sender_kind: str_to_sender_kind(&kind_raw),
                    target_persona_id: r.get(4)?,
                    root_request_id: r.get(5)?,
                    content: r.get(6)?,
                    task_id: r.get(7)?,
                    run_id: r.get(8)?,
                    metadata,
                    created_at: r.get(10)?,
                })
            })
            .map_err(|e| DomainError::Validation(format!("Failed to list room messages: {e}")))?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(|e| DomainError::Validation(e.to_string()))?);
        }
        out.reverse();
        Ok(out)
    }

    pub fn update_room_sync(
        &self,
        room_id: &str,
        patch: PersonaRoomPatch<'_>,
        updated_at: &str,
    ) -> Result<Option<PersonaRoom>, DomainError> {
        let Some(mut room) = self.get_room_sync(room_id)? else {
            return Ok(None);
        };
        if let Some(t) = patch.title {
            let trimmed = t.trim();
            if !trimmed.is_empty() {
                room.title = trimmed.to_string();
            }
        }
        if let Some(members) = patch.member_persona_ids {
            room.member_persona_ids = members.to_vec();
        }
        if let Some(wb) = patch.default_workbench {
            room.default_workbench = Some(wb.clone());
        }
        if let Some(ws) = patch.workspace_id {
            room.workspace_id = ws
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(String::from);
        }
        if let Some(allow) = patch.allow_bot_handoff {
            room.allow_bot_handoff = allow;
        }
        if let Some(depth) = patch.max_handoff_depth {
            room.max_handoff_depth = depth.clamp(1, 4);
        }
        room.updated_at = updated_at.to_string();
        let members_json = serde_json::to_string(&room.member_persona_ids)
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let conn = self.db.lock()?;
        conn.execute(
            "UPDATE persona_rooms
             SET title = ?1, member_persona_ids_json = ?2, default_workbench = ?3, workspace_id = ?4, allow_bot_handoff = ?5, max_handoff_depth = ?6, updated_at = ?7
             WHERE id = ?8",
            params![
                &room.title,
                &members_json,
                room.default_workbench.as_ref().map(|w| w.as_str()),
                room.workspace_id.as_deref(),
                if room.allow_bot_handoff { 1i64 } else { 0i64 },
                i64::from(room.max_handoff_depth.clamp(1, 4)),
                &room.updated_at,
                &room.id,
            ],
        )
        .map_err(|e| DomainError::Validation(format!("Failed to update persona room: {e}")))?;
        Ok(Some(room))
    }

    pub fn ensure_room_sync(&self, room: &PersonaRoom) -> Result<PersonaRoom, DomainError> {
        let members_json = serde_json::to_string(&room.member_persona_ids)
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let conn = self.db.lock()?;
        conn.execute(
            "INSERT OR IGNORE INTO persona_rooms
             (id, title, member_persona_ids_json, default_workbench, workspace_id, active_session_id, allow_bot_handoff, max_handoff_depth, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                &room.id,
                &room.title,
                &members_json,
                room.default_workbench.as_ref().map(|w| w.as_str()),
                room.workspace_id.as_deref().filter(|s| !s.trim().is_empty()),
                room.active_session_id.as_deref(),
                if room.allow_bot_handoff { 1i64 } else { 0i64 },
                i64::from(room.max_handoff_depth.clamp(1, 4)),
                &room.created_at,
                &room.updated_at,
            ],
        )
        .map_err(|e| DomainError::Validation(format!("Failed to ensure persona room: {e}")))?;
        drop(conn);
        self.get_room_sync(&room.id)?
            .ok_or_else(|| DomainError::NotFound {
                kind: "persona_room".into(),
                id: room.id.clone(),
            })
    }

    pub fn set_room_session_if_empty_sync(
        &self,
        room_id: &str,
        session_id: &str,
    ) -> Result<Option<String>, DomainError> {
        let conn = self.db.lock()?;
        conn.execute(
            "UPDATE persona_rooms SET active_session_id = ?1 WHERE id = ?2 AND (active_session_id IS NULL OR active_session_id = '')",
            params![session_id, room_id],
        )
        .map_err(|e| DomainError::Validation(format!("Failed to attach room session: {e}")))?;
        drop(conn);
        Ok(self
            .get_room_sync(room_id)?
            .and_then(|r| r.active_session_id))
    }

    pub fn remove_persona_from_all_rooms_sync(
        &self,
        persona_id: &str,
    ) -> Result<usize, DomainError> {
        let rooms = self.list_rooms_sync()?;
        let mut updated = 0usize;
        let now = chrono::Utc::now().to_rfc3339();
        for room in rooms {
            if room.id.starts_with("dm:") {
                continue;
            }
            if room.member_persona_ids.iter().any(|id| id == persona_id) {
                let filtered: Vec<String> = room
                    .member_persona_ids
                    .into_iter()
                    .filter(|id| id != persona_id)
                    .collect();
                let _ = self.update_room_sync(
                    &room.id,
                    PersonaRoomPatch {
                        member_persona_ids: Some(&filtered),
                        ..Default::default()
                    },
                    &now,
                )?;
                updated += 1;
            }
        }
        Ok(updated)
    }

    pub fn clear_room_messages_sync(
        &self,
        room_id: &str,
        new_session_id: Option<&str>,
    ) -> Result<usize, DomainError> {
        let mut conn = self.db.lock()?;
        let tx = conn
            .transaction()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let now = chrono::Utc::now().to_rfc3339();
        let deleted = tx
            .execute(
                "DELETE FROM persona_room_messages WHERE room_id = ?1",
                params![room_id],
            )
            .map_err(|e| DomainError::Validation(format!("Failed to clear room messages: {e}")))?;
        tx.execute(
            "UPDATE persona_rooms SET active_session_id = ?1, updated_at = ?2 WHERE id = ?3",
            params![new_session_id, &now, room_id],
        )
        .map_err(|e| DomainError::Validation(format!("Failed to reset room session: {e}")))?;
        tx.commit()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(deleted)
    }

    pub fn delete_room_sync(&self, room_id: &str) -> Result<bool, DomainError> {
        let conn = self.db.lock()?;
        let rows = conn
            .execute("DELETE FROM persona_rooms WHERE id = ?1", params![room_id])
            .map_err(|e| DomainError::Validation(format!("Failed to delete persona room: {e}")))?;
        Ok(rows > 0)
    }

    /// Atomically advances `stopped_through_seq` to `last_seq` for a room so queued
    /// handoffs with `seq <= stopped_through_seq` are cancelled.
    pub fn atomic_stop_sequence_sync(&self, room_id: &str) -> Result<i64, DomainError> {
        let mut conn = self.db.lock()?;
        let tx = conn
            .transaction()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let now = chrono::Utc::now().to_rfc3339();
        tx.execute(
            "INSERT INTO persona_room_guards (room_id, stopped_through_seq, last_seq, updated_at)
             VALUES (?1, 0, 0, ?2)
             ON CONFLICT(room_id) DO UPDATE SET
               stopped_through_seq = persona_room_guards.last_seq,
               updated_at = excluded.updated_at",
            params![room_id, &now],
        )
        .map_err(|e| DomainError::Validation(format!("Failed to stop room sequence: {e}")))?;
        let stopped_seq: i64 = tx
            .query_row(
                "SELECT stopped_through_seq FROM persona_room_guards WHERE room_id = ?1",
                params![room_id],
                |row| row.get(0),
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        tx.commit()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(stopped_seq)
    }

    /// Atomically advances and returns `last_seq` for a room dispatch turn.
    pub fn next_room_sequence_sync(&self, room_id: &str) -> Result<i64, DomainError> {
        let conn = self.db.lock()?;
        let now = chrono::Utc::now().to_rfc3339();
        conn.execute(
            "INSERT INTO persona_room_guards (room_id, stopped_through_seq, last_seq, updated_at)
             VALUES (?1, 0, 1, ?2)
             ON CONFLICT(room_id) DO UPDATE SET
               last_seq = persona_room_guards.last_seq + 1,
               updated_at = excluded.updated_at",
            params![room_id, &now],
        )
        .map_err(|e| DomainError::Validation(format!("Failed to advance room sequence: {e}")))?;
        conn.query_row(
            "SELECT last_seq FROM persona_room_guards WHERE room_id = ?1",
            params![room_id],
            |row| row.get(0),
        )
        .map_err(|e| DomainError::Validation(e.to_string()))
    }

    pub fn get_stopped_sequence_sync(&self, room_id: &str) -> Result<i64, DomainError> {
        let conn = self.db.reader()?;
        Ok(conn
            .query_row(
                "SELECT stopped_through_seq FROM persona_room_guards WHERE room_id = ?1",
                params![room_id],
                |row| row.get::<_, i64>(0),
            )
            .optional()
            .map_err(|e| DomainError::Validation(e.to_string()))?
            .unwrap_or(0))
    }
}

fn decode_room_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<Result<PersonaRoom, DomainError>> {
    let id: String = row.get(0)?;
    let title: String = row.get(1)?;
    let members_raw: String = row.get(2)?;
    let default_wb: Option<String> = row.get(3)?;
    let active_session_id: Option<String> = row.get(4)?;
    let allow_handoff_raw: i64 = row.get(5)?;
    let max_depth_raw: i64 = row.get(6)?;
    let created_at: String = row.get(7)?;
    let updated_at: String = row.get(8)?;
    let workspace_id: Option<String> = row.get(9).unwrap_or(None);
    let member_persona_ids: Vec<String> = serde_json::from_str(&members_raw).unwrap_or_default();
    Ok(Ok(PersonaRoom {
        id,
        title,
        member_persona_ids,
        default_workbench: default_wb.map(WorkbenchId::new),
        workspace_id: workspace_id.filter(|s| !s.trim().is_empty()),
        active_session_id,
        allow_bot_handoff: allow_handoff_raw != 0,
        max_handoff_depth: u8::try_from(max_depth_raw).unwrap_or(3).clamp(1, 4),
        created_at,
        updated_at,
    }))
}

fn sender_kind_to_str(k: PersonaRoomSenderKind) -> &'static str {
    match k {
        PersonaRoomSenderKind::Owner => "owner",
        PersonaRoomSenderKind::Persona => "persona",
        PersonaRoomSenderKind::System => "system",
    }
}

fn str_to_sender_kind(s: &str) -> PersonaRoomSenderKind {
    match s {
        "persona" => PersonaRoomSenderKind::Persona,
        "system" => PersonaRoomSenderKind::System,
        _ => PersonaRoomSenderKind::Owner,
    }
}
