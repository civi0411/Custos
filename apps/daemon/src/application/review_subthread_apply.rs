//! 3-Way Drift Check, Atomic Apply & Context Folding for Review Subthreads.

use crate::api::contexts::{DaemonBroadcastEvent, GlobalEventBus};
use custos_contracts::DomainError;
use custos_storage::{ReviewSubthreadRecord, SqliteTaskStore};
use std::io::Write;
use std::path::Path;
use std::process::{Command, Stdio};

pub(crate) fn apply_with_three_way_check(
    parent_root: &Path,
    subthread_path: &Path,
    subthread_id: Option<&str>,
    store: Option<&SqliteTaskStore>,
    event_bus: Option<&GlobalEventBus>,
) -> Result<(usize, String), DomainError> {
    let diff = run_git_str(subthread_path, &["diff", "HEAD"])?;
    if diff.trim().is_empty() {
        return Err(DomainError::Validation(
            "Subthread has no uncommitted changes to apply".into(),
        ));
    }

    // 1. Non-destructive 3-way check against current Main before mutating parent_root
    if let Err(check_err) = run_git_stdin(parent_root, &["apply", "--check", "--3way", "-"], &diff)
    {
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

    let changed_files: Vec<String> = run_git_str(subthread_path, &["diff", "--name-only", "HEAD"])
        .map(|s| s.lines().map(str::trim).filter(|l| !l.is_empty()).map(str::to_string).collect())
        .unwrap_or_default();

    // 2. Apply patch cleanly onto parent_root
    run_git_stdin(parent_root, &["apply", "--3way", "-"], &diff)?;
    if let Some(st) = store {
        let turn_id = subthread_id.unwrap_or("subthread");
        for rel in &changed_files {
            let before = run_git_str(parent_root, &["show", &format!("HEAD:{rel}")]).unwrap_or_default();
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
    let _ = run_git_str(
        parent_root,
        &[
            "worktree",
            "remove",
            "--force",
            &subthread_path.to_string_lossy(),
        ],
    );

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
    let _ = bus.send(DaemonBroadcastEvent::DomainDataUpdated {
        workbench_id: "coding".into(),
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

fn run_git_str(cwd: &Path, args: &[&str]) -> Result<String, DomainError> {
    let out = Command::new("git")
        .args(args)
        .current_dir(cwd)
        .output()
        .map_err(|e| DomainError::Validation(format!("git {args:?} failed: {e}")))?;
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr);
        return Err(DomainError::Validation(format!(
            "git {} exited {}: {}",
            args.join(" "),
            out.status,
            stderr.trim()
        )));
    }
    Ok(String::from_utf8_lossy(&out.stdout).to_string())
}

fn run_git_stdin(cwd: &Path, args: &[&str], input: &str) -> Result<(), DomainError> {
    let mut child = Command::new("git")
        .args(args)
        .current_dir(cwd)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| DomainError::Validation(format!("git {args:?} spawn failed: {e}")))?;
    if let Some(mut stdin) = child.stdin.take() {
        stdin
            .write_all(input.as_bytes())
            .map_err(|e| DomainError::Validation(format!("git stdin failed: {e}")))?;
    }
    let out = child
        .wait_with_output()
        .map_err(|e| DomainError::Validation(format!("git wait failed: {e}")))?;
    if !out.status.success() {
        return Err(DomainError::Validation(
            String::from_utf8_lossy(&out.stderr).trim().to_string(),
        ));
    }
    Ok(())
}
