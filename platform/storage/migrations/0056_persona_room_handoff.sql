-- Opt-in bounded bot-to-bot handoff policy on Group Rooms
ALTER TABLE persona_rooms ADD COLUMN allow_bot_handoff INTEGER NOT NULL DEFAULT 0;
ALTER TABLE persona_rooms ADD COLUMN max_handoff_depth INTEGER NOT NULL DEFAULT 3;
