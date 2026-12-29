//! Core types and built-in strategy rules for the native backtest engine.

use super::backtest::BacktestTearsheet;
use super::review::TradeFillRecord;
use super::risk::ProtectionSpec;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct OhlcvBar {
    pub timestamp: i64,
    pub open: f64,
    pub high: f64,
    pub low: f64,
    pub close: f64,
    pub volume: f64,
}

impl OhlcvBar {
    pub fn new(timestamp: i64, open: f64, high: f64, low: f64, close: f64, volume: f64) -> Self {
        Self {
            timestamp,
            open,
            high,
            low,
            close,
            volume,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct BacktestConfig {
    pub initial_capital: f64,
    pub commission_rate: f64,
    pub slippage_bps: f64,
    pub leverage: f64,
    pub protection: Option<ProtectionSpec>,
}

impl Default for BacktestConfig {
    fn default() -> Self {
        Self {
            initial_capital: 100_000.0,
            commission_rate: 0.0005, // 5 bps
            slippage_bps: 2.0,       // 2 bps
            leverage: 1.0,
            protection: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub enum SignalAction {
    Hold,
    TargetPercent(f64),
    ClosePosition,
}

pub trait StrategyRule: Send + Sync {
    fn on_bar(&mut self, bar_idx: usize, history: &[OhlcvBar]) -> SignalAction;
}

/// Canonical Dual Moving Average trend-following strategy rule
#[derive(Debug, Clone)]
pub struct DualMovingAverageRule {
    pub fast_period: usize,
    pub slow_period: usize,
    pub target_pct: f64,
}

impl DualMovingAverageRule {
    pub fn new(fast_period: usize, slow_period: usize, target_pct: f64) -> Self {
        Self {
            fast_period: fast_period.max(1),
            slow_period: slow_period.max(fast_period + 1),
            target_pct: target_pct.clamp(0.0, 1.0),
        }
    }
}

impl StrategyRule for DualMovingAverageRule {
    fn on_bar(&mut self, bar_idx: usize, history: &[OhlcvBar]) -> SignalAction {
        if bar_idx < self.slow_period {
            return SignalAction::Hold;
        }

        let fast_slice = &history[bar_idx + 1 - self.fast_period..=bar_idx];
        let slow_slice = &history[bar_idx + 1 - self.slow_period..=bar_idx];

        let fast_sma: f64 =
            fast_slice.iter().map(|b| b.close).sum::<f64>() / self.fast_period as f64;
        let slow_sma: f64 =
            slow_slice.iter().map(|b| b.close).sum::<f64>() / self.slow_period as f64;

        if fast_sma > slow_sma {
            SignalAction::TargetPercent(self.target_pct)
        } else {
            SignalAction::TargetPercent(0.0)
        }
    }
}

#[derive(Debug, Clone)]
pub struct BacktestSimulationOutput {
    pub tearsheet: BacktestTearsheet,
    pub fills: Vec<TradeFillRecord>,
    pub period_returns: Vec<f64>,
}
