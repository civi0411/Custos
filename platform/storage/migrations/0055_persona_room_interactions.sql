-- Boss & Bots Room durable turn metadata and pending payload workspace context
ALTER TABLE persona_room_messages ADD COLUMN metadata_json TEXT NOT NULL DEFAULT '{}';
CREATE INDEX IF NOT EXISTS idx_persona_room_messages_run_id
    ON persona_room_messages (run_id);
