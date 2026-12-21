CREATE TABLE IF NOT EXISTS git_ship_intents (
    intent_id TEXT PRIMARY KEY,
    payload_digest TEXT NOT NULL,
    workspace_root TEXT NOT NULL,
    expected_head_oid TEXT NOT NULL,
    commit_message TEXT NOT NULL,
    note_payload TEXT NOT NULL,
    commit_oid TEXT,
    state TEXT NOT NULL CHECK (state IN ('prepared', 'committed', 'completed')),
    last_error TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_git_ship_intents_state_updated
    ON git_ship_intents(state, updated_at);
