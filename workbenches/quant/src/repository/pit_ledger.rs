//! Point-in-Time Universe, Bi-Temporal Fundamentals & Fenced Execution Persistence (`wb_quant.sqlite`)

use std::str::FromStr;

use custos_contracts::pipeline::{BiTemporalWindow, FixedDecimal};
use custos_contracts::DomainError;
use rusqlite::{params, OptionalExtension};

use super::QuantRepository;
use crate::domain::{
    ExecutionModeTag, FencedExecutionEvent, FundamentalSnapshot, InstrumentKey, OrderSide,
    UniverseSnapshot,
};

impl QuantRepository {
    /// Persists a historical universe membership snapshot for survivorship-bias-free backtests.
    pub fn save_universe_snapshot(&self, snapshot: &UniverseSnapshot) -> Result<(), DomainError> {
        let conn = self.lock_db()?;
        let symbols_json = serde_json::to_string(&snapshot.symbols)
            .map_err(|e| DomainError::Validation(format!("Serialize universe symbols: {e}")))?;
        conn.execute(
            "INSERT OR REPLACE INTO quant_universe_snapshots \
             (universe_code, market, snapshot_ts, symbols_json, source) \
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                snapshot.universe_code,
                snapshot.market,
                snapshot.snapshot_ts,
                symbols_json,
                snapshot.source,
            ],
        )
        .map_err(|e| DomainError::Validation(format!("Save universe snapshot failed: {e}")))?;
        Ok(())
    }

    /// Resolves the active universe membership as of `as_of_ts` (`snapshot_ts <= as_of_ts`).
    pub fn get_universe_as_of(
        &self,
        universe_code: &str,
        as_of_ts: i64,
    ) -> Result<Option<UniverseSnapshot>, DomainError> {
        let conn = self.lock_db()?;
        let code = universe_code.trim().to_ascii_lowercase();
        conn.query_row(
            "SELECT universe_code, market, snapshot_ts, symbols_json, source \
             FROM quant_universe_snapshots \
             WHERE universe_code = ?1 AND snapshot_ts <= ?2 \
             ORDER BY snapshot_ts DESC LIMIT 1",
            params![code, as_of_ts],
            |row| {
                let raw_syms: String = row.get(3)?;
                let symbols: Vec<String> = serde_json::from_str(&raw_syms).unwrap_or_default();
                Ok(UniverseSnapshot {
                    universe_code: row.get(0)?,
                    market: row.get(1)?,
                    snapshot_ts: row.get(2)?,
                    symbols,
                    source: row.get(4)?,
                })
            },
        )
        .optional()
        .map_err(|e| DomainError::Validation(format!("Query universe snapshot failed: {e}")))
    }

    /// Persists a bi-temporal fundamental snapshot (`CHECK (available_at >= period_end)` enforced by SQLite).
    pub fn save_fundamental_snapshot(&self, snap: &FundamentalSnapshot) -> Result<(), DomainError> {
        let conn = self.lock_db()?;
        conn.execute(
            "INSERT OR REPLACE INTO quant_fundamental_snapshots (
                venue, market_kind, asset_class, venue_instrument_id, canonical_symbol,
                period_end, available_at, revenue_scaled, net_income_scaled,
                book_value_scaled, market_cap_scaled, source, metadata_json
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
            params![
                snap.instrument.venue,
                snap.instrument.market_kind.as_str(),
                snap.instrument.asset_class,
                snap.instrument.venue_instrument_id,
                snap.instrument.canonical_symbol,
                snap.window.valid_at,
                snap.window.available_at,
                snap.revenue.map(|v| v.to_canonical_string()),
                snap.net_income.map(|v| v.to_canonical_string()),
                snap.book_value.map(|v| v.to_canonical_string()),
                snap.market_cap.map(|v| v.to_canonical_string()),
                snap.source,
                snap.metadata_json,
            ],
        )
        .map_err(|e| DomainError::Validation(format!("Save fundamental snapshot failed: {e}")))?;
        Ok(())
    }

    /// Queries strictly point-in-time fundamental snapshots where `available_at <= as_of_ts` (zero lookahead).
    pub fn list_fundamentals_pit(
        &self,
        instrument: &InstrumentKey,
        as_of_ts: i64,
    ) -> Result<Vec<FundamentalSnapshot>, DomainError> {
        let conn = self.lock_db()?;
        let mut stmt = conn
            .prepare(
                "SELECT period_end, available_at, revenue_scaled, net_income_scaled, \
                        book_value_scaled, market_cap_scaled, source, metadata_json \
                 FROM quant_fundamental_snapshots \
                 WHERE venue = ?1 AND market_kind = ?2 AND canonical_symbol = ?3 \
                   AND available_at <= ?4 \
                 ORDER BY period_end ASC, available_at ASC",
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        let parse_opt_dec = |opt: Option<String>| -> Option<FixedDecimal> {
            opt.and_then(|s| FixedDecimal::from_str(&s).ok())
        };

        let rows = stmt
            .query_map(
                params![
                    instrument.venue,
                    instrument.market_kind.as_str(),
                    instrument.canonical_symbol,
                    as_of_ts
                ],
                |row| {
                    let period_end: i64 = row.get(0)?;
                    let available_at: i64 = row.get(1)?;
                    Ok(FundamentalSnapshot {
                        instrument: instrument.clone(),
                        window: BiTemporalWindow {
                            valid_at: period_end,
                            available_at,
                        },
                        revenue: parse_opt_dec(row.get(2)?),
                        net_income: parse_opt_dec(row.get(3)?),
                        book_value: parse_opt_dec(row.get(4)?),
                        market_cap: parse_opt_dec(row.get(5)?),
                        source: row.get(6)?,
                        metadata_json: row.get(7)?,
                    })
                },
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        Ok(rows)
    }

    /// Appends a phantom-typed (`PaperMode` or `LiveMode`) fenced execution event.
    /// Rejects stale fencing epochs (`event.fencing_epoch < highest_recorded_epoch`) and duplicate `client_order_id`s.
    pub fn append_fenced_execution_event<M: ExecutionModeTag>(
        &self,
        event: &FencedExecutionEvent<M>,
    ) -> Result<(), DomainError> {
        let mut conn = self.lock_db()?;
        let tx = conn
            .transaction()
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        let max_epoch: i64 = tx
            .query_row(
                "SELECT COALESCE(MAX(fencing_epoch), 0) FROM quant_fenced_execution_events \
                 WHERE venue = ?1 AND account_mode = ?2",
                params![event.instrument.venue, M::MODE_NAME],
                |r| r.get(0),
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        if (event.fencing_epoch as i64) < max_epoch {
            return Err(DomainError::Validation(format!(
                "stale_fencing_epoch: event epoch {} < active epoch {} for {}:{}",
                event.fencing_epoch,
                max_epoch,
                event.instrument.venue,
                M::MODE_NAME
            )));
        }

        let side_str = match event.side {
            OrderSide::Buy => "buy",
            OrderSide::Sell => "sell",
        };

        tx.execute(
            "INSERT INTO quant_fenced_execution_events (
                event_key, venue, market_kind, asset_class, venue_instrument_id,
                canonical_symbol, account_mode, client_order_id, fencing_epoch,
                side, price_scaled, quantity_scaled, fee_scaled, fee_currency, occurred_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
            params![
                event.event_key,
                event.instrument.venue,
                event.instrument.market_kind.as_str(),
                event.instrument.asset_class,
                event.instrument.venue_instrument_id,
                event.instrument.canonical_symbol,
                M::MODE_NAME,
                event.client_order_id,
                event.fencing_epoch as i64,
                side_str,
                event.price.to_canonical_string(),
                event.quantity.to_canonical_string(),
                event.fee.to_canonical_string(),
                event.fee_currency,
                event.occurred_at,
            ],
        )
        .map_err(|e| {
            DomainError::Validation(format!(
                "idempotency_or_constraint_rejected: failed recording execution event '{}': {e}",
                event.client_order_id
            ))
        })?;

        tx.commit()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(())
    }

    /// Counts recorded execution events strictly within the compile-time selected `M` (`PaperMode` or `LiveMode`).
    pub fn count_fenced_execution_events<M: ExecutionModeTag>(
        &self,
        venue: &str,
    ) -> Result<u64, DomainError> {
        let conn = self.lock_db()?;
        let count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM quant_fenced_execution_events WHERE venue = ?1 AND account_mode = ?2",
                params![venue.trim().to_ascii_lowercase(), M::MODE_NAME],
                |r| r.get(0),
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(count.max(0) as u64)
    }
}
