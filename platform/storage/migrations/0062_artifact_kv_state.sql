-- Persistent per-artifact Key-Value state for interactive Sovereign Stage widgets (P4, 5 MiB quota/artifact).

CREATE TABLE IF NOT EXISTS artifact_kv_state (
    artifact_id TEXT NOT NULL,
    kv_key      TEXT NOT NULL,
    value_json  TEXT NOT NULL,
    updated_at  INTEGER NOT NULL,
    PRIMARY KEY (artifact_id, kv_key)
);

CREATE INDEX IF NOT EXISTS idx_artifact_kv_state_artifact
    ON artifact_kv_state (artifact_id);
