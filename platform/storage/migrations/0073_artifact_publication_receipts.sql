CREATE TABLE IF NOT EXISTS artifact_publication_receipts (
    publication_id TEXT PRIMARY KEY,
    request_digest TEXT NOT NULL,
    artifact_record_json TEXT NOT NULL,
    parent_hash TEXT,
    created_at INTEGER NOT NULL
);
