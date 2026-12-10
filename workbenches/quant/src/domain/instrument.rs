//! Canonical 5-Part Market Instrument Identity (Zero-I/O)
//!
//! Prevents cross-venue and spot-vs-perpetual price domain collisions:
//! `binance:spot:crypto:BTCUSDT:BTC/USDT` != `binance:perp_swap:crypto:BTCUSDT:BTC/USDT`
//! != `bybit:perp_swap:crypto:BTCUSDT:BTC/USDT`.

use custos_contracts::DomainError;
use serde::{Deserialize, Serialize};
use std::fmt;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum VenueMarketKind {
    Spot,
    PerpSwap,
    Futures,
    UsEquity,
    HkEquity,
    CnEquity,
    Forex,
    Moex,
}

impl VenueMarketKind {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Spot => "spot",
            Self::PerpSwap => "perp_swap",
            Self::Futures => "futures",
            Self::UsEquity => "us_equity",
            Self::HkEquity => "hk_equity",
            Self::CnEquity => "cn_equity",
            Self::Forex => "forex",
            Self::Moex => "moex",
        }
    }

    pub fn from_str_strict(raw: &str) -> Result<Self, DomainError> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "spot" => Ok(Self::Spot),
            "perp_swap" | "swap" | "perp" | "perpetual" => Ok(Self::PerpSwap),
            "futures" | "future" => Ok(Self::Futures),
            "us_equity" | "usstock" | "us_stock" => Ok(Self::UsEquity),
            "hk_equity" | "hkstock" | "hk_stock" => Ok(Self::HkEquity),
            "cn_equity" | "cnstock" | "cn_stock" | "ashare" => Ok(Self::CnEquity),
            "forex" | "fx" => Ok(Self::Forex),
            "moex" => Ok(Self::Moex),
            other => Err(DomainError::Validation(format!(
                "Explicit market kind required; unknown market kind '{other}'"
            ))),
        }
    }
}

/// Canonical 5-part instrument identifier.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct InstrumentKey {
    pub venue: String,
    pub market_kind: VenueMarketKind,
    pub asset_class: String,
    pub venue_instrument_id: String,
    pub canonical_symbol: String,
}

impl InstrumentKey {
    pub fn new(
        venue: impl Into<String>,
        market_kind: VenueMarketKind,
        asset_class: impl Into<String>,
        venue_instrument_id: impl Into<String>,
        canonical_symbol: impl Into<String>,
    ) -> Result<Self, DomainError> {
        let venue = venue.into().trim().to_ascii_lowercase();
        let asset_class = asset_class.into().trim().to_ascii_lowercase();
        let venue_instrument_id = venue_instrument_id.into().trim().to_string();
        let canonical_symbol = canonical_symbol.into().trim().to_uppercase();

        if venue.is_empty()
            || asset_class.is_empty()
            || venue_instrument_id.is_empty()
            || canonical_symbol.is_empty()
        {
            return Err(DomainError::Validation(
                "All 5 InstrumentKey components must be non-empty".into(),
            ));
        }
        if venue.contains(':') || asset_class.contains(':') || venue_instrument_id.contains(':') {
            return Err(DomainError::Validation(
                "InstrumentKey components cannot contain ':' separator".into(),
            ));
        }

        Ok(Self {
            venue,
            market_kind,
            asset_class,
            venue_instrument_id,
            canonical_symbol,
        })
    }

    /// Deterministic cache and subscription key guaranteeing zero cross-domain price reuse.
    pub fn canonical_id(&self) -> String {
        format!(
            "{}:{}:{}:{}:{}",
            self.venue,
            self.market_kind.as_str(),
            self.asset_class,
            self.venue_instrument_id,
            self.canonical_symbol
        )
    }
}

impl fmt::Display for InstrumentKey {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.canonical_id())
    }
}
