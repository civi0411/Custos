CREATE TABLE IF NOT EXISTS artifact_versions (
    artifact_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    artifact_path TEXT NOT NULL,
    kind TEXT NOT NULL,
    domain TEXT,
    title TEXT NOT NULL,
    language TEXT,
    mime TEXT,
    cas_sha256 TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    structured_json TEXT,
    digest TEXT,
    source_urr TEXT,
    profile_id TEXT,
    project_id TEXT,
    workspace_id TEXT,
    session_id TEXT,
    task_id TEXT,
    room_id TEXT,
    run_id TEXT,
    workbench_id TEXT,
    author TEXT NOT NULL DEFAULT 'agent',
    author_persona_id TEXT,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (artifact_id, version)
);

CREATE INDEX IF NOT EXISTS idx_av_scope
    ON artifact_versions(workspace_id, workbench_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_av_task
    ON artifact_versions(task_id);
CREATE INDEX IF NOT EXISTS idx_av_room
    ON artifact_versions(room_id);
CREATE INDEX IF NOT EXISTS idx_av_path
    ON artifact_versions(artifact_path, version DESC);
CREATE INDEX IF NOT EXISTS idx_av_run
    ON artifact_versions(run_id);
