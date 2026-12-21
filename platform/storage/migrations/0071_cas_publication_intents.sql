CREATE TABLE IF NOT EXISTS cas_publication_intents (
    id TEXT PRIMARY KEY,
    sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
    size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
    created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cas_publication_intents_sha256
    ON cas_publication_intents(sha256);
