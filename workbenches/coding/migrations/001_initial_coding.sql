-- Scoped schema for Coding Workbench (`wb_coding.sqlite`)
-- Stores incremental AST symbol caches and deterministic build/test verification receipts.

CREATE TABLE IF NOT EXISTS coding_file_symbols (
    workspace_id TEXT NOT NULL,
    rel_path TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    symbols_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (workspace_id, rel_path)
);

CREATE INDEX IF NOT EXISTS idx_coding_file_symbols_ws
    ON coding_file_symbols (workspace_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS coding_verification_receipts (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    task_id TEXT,
    command TEXT NOT NULL,
    passed INTEGER NOT NULL DEFAULT 0,
    summary TEXT NOT NULL,
    created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_coding_receipts_ws_task
    ON coding_verification_receipts (workspace_id, task_id, created_at DESC);
