-- Sovereign Assistant Workbench Schema
-- Tables: outbox_messages, assistant_drafts

CREATE TABLE IF NOT EXISTS outbox_messages (
    id TEXT PRIMARY KEY,
    topic TEXT NOT NULL,
    payload TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL,
    published_at TEXT,
    retry_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS assistant_drafts (
    id TEXT PRIMARY KEY,
    task_id TEXT,
    session_id TEXT,
    title TEXT NOT NULL,
    kind TEXT NOT NULL,
    content TEXT NOT NULL,
    recipient TEXT,
    status TEXT NOT NULL,
    payload_lock TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_assistant_drafts_session ON assistant_drafts(session_id);
CREATE INDEX IF NOT EXISTS idx_assistant_drafts_task ON assistant_drafts(task_id);
CREATE INDEX IF NOT EXISTS idx_assistant_drafts_status ON assistant_drafts(status);

