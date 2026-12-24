-- Quant Study-Family Trial Ledger & Single-Shot Holdout Burn Quota (04 · Quant)

CREATE TABLE IF NOT EXISTS quant_study_families (
    family_id TEXT PRIMARY KEY,
    max_holdout_burns INTEGER NOT NULL DEFAULT 1 CHECK (max_holdout_burns >= 0),
    burns_used INTEGER NOT NULL DEFAULT 0 CHECK (burns_used >= 0),
    created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS quant_trial_ledger (
    trial_id TEXT PRIMARY KEY,
    family_id TEXT NOT NULL REFERENCES quant_study_families(family_id),
    candidate_revision TEXT NOT NULL,
    dataset_revision TEXT NOT NULL,
    split_revision TEXT NOT NULL,
    oos_sharpe REAL NOT NULL,
    created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_quant_trial_ledger_family
    ON quant_trial_ledger (family_id, created_at DESC);

CREATE TABLE IF NOT EXISTS quant_holdout_burns (
    burn_id TEXT PRIMARY KEY,
    family_id TEXT NOT NULL REFERENCES quant_study_families(family_id),
    candidate_revision TEXT NOT NULL,
    dataset_revision TEXT NOT NULL,
    split_revision TEXT NOT NULL,
    actor TEXT NOT NULL,
    burned_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_quant_holdout_burns_family
    ON quant_holdout_burns (family_id, burned_at DESC);
