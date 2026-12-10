-- Migration 0060: Thin Sovereign Spine — Projects, Dedicated Blackboard Capsules,
-- Ref-Counted True-LRU CAS Blobs, and Multi-Parent Artifact Lineage DAG.

CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    root_path TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_projects_root_path ON projects(root_path);

CREATE TABLE IF NOT EXISTS blackboard_artifacts (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    content TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    room_id TEXT,
    task_id TEXT,
    workspace_id TEXT,
    project_id TEXT,
    author_persona_id TEXT,
    urr_ref TEXT,
    verifier_seal TEXT,
    cas_preview_hash TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_blackboard_room_updated
    ON blackboard_artifacts(room_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_blackboard_workspace_updated
    ON blackboard_artifacts(workspace_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_blackboard_task_updated
    ON blackboard_artifacts(task_id, updated_at DESC);

-- One-time cleanup: remove legacy agent blackboard rows that previously polluted user `notes`.
INSERT OR IGNORE INTO blackboard_artifacts (
    id, kind, title, summary, content, content_hash, version,
    room_id, task_id, workspace_id, project_id, author_persona_id,
    urr_ref, verifier_seal, cas_preview_hash, created_at, updated_at
)
SELECT
    id,
    'plan_spec',
    title,
    '',
    content,
    content_hash,
    version,
    session_id,
    task_id,
    NULL,
    NULL,
    NULL,
    NULL,
    NULL,
    NULL,
    created_at,
    updated_at
FROM notes
WHERE tags_json LIKE '%"blackboard:%';

DELETE FROM notes WHERE tags_json LIKE '%"blackboard:%';

CREATE TABLE IF NOT EXISTS cas_blobs (
    sha256 TEXT PRIMARY KEY,
    size_bytes INTEGER NOT NULL,
    pin_count INTEGER NOT NULL DEFAULT 0,
    last_accessed_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cas_blobs_lru
    ON cas_blobs(pin_count, last_accessed_at ASC);

CREATE TABLE IF NOT EXISTS artifact_lineage_edges (
    id TEXT PRIMARY KEY,
    child_urr TEXT NOT NULL,
    parent_urr TEXT NOT NULL,
    run_id TEXT,
    workbench_id TEXT,
    workspace_id TEXT,
    edge_kind TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE(child_urr, parent_urr, edge_kind)
);

CREATE INDEX IF NOT EXISTS idx_lineage_edges_child ON artifact_lineage_edges(child_urr);
CREATE INDEX IF NOT EXISTS idx_lineage_edges_parent ON artifact_lineage_edges(parent_urr);
CREATE INDEX IF NOT EXISTS idx_lineage_edges_run ON artifact_lineage_edges(run_id);
