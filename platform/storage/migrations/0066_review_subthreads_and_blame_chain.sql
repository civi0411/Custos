-- Migration 0066: Durable Review Subthreads & Causal Blame Chain-of-Custody

CREATE TABLE IF NOT EXISTS review_subthreads (
    subthread_id TEXT PRIMARY KEY,
    parent_session_id TEXT NOT NULL,
    parent_turn_id TEXT,
    parent_root TEXT NOT NULL,
    anchor_json TEXT NOT NULL,
    mode TEXT NOT NULL DEFAULT 'virtual_peek',
    base_snapshot_oid TEXT,
    subthread_path TEXT,
    status TEXT NOT NULL DEFAULT 'open',
    resolution_summary_md TEXT,
    created_at INTEGER NOT NULL,
    last_active_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_review_subthreads_session
    ON review_subthreads(parent_session_id, last_active_at DESC);

ALTER TABLE causal_blame_hunks ADD COLUMN actor_kind TEXT NOT NULL DEFAULT 'system_two';
ALTER TABLE causal_blame_hunks ADD COLUMN permit_id TEXT;
ALTER TABLE causal_blame_hunks ADD COLUMN superseded_by_turn_id TEXT;
ALTER TABLE causal_blame_hunks ADD COLUMN parent_hunk_id TEXT;
