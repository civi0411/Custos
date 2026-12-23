-- Immutable Corpus Evaluator & Grader Revision Registry (13 · Corpus/RFT)

CREATE TABLE IF NOT EXISTS corpus_evaluator_registry (
    revision_id TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('eval', 'grader')),
    spec_digest TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    registered_by TEXT NOT NULL,
    registered_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_corpus_evaluator_registry_kind
    ON corpus_evaluator_registry (kind, registered_at DESC);
