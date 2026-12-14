-- Migration 0065: Causal Blame index, Keeper checkpoints, Flag settlement REMIND, and Attempt collection debt

CREATE TABLE IF NOT EXISTS causal_blame_hunks (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    turn_id TEXT NOT NULL,
    rel_path TEXT NOT NULL,
    start_line INTEGER NOT NULL,
    end_line INTEGER NOT NULL,
    hunk_json TEXT NOT NULL,
    created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_causal_blame_path
    ON causal_blame_hunks(rel_path, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_causal_blame_session
    ON causal_blame_hunks(session_id, turn_id);

CREATE TABLE IF NOT EXISTS agent_keepers (
    keep_id TEXT PRIMARY KEY,
    session_id TEXT,
    turn_id TEXT,
    harness_id TEXT NOT NULL,
    checkpoint_offset INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'active',
    updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS attempt_collections (
    attempt_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    settled INTEGER NOT NULL DEFAULT 0,
    last_offset INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (attempt_id, kind)
);

ALTER TABLE experiment_attention_flags ADD COLUMN settlement TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE experiment_attention_flags ADD COLUMN remind_sent INTEGER NOT NULL DEFAULT 0;
