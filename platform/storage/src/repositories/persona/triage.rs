use super::PersonaRepository;
use chrono::Utc;
use custos_contracts::oi::{
    PendingDispatchPayload, PersonaAskQuestion, PersonaItem, PersonaItemBucket, PersonaItemKind,
    PersonaItemSource,
};
use custos_contracts::DomainError;
use rusqlite::{params, OptionalExtension};

impl PersonaRepository {
    pub fn list_recent_items_sync(
        &self,
        persona_id: Option<&str>,
        bucket: Option<PersonaItemBucket>,
        limit: usize,
    ) -> Result<Vec<PersonaItem>, DomainError> {
        let conn = self.db.reader()?;
        let bucket_str = bucket.map(bucket_to_str);
        let mut stmt = conn
            .prepare(
                "SELECT id, persona_id, bucket, kind, title, summary, ask_questions_json,
                        source_kind, source_id, task_id, run_id, priority, payload_json,
                        created_at, updated_at, resolved_at
                 FROM persona_items
                 WHERE (?1 IS NULL OR persona_id = ?1) AND (?2 IS NULL OR bucket = ?2)
                 ORDER BY updated_at DESC LIMIT ?3",
            )
            .map_err(|e| {
                DomainError::Validation(format!("Failed to prepare persona_items: {e}"))
            })?;
        let rows = stmt
            .query_map(
                params![persona_id, bucket_str, limit as i64],
                decode_item_row,
            )
            .map_err(|e| DomainError::Validation(format!("Failed to list persona_items: {e}")))?;
        rows.map(|row| row.map_err(|e| DomainError::Validation(e.to_string()))?)
            .collect()
    }

    pub fn get_item_sync(&self, item_id: &str) -> Result<Option<PersonaItem>, DomainError> {
        let conn = self.db.reader()?;
        let row = conn
            .query_row(
                "SELECT id, persona_id, bucket, kind, title, summary, ask_questions_json,
                        source_kind, source_id, task_id, run_id, priority, payload_json,
                        created_at, updated_at, resolved_at
                 FROM persona_items WHERE id = ?1",
                params![item_id],
                decode_item_row,
            )
            .optional()
            .map_err(|e| DomainError::Validation(format!("Failed to get persona item: {e}")))?;
        row.transpose()
    }

    pub fn list_items_sync(
        &self,
        persona_id: Option<&str>,
        bucket: Option<PersonaItemBucket>,
    ) -> Result<Vec<PersonaItem>, DomainError> {
        let conn = self.db.reader()?;
        let bucket_str = bucket.map(bucket_to_str);
        let mut stmt = conn
            .prepare(
                "SELECT id, persona_id, bucket, kind, title, summary, ask_questions_json,
                        source_kind, source_id, task_id, run_id, priority, payload_json,
                        created_at, updated_at, resolved_at
                 FROM persona_items
                 WHERE (?1 IS NULL OR persona_id = ?1)
                   AND (?2 IS NULL OR bucket = ?2)
                 ORDER BY priority DESC, updated_at DESC",
            )
            .map_err(|e| {
                DomainError::Validation(format!("Failed to prepare persona_items: {e}"))
            })?;
        let rows = stmt
            .query_map(params![persona_id, bucket_str], decode_item_row)
            .map_err(|e| DomainError::Validation(format!("Failed to list persona_items: {e}")))?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(|e| DomainError::Validation(e.to_string()))??);
        }
        Ok(out)
    }

    pub fn prune_handled_items_before_sync(
        &self,
        cutoff_rfc3339: &str,
    ) -> Result<usize, DomainError> {
        let conn = self.db.lock()?;
        let deleted = conn
            .execute(
                "DELETE FROM persona_items WHERE bucket = 'handled' AND updated_at < ?1",
                params![cutoff_rfc3339],
            )
            .map_err(|e| DomainError::Validation(format!("Failed to prune handled items: {e}")))?;
        Ok(deleted)
    }

    pub fn upsert_item_sync(&self, item: &PersonaItem) -> Result<(), DomainError> {
        let conn = self.db.lock()?;
        let ask_json = serde_json::to_string(&item.ask_questions)
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let payload_json = serde_json::to_string(&item.payload_json)
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let (source_kind, source_id) = match &item.source_ref {
            Some(s) => (Some(s.source_kind.as_str()), Some(s.source_id.as_str())),
            None => (None, None),
        };
        conn.execute(
            "INSERT INTO persona_items
             (id, persona_id, bucket, kind, title, summary, ask_questions_json,
              source_kind, source_id, task_id, run_id, priority, payload_json,
              created_at, updated_at, resolved_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)
             ON CONFLICT(id) DO UPDATE SET
               bucket = excluded.bucket,
               kind = excluded.kind,
               title = excluded.title,
               summary = excluded.summary,
               ask_questions_json = excluded.ask_questions_json,
               source_kind = excluded.source_kind,
               source_id = excluded.source_id,
               task_id = excluded.task_id,
               run_id = excluded.run_id,
               priority = excluded.priority,
               payload_json = excluded.payload_json,
               updated_at = excluded.updated_at,
               resolved_at = excluded.resolved_at",
            params![
                &item.id,
                &item.persona_id,
                bucket_to_str(item.bucket),
                kind_to_str(item.kind),
                &item.title,
                &item.summary,
                &ask_json,
                source_kind,
                source_id,
                item.task_id.as_deref(),
                item.run_id.as_deref(),
                item.priority,
                &payload_json,
                &item.created_at,
                &item.updated_at,
                item.resolved_at.as_deref(),
            ],
        )
        .map_err(|e| DomainError::Validation(format!("Failed to upsert persona item: {e}")))?;
        Ok(())
    }

    pub fn resolve_item_sync(&self, item_id: &str, resolved_at: &str) -> Result<(), DomainError> {
        let conn = self.db.lock()?;
        let now = Utc::now().to_rfc3339();
        let updated = conn
            .execute(
                "UPDATE persona_items SET bucket = 'handled', resolved_at = ?1, updated_at = ?2 WHERE id = ?3",
                params![resolved_at, &now, item_id],
            )
            .map_err(|e| DomainError::Validation(format!("Failed to resolve persona item: {e}")))?;
        if updated == 0 {
            return Err(DomainError::NotFound {
                kind: "persona_item".into(),
                id: item_id.to_string(),
            });
        }
        Ok(())
    }

    pub fn resolve_item_with_answer_sync(
        &self,
        item_id: &str,
        resolved_at: &str,
        selected_options: &[String],
    ) -> Result<(), DomainError> {
        let conn = self.db.lock()?;
        let now = Utc::now().to_rfc3339();
        let existing_payload: Option<String> = conn
            .query_row(
                "SELECT payload_json FROM persona_items WHERE id = ?1",
                params![item_id],
                |r| r.get(0),
            )
            .ok();
        let mut payload: serde_json::Value = existing_payload
            .as_deref()
            .and_then(|raw| serde_json::from_str(raw).ok())
            .unwrap_or_else(|| serde_json::json!({}));
        if let Some(obj) = payload.as_object_mut() {
            obj.insert(
                "selected_options".into(),
                serde_json::to_value(selected_options).unwrap_or_else(|_| serde_json::json!([])),
            );
        }
        let payload_str = payload.to_string();
        let updated = conn
            .execute(
                "UPDATE persona_items SET bucket = 'handled', resolved_at = ?1, updated_at = ?2, payload_json = ?3 WHERE id = ?4",
                params![resolved_at, &now, payload_str, item_id],
            )
            .map_err(|e| DomainError::Validation(format!("Failed to resolve persona item: {e}")))?;
        if updated == 0 {
            return Err(DomainError::NotFound {
                kind: "persona_item".into(),
                id: item_id.to_string(),
            });
        }
        Ok(())
    }

    pub fn resolve_linked_items_by_source_sync(
        &self,
        source_kind: &str,
        source_id: &str,
        resolved_at: &str,
    ) -> Result<Vec<(String, String)>, DomainError> {
        let conn = self.db.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT persona_id, id FROM persona_items
                 WHERE bucket != 'handled' AND source_kind = ?1 AND source_id = ?2",
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let matches: Vec<(String, String)> = stmt
            .query_map(params![source_kind, source_id], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })
            .map_err(|e| DomainError::Validation(e.to_string()))?
            .flatten()
            .collect();
        drop(stmt);
        let now = Utc::now().to_rfc3339();
        for (_, id) in &matches {
            let _ = conn.execute(
                "UPDATE persona_items SET bucket = 'handled', resolved_at = ?1, updated_at = ?2 WHERE id = ?3",
                params![resolved_at, &now, id],
            );
        }
        Ok(matches)
    }

    pub fn store_pending_payload_sync(
        &self,
        payload: &PendingDispatchPayload,
    ) -> Result<(), DomainError> {
        let conn = self.db.lock()?;
        conn.execute(
            "INSERT INTO persona_pending_payloads
             (item_id, revision_id, prompt_snapshot, persona_id, workspace_id, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(item_id) DO UPDATE SET
               revision_id = excluded.revision_id,
               prompt_snapshot = excluded.prompt_snapshot,
               workspace_id = excluded.workspace_id",
            params![
                &payload.item_id,
                &payload.revision_id,
                &payload.prompt_snapshot,
                &payload.persona_id,
                payload.workspace_id.as_deref(),
                &payload.created_at,
            ],
        )
        .map_err(|e| DomainError::Validation(format!("Failed to store pending payload: {e}")))?;
        Ok(())
    }

    pub fn load_pending_payload_sync(
        &self,
        item_id: &str,
    ) -> Result<Option<PendingDispatchPayload>, DomainError> {
        let conn = self.db.reader()?;
        conn.query_row(
            "SELECT item_id, revision_id, prompt_snapshot, persona_id, workspace_id, created_at
             FROM persona_pending_payloads WHERE item_id = ?1",
            params![item_id],
            |row| {
                Ok(PendingDispatchPayload {
                    item_id: row.get(0)?,
                    revision_id: row.get(1)?,
                    prompt_snapshot: row.get(2)?,
                    persona_id: row.get(3)?,
                    workspace_id: row.get(4)?,
                    created_at: row.get(5)?,
                })
            },
        )
        .optional()
        .map_err(|e| DomainError::Validation(format!("Failed to load pending payload: {e}")))
    }

    pub fn delete_pending_payload_sync(&self, item_id: &str) -> Result<(), DomainError> {
        let conn = self.db.lock()?;
        conn.execute(
            "DELETE FROM persona_pending_payloads WHERE item_id = ?1",
            params![item_id],
        )
        .map_err(|e| DomainError::Validation(format!("Failed to delete pending payload: {e}")))?;
        Ok(())
    }
}

fn decode_item_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<Result<PersonaItem, DomainError>> {
    let id: String = row.get(0)?;
    let persona_id: String = row.get(1)?;
    let bucket_raw: String = row.get(2)?;
    let kind_raw: String = row.get(3)?;
    let title: String = row.get(4)?;
    let summary: String = row.get(5)?;
    let ask_raw: String = row.get(6)?;
    let source_kind: Option<String> = row.get(7)?;
    let source_id: Option<String> = row.get(8)?;
    let task_id: Option<String> = row.get(9)?;
    let run_id: Option<String> = row.get(10)?;
    let priority: i32 = row.get(11)?;
    let payload_raw: String = row.get(12)?;
    let created_at: String = row.get(13)?;
    let updated_at: String = row.get(14)?;
    let resolved_at: Option<String> = row.get(15)?;

    let ask_questions: Vec<PersonaAskQuestion> = serde_json::from_str(&ask_raw).unwrap_or_default();
    let payload_json: serde_json::Value =
        serde_json::from_str(&payload_raw).unwrap_or(serde_json::Value::Object(Default::default()));
    let source_ref = match (source_kind, source_id) {
        (Some(k), Some(i)) => Some(PersonaItemSource {
            source_kind: k,
            source_id: i,
        }),
        _ => None,
    };
    Ok(Ok(PersonaItem {
        id,
        persona_id,
        bucket: str_to_bucket(&bucket_raw),
        kind: str_to_kind(&kind_raw),
        title,
        summary,
        ask_questions,
        source_ref,
        task_id,
        run_id,
        priority,
        payload_json,
        created_at,
        updated_at,
        resolved_at,
    }))
}

fn bucket_to_str(b: PersonaItemBucket) -> &'static str {
    match b {
        PersonaItemBucket::NeedsYou => "needs_you",
        PersonaItemBucket::Working => "working",
        PersonaItemBucket::UpNext => "up_next",
        PersonaItemBucket::Handled => "handled",
    }
}

fn str_to_bucket(s: &str) -> PersonaItemBucket {
    match s {
        "working" => PersonaItemBucket::Working,
        "up_next" => PersonaItemBucket::UpNext,
        "handled" => PersonaItemBucket::Handled,
        _ => PersonaItemBucket::NeedsYou,
    }
}

fn kind_to_str(k: PersonaItemKind) -> &'static str {
    match k {
        PersonaItemKind::PermitApproval => "permit_approval",
        PersonaItemKind::HookPermission => "hook_permission",
        PersonaItemKind::MemoryProposal => "memory_proposal",
        PersonaItemKind::LookAroundFinding => "look_around_finding",
        PersonaItemKind::TaskResult => "task_result",
        PersonaItemKind::Deliverable => "deliverable",
    }
}

fn str_to_kind(s: &str) -> PersonaItemKind {
    match s {
        "hook_permission" => PersonaItemKind::HookPermission,
        "memory_proposal" => PersonaItemKind::MemoryProposal,
        "look_around_finding" => PersonaItemKind::LookAroundFinding,
        "task_result" => PersonaItemKind::TaskResult,
        "deliverable" => PersonaItemKind::Deliverable,
        _ => PersonaItemKind::PermitApproval,
    }
}
