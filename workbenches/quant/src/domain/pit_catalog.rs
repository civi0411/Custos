//! Point-in-Time Fundamentals, Survivorship-Free Universes & Phantom-Typed Fenced Execution Events
//!
//! Enforces three critical institutional Quant data invariants in Zero-I/O Rust types:
//! 1. Survivorship-bias-free [`UniverseSnapshot`] indexed by historical `snapshot_ts`.
//! 2. Bi-temporal [`FundamentalSnapshot`] (`period_end` vs `available_at`) preventing lookahead bias.
//! 3. Compile-time separation of [`PaperMode`] and [`LiveMode`] via Phantom Types on [`FencedExecutionEvent<M>`],
//!    using exact 12-decimal [`FixedDecimal`] arithmetic and monotonic `fencing_epoch` tokens.

use std::marker::PhantomData;

use custos_contracts::pipeline::{BiTemporalWindow, DataInvariant, FixedDecimal};
use custos_contracts::DomainError;
use serde::{Deserialize, Serialize};

use super::contracts::OrderSide;
use super::instrument::InstrumentKey;

/// Historical point-in-time index or sector universe membership snapshot (prevents survivorship bias).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UniverseSnapshot {
    pub universe_code: String,
    pub market: String,
    pub snapshot_ts: i64,
    pub symbols: Vec<String>,
    pub source: String,
}

impl UniverseSnapshot {
    pub fn new(
        universe_code: impl Into<String>,
        market: impl Into<String>,
        snapshot_ts: i64,
        mut symbols: Vec<String>,
        source: impl Into<String>,
    ) -> Result<Self, DomainError> {
        let code = universe_code.into().trim().to_ascii_lowercase();
        let market = market.into().trim().to_string();
        let source = source.into().trim().to_string();
        if code.is_empty() || market.is_empty() || symbols.is_empty() {
            return Err(DomainError::Validation(
                "UniverseSnapshot requires non-empty code, market, and at least one member symbol"
                    .into(),
            ));
        }
        for sym in &mut symbols {
            *sym = sym.trim().to_uppercase();
        }
        symbols.retain(|s| !s.is_empty());
        symbols.sort();
        symbols.dedup();
        Ok(Self {
            universe_code: code,
            market,
            snapshot_ts,
            symbols,
            source: if source.is_empty() {
                "public_snapshot".into()
            } else {
                source
            },
        })
    }
}

/// Bi-temporal fundamental / macro observation guarding backtests against filing-lag lookahead bias.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FundamentalSnapshot {
    pub instrument: InstrumentKey,
    pub window: BiTemporalWindow,
    pub revenue: Option<FixedDecimal>,
    pub net_income: Option<FixedDecimal>,
    pub book_value: Option<FixedDecimal>,
    pub market_cap: Option<FixedDecimal>,
    pub source: String,
    pub metadata_json: String,
}

impl FundamentalSnapshot {
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        instrument: InstrumentKey,
        period_end: i64,
        available_at: i64,
        revenue: Option<FixedDecimal>,
        net_income: Option<FixedDecimal>,
        book_value: Option<FixedDecimal>,
        market_cap: Option<FixedDecimal>,
        source: impl Into<String>,
        metadata_json: impl Into<String>,
    ) -> Result<Self, DomainError> {
        let window = BiTemporalWindow::try_new(period_end, available_at)?;
        let source = source.into().trim().to_string();
        if source.is_empty() {
            return Err(DomainError::Validation(
                "FundamentalSnapshot source cannot be empty".into(),
            ));
        }
        Ok(Self {
            instrument,
            window,
            revenue,
            net_income,
            book_value,
            market_cap,
            source,
            metadata_json: metadata_json.into(),
        })
    }

    #[inline]
    pub const fn is_visible_at(&self, as_of_ts: i64) -> bool {
        self.window.is_visible_at(as_of_ts)
    }
}

impl DataInvariant for FundamentalSnapshot {
    fn verify(&self) -> Result<(), DomainError> {
        self.window.verify()
    }
}

/// Compile-time Phantom Type marker preventing Paper and Live account cross-contamination.
pub trait ExecutionModeTag: Send + Sync + Clone + Copy + PartialEq + Eq + 'static {
    const MODE_NAME: &'static str;
}

/// Virtual / Paper simulation execution tag — compile-time barred from live venue settlement.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct PaperMode;

impl ExecutionModeTag for PaperMode {
    const MODE_NAME: &'static str = "paper";
}

/// Real capital / Live venue execution tag — requires valid [`custos_contracts::ExecutionPermit`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct LiveMode;

impl ExecutionModeTag for LiveMode {
    const MODE_NAME: &'static str = "live";
}

/// Exact-decimal, fenced, idempotent execution ledger event parameterized by `PaperMode` or `LiveMode`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FencedExecutionEvent<M: ExecutionModeTag> {
    pub event_key: String,
    pub instrument: InstrumentKey,
    pub client_order_id: String,
    pub fencing_epoch: u64,
    pub side: OrderSide,
    pub price: FixedDecimal,
    pub quantity: FixedDecimal,
    pub fee: FixedDecimal,
    pub fee_currency: String,
    pub occurred_at: i64,
    #[serde(skip)]
    _mode: PhantomData<M>,
}

impl<M: ExecutionModeTag> FencedExecutionEvent<M> {
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        event_key: impl Into<String>,
        instrument: InstrumentKey,
        client_order_id: impl Into<String>,
        fencing_epoch: u64,
        side: OrderSide,
        price: FixedDecimal,
        quantity: FixedDecimal,
        fee: FixedDecimal,
        fee_currency: impl Into<String>,
        occurred_at: i64,
    ) -> Result<Self, DomainError> {
        let event_key = event_key.into().trim().to_string();
        let client_order_id = client_order_id.into().trim().to_string();
        let fee_currency = fee_currency.into().trim().to_uppercase();
        if event_key.is_empty() || client_order_id.is_empty() {
            return Err(DomainError::Validation(
                "event_key and client_order_id must be non-empty".into(),
            ));
        }
        if fencing_epoch == 0 {
            return Err(DomainError::Validation("fencing_epoch must be >= 1".into()));
        }
        if price.is_zero() || price.is_negative() || quantity.is_zero() || quantity.is_negative() {
            return Err(DomainError::Validation(
                "Execution price and quantity must be strictly positive FixedDecimal values".into(),
            ));
        }
        if fee.is_negative() {
            return Err(DomainError::Validation(
                "Execution fee cannot be negative".into(),
            ));
        }
        Ok(Self {
            event_key,
            instrument,
            client_order_id,
            fencing_epoch,
            side,
            price,
            quantity,
            fee,
            fee_currency: if fee_currency.is_empty() {
                "USD".into()
            } else {
                fee_currency
            },
            occurred_at,
            _mode: PhantomData,
        })
    }

    pub const fn account_mode() -> &'static str {
        M::MODE_NAME
    }

    /// Exact gross notional (`price * quantity`) with zero floating-point drift.
    pub fn gross_notional(&self) -> Option<FixedDecimal> {
        self.price.checked_mul(self.quantity)
    }
}
