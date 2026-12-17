-- Migration 0070: Custos Continuity Ledger (Additive, Zero-Footprint, Standalone-Safe)

CREATE TABLE IF NOT EXISTS continuity_workspace_keys (
    workspace_id         TEXT PRIMARY KEY,
    opaque_stream_id     TEXT NOT NULL UNIQUE,
    key_handle           BLOB NOT NULL,
    kdf_backend          TEXT NOT NULL CHECK (kdf_backend IN
                           ('keychain','dpapi','libsecret','argon2id_file','ephemeral')),
    policy_mode          TEXT NOT NULL DEFAULT 'airgap_only' CHECK (policy_mode IN
                           ('airgap_only','team_relay','public_relay')),
    relay_url            TEXT,
    current_epoch        INTEGER NOT NULL DEFAULT 0,
    recovery_verified_at INTEGER,
    created_at           INTEGER NOT NULL,
    rotated_at           INTEGER
);

CREATE TABLE IF NOT EXISTS continuity_epochs (
    workspace_id      TEXT NOT NULL,
    epoch             INTEGER NOT NULL,
    wrapped_epoch_key BLOB NOT NULL,
    wrap_nonce        BLOB NOT NULL,
    created_at        INTEGER NOT NULL,
    forgotten_at      INTEGER,
    PRIMARY KEY (workspace_id, epoch)
);

CREATE TABLE IF NOT EXISTS continuity_devices (
    device_id          TEXT PRIMARY KEY,
    workspace_id       TEXT NOT NULL,
    role               TEXT NOT NULL CHECK (role IN ('own_device','teammate')),
    holds_wrk_backup   INTEGER NOT NULL DEFAULT 0 CHECK (holds_wrk_backup IN (0,1)),
    pubkey_ed25519     BLOB NOT NULL,
    pubkey_x25519      BLOB NOT NULL,
    x25519_binding_sig BLOB NOT NULL,
    recipient_key_id   BLOB NOT NULL,
    label              TEXT,
    paired_at          INTEGER NOT NULL,
    last_seen_at       INTEGER,
    epoch_at_pair      INTEGER NOT NULL,
    status             TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','revoked','retired')),
    iroh_node_id       TEXT,
    revoked_at         INTEGER,
    UNIQUE (workspace_id, pubkey_ed25519)
);
CREATE INDEX IF NOT EXISTS idx_cont_devices_ws_status ON continuity_devices(workspace_id, status);
CREATE INDEX IF NOT EXISTS idx_cont_devices_key_id    ON continuity_devices(recipient_key_id);

CREATE TABLE IF NOT EXISTS continuity_bundles (
    bundle_hash        TEXT PRIMARY KEY,
    workspace_id       TEXT NOT NULL,
    opaque_stream_id   TEXT NOT NULL,
    session_id         TEXT,
    workbench          TEXT NOT NULL CHECK (workbench IN ('copilot','engineering','research','quant')),
    schema_version     INTEGER NOT NULL,
    size_bytes         INTEGER NOT NULL,
    epoch              INTEGER NOT NULL,
    parent_bundle_hash TEXT,
    source             TEXT NOT NULL CHECK (source IN ('export','import','relay','peer')),
    local_file_path    TEXT,
    status             TEXT NOT NULL DEFAULT 'available'
                         CHECK (status IN ('available','consumed','revoked','purged')),
    created_at         INTEGER NOT NULL,
    created_by_device  TEXT,
    FOREIGN KEY (created_by_device) REFERENCES continuity_devices(device_id)
);
CREATE INDEX IF NOT EXISTS idx_cont_bundles_ws     ON continuity_bundles(workspace_id, created_at);
CREATE INDEX IF NOT EXISTS idx_cont_bundles_stream ON continuity_bundles(opaque_stream_id, created_at);
CREATE INDEX IF NOT EXISTS idx_cont_bundles_parent ON continuity_bundles(parent_bundle_hash);

CREATE TABLE IF NOT EXISTS continuity_grants (
    grant_id            TEXT PRIMARY KEY,
    bundle_hash         TEXT NOT NULL,
    recipient_key_id    BLOB NOT NULL,
    recipient_device    TEXT,
    ephemeral_pk_x25519 BLOB NOT NULL,
    wrap_nonce          BLOB NOT NULL,
    wrapped_bundle_key  BLOB NOT NULL,
    capability_mask     INTEGER NOT NULL,
    epoch               INTEGER NOT NULL,
    expires_at          INTEGER NOT NULL,
    revoked_at          INTEGER,
    hard_purged_at      INTEGER,
    created_at          INTEGER NOT NULL,
    FOREIGN KEY (bundle_hash) REFERENCES continuity_bundles(bundle_hash),
    FOREIGN KEY (recipient_device) REFERENCES continuity_devices(device_id)
);
CREATE INDEX IF NOT EXISTS idx_cont_grants_bundle    ON continuity_grants(bundle_hash);
CREATE INDEX IF NOT EXISTS idx_cont_grants_recipient ON continuity_grants(recipient_key_id);

CREATE TABLE IF NOT EXISTS continuity_relay_ops (
    op_id        INTEGER PRIMARY KEY AUTOINCREMENT,
    workspace_id TEXT NOT NULL,
    op_kind      TEXT NOT NULL CHECK (op_kind IN
                   ('export','import','put','get','grant','revoke','hard_purge','secret_blocked','sse_sub')),
    bundle_hash  TEXT,
    grant_id     TEXT,
    device_id    TEXT,
    permit_id    TEXT,
    timestamp    INTEGER NOT NULL,
    success      INTEGER NOT NULL CHECK (success IN (0,1)),
    error_kind   TEXT,
    detail       TEXT
);
CREATE INDEX IF NOT EXISTS idx_cont_relay_ops_ws_ts ON continuity_relay_ops(workspace_id, timestamp);

CREATE TABLE IF NOT EXISTS continuity_mailbox_cursors (
    device_id       TEXT PRIMARY KEY,
    last_seen_seq   INTEGER NOT NULL DEFAULT 0,
    updated_at      INTEGER NOT NULL,
    FOREIGN KEY (device_id) REFERENCES continuity_devices(device_id)
);
