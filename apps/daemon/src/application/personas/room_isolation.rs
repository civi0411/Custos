//! Group Room workspace helpers and automatic Copy-on-Write (CoW) Git worktree isolation
//! for concurrent Coding / Engineering bots (`v1.personas.rooms.*`).

use crate::api::contexts::DaemonBroadcastEvent;
use crate::api::LocalApiDispatcher;
use chrono::Utc;
use custos_contracts::oi::{PersonaItem, PersonaItemBucket, PersonaItemKind, PersonaRoom};
use custos_contracts::{
    new_id, AgentPersonaProfile, RunPort, SessionId, SessionMode, WorkspaceId, WorkspaceKind,
    WorkspaceLineage,
};
use custos_engine::workspace::CreateWorkspaceRequest;
use custos_integrations::host::workspace::git_ops;
use std::path::Path;

pub(super) struct RoomBotWorkspaceBinding {
    pub workspace_id: Option<String>,
    pub workspace_root: Option<String>,
    pub work_item: Option<PersonaItem>,
}

/// Normalizes `@DisplayName` tokens to `@id` so `GroupMentionParser` catches both handles and names.
pub(super) fn normalize_room_mentions_for_names(
    content: &str,
    member_ids: &[String],
    all_personas: &[AgentPersonaProfile],
) -> String {
    let mut normalized = content.to_string();
    for member_id in member_ids {
        if let Some(p) = all_personas.iter().find(|p| &p.id == member_id) {
            if !p.name.is_empty() && !p.name.eq_ignore_ascii_case(member_id) {
                normalized = normalized.replace(&format!("@{}", p.name), &format!("@{member_id}"));
            }
        }
    }
    normalized
}

fn short_alnum_token(raw: &str, max_len: usize) -> String {
    let tail = raw.split(['_', '-', ':']).next_back().unwrap_or(raw);
    let clean: String = tail
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(max_len)
        .collect();
    if clean.is_empty() {
        "id".into()
    } else {
        clean.to_ascii_lowercase()
    }
}

fn sanitize_branch_segment(raw: &str) -> String {
    let mut out = String::new();
    let mut prev_dash = false;
    for ch in raw.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            prev_dash = false;
        } else if !prev_dash && !out.is_empty() {
            out.push('-');
            prev_dash = true;
        }
        if out.len() >= 24 {
            break;
        }
    }
    let trimmed = out.trim_matches('-');
    if trimmed.is_empty() {
        "bot".into()
    } else {
        trimmed.into()
    }
}

impl LocalApiDispatcher {
    pub(super) async fn ensure_room_streaming_session(
        &self,
        store: &custos_storage::SqliteTaskStore,
        room: &PersonaRoom,
    ) -> Option<String> {
        if let Some(sid) = room
            .active_session_id
            .clone()
            .filter(|s| !s.trim().is_empty())
        {
            return Some(sid);
        }
        let new_sess = self
            .kernel
            .session_manager
            .create_session(SessionMode::Assisted)
            .await;
        store
            .personas()
            .set_room_session_if_empty_sync(&room.id, &new_sess.id.0)
            .ok()
            .flatten()
            .or(Some(new_sess.id.0))
    }

    pub(super) async fn drop_room_session_if_present(
        &self,
        session_id: Option<String>,
        keep_id: Option<&str>,
    ) {
        if let Some(sid) = session_id.filter(|s| Some(s.as_str()) != keep_id) {
            let _ = self
                .kernel
                .session_manager
                .delete_session(&SessionId(sid))
                .await;
        }
    }

    pub(super) async fn cancel_active_room_runs(
        &self,
        store: &custos_storage::SqliteTaskStore,
        room_id: &str,
    ) {
        let Some(ref workflow) = self.kernel.workflow else {
            return;
        };
        let Ok(workers) =
            <custos_storage::SqliteTaskStore as RunPort>::list_all_active_worker_runs(store).await
        else {
            return;
        };
        for run_id in workers.into_iter().filter_map(|w| w.run_id) {
            if store
                .runs()
                .get_run(&run_id)
                .ok()
                .flatten()
                .is_some_and(|r| {
                    r.metadata.get("room_id").and_then(|v| v.as_str()) == Some(room_id)
                })
            {
                let _ = workflow
                    .request_cancel(&run_id, "Room stopped by owner")
                    .await;
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub(super) async fn provision_room_bot_workspace(
        &self,
        store: &custos_storage::SqliteTaskStore,
        room: &PersonaRoom,
        target_profile: &AgentPersonaProfile,
        effective_wb: &str,
        concurrent_targets: usize,
        task_id: &str,
        resolved_ws_id: Option<&str>,
        resolved_ws_root: Option<&str>,
    ) -> RoomBotWorkspaceBinding {
        let fallback = || RoomBotWorkspaceBinding {
            workspace_id: resolved_ws_id.map(String::from),
            workspace_root: resolved_ws_root.map(String::from),
            work_item: None,
        };
        let is_coding = matches!(
            target_profile.default_workbench.as_str(),
            "coding" | "engineering"
        ) || matches!(effective_wb, "coding" | "engineering");
        let (Some(base_ws_id), Some(coord)) = (
            resolved_ws_id.filter(|_| concurrent_targets >= 2 && is_coding),
            self.env.workspace.as_ref(),
        ) else {
            return fallback();
        };
        let Ok(Some(base_ws)) = coord.get_workspace(&WorkspaceId::new(base_ws_id)).await else {
            return fallback();
        };
        let (repo_path, target_branch, base_commit) = match &base_ws.kind {
            WorkspaceKind::Git {
                repo_path,
                branch,
                base_commit,
            } => {
                let b = git_ops::current_branch(Path::new(repo_path))
                    .await
                    .ok()
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| branch.clone());
                let c = git_ops::rev_parse(Path::new(repo_path), "HEAD")
                    .await
                    .or_else(|| base_commit.clone());
                (repo_path.clone(), b, c)
            }
            WorkspaceKind::Folder { path } => {
                let Ok(b) = git_ops::current_branch(Path::new(path)).await else {
                    return fallback();
                };
                if b.is_empty() {
                    return fallback();
                }
                (
                    path.clone(),
                    b,
                    git_ops::rev_parse(Path::new(path), "HEAD").await,
                )
            }
            WorkspaceKind::RemoteSsh { .. } => return fallback(),
        };

        let (short_room, short_task, safe_target) = (
            short_alnum_token(&room.id, 8),
            short_alnum_token(task_id, 8),
            sanitize_branch_segment(&target_profile.id),
        );
        let branch_name = format!("room/{short_room}/{safe_target}-{short_task}");
        let repo_name = Path::new(&repo_path)
            .file_name()
            .unwrap_or_else(|| std::ffi::OsStr::new("repo"));
        let wt_path = custos_protocol::profile::custos_home_dir()
            .join("worktrees")
            .join(repo_name)
            .join(format!("room-{short_room}-{safe_target}-{short_task}"));
        let req = CreateWorkspaceRequest {
            name: format!("{} · @{}", base_ws.name, target_profile.id),
            kind: WorkspaceKind::Git {
                repo_path,
                branch: branch_name.clone(),
                base_commit: base_commit.clone(),
            },
            path: wt_path.to_string_lossy().into_owned(),
            lineage: Some(WorkspaceLineage {
                parent_workspace_id: Some(WorkspaceId::new(base_ws_id)),
                base_commit,
                target_branch: Some(target_branch.clone()),
                head_commit: None,
            }),
            owner_task_id: Some(task_id.to_string()),
            metadata: Some(
                serde_json::json!({ "ephemeral": false, "bot_owner": target_profile.id, "room_id": room.id, "thread_id": room.id }),
            ),
            setup_script: None,
        };
        let child_ws = {
            let _guard = self.env.candidate_mutation.lock().await;
            let Ok(ws) = coord.create_workspace(req).await else {
                return fallback();
            };
            ws
        };

        let now = Utc::now().to_rfc3339();
        let item = PersonaItem {
            id: new_id("pitem"),
            persona_id: target_profile.id.clone(),
            bucket: PersonaItemBucket::Working,
            kind: PersonaItemKind::Deliverable,
            title: format!("[Room: {}] @{}", room.title, target_profile.id),
            summary: format!(
                "Isolated worktree '{}' on branch '{}'",
                child_ws.name, branch_name
            ),
            ask_questions: Vec::new(),
            source_ref: None,
            task_id: Some(task_id.to_string()),
            run_id: None,
            priority: 60,
            payload_json: serde_json::json!({
                "workspace_id": child_ws.id.0, "workspace_name": child_ws.name, "workspace_path": child_ws.path,
                "branch": branch_name, "target_branch": target_branch, "room_id": room.id, "thread_id": room.id, "isolated_worktree": true,
            }),
            created_at: now.clone(),
            updated_at: now,
            resolved_at: None,
        };
        let _ = super::blackboard::upsert_persona_item_compat(store, &item).await;
        let _ = self
            .kernel
            .event_bus
            .send(DaemonBroadcastEvent::PersonaItemUpdated {
                persona_id: target_profile.id.clone(),
                item_id: item.id.clone(),
                bucket: "working".into(),
            });
        RoomBotWorkspaceBinding {
            workspace_id: Some(child_ws.id.0),
            workspace_root: Some(child_ws.path),
            work_item: Some(item),
        }
    }
}
