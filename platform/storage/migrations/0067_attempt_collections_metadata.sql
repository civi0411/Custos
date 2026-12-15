-- Migration 0067: Activate attempt_collections as multi-workbench Study/Ablation container

ALTER TABLE attempt_collections ADD COLUMN workbench_lens TEXT NOT NULL DEFAULT 'research';
ALTER TABLE attempt_collections ADD COLUMN frozen_control_globs TEXT NOT NULL DEFAULT '[]';
ALTER TABLE attempt_collections ADD COLUMN control_manifest_hash TEXT;
ALTER TABLE attempt_collections ADD COLUMN primary_metric_key TEXT;
ALTER TABLE attempt_collections ADD COLUMN budget_cap_usd REAL;
ALTER TABLE attempt_collections ADD COLUMN winner_attempt_id TEXT;
