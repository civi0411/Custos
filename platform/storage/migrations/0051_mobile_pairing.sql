-- Mobile QR Pairing host epoch state & paired devices (single-writer WAL).
CREATE TABLE IF NOT EXISTS mobile_pairing_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    host_id TEXT NOT NULL,
    host_pk_hex TEXT NOT NULL,
    authority_epoch INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS mobile_paired_devices (
    device_id TEXT PRIMARY KEY,
    device_name TEXT NOT NULL,
    public_key_hex TEXT NOT NULL,
    device_token_hash TEXT NOT NULL,
    push_token TEXT,
    paired_at INTEGER NOT NULL,
    authority_epoch INTEGER NOT NULL,
    revoked INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_mobile_paired_devices_token_hash
    ON mobile_paired_devices (device_token_hash, revoked);

