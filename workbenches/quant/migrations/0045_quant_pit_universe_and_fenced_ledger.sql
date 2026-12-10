-- Isolated Quant Workbench Schema Extension (Wave 3)
-- Applied strictly to `wb_quant.sqlite` when the 'quant' workbench is activated.
-- Enforces survivorship-bias-free universe snapshots, bi-temporal fundamental filing lag,
-- and exact-decimal fenced execution events separating 'paper' and 'live' accounts.

CREATE TABLE IF NOT EXISTS quant_universe_snapshots (
    universe_code   TEXT NOT NULL,
    market          TEXT NOT NULL,
    snapshot_ts     INTEGER NOT NULL,
    symbols_json    TEXT NOT NULL,
    source          TEXT NOT NULL DEFAULT 'public_snapshot',
    PRIMARY KEY (universe_code, snapshot_ts),
    CHECK (length(universe_code) > 0 AND length(market) > 0)
);

CREATE INDEX IF NOT EXISTS idx_quant_universe_pit
    ON quant_universe_snapshots (universe_code, snapshot_ts DESC);

CREATE TABLE IF NOT EXISTS quant_fundamental_snapshots (
    venue               TEXT NOT NULL,
    market_kind         TEXT NOT NULL,
    asset_class         TEXT NOT NULL,
    venue_instrument_id TEXT NOT NULL,
    canonical_symbol    TEXT NOT NULL,
    period_end          INTEGER NOT NULL,
    available_at        INTEGER NOT NULL,
    revenue_scaled      TEXT,
    net_income_scaled   TEXT,
    book_value_scaled   TEXT,
    market_cap_scaled   TEXT,
    source              TEXT NOT NULL,
    metadata_json       TEXT NOT NULL DEFAULT '{}',
    CHECK (available_at >= period_end),
    UNIQUE (venue, market_kind, canonical_symbol, period_end, available_at, source)
);

CREATE INDEX IF NOT EXISTS idx_quant_fundamentals_pit
    ON quant_fundamental_snapshots (venue, market_kind, canonical_symbol, available_at, period_end);

CREATE TABLE IF NOT EXISTS quant_fenced_execution_events (
    event_key           TEXT PRIMARY KEY,
    venue               TEXT NOT NULL,
    market_kind         TEXT NOT NULL,
    asset_class         TEXT NOT NULL,
    venue_instrument_id TEXT NOT NULL,
    canonical_symbol    TEXT NOT NULL,
    account_mode        TEXT NOT NULL CHECK (account_mode IN ('paper', 'live')),
    client_order_id     TEXT NOT NULL,
    fencing_epoch       INTEGER NOT NULL CHECK (fencing_epoch >= 1),
    side                TEXT NOT NULL CHECK (side IN ('buy', 'sell')),
    price_scaled        TEXT NOT NULL,
    quantity_scaled     TEXT NOT NULL,
    fee_scaled          TEXT NOT NULL,
    fee_currency        TEXT NOT NULL,
    occurred_at         INTEGER NOT NULL,
    UNIQUE (venue, account_mode, client_order_id)
);

CREATE INDEX IF NOT EXISTS idx_quant_fenced_exec_account_epoch
    ON quant_fenced_execution_events (venue, account_mode, fencing_epoch DESC);
