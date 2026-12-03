-- Positions are owned by the Task that created their fills. Legacy rows cannot
-- be assigned safely because earlier schemas merged them across Tasks.
BEGIN IMMEDIATE;
ALTER TABLE quant_positions RENAME TO quant_positions_legacy_scope;

CREATE TABLE quant_positions (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL,
    strategy_id TEXT NOT NULL,
    symbol TEXT NOT NULL,
    market TEXT NOT NULL DEFAULT 'USStock',
    direction TEXT NOT NULL,
    quantity REAL NOT NULL,
    avg_entry_price REAL NOT NULL,
    realized_pnl REAL NOT NULL DEFAULT 0.0,
    updated_at INTEGER NOT NULL,
    UNIQUE(task_id, strategy_id, symbol, direction)
);

-- Empty task_id marks historical ownership as unknown; scoped reads exclude it.
INSERT INTO quant_positions (
    id, task_id, strategy_id, symbol, market, direction, quantity,
    avg_entry_price, realized_pnl, updated_at
)
SELECT
    id, '', strategy_id, symbol, market, direction, quantity,
    avg_entry_price, realized_pnl, updated_at
FROM quant_positions_legacy_scope;

DROP TABLE quant_positions_legacy_scope;
CREATE INDEX idx_quant_positions_strategy ON quant_positions(strategy_id);
CREATE INDEX idx_quant_positions_task_strategy ON quant_positions(task_id, strategy_id);
CREATE INDEX IF NOT EXISTS idx_quant_fills_task_strategy_time ON quant_fills(task_id, strategy_id, timestamp);
COMMIT;
