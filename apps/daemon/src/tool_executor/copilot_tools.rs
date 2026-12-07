//! Native Copilot tools (`save_note`, `list_notes`, `save_draft`, `queue_outbox`,
//! `propose_memory`, `recall_memory`) and their schemas.

use custos_contracts::DomainError;

use super::DaemonGovernedToolExecutor;

fn resolve_persona_memory_scope(
    store: &custos_storage::SqliteTaskStore,
    actor: &str,
) -> Option<String> {
    if let Some(id) = actor
        .strip_prefix("persona:")
        .or_else(|| actor.strip_prefix("persona_sub:"))
        .filter(|id| !id.trim().is_empty())
    {
        if let Ok(Some(profile)) = store.personas().get_persona_sync(id) {
            return Some(profile.memory_scope.0);
        }
        return Some(format!("persona:{id}"));
    }
    None
}

impl DaemonGovernedToolExecutor {
    pub(crate) async fn execute_native_copilot_tool(
        &self,
        ctx: &custos_engine::agent::runtime_port::InvocationContext,
        name: &str,
        params: &serde_json::Value,
    ) -> Result<serde_json::Value, DomainError> {
        let store = self.sqlite_store.as_ref().ok_or_else(|| {
            DomainError::Validation("SqliteTaskStore is not configured on tool executor".into())
        })?;
        match name {
            "save_note" => {
                let title = params
                    .get("title")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                    .ok_or_else(|| {
                        DomainError::Validation("save_note requires non-empty title".into())
                    })?;
                let content = params.get("content").and_then(|v| v.as_str()).unwrap_or("");
                let tags = params
                    .get("tags")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|t| t.as_str().map(str::to_string))
                            .collect()
                    })
                    .unwrap_or_default();
                let now = chrono::Utc::now().timestamp_millis();
                let note = custos_contracts::NoteRecord {
                    id: params
                        .get("id")
                        .and_then(|v| v.as_str())
                        .filter(|s| !s.is_empty())
                        .map(str::to_string)
                        .unwrap_or_else(|| custos_contracts::new_id("note")),
                    title: title.to_string(),
                    content: content.to_string(),
                    version: 1,
                    content_hash: custos_contracts::digest(content.as_bytes()),
                    session_id: ctx.scope.clone(),
                    task_id: Some(ctx.task_id.clone()),
                    tags,
                    created_at: now,
                    updated_at: now,
                };
                store.shared_capabilities().save_note(&note)?;
                Ok(serde_json::json!({ "saved": true, "note_id": note.id, "title": note.title }))
            }
            "list_notes" => {
                let limit = params.get("limit").and_then(|v| v.as_u64()).unwrap_or(20) as usize;
                let notes = store.shared_capabilities().list_notes(None)?;
                let items: Vec<serde_json::Value> = notes
                    .into_iter()
                    .take(limit)
                    .map(|n| {
                        serde_json::json!({
                            "id": n.id,
                            "title": n.title,
                            "tags": n.tags,
                            "updated_at": n.updated_at
                        })
                    })
                    .collect();
                Ok(serde_json::json!({ "notes": items }))
            }
            "save_draft" => {
                let title = params
                    .get("title")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                    .ok_or_else(|| {
                        DomainError::Validation("save_draft requires non-empty title".into())
                    })?;
                let content = params.get("content").and_then(|v| v.as_str()).unwrap_or("");
                let kind = params
                    .get("kind")
                    .and_then(|v| v.as_str())
                    .unwrap_or("document");
                let recipient = params
                    .get("recipient")
                    .and_then(|v| v.as_str())
                    .map(str::to_string);
                let now = chrono::Utc::now().to_rfc3339();
                let draft = custos_workbench_assistant::AssistantDraft {
                    id: custos_contracts::new_id("draft"),
                    title: title.to_string(),
                    content: content.to_string(),
                    kind: if matches!(kind, "email" | "document" | "schedule" | "note") {
                        kind
                    } else {
                        "document"
                    }
                    .to_string(),
                    recipient,
                    status: "draft".to_string(),
                    session_id: ctx.scope.clone(),
                    task_id: Some(ctx.task_id.clone()),
                    payload_lock: None,
                    created_at: now.clone(),
                    updated_at: now,
                };
                let repo = custos_workbench_assistant::AssistantRepository::from_raw(
                    store.db().writer_arc(),
                );
                repo.save_draft_sync(&draft)?;
                Ok(serde_json::json!({ "saved": true, "draft_id": draft.id, "title": draft.title }))
            }
            "queue_outbox" => {
                let recipient = params
                    .get("recipient")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or("sandbox://draft_review");
                let content = params.get("content").and_then(|v| v.as_str()).unwrap_or("");
                let title = params
                    .get("title")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Copilot Outbox Action");
                let payload = serde_json::json!({
                    "title": title,
                    "content": content,
                    "recipient": recipient
                });
                let payload_str = payload.to_string();
                let entry_id = custos_contracts::new_id("outbox");
                let entry = custos_engine::contracts::storage::OutboxEntry {
                    id: entry_id.clone(),
                    task_id: ctx.task_id.clone(),
                    action_id: custos_contracts::new_id("act"),
                    permit_id: String::new(),
                    argument_digest: format!(
                        "sha256:{}",
                        custos_contracts::digest(payload_str.as_bytes())
                    ),
                    idempotency_key: Some(format!("{}:{}", ctx.task_id, entry_id)),
                    status: custos_engine::contracts::storage::OutboxStatus::Pending,
                    created_at: chrono::Utc::now(),
                    receipt: None,
                    recipient: Some(recipient.to_string()),
                    payload_json: Some(payload_str),
                    error_message: None,
                };
                custos_engine::contracts::storage::OutboxPort::enqueue(&self.outbox, entry).await?;
                if let Some(ref bus) = self.event_bus {
                    let _ = bus.send(crate::api::contexts::DaemonBroadcastEvent::OutboxUpdated {
                        id: entry_id.clone(),
                        status: "pending".into(),
                    });
                }
                Ok(serde_json::json!({
                    "queued": true,
                    "outbox_id": entry_id,
                    "recipient": recipient
                }))
            }
            "propose_memory" => {
                let subject = params
                    .get("subject")
                    .and_then(|v| v.as_str())
                    .unwrap_or("user");
                let predicate = params
                    .get("predicate")
                    .and_then(|v| v.as_str())
                    .unwrap_or("prefers");
                let object = params
                    .get("object")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                    .ok_or_else(|| {
                        DomainError::Validation("propose_memory requires non-empty object".into())
                    })?;
                let persona_scope = resolve_persona_memory_scope(store, &ctx.actor);
                let default_conf = if persona_scope.is_some() { 0.90 } else { 0.80 };
                let proposal = custos_contracts::context::memory::FactProposal {
                    subject: subject.to_string(),
                    predicate: predicate.to_string(),
                    object: object.to_string(),
                    confidence: params
                        .get("confidence")
                        .and_then(|v| v.as_f64())
                        .unwrap_or(default_conf) as f32,
                    evidence_refs: vec![ctx.run_id.clone()],
                    persona_scope,
                };
                let receipt = custos_contracts::contracts::memory::MemoryPort::propose_fact(
                    store.memory(),
                    proposal,
                    ctx.run_id.clone(),
                )
                .await
                .map_err(|e| DomainError::Validation(e.to_string()))?;
                Ok(serde_json::json!({
                    "proposed": true,
                    "proposal_id": receipt.proposal_id
                }))
            }
            "recall_memory" => {
                let query = params.get("query").and_then(|v| v.as_str()).unwrap_or("");
                let limit = params.get("limit").and_then(|v| v.as_u64()).unwrap_or(8) as usize;
                let persona_scope = resolve_persona_memory_scope(store, &ctx.actor);
                let scope = custos_contracts::context::memory::MemoryScope {
                    include_personal: persona_scope.is_none(),
                    persona_scope,
                    ..Default::default()
                };
                let entries = custos_contracts::contracts::memory::MemoryPort::recall_context(
                    store.memory(),
                    &custos_contracts::context::memory::RecallQuery {
                        text: query.to_string(),
                        limit,
                        token_budget: Some(1024),
                    },
                    &scope,
                )
                .await
                .map_err(|e| DomainError::Validation(e.to_string()))?;
                let items: Vec<serde_json::Value> = entries
                    .into_iter()
                    .map(|e| {
                        serde_json::json!({
                            "id": e.id,
                            "content": e.content,
                            "score": e.score
                        })
                    })
                    .collect();
                Ok(serde_json::json!({ "memories": items }))
            }
            "present_ui" => {
                let payload: custos_contracts::UiSurfacePayload =
                    serde_json::from_value(params.clone()).map_err(|err| {
                        DomainError::Validation(format!("Invalid present_ui surface payload: {err}"))
                    })?;
                let title = params
                    .get("title")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or("Interactive Widget")
                    .to_string();
                let env = custos_contracts::UiSurfaceEnvelope {
                    id: custos_contracts::new_id("surf"),
                    source: custos_contracts::SurfaceSource::ModelWidget,
                    title,
                    workspace_id: None,
                    taint: custos_contracts::SurfaceTaint::UntrustedData,
                    payload,
                };
                serde_json::to_value(&env).map_err(|err| {
                    DomainError::Validation(format!("Failed to serialize UiSurfaceEnvelope: {err}"))
                })
            }
            "publish_artifact" => {
                let raw_id = params.get("artifact_id").and_then(|v| v.as_str()).unwrap_or("").trim();
                let title = params.get("title").and_then(|v| v.as_str()).filter(|s| !s.trim().is_empty()).unwrap_or("Artifact").trim();
                let kind = params.get("kind").and_then(|v| v.as_str()).unwrap_or("markdown").trim().to_ascii_lowercase();
                if !matches!(kind.as_str(), "html" | "react" | "svg" | "mermaid" | "markdown" | "code") {
                    return Err(DomainError::Validation(format!("Unsupported artifact kind: {kind}")));
                }
                let content = params.get("content").and_then(|v| v.as_str()).unwrap_or("");
                if content.trim().is_empty() {
                    return Err(DomainError::Validation("publish_artifact requires non-empty content".into()));
                }
                let artifact_id = if raw_id.is_empty() {
                    title.to_ascii_lowercase().chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).collect::<String>().trim_matches('-').to_string()
                } else {
                    raw_id.to_string()
                };
                Ok(serde_json::json!({
                    "artifact_id": if artifact_id.is_empty() { custos_contracts::new_id("art") } else { artifact_id },
                    "title": title,
                    "kind": kind,
                    "language": params.get("language").and_then(|v| v.as_str()),
                    "content": content,
                    "updated_at": chrono::Utc::now().to_rfc3339(),
                }))
            }
            "publish_blackboard_artifact" => {
                let run_meta = store
                    .runs()
                    .get_run(&ctx.run_id)
                    .ok()
                    .flatten()
                    .map(|r| r.metadata)
                    .unwrap_or(serde_json::Value::Null);
                let author = ctx
                    .actor
                    .strip_prefix("persona:")
                    .or_else(|| ctx.actor.strip_prefix("persona_sub:"))
                    .map(String::from);
                let room_id = params
                    .get("room_id")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                    .map(String::from)
                    .or_else(|| {
                        run_meta
                            .get("room_id")
                            .and_then(|v| v.as_str())
                            .map(String::from)
                    });
                let workspace_id = params
                    .get("workspace_id")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                    .map(String::from)
                    .or_else(|| {
                        run_meta
                            .get("workspace_id")
                            .and_then(|v| v.as_str())
                            .map(String::from)
                    });
                let input =
                    crate::application::personas::blackboard::PublishBlackboardInput {
                        artifact_id: params
                            .get("artifact_id")
                            .and_then(|v| v.as_str())
                            .map(String::from),
                        kind: params
                            .get("kind")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .to_string(),
                        title: params
                            .get("title")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .to_string(),
                        summary: params
                            .get("summary")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .to_string(),
                        content: params
                            .get("content")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .to_string(),
                        task_id: Some(ctx.task_id.clone()),
                        room_id,
                        author_persona_id: author,
                        workspace_id,
                    };
                crate::application::personas::blackboard::publish_blackboard_artifact_record(
                    store,
                    self.event_bus.as_ref(),
                    input,
                )
            }
            other => Err(DomainError::Validation(format!(
                "Unknown native Copilot tool: {other}"
            ))),
        }
    }
}

pub(crate) fn native_copilot_tool_schemas() -> Vec<serde_json::Value> {
    vec![
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "save_note",
                "description": "Save a persistent markdown note in the user's Custos Notes library.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "title": { "type": "string" },
                        "content": { "type": "string" },
                        "tags": { "type": "array", "items": { "type": "string" } }
                    },
                    "required": ["title", "content"]
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "list_notes",
                "description": "List saved notes in the user's Custos Notes library.",
                "parameters": {
                    "type": "object",
                    "properties": { "limit": { "type": "integer" } }
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "save_draft",
                "description": "Save a draft document, email, schedule, or note in the user's Drafts workbench.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "title": { "type": "string" },
                        "content": { "type": "string" },
                        "kind": { "type": "string", "enum": ["email", "document", "schedule", "note"] },
                        "recipient": { "type": "string" }
                    },
                    "required": ["title", "content"]
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "queue_outbox",
                "description": "Queue an external or governed action in the user's Outbox for explicit approval before delivery.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "title": { "type": "string" },
                        "content": { "type": "string" },
                        "recipient": { "type": "string", "description": "e.g. mcp://server/tool, https://..., or sandbox://draft_review" }
                    },
                    "required": ["title", "content"]
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "propose_memory",
                "description": "Propose a personal fact or preference to the user's Memory inbox for approval.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "subject": { "type": "string" },
                        "predicate": { "type": "string" },
                        "object": { "type": "string" }
                    },
                    "required": ["subject", "predicate", "object"]
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "recall_memory",
                "description": "Search the user's approved Personal Memory for relevant facts and context.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "query": { "type": "string" },
                        "limit": { "type": "integer" }
                    },
                    "required": ["query"]
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "present_ui",
                "description": "Render an interactive declarative UI widget directly inside chat (data_table, metric_grid, checklist, chart, code_diff, or json_tree).",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "surface_type": { "type": "string", "enum": ["data_table", "metric_grid", "checklist", "chart", "code_diff", "json_tree"] },
                        "title": { "type": "string" },
                        "columns": { "type": "array", "items": { "type": "string" } },
                        "rows": { "type": "array", "items": { "type": "array" } },
                        "items": { "type": "array", "items": { "type": "object" } },
                        "chart_kind": { "type": "string", "enum": ["bar", "line", "area"] },
                        "labels": { "type": "array", "items": { "type": "string" } },
                        "series": { "type": "array", "items": { "type": "object" } },
                        "path": { "type": "string" },
                        "unified_diff": { "type": "string" },
                        "data": {},
                        "action_label": { "type": "string" }
                    },
                    "required": ["surface_type", "title"]
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "publish_artifact",
                "description": "Publish or update a live side-by-side Artifact (Claude-style: interactive React/TSX component, HTML/JS app, SVG graphic, Mermaid diagram, Markdown report, or syntax-highlighted Code). Reuse the same artifact_id on follow-up edits to increment versions (v1 -> v2 -> v3).",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "artifact_id": { "type": "string", "description": "Stable kebab-case slug (e.g. 'pricing-calculator'); reuse when updating." },
                        "title": { "type": "string", "description": "Short descriptive title shown in the Artifact header." },
                        "kind": { "type": "string", "enum": ["html", "react", "svg", "mermaid", "markdown", "code"] },
                        "content": { "type": "string", "description": "Complete self-contained content of the artifact." },
                        "language": { "type": "string", "description": "Optional language tag when kind='code' (e.g. 'tsx', 'python', 'rust')." }
                    },
                    "required": ["artifact_id", "title", "kind", "content"]
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "publish_blackboard_artifact",
                "description": "Publish a typed multi-agent Shared Blackboard artifact (plan_spec, interface_contract, code_patch, test_verdict, or research_evidence) so Boss and Specialist Bots coordinate via structured cards and compact capsules instead of re-sending bloated raw transcripts.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "artifact_id": { "type": "string", "description": "Optional stable ID to revise an existing blackboard card" },
                        "kind": { "type": "string", "enum": ["plan_spec", "interface_contract", "code_patch", "test_verdict", "research_evidence"] },
                        "title": { "type": "string", "description": "Concise card title" },
                        "summary": { "type": "string", "description": "1-2 sentence handoff summary injected into teammate Blackboard spill_refs" },
                        "content": { "type": "string", "description": "Full structured spec, interface contract, unified diff, test verdict, or citation evidence" },
                        "room_id": { "type": "string", "description": "Optional room/thread ID override" },
                        "workspace_id": { "type": "string", "description": "Optional workspace ID override" }
                    },
                    "required": ["kind", "title", "summary", "content"]
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "ask_user",
                "description": "Pause and ask the owner one or more structured multiple-choice questions inside the Approval/Decision Dock before proceeding.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "title": { "type": "string", "description": "Short heading for the decision card" },
                        "summary": { "type": "string", "description": "Brief context explaining why input is needed" },
                        "questions": {
                            "type": "array",
                            "items": {
                                "type": "object",
                                "properties": {
                                    "id": { "type": "string" },
                                    "prompt": { "type": "string" },
                                    "multi_select": { "type": "boolean" },
                                    "options": {
                                        "type": "array",
                                        "items": {
                                            "type": "object",
                                            "properties": {
                                                "id": { "type": "string" },
                                                "label": { "type": "string" },
                                                "recommended": { "type": "boolean" }
                                            },
                                            "required": ["id", "label"]
                                        }
                                    }
                                },
                                "required": ["id", "prompt", "options"]
                            }
                        }
                    },
                    "required": ["questions"]
                }
            }
        }),
    ]
}
