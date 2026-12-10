//! Ordered Price-Level Trigger Index (Zero-I/O, $O(\log N + K)$)
//!
//! Replaces O(N_strategies) per-second polling loops with an ordered `BTreeMap<FixedDecimal, Vec<...>>`
//! partitioned by 5-part `InstrumentKey`. When a market tick moves `prev_price -> next_price`,
//! only triggers crossed inside that exact interval are awakened.

use std::collections::{BTreeMap, HashMap};

use custos_contracts::pipeline::FixedDecimal;
use custos_contracts::DomainError;
use serde::{Deserialize, Serialize};

use super::instrument::InstrumentKey;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PriceLevelKind {
    BuyLimit,
    SellLimit,
    StopLoss,
    TakeProfit,
    GridBuy,
    GridSell,
}

impl PriceLevelKind {
    /// Returns true if the level fires when price crosses downward (`next <= level`),
    /// false if it fires when price crosses upward (`next >= level`).
    pub const fn fires_on_downward_cross(self) -> bool {
        matches!(self, Self::BuyLimit | Self::StopLoss | Self::GridBuy)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PriceLevelTrigger {
    pub trigger_id: String,
    pub strategy_id: String,
    pub kind: PriceLevelKind,
    pub trigger_price: FixedDecimal,
    pub quantity: FixedDecimal,
    pub fencing_epoch: u64,
}

#[derive(Debug, Default)]
struct InstrumentBook {
    downward: BTreeMap<FixedDecimal, Vec<PriceLevelTrigger>>,
    upward: BTreeMap<FixedDecimal, Vec<PriceLevelTrigger>>,
}

/// Ephemeral in-memory price-level index keyed by canonical 5-part `InstrumentKey`.
/// Instantiated lazily when Quant is enabled and dropped completely on disable/uninstall (0 RAM).
#[derive(Debug, Default)]
pub struct OrderedPriceLevelIndex {
    books: HashMap<String, InstrumentBook>,
}

impl OrderedPriceLevelIndex {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn register_trigger(
        &mut self,
        instrument: &InstrumentKey,
        trigger: PriceLevelTrigger,
    ) -> Result<(), DomainError> {
        if trigger.trigger_id.trim().is_empty() || trigger.strategy_id.trim().is_empty() {
            return Err(DomainError::Validation(
                "PriceLevelTrigger requires non-empty trigger_id and strategy_id".into(),
            ));
        }
        if trigger.trigger_price.is_zero() || trigger.trigger_price.is_negative() {
            return Err(DomainError::Validation(
                "trigger_price must be strictly positive FixedDecimal".into(),
            ));
        }
        if trigger.quantity.is_zero() || trigger.quantity.is_negative() {
            return Err(DomainError::Validation(
                "quantity must be strictly positive FixedDecimal".into(),
            ));
        }
        let book = self.books.entry(instrument.canonical_id()).or_default();
        let tree = if trigger.kind.fires_on_downward_cross() {
            &mut book.downward
        } else {
            &mut book.upward
        };
        let slot = tree.entry(trigger.trigger_price).or_default();
        slot.retain(|existing| existing.trigger_id != trigger.trigger_id);
        slot.push(trigger);
        Ok(())
    }

    /// Evaluates a price tick (`prev_price -> next_price`) and drains all crossed triggers in $O(\log N + K)$.
    pub fn match_and_drain_crossed(
        &mut self,
        instrument: &InstrumentKey,
        prev_price: FixedDecimal,
        next_price: FixedDecimal,
    ) -> Vec<PriceLevelTrigger> {
        let key = instrument.canonical_id();
        let Some(book) = self.books.get_mut(&key) else {
            return Vec::new();
        };

        let mut fired = Vec::new();
        if next_price <= prev_price {
            // Downward move (including gap-through): fire all downward triggers with `level >= next_price`
            let crossed_keys: Vec<FixedDecimal> =
                book.downward.range(next_price..).map(|(k, _)| *k).collect();
            for price in crossed_keys {
                if let Some(mut list) = book.downward.remove(&price) {
                    fired.append(&mut list);
                }
            }
        }
        if next_price >= prev_price {
            // Upward move (including gap-through): fire all upward triggers with `level <= next_price`
            let crossed_keys: Vec<FixedDecimal> =
                book.upward.range(..=next_price).map(|(k, _)| *k).collect();
            for price in crossed_keys {
                if let Some(mut list) = book.upward.remove(&price) {
                    fired.append(&mut list);
                }
            }
        }
        fired
    }

    pub fn remove_strategy(&mut self, strategy_id: &str) -> usize {
        let mut removed = 0usize;
        for book in self.books.values_mut() {
            for tree in [&mut book.downward, &mut book.upward] {
                for list in tree.values_mut() {
                    let before = list.len();
                    list.retain(|t| t.strategy_id != strategy_id);
                    removed += before.saturating_sub(list.len());
                }
                tree.retain(|_, list| !list.is_empty());
            }
        }
        self.books
            .retain(|_, b| !b.downward.is_empty() || !b.upward.is_empty());
        removed
    }

    pub fn total_levels(&self) -> usize {
        self.books
            .values()
            .map(|b| {
                b.downward.values().map(Vec::len).sum::<usize>()
                    + b.upward.values().map(Vec::len).sum::<usize>()
            })
            .sum()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::VenueMarketKind;
    use std::str::FromStr;

    #[test]
    fn ordered_price_level_index_wakes_only_crossed_levels() {
        let btc = InstrumentKey::new(
            "binance",
            VenueMarketKind::PerpSwap,
            "crypto",
            "BTCUSDT",
            "BTC/USDT",
        )
        .unwrap();
        let mut idx = OrderedPriceLevelIndex::new();
        idx.register_trigger(
            &btc,
            PriceLevelTrigger {
                trigger_id: "sl_1".into(),
                strategy_id: "s1".into(),
                kind: PriceLevelKind::StopLoss,
                trigger_price: FixedDecimal::from_str("65000.0").unwrap(),
                quantity: FixedDecimal::from_str("0.5").unwrap(),
                fencing_epoch: 1,
            },
        )
        .unwrap();
        idx.register_trigger(
            &btc,
            PriceLevelTrigger {
                trigger_id: "tp_1".into(),
                strategy_id: "s1".into(),
                kind: PriceLevelKind::TakeProfit,
                trigger_price: FixedDecimal::from_str("72000.0").unwrap(),
                quantity: FixedDecimal::from_str("0.5").unwrap(),
                fencing_epoch: 1,
            },
        )
        .unwrap();
        idx.register_trigger(
            &btc,
            PriceLevelTrigger {
                trigger_id: "tp_far".into(),
                strategy_id: "s2".into(),
                kind: PriceLevelKind::TakeProfit,
                trigger_price: FixedDecimal::from_str("90000.0").unwrap(),
                quantity: FixedDecimal::from_str("1.0").unwrap(),
                fencing_epoch: 1,
            },
        )
        .unwrap();

        // Tick 70,000 -> 73,000 fires ONLY tp_1 (leaves sl_1 and tp_far untouched)
        let fired = idx.match_and_drain_crossed(
            &btc,
            FixedDecimal::from_str("70000.0").unwrap(),
            FixedDecimal::from_str("73000.0").unwrap(),
        );
        assert_eq!(fired.len(), 1);
        assert_eq!(fired[0].trigger_id, "tp_1");
        assert_eq!(idx.total_levels(), 2);
    }
}
