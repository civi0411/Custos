//! Workbench co-creation native tools: in-place `save_draft(draft_id)`,
//! `notebook_list_cells`, and `notebook_upsert_cell`.

use custos_contracts::DomainError;
use custos_engine::agent::runtime_port::InvocationContext;
use custos_engine::contracts::notebook::{CellExecutionStatus, NotebookCell, NotebookCellType};

use super::DaemonGovernedToolExecutor;

pub(crate) fn workbench_extra_tool_schemas() -> Vec<serde_json::Value> {
    vec![
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "notebook_list_cells",
                "description": "List Python code and Markdown cells in the current Research Notebook workspace so you can inspect code, outputs, or errors before fixing or adding cells.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "session_id": { "type": "string", "description": "Optional notebook session_id override" },
                        "notebook_id": { "type": "string", "description": "Optional notebook_id scope" }
                    }
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "notebook_upsert_cell",
                "description": "Insert or update a Python/Markdown cell directly on the Research Notebook canvas. Provide `cell_id` to fix/update an existing cell in-place.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "cell_id": { "type": "string", "description": "Existing cell ID to update in-place (omit to append a new cell)" },
                        "cell_type": { "type": "string", "enum": ["code", "markdown"], "description": "Cell type (default: code)" },
                        "source": { "type": "string", "description": "Full Python or Markdown source code for the cell" },
                        "cell_index": { "type": "integer", "description": "Optional ordering index when appending" },
                        "session_id": { "type": "string", "description": "Optional notebook session_id override" },
                        "notebook_id": { "type": "string", "description": "Optional notebook_id scope" }
                    },
                    "required": ["source"]
                }
            }
        }),
    ]
}

impl DaemonGovernedToolExecutor {
    pub(crate) fn execute_save_draft_tool(
        &self,
        ctx: &InvocationContext,
        store: &custos_storage::SqliteTaskStore,
        params: &serde_json::Value,
    ) -> Result<serde_json::Value, DomainError> {
        #[cfg(feature = "custos-workbench-assistant")]
        {
            let draft_id = params
                .get("draft_id")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty());
            let repo =
                custos_workbench_assistant::AssistantRepository::from_raw(store.db().writer_arc());
            let existing = match draft_id {
                Some(id) => repo.get_draft_sync(id)?,
                None => None,
            };

            let title = params
                .get("title")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
                .or_else(|| existing.as_ref().map(|d| d.title.as_str()))
                .ok_or_else(|| {
                    DomainError::Validation("save_draft requires non-empty title".into())
                })?;
            let content = params
                .get("content")
                .and_then(|v| v.as_str())
                .or_else(|| existing.as_ref().map(|d| d.content.as_str()))
                .unwrap_or("");
            let raw_kind = params
                .get("kind")
                .and_then(|v| v.as_str())
                .or_else(|| existing.as_ref().map(|d| d.kind.as_str()))
                .unwrap_or("document");
            let recipient = params
                .get("recipient")
                .and_then(|v| v.as_str())
                .map(str::to_string)
                .or_else(|| existing.as_ref().and_then(|d| d.recipient.clone()));

            let now = chrono::Utc::now().to_rfc3339();
            let draft = custos_workbench_assistant::AssistantDraft {
                id: draft_id
                    .map(str::to_string)
                    .unwrap_or_else(|| custos_contracts::new_id("draft")),
                title: title.to_string(),
                content: content.to_string(),
                kind: if matches!(raw_kind, "email" | "document" | "schedule" | "note") {
                    raw_kind
                } else {
                    "document"
                }
                .to_string(),
                recipient,
                status: existing
                    .as_ref()
                    .map(|d| d.status.clone())
                    .unwrap_or_else(|| "draft".to_string()),
                session_id: existing
                    .as_ref()
                    .and_then(|d| d.session_id.clone())
                    .or_else(|| ctx.scope.clone()),
                task_id: existing
                    .as_ref()
                    .and_then(|d| d.task_id.clone())
                    .or_else(|| Some(ctx.task_id.clone())),
                payload_lock: existing.as_ref().and_then(|d| d.payload_lock.clone()),
                created_at: existing
                    .map(|d| d.created_at)
                    .unwrap_or_else(|| now.clone()),
                updated_at: now,
            };
            repo.save_draft_sync(&draft)?;
            Ok(serde_json::json!({
                "saved": true,
                "updated_in_place": draft_id.is_some(),
                "draft_id": draft.id,
                "title": draft.title
            }))
        }
        #[cfg(not(feature = "custos-workbench-assistant"))]
        {
            let _ = (ctx, store, params);
            Err(DomainError::Validation(
                "Assistant workbench cluster is not compiled in this daemon profile".into(),
            ))
        }
    }

    pub(crate) fn execute_workbench_notebook_tool(
        &self,
        ctx: &InvocationContext,
        name: &str,
        params: &serde_json::Value,
    ) -> Result<serde_json::Value, DomainError> {
        let store = self.sqlite_store.as_ref().ok_or_else(|| {
            DomainError::Validation("SqliteTaskStore not attached to tool executor".into())
        })?;
        let shared = store.shared_capabilities();
        let session_id = params
            .get("session_id")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .or(ctx.scope.as_deref())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(&ctx.task_id);
        let notebook_id = params
            .get("notebook_id")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty());

        match name {
            "notebook_list_cells" => {
                let cells = shared.list_notebook_cells_scoped(session_id, notebook_id)?;
                Ok(serde_json::json!({
                    "session_id": session_id,
                    "notebook_id": notebook_id,
                    "count": cells.len(),
                    "cells": cells,
                }))
            }
            "notebook_upsert_cell" => {
                let source = params
                    .get("source")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| {
                        DomainError::Validation("notebook_upsert_cell requires 'source'".into())
                    })?;
                let existing_cells = shared.list_notebook_cells_scoped(session_id, notebook_id)?;
                let requested_id = params
                    .get("cell_id")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty());
                let previous = requested_id
                    .and_then(|id| existing_cells.iter().find(|c| c.id == id))
                    .cloned();

                let cell_type = match params.get("cell_type").and_then(|v| v.as_str()) {
                    Some("markdown") => NotebookCellType::Markdown,
                    Some("code") => NotebookCellType::Code,
                    _ => previous
                        .as_ref()
                        .map(|p| p.cell_type)
                        .unwrap_or(NotebookCellType::Code),
                };
                let now = chrono::Utc::now().timestamp();
                let cell = if let Some(mut prev) = previous {
                    prev.cell_type = cell_type;
                    if prev.source != source {
                        prev.source = source.to_string();
                        prev.execution_count = None;
                        prev.status = CellExecutionStatus::Idle;
                        prev.stdout = None;
                        prev.stderr = None;
                        prev.output_image = None;
                        prev.wall_ms = None;
                        prev.cell_version = Some(prev.cell_version.unwrap_or(1) + 1);
                    }
                    prev.updated_at = now;
                    if prev.notebook_id.is_none() {
                        prev.notebook_id = notebook_id.map(str::to_string);
                    }
                    prev
                } else {
                    let next_index = params
                        .get("cell_index")
                        .and_then(|v| v.as_u64())
                        .map(|n| n as u32)
                        .unwrap_or_else(|| existing_cells.len() as u32);
                    NotebookCell {
                        id: requested_id
                            .map(str::to_string)
                            .unwrap_or_else(|| custos_contracts::new_id("cell")),
                        session_id: session_id.to_string(),
                        cell_type,
                        source: source.to_string(),
                        cell_index: next_index,
                        execution_count: None,
                        status: CellExecutionStatus::Idle,
                        stdout: None,
                        stderr: None,
                        output_image: None,
                        wall_ms: None,
                        epoch: 0,
                        updated_at: now,
                        notebook_id: notebook_id.map(str::to_string),
                        cell_version: Some(1),
                    }
                };
                shared.save_notebook_cell(&cell)?;
                Ok(serde_json::json!({
                    "saved": true,
                    "session_id": session_id,
                    "cell": cell,
                }))
            }
            _ => Err(DomainError::Validation(format!(
                "Unsupported notebook tool: '{name}'"
            ))),
        }
    }
}
