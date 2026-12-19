//! 3-Way Drift Check, Atomic Apply & Context Folding for Review Subthreads.

use crate::api::contexts::{DaemonBroadcastEvent, GlobalEventBus};
use custos_contracts::{DomainError, ShadowGitPort};
use custos_integrations::filesystem::workspace::LocalShadowGitAdapter;
use custos_storage::{ReviewSubthreadRecord, SqliteTaskStore};
use std::path::Path;

pub(crate) fn apply_with_three_way_check(
    parent_root: &Path,
    subthread_path: &Path,
    subthread_id: Option<&str>,
    store: Option<&SqliteTaskStore>,
    event_bus: Option<&GlobalEventBus>,
) -> Result<(usize, String), DomainError> {
    let _write_guard =
        crate::application::workspace_write_lock::WorkspaceWriteCoordinator::global()
            .try_lock_exclusive(parent_root, "review_subthread_apply")?;
    let git = LocalShadowGitAdapter::new();
    let diff = git.diff_head(subthread_path)?;
    if diff.trim().is_empty() {
        return Err(DomainError::Validation(
            "Subthread has no uncommitted changes to apply".into(),
        ));
    }

    // 1. Non-destructive 3-way check against current Main before mutating parent_root
    if let Err(check_err) = git.apply_patch_check_3way(parent_root, &diff) {
        if let (Some(st), Some(sid)) = (store, subthread_id) {
            if let Ok(Some(mut rec)) = st.review_subthreads().get(sid) {
                rec.status = "conflicted".into();
                rec.last_active_at = chrono::Utc::now().timestamp();
                let _ = st.review_subthreads().upsert(&rec);
                emit_subthread_event(event_bus, &rec);
            }
        }
        return Err(DomainError::Conflict(format!(
            "Main workspace drifted since fork (3-way conflict): {check_err}"
        )));
    }

    let changed_files: Vec<String> = git.diff_names_head(subthread_path).unwrap_or_default();

    // 2. Apply patch cleanly onto parent_root
    git.apply_patch_3way(parent_root, &diff)?;
    if let Some(st) = store {
        let turn_id = subthread_id.unwrap_or("subthread");
        for rel in &changed_files {
            let before = git
                .show_file_at(parent_root, &format!("HEAD:{rel}"))
                .unwrap_or_default();
            let after = std::fs::read_to_string(parent_root.join(rel)).unwrap_or_default();
            let _ = crate::application::blame_ingestor::ingest_file_blame(
                st,
                &crate::application::blame_ingestor::BlameIngestRequest {
                    session_id: turn_id,
                    turn_id,
                    tool_call_id: None,
                    actor_kind: crate::application::blame_ingestor::BlameActorKind::HumanEdit,
                    permit_id: None,
                    author_model: None,
                    author_persona_id: None,
                    rel_path: rel,
                    before_text: &before,
                    after_text: &after,
                    prompt_snippet: "Applied isolated review subthread patch",
                },
            );
        }
    }
    let _ = git.worktree_remove_force(parent_root, subthread_path);

    let summary = format!(
        "Applied {} bytes from isolated subthread `{}` to main workspace.",
        diff.len(),
        subthread_id.unwrap_or("worktree")
    );

    if let (Some(st), Some(sid)) = (store, subthread_id) {
        if let Ok(Some(mut rec)) = st.review_subthreads().get(sid) {
            rec.status = "applied".into();
            rec.resolution_summary_md = Some(summary.clone());
            rec.last_active_at = chrono::Utc::now().timestamp();
            let _ = st.review_subthreads().upsert(&rec);
            emit_subthread_event(event_bus, &rec);
        }
    }
    emit_workspace_mutated(event_bus);
    Ok((diff.len(), summary))
}

pub(crate) fn emit_subthread_event(bus: Option<&GlobalEventBus>, rec: &ReviewSubthreadRecord) {
    let Some(bus) = bus else { return };
    let workbench_id = serde_json::from_str::<custos_contracts::StoredAnchor>(&rec.anchor_json)
        .ok()
        .and_then(|a| a.as_typed().map(|sel| sel.pod_id().as_str().to_string()))
        .unwrap_or_else(|| "coding".to_string());
    let _ = bus.send(DaemonBroadcastEvent::DomainDataUpdated {
        workbench_id,
        topic: "review_subthread_updated".into(),
        workspace_id: None,
        task_id: None,
        actor: Some(rec.subthread_id.clone()),
    });
}

pub(crate) fn emit_workspace_mutated(bus: Option<&GlobalEventBus>) {
    let Some(bus) = bus else { return };
    let _ = bus.send(DaemonBroadcastEvent::DomainDataUpdated {
        workbench_id: "coding".into(),
        topic: "workspace_mutated".into(),
        workspace_id: None,
        task_id: None,
        actor: Some("review_subthread".into()),
    });
}
