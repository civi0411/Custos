//! Workbench co-creation native tools: in-place `save_draft(draft_id)`,
//! `notebook_list_cells`, and `notebook_upsert_cell`.

use custos_contracts::DomainError;
use custos_engine::agent::runtime_port::InvocationContext;
use custos_engine::contracts::notebook::{CellExecutionStatus, NotebookCell, NotebookCellType};

use super::DaemonGovernedToolExecutor;

pub(crate) fn core_evidence_tool_schemas() -> Vec<serde_json::Value> {
    vec![
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "custos_blame_resolve",
                "description": "Read-only causal blame lookup for a workspace file (and optional line number). Returns turn ID, author, and original intent summary (<= 400 tokens).",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "rel_path": { "type": "string", "description": "Relative file path inside workspace" },
                        "line": { "type": "integer", "description": "Optional 1-based line number filter" }
                    },
                    "required": ["rel_path"]
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "custos_list_failed_attempts",
                "description": "Read-only lookup of failed or pruned experiment attempts so agents avoid repeating dead-end hypotheses.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "limit": { "type": "integer", "description": "Max failed attempts to return (default 10, max 25)" }
                    }
                }
            }
        }),
    ]
}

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

    pub(crate) fn execute_custos_blame_resolve_tool(
        &self,
        params: &serde_json::Value,
    ) -> Result<serde_json::Value, DomainError> {
        let store = self
            .sqlite_store
            .as_ref()
            .ok_or_else(|| DomainError::Validation("SQLite store unavailable".into()))?;
        let rel_path = params
            .get("rel_path")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| {
                !s.is_empty()
                    && !s.contains("..")
                    && !s.starts_with('/')
                    && !s.contains('\\')
            })
            .ok_or_else(|| DomainError::Validation("Invalid or unsafe 'rel_path'".into()))?;
        if let Some(ws_root) = params.get("workspace_root").and_then(|v| v.as_str()) {
            crate::application::review_anchor::resolve_sandboxed_path(
                std::path::Path::new(ws_root),
                rel_path,
            )
            .map_err(DomainError::Unauthorized)?;
        }
        let line = params
            .get("line")
            .and_then(|v| v.as_u64())
            .map(|n| n as u32);
        let chain = store
            .file_snapshots()
            .list_blame_chain_for_path(rel_path)?;
        let items: Vec<serde_json::Value> = chain
            .into_iter()
            .filter(|h| line.is_none_or(|ln| ln >= h.start_line && ln <= h.end_line))
            .take(4)
            .map(|h| {
                serde_json::json!({
                    "id": h.id,
                    "turn_id": h.turn_id,
                    "author_model": h.author_model,
                    "author_persona_id": h.author_persona_id,
                    "lines": format!("{}-{}", h.start_line, h.end_line),
                    "intent": h.prompt_snippet.chars().take(120).collect::<String>(),
                })
            })
            .collect();
        Ok(serde_json::json!({ "rel_path": rel_path, "hunks": items }))
    }

    pub(crate) fn execute_custos_list_failed_attempts_tool(
        &self,
        params: &serde_json::Value,
    ) -> Result<serde_json::Value, DomainError> {
        let store = self
            .sqlite_store
            .as_ref()
            .ok_or_else(|| DomainError::Validation("SQLite store unavailable".into()))?;
        let limit = params
            .get("limit")
            .and_then(|v| v.as_u64())
            .unwrap_or(10)
            .clamp(1, 25) as usize;
        let attempts = store.experiment_attempts().list_all_attempts()?;
        let failed: Vec<serde_json::Value> = attempts
            .into_iter()
            .filter(|a| {
                let s = format!("{:?}", a.exec_state);
                a.exec_state == custos_contracts::ExecState::Failed
                    || s.contains("Cancel")
                    || s.contains("Abort")
                    || s.contains("Lost")
            })
            .take(limit)
            .map(|a| {
                serde_json::json!({
                    "id": a.id,
                    "experiment_id": a.experiment_id,
                    "recipe_id": a.recipe_id,
                    "parent_checkpoint_id": a.parent_checkpoint_id,
                    "exec_state": format!("{:?}", a.exec_state),
                    "source_digest": a.source_digest,
                })
            })
            .collect();
        Ok(serde_json::json!({ "failed_attempts": failed }))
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
