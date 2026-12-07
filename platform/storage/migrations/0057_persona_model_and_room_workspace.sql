-- Migration 0057: Optional per-persona model pinning and group room workspace binding.
ALTER TABLE personas ADD COLUMN preferred_model TEXT;
ALTER TABLE personas ADD COLUMN preferred_account_id TEXT;
ALTER TABLE personas ADD COLUMN preferred_effort TEXT;
ALTER TABLE persona_rooms ADD COLUMN workspace_id TEXT;
