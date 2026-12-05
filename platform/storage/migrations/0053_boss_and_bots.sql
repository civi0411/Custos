-- 2-Tier Boss & Bots metadata on personas table.
-- Preserves full backwards compatibility via safe defaults.

ALTER TABLE personas ADD COLUMN role_tier TEXT NOT NULL DEFAULT 'specialist';
ALTER TABLE personas ADD COLUMN autonomy_level TEXT NOT NULL DEFAULT 'l4_approver';
ALTER TABLE personas ADD COLUMN avatar_json TEXT;
ALTER TABLE personas ADD COLUMN default_topology TEXT NOT NULL DEFAULT 't1_single_worker';
