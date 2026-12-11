//! Native Copilot tools (`save_note`, `list_notes`, `save_draft`, `queue_outbox`,
//! `propose_memory`, `recall_memory`) and their schemas.

use custos_contracts::DomainError;

use super::DaemonGovernedToolExecutor;

fn str_arg<'a>(params: &'a serde_json::Value, key: &str) -> Option<&'a str> {
    params.get(key).and_then(|v| v.as_str())
}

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
                let now = chrono::Utc::now().timestamp();
                let note_id = params
                    .get("id")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.is_empty())
                    .map(str::to_string)
                    .unwrap_or_else(|| custos_contracts::new_id("note"));
                let existing = store
                    .shared_capabilities()
                    .get_note(&note_id)
                    .ok()
                    .flatten();
                let note = custos_contracts::NoteRecord {
                    id: note_id,
                    title: title.to_string(),
                    content: content.to_string(),
                    version: existing.as_ref().map(|n| n.version + 1).unwrap_or(1),
                    content_hash: custos_contracts::digest(content.as_bytes()),
                    session_id: ctx.scope.clone(),
                    task_id: Some(ctx.task_id.clone()),
                    tags,
                    created_at: existing.as_ref().map(|n| n.created_at).unwrap_or(now),
                    updated_at: now,
                };
                store.shared_capabilities().save_note(&note)?;
                let _ = store.shared_capabilities().save_note_version(
                    &custos_contracts::NoteVersionRecord {
                        id: custos_contracts::new_id("nv"),
                        note_id: note.id.clone(),
                        version: note.version,
                        content: note.content.clone(),
                        content_hash: note.content_hash.clone(),
                        created_at: now,
                    },
                );
                Ok(
                    serde_json::json!({ "saved": true, "note_id": note.id, "title": note.title, "version": note.version }),
                )
            }
            "list_notes" => {
                let limit = params.get("limit").and_then(|v| v.as_u64()).unwrap_or(20) as usize;
                let notes = store.shared_capabilities().list_notes(None)?;
                let items: Vec<serde_json::Value> = notes
                    .into_iter()
                    .filter(|n| !n.tags.iter().any(|t| t.starts_with("blackboard:")))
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
            "save_draft" => self.execute_save_draft_tool(ctx, store, params),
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
                let default_conf = if persona_scope.is_some() { 0.78 } else { 0.75 };
                let proposal = custos_contracts::context::memory::FactProposal {
                    subject: subject.to_string(),
                    predicate: predicate.to_string(),
                    object: object.to_string(),
                    // Never allow untrusted LLM tool calls to self-elevate above the human review threshold.
                    confidence: default_conf as f32,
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
                        DomainError::Validation(format!(
                            "Invalid present_ui surface payload: {err}"
                        ))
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
            "present_workbench_view" => {
                let raw_wb = str_arg(params, "workbench_id")
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .ok_or_else(|| {
                        DomainError::Validation(
                            "present_workbench_view requires 'workbench_id'".into(),
                        )
                    })?;
                let workbench_id = match raw_wb {
                    "assistant" => "copilot".to_string(),
                    "engineering" => "coding".to_string(),
                    other => other.to_string(),
                };
                if !matches!(
                    workbench_id.as_str(),
                    "quant" | "research" | "coding" | "copilot"
                ) {
                    return Err(DomainError::Validation(format!(
                        "Unsupported workbench_id '{workbench_id}'"
                    )));
                }
                let canonical_pack = match workbench_id.as_str() {
                    "copilot" => "assistant",
                    "coding" => "engineering",
                    other => other,
                };
                if let Some(ref registry) = self.pack_registry {
                    if !registry.has_pack(canonical_pack) {
                        return Err(DomainError::Validation(format!(
                            "pack_disabled: Workbench '{workbench_id}' is not enabled"
                        )));
                    }
                }
                let tab = str_arg(params, "tab")
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .ok_or_else(|| {
                        DomainError::Validation("present_workbench_view requires 'tab'".into())
                    })?
                    .to_string();
                let resource_id = str_arg(params, "resource_id")
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_string);
                let url = str_arg(params, "url")
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_string);
                let title = str_arg(params, "title")
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_string);
                let placement = match str_arg(params, "placement").map(str::trim) {
                    Some("replace") => "replace".to_string(),
                    _ => "split_right".to_string(),
                };
                let actor = (!ctx.actor.trim().is_empty()).then(|| ctx.actor.clone());
                if let Some(ref bus) = self.event_bus {
                    let _ = bus.send(
                        crate::api::contexts::DaemonBroadcastEvent::PresentWorkbenchSurface {
                            workbench_id: workbench_id.clone(),
                            tab: tab.clone(),
                            resource_id: resource_id.clone(),
                            url: url.clone(),
                            title: title.clone(),
                            placement: placement.clone(),
                            session_id: ctx.scope.clone(),
                            actor,
                        },
                    );
                }
                Ok(serde_json::json!({
                    "presented": true,
                    "workbench_id": workbench_id,
                    "tab": tab,
                    "resource_id": resource_id,
                    "url": url,
                    "title": title,
                    "placement": placement,
                }))
            }
            "publish_artifact" => self.execute_publish_artifact(ctx, params).await,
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
                let non_empty_or_meta = |key: &str| {
                    str_arg(params, key)
                        .filter(|s| !s.trim().is_empty())
                        .or_else(|| str_arg(&run_meta, key))
                        .map(String::from)
                };
                let input = crate::application::personas::blackboard::PublishBlackboardInput {
                    artifact_id: str_arg(params, "artifact_id").map(String::from),
                    kind: str_arg(params, "kind").unwrap_or("").to_string(),
                    title: str_arg(params, "title").unwrap_or("").to_string(),
                    summary: str_arg(params, "summary").unwrap_or("").to_string(),
                    content: str_arg(params, "content").unwrap_or("").to_string(),
                    task_id: Some(ctx.task_id.clone()),
                    room_id: non_empty_or_meta("room_id"),
                    author_persona_id: author,
                    workspace_id: non_empty_or_meta("workspace_id"),
                };
                crate::application::personas::blackboard::publish_blackboard_artifact_record(
                    store,
                    self.event_bus.as_ref(),
                    input,
                )
            }
            "read_blackboard_artifact" => {
                let run_meta = store
                    .runs()
                    .get_run(&ctx.run_id)
                    .ok()
                    .flatten()
                    .map(|r| r.metadata)
                    .unwrap_or(serde_json::Value::Null);
                let run_ws = str_arg(&run_meta, "workspace_id");
                if let Some(raw_id) = str_arg(params, "artifact_id")
                    .map(|s| s.trim().trim_start_matches('#'))
                    .filter(|s| !s.is_empty())
                {
                    match store.sovereign_spine().get_blackboard_artifact(raw_id)? {
                        Some(art) => {
                            if let (Some(ws), Some(art_ws)) = (run_ws, art.workspace_id.as_deref())
                            {
                                if ws != art_ws {
                                    return Err(DomainError::Unauthorized(format!(
                                        "Blackboard artifact '{raw_id}' belongs to another workspace"
                                    )));
                                }
                            }
                            Ok(serde_json::json!({
                                "found": true,
                                "id": art.id,
                                "kind": art.kind,
                                "title": art.title,
                                "summary": art.summary,
                                "content": art.content,
                                "version": art.version,
                                "urr_ref": art.urr_ref,
                                "task_id": art.task_id,
                                "workspace_id": art.workspace_id,
                                "updated_at": art.updated_at,
                            }))
                        }
                        None => Ok(serde_json::json!({ "found": false, "artifact_id": raw_id })),
                    }
                } else {
                    let room_id = str_arg(&run_meta, "room_id");
                    let kind = str_arg(params, "kind");
                    let limit = params.get("limit").and_then(|v| v.as_u64()).unwrap_or(8) as usize;
                    let items =
                        crate::application::personas::blackboard::list_blackboard_artifacts_sync(
                            store,
                            Some(&ctx.task_id),
                            room_id,
                            kind,
                            limit,
                        )?;
                    Ok(serde_json::json!({ "artifacts": items }))
                }
            }
            "dataset_list" => {
                let wb_id = str_arg(params, "workbench_id").unwrap_or("research");
                let canonical = match wb_id {
                    "engineering" => "coding",
                    "copilot" => "assistant",
                    other => other,
                };
                if let Some(ref registry) = self.pack_registry {
                    let pack_key = if canonical == "coding" {
                        "engineering"
                    } else {
                        canonical
                    };
                    if !registry.has_pack(pack_key) {
                        return Err(DomainError::Validation(format!(
                            "pack_disabled: Workbench '{canonical}' is not enabled"
                        )));
                    }
                }
                let modality = match canonical {
                    "quant" => custos_contracts::pipeline::DataModality::Market,
                    "research" => custos_contracts::pipeline::DataModality::Science,
                    "coding" => custos_contracts::pipeline::DataModality::Code,
                    _ => custos_contracts::pipeline::DataModality::Agent,
                };
                let data_root = store
                    .db()
                    .database_path()
                    .and_then(|p| p.parent().map(|d| d.to_path_buf()))
                    .unwrap_or_else(|| custos_protocol::profile::custos_home_dir().join("data"));
                let ds_store =
                    custos_storage::WorkbenchDatasetStore::new(data_root, canonical, modality)?;
                use custos_contracts::pipeline::WorkbenchDataPort;
                let datasets = ds_store.list_datasets().await?;
                Ok(serde_json::json!({ "workbench_id": canonical, "datasets": datasets }))
            }
            "dataset_inspect" => {
                let target = str_arg(params, "urr")
                    .or_else(|| str_arg(params, "dataset_id"))
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .ok_or_else(|| {
                        DomainError::Validation(
                            "dataset_inspect requires non-empty 'urr' or 'dataset_id'".into(),
                        )
                    })?;
                let wb_id = if target.starts_with("urr://") {
                    custos_contracts::UniversalResourceRef::parse(target)?.component
                } else {
                    str_arg(params, "workbench_id")
                        .unwrap_or("research")
                        .to_string()
                };
                let canonical = match wb_id.as_str() {
                    "engineering" => "coding",
                    "copilot" => "assistant",
                    other => other,
                };
                if let Some(ref registry) = self.pack_registry {
                    let pack_key = if canonical == "coding" {
                        "engineering"
                    } else {
                        canonical
                    };
                    if !registry.has_pack(pack_key) {
                        return Err(DomainError::Validation(format!(
                            "pack_disabled: Workbench '{canonical}' is not enabled"
                        )));
                    }
                }
                let modality = match canonical {
                    "quant" => custos_contracts::pipeline::DataModality::Market,
                    "research" => custos_contracts::pipeline::DataModality::Science,
                    "coding" => custos_contracts::pipeline::DataModality::Code,
                    _ => custos_contracts::pipeline::DataModality::Agent,
                };
                let data_root = store
                    .db()
                    .database_path()
                    .and_then(|p| p.parent().map(|d| d.to_path_buf()))
                    .unwrap_or_else(|| custos_protocol::profile::custos_home_dir().join("data"));
                let ds_store =
                    custos_storage::WorkbenchDatasetStore::new(data_root, canonical, modality)?;
                use custos_contracts::pipeline::WorkbenchDataPort;
                match ds_store.inspect_dataset(target).await? {
                    Some(handle) => Ok(serde_json::json!({
                        "found": true,
                        "workbench_id": canonical,
                        "urr": handle.urr.to_uri(),
                        "dataset": handle,
                    })),
                    None => Ok(serde_json::json!({
                        "found": false,
                        "workbench_id": canonical,
                        "target": target,
                    })),
                }
            }
            "view_image" => {
                use base64::Engine as _;
                let raw_path = str_arg(params, "path")
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .ok_or_else(|| {
                        DomainError::Validation("view_image requires non-empty 'path'".into())
                    })?;
                let adapter = self.resolve_run_developer_adapter(ctx).await?;
                let canon = adapter.canonicalize_safe_path(raw_path).await?;
                let bytes = std::fs::read(&canon).map_err(|e| {
                    DomainError::Validation(format!("Failed reading image ({raw_path}): {e}"))
                })?;
                if bytes.len() > 5 * 1024 * 1024 {
                    return Err(DomainError::Validation(
                        "Image exceeds 5 MiB size limit".into(),
                    ));
                }
                let mime = if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
                    "image/png"
                } else if bytes.starts_with(b"\xFF\xD8\xFF") {
                    "image/jpeg"
                } else if bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
                    "image/webp"
                } else if bytes.starts_with(b"GIF8") {
                    "image/gif"
                } else {
                    return Err(DomainError::Validation(
                        "Unsupported or invalid image header".into(),
                    ));
                };
                let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
                Ok(serde_json::json!({
                    "path": canon.to_string_lossy(),
                    "mime_type": mime,
                    "size_bytes": bytes.len(),
                    "data_url": format!("data:{mime};base64,{b64}"),
                }))
            }
            other => Err(DomainError::Validation(format!(
                "Unknown native Copilot tool: {other}"
            ))),
        }
    }
}

pub(crate) use super::copilot_schemas::native_copilot_tool_schemas;
