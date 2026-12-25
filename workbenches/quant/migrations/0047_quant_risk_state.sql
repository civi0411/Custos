-- Durable Quant pre-trade risk state & emergency kill-switch (survives daemon restarts).
CREATE TABLE IF NOT EXISTS quant_risk_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    kill_switch_active INTEGER NOT NULL DEFAULT 0,
    reason TEXT,
    triggered_by TEXT,
    triggered_at INTEGER,
    updated_at INTEGER NOT NULL
);

INSERT OR IGNORE INTO quant_risk_state (id, kill_switch_active, updated_at)
VALUES (1, 0, strftime('%s', 'now'));
