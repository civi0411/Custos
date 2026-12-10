-- Migration 0059: Scoped Gateway API Keys, CAS Session File Snapshots,
-- Searchable Compacted Conversation Archive (convarchive_), External Chat Import Marks,
-- and AgentSkills SKILL.md Enablement Overrides.

CREATE TABLE IF NOT EXISTS gateway_api_keys (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    key_prefix TEXT NOT NULL,
    key_hash TEXT NOT NULL UNIQUE,
    allowed_workbenches_json TEXT NOT NULL DEFAULT '[]',
    allowed_models_json TEXT NOT NULL DEFAULT '[]',
    owner_pid INTEGER,
    created_at TEXT NOT NULL,
    expires_at TEXT,
    revoked_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_gateway_api_keys_hash ON gateway_api_keys(key_hash);

CREATE TABLE IF NOT EXISTS session_file_snapshots (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    turn_id TEXT NOT NULL,
    workspace_id TEXT NOT NULL,
    workspace_root TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('tool', 'external', 'rewind')),
    rel_path TEXT NOT NULL,
    before_kind TEXT NOT NULL CHECK (before_kind IN ('absent', 'blob')),
    before_hash TEXT,
    after_kind TEXT NOT NULL CHECK (after_kind IN ('absent', 'blob')),
    after_hash TEXT,
    ambiguous INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_session_file_snapshots_session_turn
    ON session_file_snapshots(session_id, created_at);
CREATE INDEX IF NOT EXISTS idx_session_file_snapshots_ws_path
    ON session_file_snapshots(workspace_id, rel_path, created_at);

CREATE TABLE IF NOT EXISTS conv_archive_turns (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    turn_seq INTEGER NOT NULL,
    turn_id TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    epoch_index INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_conv_archive_session_seq
    ON conv_archive_turns(session_id, turn_seq);

CREATE VIRTUAL TABLE IF NOT EXISTS conv_archive_fts USING fts5(
    turn_row_id UNINDEXED,
    session_id UNINDEXED,
    turn_id UNINDEXED,
    role UNINDEXED,
    content,
    tokenize = 'porter unicode61'
);

CREATE TABLE IF NOT EXISTS external_import_marks (
    source TEXT NOT NULL,
    external_session_id TEXT NOT NULL,
    custos_session_id TEXT NOT NULL,
    turns_imported INTEGER NOT NULL DEFAULT 0,
    revision TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL,
    PRIMARY KEY (source, external_session_id)
);

CREATE TABLE IF NOT EXISTS skill_overrides (
    skill_id TEXT PRIMARY KEY,
    enabled INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL
);
