//! Verified model, provider account, reasoning effort, and workspace resolution for Personas & Rooms.

use crate::api::LocalApiDispatcher;
use custos_contracts::oi::PersonaRoomMessage;
use custos_contracts::{AgentPersonaProfile, ExecutorDescriptor, ExecutorRegistryPort};

pub(crate) struct HarnessExecutorRegistry<'a> {
    pub(crate) harnesses: &'a custos_integrations::harness::HarnessRegistry,
}

impl ExecutorRegistryPort for HarnessExecutorRegistry<'_> {
    fn list_available_executors(&self) -> Vec<ExecutorDescriptor> {
        let mut ids: Vec<String> = self
            .harnesses
            .runtimes()
            .keys()
            .filter(|k| k.as_str() != "governed-agent-runtime")
            .cloned()
            .collect();
        ids.sort();
        if ids.is_empty() {
            ids.push("custos-agent".to_string());
        }
        ids.into_iter()
            .map(|harness_id| ExecutorDescriptor {
                harness_id,
                supports_worktree: true,
                supports_read_only: true,
            })
            .collect()
    }
}

/// Resolves an active, authenticated provider account and a real model from its verified catalog.
/// Falls back to `default_model` / legacy service defaults only when no verified catalog entries exist
/// (e.g. local Ollama/LM Studio or in-memory test stores).
pub(crate) fn resolve_verified_default_model_and_account(
    repo: &custos_storage::ProviderRepository,
) -> (Option<String>, Option<String>) {
    let Ok(list) = repo.list_providers() else {
        return (None, None);
    };
    let now_ms = chrono::Utc::now().timestamp_millis();

    // Pass 1: Active account with valid credentials AND at least one visible verified catalog model.
    for account in &list {
        if !matches!(
            account.status.as_str(),
            "active" | "configured" | "primary" | "standby"
        ) {
            continue;
        }
        let effective_service = account.service_type.as_str();
        if !matches!(
            effective_service,
            "local" | "ollama" | "lmstudio" | "custom"
        ) {
            let Ok(meta) = repo.credential_metadata(&account.id) else {
                continue;
            };
            if !meta.as_ref().is_some_and(|m| {
                m.state == "active" && (m.has_refresh_token || m.expires_at > now_ms)
            }) {
                continue;
            }
        }
        if let Ok(scope) = crate::auth::resolver::provider_catalog_scope(repo, &account.id) {
            if let Ok(models) = repo.list_catalog_models(Some(&scope)) {
                let visible: Vec<_> = models
                    .into_iter()
                    .filter(|m| {
                        custos_integrations::routing::probe::conversation_model_is_visible(
                            &m.id,
                            Some(&m.label),
                        )
                    })
                    .collect();
                if !visible.is_empty() {
                    if let Some(ref def) = account.default_model {
                        if visible.iter().any(|m| &m.id == def) {
                            return (Some(def.clone()), Some(account.id.clone()));
                        }
                    }
                    return (Some(visible[0].id.clone()), Some(account.id.clone()));
                }
            }
        }
    }

    // Pass 2: Fallback for local providers or test fixtures without probed catalogs.
    let active = list
        .iter()
        .find(|p| {
            matches!(p.status.as_str(), "active" | "configured")
                && p.default_model
                    .as_deref()
                    .is_some_and(|m| !m.trim().is_empty())
        })
        .or_else(|| {
            list.iter()
                .find(|p| matches!(p.status.as_str(), "active" | "configured"))
        })
        .or_else(|| list.first());
    let Some(cfg) = active else {
        return (None, None);
    };
    let model = cfg
        .default_model
        .clone()
        .filter(|m| !m.trim().is_empty())
        .unwrap_or_else(|| match cfg.service_type.as_str() {
            "anthropic" => "claude-sonnet-4-5".into(),
            "openai" | "codex" => "gpt-4.1".into(),
            "gemini" | "google" | "antigravity" => "gemini-2.5-flash".into(),
            "deepseek" => "deepseek-chat".into(),
            _ => "llama3.2".into(),
        });
    (Some(model), Some(cfg.id.clone()))
}

fn find_account_advertising_model(
    repo: &custos_storage::ProviderRepository,
    model_id: &str,
    preferred_account: Option<&str>,
    effort: Option<&str>,
) -> Option<(String, Option<String>)> {
    let list = repo.list_providers().ok()?;
    let now_ms = chrono::Utc::now().timestamp_millis();

    let check_account = |account_id: &str| -> Option<(String, Option<String>)> {
        let rec = repo.get_provider(account_id).ok()??;
        if !matches!(
            rec.status.as_str(),
            "active" | "configured" | "primary" | "standby"
        ) {
            return None;
        }
        if !matches!(
            rec.service_type.as_str(),
            "local" | "ollama" | "lmstudio" | "custom"
        ) {
            let meta = repo.credential_metadata(account_id).ok()??;
            if meta.state != "active" || (!meta.has_refresh_token && meta.expires_at <= now_ms) {
                return None;
            }
        }
        let scope = crate::auth::resolver::provider_catalog_scope(repo, account_id).ok()?;
        let models = repo.list_catalog_models(Some(&scope)).ok()?;
        let entry = models.into_iter().find(|m| {
            m.id == model_id
                && custos_integrations::routing::probe::conversation_model_is_visible(
                    &m.id,
                    Some(&m.label),
                )
        })?;
        let valid_effort = effort.and_then(|ef| {
            entry
                .efforts
                .iter()
                .find(|e| e.eq_ignore_ascii_case(ef))
                .cloned()
        });
        Some((account_id.to_string(), valid_effort))
    };

    if let Some(pref) = preferred_account.filter(|s| !s.trim().is_empty()) {
        if let Some(found) = check_account(pref) {
            return Some(found);
        }
    }
    for acc in &list {
        if let Some(found) = check_account(&acc.id) {
            return Some(found);
        }
    }
    None
}

impl LocalApiDispatcher {
    /// Resolves `(model, provider_account_id, reasoning_effort)` for a persona turn:
    /// 1. Explicit turn override (from UI `<ModelSelector />`)
    /// 2. Persona's pinned `preferred_model` / `preferred_account_id`
    /// 3. Verified active provider catalog fallback
    pub(crate) fn resolve_persona_model_and_account(
        &self,
        profile: Option<&AgentPersonaProfile>,
        explicit_model: Option<&str>,
        explicit_account: Option<&str>,
        explicit_effort: Option<&str>,
    ) -> (Option<String>, Option<String>, Option<String>) {
        let req_effort = explicit_effort
            .filter(|s| !s.trim().is_empty())
            .or_else(|| {
                profile
                    .and_then(|p| p.preferred_effort.as_deref())
                    .filter(|s| !s.trim().is_empty())
            });

        let is_local_spec = |model: &str| {
            model.starts_with("native:")
                || model.starts_with("ollama/")
                || model.starts_with("lmstudio/")
                || model.starts_with("local/")
                || model.starts_with("local:")
        };

        if let Some(repo) = self.providers.repo.as_ref() {
            // 1. Persona pinned model takes priority if explicitly configured on this Bot,
            //    UNLESS the caller explicitly passed a model on this request.
            if let Some(m) = explicit_model.map(str::trim).filter(|s| !s.is_empty()) {
                if let Some((acc, eff)) =
                    find_account_advertising_model(repo, m, explicit_account, req_effort)
                {
                    return (Some(m.to_string()), Some(acc), eff);
                }
                if is_local_spec(m) {
                    return (
                        Some(m.to_string()),
                        None,
                        req_effort.map(ToString::to_string),
                    );
                }
            }
            if let Some(p) = profile {
                if let Some(pm) = p
                    .preferred_model
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                {
                    if let Some((acc, eff)) = find_account_advertising_model(
                        repo,
                        pm,
                        p.preferred_account_id.as_deref(),
                        p.preferred_effort.as_deref().or(req_effort),
                    ) {
                        return (Some(pm.to_string()), Some(acc), eff);
                    }
                    if is_local_spec(pm) {
                        return (
                            Some(pm.to_string()),
                            None,
                            p.preferred_effort
                                .clone()
                                .or_else(|| req_effort.map(ToString::to_string)),
                        );
                    }
                }
            }
            let (def_m, def_a) = resolve_verified_default_model_and_account(repo);
            if let (Some(ref m), Some(ref a)) = (&def_m, &def_a) {
                let eff = find_account_advertising_model(repo, m, Some(a), req_effort)
                    .and_then(|(_, e)| e);
                return (def_m, def_a, eff);
            }
        }

        // In-memory / test fallback without ProviderRepository
        let m = explicit_model
            .filter(|s| !s.trim().is_empty())
            .map(String::from)
            .or_else(|| profile.and_then(|p| p.preferred_model.clone()));
        let a = explicit_account
            .filter(|s| !s.trim().is_empty())
            .map(String::from)
            .or_else(|| profile.and_then(|p| p.preferred_account_id.clone()));
        (m, a, req_effort.map(String::from))
    }

    /// Resolves an optional `workspace_id` into `(workspace_id, workspace_root)` without failing the turn
    /// if the workspace was stale/unready (simply omits invalid bindings).
    pub(crate) async fn resolve_optional_persona_workspace(
        &self,
        req_id: &str,
        workspace_id: Option<&str>,
    ) -> (Option<String>, Option<String>) {
        let Some(ws_id) = workspace_id.map(str::trim).filter(|s| !s.is_empty()) else {
            return (None, None);
        };
        if let Ok(ws) = self.resolve_workspace_for_dispatch(req_id, ws_id).await {
            if ws.is_ready() {
                return (Some(ws_id.to_string()), Some(ws.path));
            }
        }
        (Some(ws_id.to_string()), None)
    }
}

/// Returns true if a persisted room message represents a failed run error rather than genuine prose.
pub(crate) fn is_error_room_message(msg: &PersonaRoomMessage) -> bool {
    if msg
        .metadata
        .as_ref()
        .and_then(|m| m.get("is_error"))
        .and_then(|v| v.as_bool())
        == Some(true)
    {
        return true;
    }
    let trimmed = msg.content.trim_start();
    trimmed.starts_with("Validation failed:")
        || trimmed.starts_with("Provider error:")
        || trimmed.starts_with("Provider credentials expired")
}

/// Splits static Block-1 `[SOVEREIGN_INSTRUCTIONS]` into `cmd.system_prompt` and keeps dynamic recall/spill/turn in `cmd.prompt`.
pub(crate) fn assemble_split_persona_prompt(
    profile: &AgentPersonaProfile,
    recalled_memories: &[String],
    spill_refs: &[String],
    turn_input: &str,
    is_untrusted: bool,
) -> (String, String, usize) {
    let static_sys = custos_engine::orchestration::oi::PersonaContextAssembler::assemble(
        profile,
        &[],
        &[],
        "",
        false,
    )
    .prompt
    .trim()
    .to_string();
    let full = custos_engine::orchestration::oi::PersonaContextAssembler::assemble(
        profile,
        recalled_memories,
        spill_refs,
        turn_input,
        is_untrusted,
    );
    let dynamic_prompt = full
        .prompt
        .strip_prefix(&static_sys)
        .map(|rest| rest.trim_start_matches('\n').to_string())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| turn_input.to_string());
    (static_sys, dynamic_prompt, full.recalled_count)
}

pub(crate) fn default_persona_budget_tokens(
    profile: Option<&AgentPersonaProfile>,
    actor: &str,
) -> u64 {
    if actor.starts_with("look_around:") {
        24_000
    } else if profile.is_some_and(|p| p.role_tier == custos_contracts::oi::PersonaRoleTier::Boss) {
        120_000
    } else {
        64_000
    }
}

/// `AgentPrune`: Trims Group Room chat transcript down to at most `max_msgs` (6) compact messages (`<= 12,000` chars total).
pub(crate) fn format_pruned_room_transcript(
    messages: &[&PersonaRoomMessage],
    max_msgs: usize,
    max_total_chars: usize,
) -> Vec<String> {
    let per_msg_cap = (max_total_chars / max_msgs.max(1)).max(512);
    let recent: Vec<&PersonaRoomMessage> = messages
        .iter()
        .rev()
        .take(max_msgs)
        .copied()
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();
    let mut lines = Vec::with_capacity(recent.len());
    let mut used = 0usize;
    for msg in recent {
        let compact_body = if msg.content.chars().count() > per_msg_cap {
            format!(
                "{}…",
                msg.content.chars().take(per_msg_cap).collect::<String>()
            )
        } else {
            msg.content.clone()
        };
        let line = format!("{}: {}", msg.sender, compact_body);
        let line_len = line.chars().count();
        if used + line_len > max_total_chars {
            let rem = max_total_chars.saturating_sub(used);
            if rem > 32 {
                lines.push(format!("{}…", line.chars().take(rem).collect::<String>()));
            }
            break;
        }
        used += line_len + 1;
        lines.push(line);
    }
    lines
}

pub(crate) fn persist_run_oi_and_dual_ledger(
    store: &custos_storage::SqliteTaskStore,
    run_id: &str,
    oi_explain: Option<&serde_json::Value>,
    dual_ledger: &serde_json::Value,
) {
    if let Ok(Some(mut run)) = store.runs().get_run(run_id) {
        if let Some(ex) = oi_explain {
            run.metadata["oi_explain"] = ex.clone();
        }
        run.metadata["dual_ledger"] = dual_ledger.clone();
        let _ = store.runs().save_run(&mut run);
    }
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn spawn_multi_node_persona_dag(
    wf: std::sync::Arc<dyn custos_contracts::WorkflowPort>,
    cmd: custos_contracts::StartRunCommand,
    rev: custos_contracts::WorkflowRevision,
    placements: Vec<custos_contracts::NodePlacement>,
    store_c: custos_storage::SqliteTaskStore,
    bus_c: crate::api::contexts::GlobalEventBus,
    pid_c: String,
    tid_c: String,
) {
    use custos_contracts::oi::{PersonaItem, PersonaItemBucket, PersonaItemKind};
    use custos_contracts::PersonaTriagePort;

    tokio::spawn(async move {
        if let Err(err) = custos_engine::orchestration::oi::PersonaPlanRunner::execute_plan(
            wf, cmd, &rev, placements,
        )
        .await
        {
            tracing::warn!(revision_id = %rev.revision_id, error = %err, "PersonaPlanRunner DAG execution failed");
            let outbox_entries = custos_contracts::OutboxPort::list_by_status(
                store_c.outbox(),
                custos_contracts::OutboxStatus::Uncertain,
            )
            .await
            .unwrap_or_default()
            .into_iter()
            .filter(|e| e.task_id == tid_c)
            .collect::<Vec<_>>();
            let brief = custos_engine::orchestration::oi::Replanner::create_brief(
                &tid_c,
                &rev,
                custos_contracts::oi::ReplanTrigger::TestFailure,
                None,
                &err.to_string(),
                &outbox_entries,
            );
            let now = chrono::Utc::now().to_rfc3339();
            let item = PersonaItem {
                id: custos_contracts::new_id("pitem"),
                persona_id: pid_c.clone(),
                bucket: PersonaItemBucket::Handled,
                kind: PersonaItemKind::TaskResult,
                title: format!("DAG stalled / replan needed ({})", rev.revision_id),
                summary: match &brief {
                    Ok(b) => b.reason.clone(),
                    Err(_) => err.to_string(),
                },
                ask_questions: Vec::new(),
                source_ref: None,
                task_id: Some(tid_c.clone()),
                run_id: None,
                priority: 95,
                payload_json: serde_json::json!({
                    "revision_id": rev.revision_id,
                    "replan_brief": brief.ok(),
                }),
                created_at: now.clone(),
                updated_at: now.clone(),
                resolved_at: Some(now),
            };
            let _ = store_c.personas().upsert_item(&item).await;
            let _ = bus_c.send(
                crate::api::contexts::DaemonBroadcastEvent::PersonaItemUpdated {
                    persona_id: pid_c,
                    item_id: item.id,
                    bucket: "handled".into(),
                },
            );
        }
    });
}
