//! Conflict-aware, undoable CAS-backed per-turn file snapshot history & rewind (`v1.sessions.rewind`).

use crate::api::{ApiRequest, ApiResponse, LocalApiDispatcher};
use custos_contracts::CasPort;
use custos_storage::{FsArtifactStore, SessionFileSnapshotRecord};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RewindConflict {
    pub rel_path: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RewindReport {
    pub session_id: String,
    pub dry_run: bool,
    pub restored_paths: Vec<String>,
    pub removed_paths: Vec<String>,
    pub conflicts: Vec<RewindConflict>,
    pub rewind_checkpoint_turn_id: Option<String>,
}

impl LocalApiDispatcher {
    pub(crate) async fn handle_session_file_history(&self, req: ApiRequest) -> ApiResponse {
        match req.method.as_str() {
            "v1.sessions.file_history.list" => self.handle_file_history_list(req).await,
            "v1.sessions.file_history.diff" => {
                let Some(store) = self.kernel.sqlite_store.as_ref() else {
                    return ApiResponse::error(req.id, "SQLite store unavailable");
                };
                crate::application::file_history_diff::handle_file_history_diff(req, store).await
            }
            "v1.sessions.rewind" => self.handle_session_rewind(req).await,
            _ => ApiResponse::error(
                req.id,
                format!("Unknown file history method: {}", req.method),
            ),
        }
    }

    async fn handle_file_history_list(&self, req: ApiRequest) -> ApiResponse {
        let Some(session_id) = req
            .params
            .get("session_id")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return ApiResponse::error(req.id, "'session_id' is required");
        };
        let Some(store) = self.kernel.sqlite_store.as_ref() else {
            return ApiResponse::error(req.id, "SQLite store unavailable");
        };
        match store.file_snapshots().list_for_session(session_id) {
            Ok(snapshots) => {
                ApiResponse::success(req.id, serde_json::json!({ "snapshots": snapshots }))
            }
            Err(err) => ApiResponse::error(req.id, err.to_string()),
        }
    }

    async fn handle_session_rewind(&self, req: ApiRequest) -> ApiResponse {
        let Some(session_id) = req
            .params
            .get("session_id")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return ApiResponse::error(req.id, "'session_id' is required");
        };
        let turn_ids: Vec<String> = req
            .params
            .get("turn_ids")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|v| v.as_str().map(str::to_string))
                    .collect()
            })
            .unwrap_or_default();
        let rewind_all = req
            .params
            .get("rewind_all")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        if turn_ids.is_empty() && !rewind_all {
            return ApiResponse::error(
                req.id,
                "'turn_ids' cannot be empty unless 'rewind_all: true' is explicitly passed",
            );
        }
        let dry_run = req
            .params
            .get("dry_run")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        let force = req
            .params
            .get("force")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);

        let Some(store) = self.kernel.sqlite_store.as_ref() else {
            return ApiResponse::error(req.id, "SQLite store unavailable");
        };
        let cas = FsArtifactStore::new(
            custos_protocol::profile::ProfileResolver::from_env()
                .profile_dir()
                .join("cas"),
        );
        match execute_conflict_safe_rewind(store, &cas, session_id, &turn_ids, dry_run, force).await
        {
            Ok(report) => ApiResponse::success(req.id, serde_json::json!(report)),
            Err(err) => ApiResponse::error(req.id, err),
        }
    }
}

/// Executes conflict-safe CAS file rewind and records an undoable `kind='rewind'` checkpoint.
pub async fn execute_conflict_safe_rewind(
    store: &custos_storage::SqliteTaskStore,
    cas: &FsArtifactStore,
    session_id: &str,
    turn_ids: &[String],
    dry_run: bool,
    force: bool,
) -> Result<RewindReport, String> {
    let snapshots = store
        .file_snapshots()
        .list_for_turns(session_id, turn_ids)
        .map_err(|e| e.to_string())?;

    // Compute earliest `before` state and latest `after` state per (workspace_root, rel_path).
    let mut earliest_before: BTreeMap<(String, String), &SessionFileSnapshotRecord> =
        BTreeMap::new();
    let mut latest_after: BTreeMap<(String, String), &SessionFileSnapshotRecord> = BTreeMap::new();
    let mut ambiguous_keys: std::collections::BTreeSet<(String, String)> =
        std::collections::BTreeSet::new();

    for snap in &snapshots {
        let key = (snap.workspace_root.clone(), snap.rel_path.clone());
        earliest_before.entry(key.clone()).or_insert(snap);
        latest_after.insert(key.clone(), snap);
        if snap.ambiguous {
            ambiguous_keys.insert(key);
        }
    }

    let mut restored_paths = Vec::new();
    let mut removed_paths = Vec::new();
    let mut conflicts = Vec::new();
    let rewind_turn_id = if dry_run {
        None
    } else {
        Some(format!("rewind:{}", custos_contracts::new_id("turn")))
    };

    for (key, target_snap) in earliest_before {
        let (ref ws_root, ref rel_path) = key;
        if rel_path.contains("..") || Path::new(rel_path).is_absolute() {
            conflicts.push(RewindConflict {
                rel_path: rel_path.clone(),
                reason: "Unsafe relative path rejected".into(),
            });
            continue;
        }
        let full_path = PathBuf::from(ws_root).join(rel_path);
        let live_state = hash_live_file(&full_path);
        let expected_after = latest_after.get(&key);
        let is_drifted = match (expected_after, &live_state) {
            (Some(exp), Some(live_hash)) => {
                exp.after_kind != "blob" || exp.after_hash.as_deref() != Some(live_hash.as_str())
            }
            (Some(exp), None) => exp.after_kind != "absent",
            (None, _) => false,
        };
        if (is_drifted || ambiguous_keys.contains(&key)) && !force {
            conflicts.push(RewindConflict {
                rel_path: rel_path.clone(),
                reason: if ambiguous_keys.contains(&key) {
                    "File was modified concurrently by another session".into()
                } else {
                    "File was modified externally after this turn (pass force=true to overwrite)"
                        .into()
                },
            });
            continue;
        }

        if dry_run {
            if target_snap.before_kind == "absent" {
                removed_paths.push(rel_path.clone());
            } else {
                restored_paths.push(rel_path.clone());
            }
            continue;
        }

        // Capture live bytes into CAS so the rewind itself can be undone.
        let prev_live_hash = if let Ok(bytes) = std::fs::read(&full_path) {
            let size = bytes.len() as u64;
            let hash = cas.put(&bytes, None).await.ok().map(|a| a.hash);
            if let Some(ref h) = hash {
                let _ = store.sovereign_spine().record_cas_blob(h, size, true);
            }
            hash
        } else {
            None
        };

        if target_snap.before_kind == "absent" {
            if full_path.exists() {
                std::fs::remove_file(&full_path)
                    .map_err(|e| format!("Failed to remove '{}': {e}", rel_path))?;
            }
            removed_paths.push(rel_path.clone());
        } else if let Some(ref hash) = target_snap.before_hash {
            let bytes = cas
                .get(hash)
                .await
                .map_err(|e| format!("CAS read failed for '{rel_path}': {e}"))?
                .ok_or_else(|| format!("CAS blob '{hash}' missing for '{rel_path}'"))?;
            if let Some(parent) = full_path.parent() {
                std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            std::fs::write(&full_path, &bytes)
                .map_err(|e| format!("Failed to restore '{rel_path}': {e}"))?;
            restored_paths.push(rel_path.clone());
        }

        if let Some(ref rtid) = rewind_turn_id {
            let undo_rec = SessionFileSnapshotRecord {
                id: custos_contracts::new_id("fsnap"),
                session_id: session_id.to_string(),
                turn_id: rtid.clone(),
                workspace_id: target_snap.workspace_id.clone(),
                workspace_root: ws_root.clone(),
                kind: "rewind".into(),
                rel_path: rel_path.clone(),
                before_kind: if prev_live_hash.is_some() {
                    "blob".into()
                } else {
                    "absent".into()
                },
                before_hash: prev_live_hash,
                after_kind: target_snap.before_kind.clone(),
                after_hash: target_snap.before_hash.clone(),
                ambiguous: false,
                created_at: chrono::Utc::now().to_rfc3339(),
            };
            let _ = store.file_snapshots().record_snapshot(&undo_rec);
        }
    }

    Ok(RewindReport {
        session_id: session_id.to_string(),
        dry_run,
        restored_paths,
        removed_paths,
        conflicts,
        rewind_checkpoint_turn_id: rewind_turn_id,
    })
}

struct PendingFileSnapshot {
    store: custos_storage::SqliteTaskStore,
    cas: FsArtifactStore,
    session_id: String,
    ws_id: String,
    ws_root: String,
    turn_id: String,
    rel_path: String,
    before_kind: String,
    before_hash: Option<String>,
}

async fn capture_disk_state_to_cas(
    cas: &FsArtifactStore,
    path: &Path,
    store: Option<&custos_storage::SqliteTaskStore>,
) -> (String, Option<String>) {
    if let Ok(bytes) = std::fs::read(path) {
        let size = bytes.len() as u64;
        let hash = cas.put(&bytes, None).await.ok().map(|a| a.hash);
        if let (Some(ref h), Some(st)) = (&hash, store) {
            let _ = st.sovereign_spine().record_cas_blob(h, size, true);
        }
        ("blob".to_string(), hash)
    } else {
        ("absent".to_string(), None)
    }
}

/// Captures pre-mutation and post-mutation CAS file snapshots around `write_file`/`edit_file` sandbox calls.
pub(crate) async fn execute_sandbox_with_snapshot(
    adapter: &custos_integrations::sandbox::SovereignDeveloperAdapter,
    store: Option<&custos_storage::SqliteTaskStore>,
    ctx: &custos_engine::agent::runtime_port::InvocationContext,
    tool_name: &str,
    params: &serde_json::Value,
    action_intent: &custos_contracts::ActionIntent,
    permit: &custos_contracts::Permit,
) -> Result<custos_contracts::ExecutionReceipt, custos_contracts::DomainError> {
    let tracked_rel = if matches!(
        tool_name,
        "write_file" | "edit_file" | "developer__write" | "developer__edit"
    ) {
        params
            .get("path")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty() && !s.contains(".."))
            .map(str::to_string)
    } else {
        None
    };

    let is_bash = matches!(tool_name, "bash" | "developer__bash");
    let mut pending_meta: Option<PendingFileSnapshot> = None;
    struct PendingBashBlame {
        store: custos_storage::SqliteTaskStore,
        workspace_root: String,
        session_id: String,
        turn_and_command: String,
        before_cache:
            std::collections::HashMap<String, crate::application::blame_ingestor::CachedFileState>,
    }
    let mut bash_ctx: Option<PendingBashBlame> = None;
    let mut resolved_ws_root: Option<String> = None;

    if let (true, Some(st)) = (tracked_rel.is_some() || is_bash, store) {
        if let Ok(Some(run)) = st.runs().get_run(&ctx.run_id) {
            let sid = run
                .metadata
                .get("session_id")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
                .map(str::to_string)
                .or_else(|| {
                    run.metadata
                        .get("room_id")
                        .and_then(|v| v.as_str())
                        .filter(|s| !s.trim().is_empty())
                        .map(|r| format!("room:{r}"))
                })
                .or_else(|| Some(format!("run:{}", ctx.run_id)));
            let turn_id = run
                .metadata
                .get("turn_id")
                .and_then(|v| v.as_str())
                .map(str::to_string)
                .unwrap_or_else(|| ctx.run_id.clone());
            let ws_id = run
                .metadata
                .get("workspace_id")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let ws_root = run
                .metadata
                .get("lease_path")
                .or_else(|| run.metadata.get("workspace_root"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            if let Some(session_id) = sid.filter(|_| !ws_root.is_empty()) {
                resolved_ws_root = Some(ws_root.clone());
                if let Some(rel_path) = tracked_rel {
                    let cas = FsArtifactStore::new(
                        custos_protocol::profile::ProfileResolver::from_env()
                            .profile_dir()
                            .join("cas"),
                    );
                    let full = Path::new(&ws_root).join(&rel_path);
                    let (before_kind, before_hash) =
                        capture_disk_state_to_cas(&cas, &full, Some(st)).await;
                    pending_meta = Some(PendingFileSnapshot {
                        store: st.clone(),
                        cas,
                        session_id,
                        ws_id,
                        ws_root,
                        turn_id,
                        rel_path,
                        before_kind,
                        before_hash,
                    });
                } else if is_bash {
                    let before_cache =
                        crate::application::blame_ingestor::capture_workspace_stat_cache(
                            Path::new(&ws_root),
                        );
                    let cmd = params
                        .get("command")
                        .and_then(|v| v.as_str())
                        .unwrap_or("bash")
                        .to_string();
                    bash_ctx = Some(PendingBashBlame {
                        store: st.clone(),
                        workspace_root: ws_root,
                        session_id,
                        turn_and_command: format!("{turn_id}:{cmd}"),
                        before_cache,
                    });
                }
            }
        }
    }

    let _ws_guard = match resolved_ws_root.as_deref() {
        Some(root) => Some(
            crate::application::workspace_write_lock::WorkspaceWriteCoordinator::global()
                .lock_exclusive(
                    Path::new(root),
                    if is_bash {
                        "bash_effect"
                    } else {
                        "system_two_tool"
                    },
                )
                .await?,
        ),
        None => None,
    };

    let res =
        custos_engine::contracts::sandbox::SandboxPort::execute(adapter, action_intent, permit)
            .await;

    if let (Ok(_), Some(bash_ctx)) = (&res, bash_ctx) {
        let (turn_id, cmd) = bash_ctx
            .turn_and_command
            .split_once(':')
            .unwrap_or((&bash_ctx.turn_and_command, "bash"));
        let _ = crate::application::blame_ingestor::ingest_boundary_diff(
            &bash_ctx.store,
            Path::new(&bash_ctx.workspace_root),
            &bash_ctx.before_cache,
            crate::application::blame_ingestor::BoundaryDiffContext {
                session_id: &bash_ctx.session_id,
                turn_id,
                tool_call_id: Some(&action_intent.id),
                actor_kind: crate::application::blame_ingestor::BlameActorKind::BashEffect,
                permit_id: Some(&permit.id),
                prompt_snippet: cmd,
            },
        );
    }

    if let (Ok(_), Some(snap)) = (&res, pending_meta) {
        let full = Path::new(&snap.ws_root).join(&snap.rel_path);
        let (after_kind, after_hash) =
            capture_disk_state_to_cas(&snap.cas, &full, Some(&snap.store)).await;
        let rec = SessionFileSnapshotRecord {
            id: custos_contracts::new_id("fsnap"),
            session_id: snap.session_id,
            turn_id: snap.turn_id,
            workspace_id: snap.ws_id,
            workspace_root: snap.ws_root,
            kind: "tool".into(),
            rel_path: snap.rel_path,
            before_kind: snap.before_kind,
            before_hash: snap.before_hash,
            after_kind,
            after_hash,
            ambiguous: false,
            created_at: chrono::Utc::now().to_rfc3339(),
        };
        let _ = snap.store.file_snapshots().record_snapshot(&rec);
        if rec.before_hash != rec.after_hash {
            let before_text = match rec.before_hash.as_deref() {
                Some(h) => CasPort::get(&snap.cas, h)
                    .await
                    .ok()
                    .flatten()
                    .filter(|b| b.len() <= 512 * 1024)
                    .map(|b| String::from_utf8_lossy(&b).to_string())
                    .unwrap_or_default(),
                None => String::new(),
            };
            let after_text = tokio::fs::read(&full)
                .await
                .ok()
                .filter(|b| b.len() <= 512 * 1024)
                .map(|b| String::from_utf8_lossy(&b).to_string())
                .unwrap_or_default();
            let _ = crate::application::blame_ingestor::ingest_file_blame(
                &snap.store,
                &crate::application::blame_ingestor::BlameIngestRequest {
                    session_id: &rec.session_id,
                    turn_id: &rec.turn_id,
                    tool_call_id: Some(&action_intent.id),
                    actor_kind: crate::application::blame_ingestor::BlameActorKind::SystemTwoTool,
                    permit_id: Some(&permit.id),
                    author_model: None,
                    author_persona_id: None,
                    rel_path: &rec.rel_path,
                    before_text: &before_text,
                    after_text: &after_text,
                    prompt_snippet: tool_name,
                },
            );
        }
    }

    res
}

fn hash_live_file(path: &Path) -> Option<String> {
    let bytes = std::fs::read(path).ok()?;
    let mut hasher = Sha256::new();
    hasher.update(&bytes);
    Some(format!("{:x}", hasher.finalize()))
}
