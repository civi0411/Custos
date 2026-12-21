//! 3-Layer PTY Turn-Boundary Blame Tracker for `BlameActorKind::Tier2CliTurn`.
//!
//! 1. On prompt submit (`\n` / `\r`), flushes any external drift since the last
//!    post-turn as `HumanEdit` and captures a fresh `pre_turn` stat-cache.
//! 2. Uses a 2-second quiescence debounce after the last prompt/output boundary
//!    to ingest `Tier2CliTurn` blame hunks without cutting mid-edit.

use crate::application::blame_ingestor::{
    capture_workspace_stat_cache, ingest_boundary_diff, BlameActorKind, BoundaryDiffContext,
    CachedFileState,
};
use custos_storage::SqliteTaskStore;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

struct PtySessionState {
    root: PathBuf,
    baseline: HashMap<String, CachedFileState>,
    generation: u64,
}

pub(crate) struct PtyTurnBoundaryTracker {
    sessions: Mutex<HashMap<String, PtySessionState>>,
}

impl PtyTurnBoundaryTracker {
    pub(crate) fn global() -> &'static Self {
        static INSTANCE: OnceLock<PtyTurnBoundaryTracker> = OnceLock::new();
        INSTANCE.get_or_init(|| Self {
            sessions: Mutex::new(HashMap::new()),
        })
    }

    pub(crate) fn register_session(&self, session_id: &str, working_dir: &Path) {
        let baseline = capture_workspace_stat_cache(working_dir);
        let mut guard = self.sessions.lock().unwrap_or_else(|e| e.into_inner());
        guard.insert(
            session_id.to_string(),
            PtySessionState {
                root: working_dir.to_path_buf(),
                baseline,
                generation: 0,
            },
        );
    }

    pub(crate) fn on_prompt_submit(
        &self,
        session_id: &str,
        store: Option<Arc<SqliteTaskStore>>,
        prompt_hint: &str,
    ) {
        let Some(store) = store else {
            return;
        };
        let (root, prev_baseline, gen) = {
            let mut guard = self.sessions.lock().unwrap_or_else(|e| e.into_inner());
            let Some(entry) = guard.get_mut(session_id) else {
                return;
            };
            entry.generation = entry.generation.saturating_add(1);
            (entry.root.clone(), entry.baseline.clone(), entry.generation)
        };

        // Flush any external HumanEdit drift that occurred before this PTY turn started
        let turn_pre = format!("pty-pre:{session_id}:{gen}");
        let _ = ingest_boundary_diff(
            &store,
            &root,
            &prev_baseline,
            BoundaryDiffContext {
                session_id,
                turn_id: &turn_pre,
                tool_call_id: None,
                actor_kind: BlameActorKind::HumanEdit,
                permit_id: None,
                prompt_snippet: "External edit before PTY turn",
            },
        );

        let pre_turn_cache = capture_workspace_stat_cache(&root);
        {
            let mut guard = self.sessions.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(entry) = guard.get_mut(session_id) {
                entry.baseline = pre_turn_cache.clone();
            }
        }

        let sid = session_id.to_string();
        let snippet = prompt_hint.trim().chars().take(120).collect::<String>();
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_secs(2)).await;
            let tracker = PtyTurnBoundaryTracker::global();
            let current_gen = tracker
                .sessions
                .lock()
                .ok()
                .and_then(|g| g.get(&sid).map(|s| s.generation));
            if current_gen != Some(gen) {
                return;
            }
            let turn_id = format!("pty-turn:{sid}:{gen}");
            let _ = ingest_boundary_diff(
                &store,
                &root,
                &pre_turn_cache,
                BoundaryDiffContext {
                    session_id: &sid,
                    turn_id: &turn_id,
                    tool_call_id: None,
                    actor_kind: BlameActorKind::Tier2CliTurn,
                    permit_id: None,
                    prompt_snippet: if snippet.is_empty() {
                        "Tier 2 CLI PTY turn"
                    } else {
                        &snippet
                    },
                },
            );
            let post_cache = capture_workspace_stat_cache(&root);
            if let Ok(mut guard) = tracker.sessions.lock() {
                if let Some(entry) = guard.get_mut(&sid) {
                    if entry.generation == gen {
                        entry.baseline = post_cache;
                    }
                }
            }
        });
    }
}
