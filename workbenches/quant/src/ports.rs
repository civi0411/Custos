//! Zero-I/O Public Market Feed Port for the Quant Workbench.

use crate::services::OhlcvBarDto;
use async_trait::async_trait;
use custos_contracts::DomainError;
use serde::{Deserialize, Serialize};

/// Normalized historical OHLCV batch returned by an external market data adapter.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PublicMarketFeedBatch {
    pub symbol: String,
    pub timeframe: String,
    pub source: String,
    pub bars: Vec<OhlcvBarDto>,
}

/// Hexagonal port for retrieving public historical OHLCV bars without coupling
/// the Quant domain or workbench crate to an HTTP client.
#[async_trait]
pub trait PublicMarketFeedPort: Send + Sync {
    async fn fetch_public_bars(
        &self,
        symbol: &str,
        timeframe: &str,
        limit: usize,
    ) -> Result<PublicMarketFeedBatch, DomainError>;
}

/// Classifies whether an uppercase ticker represents a cryptocurrency pair.
pub fn is_crypto_market_symbol(symbol: &str) -> bool {
    matches!(symbol, "BTC-USD" | "ETH-USD" | "SOL-USD" | "BNB-USD")
        || symbol.ends_with("USDT")
        || symbol.ends_with("USDC")
        || symbol.ends_with("BUSD")
}
