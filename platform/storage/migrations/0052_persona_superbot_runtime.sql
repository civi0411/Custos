-- Super-Bot runtime tables: ticket bindings, room anti-loop guards, and pending permit payloads.

CREATE TABLE IF NOT EXISTS persona_ticket_bindings (
    id              TEXT PRIMARY KEY,
    persona_id      TEXT NOT NULL REFERENCES personas(id) ON DELETE CASCADE,
    channel_kind    TEXT NOT NULL CHECK (channel_kind IN ('direct','room','cron','webhook','git_commit','look_around')),
    thread_key      TEXT NOT NULL,
    root_request_id TEXT NOT NULL,
    task_id         TEXT NOT NULL,
    revision_id     TEXT,
    active_run_id   TEXT,
    depth           INTEGER NOT NULL DEFAULT 0,
    status          TEXT NOT NULL CHECK (status IN ('pending_approval','running','waiting','completed','failed','stopped')),
    send_key        TEXT NOT NULL UNIQUE,
    created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_ptb_persona ON persona_ticket_bindings(persona_id);
CREATE INDEX IF NOT EXISTS idx_ptb_thread  ON persona_ticket_bindings(channel_kind, thread_key, status);
CREATE INDEX IF NOT EXISTS idx_ptb_task    ON persona_ticket_bindings(task_id);

CREATE TABLE IF NOT EXISTS persona_room_guards (
    room_id             TEXT PRIMARY KEY REFERENCES persona_rooms(id) ON DELETE CASCADE,
    stopped_through_seq INTEGER NOT NULL DEFAULT 0,
    last_seq            INTEGER NOT NULL DEFAULT 0,
    updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS persona_pending_payloads (
    item_id         TEXT PRIMARY KEY REFERENCES persona_items(id) ON DELETE CASCADE,
    revision_id     TEXT NOT NULL,
    prompt_snapshot TEXT NOT NULL,
    persona_id      TEXT NOT NULL,
    created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

