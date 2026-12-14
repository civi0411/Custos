-- Migration 0064: Experiment provenance (source_digest, env_receipt) and deduplicated attention flags

ALTER TABLE experiment_attempts ADD COLUMN source_digest TEXT;
ALTER TABLE experiment_attempts ADD COLUMN env_receipt_json TEXT;

CREATE TABLE IF NOT EXISTS experiment_attention_flags (
    id TEXT PRIMARY KEY,
    attempt_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    summary TEXT NOT NULL,
    detail TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE(attempt_id, fingerprint),
    FOREIGN KEY(attempt_id) REFERENCES experiment_attempts(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_experiment_attention_flags_attempt
    ON experiment_attention_flags(attempt_id, created_at DESC);
