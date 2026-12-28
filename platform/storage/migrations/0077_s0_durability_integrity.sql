-- Migration 0077: S0 Durability & Integrity
-- Persists Task revision/state_version metadata and monotonic artifact version watermarks
-- so scoped deletion never hides peer versions or reuses purged version numbers.

CREATE TABLE IF NOT EXISTS artifact_version_high_watermarks (
    artifact_id TEXT PRIMARY KEY,
    max_version INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

INSERT INTO artifact_version_high_watermarks (artifact_id, max_version, updated_at)
SELECT artifact_id, MAX(version), MAX(created_at)
FROM artifact_versions
GROUP BY artifact_id
ON CONFLICT(artifact_id) DO UPDATE SET
    max_version = MAX(artifact_version_high_watermarks.max_version, excluded.max_version),
    updated_at = MAX(artifact_version_high_watermarks.updated_at, excluded.updated_at);
