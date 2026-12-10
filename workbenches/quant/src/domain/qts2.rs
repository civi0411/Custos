//! Quant Data Pod — `QTS2` Monthly Partitioned Columnar Time-Series Strips
//!
//! Zero-I/O, exact 12-decimal `FixedDecimal` (`i128`) OHLCV columnar shard format
//! partitioned by `<venue>/<symbol>/<timeframe>/<YYYY-MM>.qts2` with zone-map skipping
//! (`min_ts`, `max_ts`) and column projection pushdown (`COL_TS | COL_CLOSE | COL_VOL`).

use custos_contracts::pipeline::FixedDecimal;
use custos_contracts::DomainError;
use serde::{Deserialize, Serialize};

const QTS2_MAGIC: &[u8; 4] = b"QTS2";

pub const QTS2_COL_TS: u8 = 1 << 0;
pub const QTS2_COL_OPEN: u8 = 1 << 1;
pub const QTS2_COL_HIGH: u8 = 1 << 2;
pub const QTS2_COL_LOW: u8 = 1 << 3;
pub const QTS2_COL_CLOSE: u8 = 1 << 4;
pub const QTS2_COL_VOLUME: u8 = 1 << 5;
pub const QTS2_COL_ALL: u8 = 0x3F;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Qts2ZoneMap {
    pub row_count: u64,
    pub min_ts_ms: i64,
    pub max_ts_ms: i64,
}

impl Qts2ZoneMap {
    /// Returns true if this monthly shard overlaps `[start_ts_ms, end_ts_ms]`.
    pub const fn overlaps(&self, start_ts_ms: i64, end_ts_ms: i64) -> bool {
        self.row_count > 0 && self.max_ts_ms >= start_ts_ms && self.min_ts_ms <= end_ts_ms
    }
}

/// Contiguous columnar OHLCV shard stored at `market_series/<venue>/<symbol>/<tf>/<YYYY-MM>.qts2`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Qts2Shard {
    pub ts_ms: Vec<i64>,
    pub open: Vec<i128>,
    pub high: Vec<i128>,
    pub low: Vec<i128>,
    pub close: Vec<i128>,
    pub volume: Vec<i128>,
}

impl Qts2Shard {
    pub fn partition_rel_path(venue: &str, symbol: &str, timeframe: &str, yyyy_mm: &str) -> String {
        let clean = |s: &str| {
            s.trim()
                .to_ascii_lowercase()
                .chars()
                .map(|c| {
                    if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                        c
                    } else {
                        '_'
                    }
                })
                .collect::<String>()
        };
        format!(
            "market_series/{}/{}/{}/{}.qts2",
            clean(venue),
            clean(symbol),
            clean(timeframe),
            clean(yyyy_mm)
        )
    }

    pub fn append_bar(
        &mut self,
        ts_ms: i64,
        open: FixedDecimal,
        high: FixedDecimal,
        low: FixedDecimal,
        close: FixedDecimal,
        volume: FixedDecimal,
    ) -> Result<(), DomainError> {
        if let Some(&last_ts) = self.ts_ms.last() {
            if ts_ms < last_ts {
                return Err(DomainError::Validation(format!(
                    "QTS2 append requires monotonic timestamp ({ts_ms} < {last_ts})"
                )));
            }
            if ts_ms == last_ts {
                let i = self.ts_ms.len() - 1;
                self.open[i] = open.raw_scaled();
                self.high[i] = high.raw_scaled();
                self.low[i] = low.raw_scaled();
                self.close[i] = close.raw_scaled();
                self.volume[i] = volume.raw_scaled();
                return Ok(());
            }
        }
        self.ts_ms.push(ts_ms);
        self.open.push(open.raw_scaled());
        self.high.push(high.raw_scaled());
        self.low.push(low.raw_scaled());
        self.close.push(close.raw_scaled());
        self.volume.push(volume.raw_scaled());
        Ok(())
    }

    pub fn zone_map(&self) -> Qts2ZoneMap {
        Qts2ZoneMap {
            row_count: self.ts_ms.len() as u64,
            min_ts_ms: self.ts_ms.first().copied().unwrap_or(0),
            max_ts_ms: self.ts_ms.last().copied().unwrap_or(0),
        }
    }

    /// Reads only the 28-byte header zone-map in O(1) without touching column bytes.
    pub fn inspect_zone_map(bytes: &[u8]) -> Result<Qts2ZoneMap, DomainError> {
        if bytes.len() < 28 || &bytes[0..4] != QTS2_MAGIC {
            return Err(DomainError::Validation("Invalid QTS2 header magic".into()));
        }
        let row_count = u64::from_le_bytes(
            bytes[4..12]
                .try_into()
                .map_err(|_| DomainError::Validation("Corrupt QTS2 row_count".into()))?,
        );
        let min_ts_ms = i64::from_le_bytes(
            bytes[12..20]
                .try_into()
                .map_err(|_| DomainError::Validation("Corrupt QTS2 min_ts".into()))?,
        );
        let max_ts_ms = i64::from_le_bytes(
            bytes[20..28]
                .try_into()
                .map_err(|_| DomainError::Validation("Corrupt QTS2 max_ts".into()))?,
        );
        Ok(Qts2ZoneMap {
            row_count,
            min_ts_ms,
            max_ts_ms,
        })
    }

    /// Encodes all 6 contiguous columns with deterministic byte layout for projection seeks.
    pub fn encode_qts2(&self) -> Vec<u8> {
        let n = self.ts_ms.len();
        let zm = self.zone_map();
        let mut buf = Vec::with_capacity(28 + n * (8 + 5 * 16));
        buf.extend_from_slice(QTS2_MAGIC);
        buf.extend_from_slice(&zm.row_count.to_le_bytes());
        buf.extend_from_slice(&zm.min_ts_ms.to_le_bytes());
        buf.extend_from_slice(&zm.max_ts_ms.to_le_bytes());
        for &t in &self.ts_ms {
            buf.extend_from_slice(&t.to_le_bytes());
        }
        for col in [&self.open, &self.high, &self.low, &self.close, &self.volume] {
            for &v in col {
                buf.extend_from_slice(&v.to_le_bytes());
            }
        }
        buf
    }

    /// Projection-pushdown decoder: skips shards outside `range_ms` and decodes ONLY columns in `col_mask`.
    pub fn decode_projected(
        bytes: &[u8],
        range_ms: Option<(i64, i64)>,
        col_mask: u8,
    ) -> Result<Option<Self>, DomainError> {
        let zm = Self::inspect_zone_map(bytes)?;
        if let Some((start, end)) = range_ms {
            if !zm.overlaps(start, end) {
                return Ok(None);
            }
        }
        let n = zm.row_count as usize;
        let expected_len = 28usize
            .checked_add(n.saturating_mul(8 + 5 * 16))
            .ok_or_else(|| DomainError::Validation("QTS2 size overflow".into()))?;
        if bytes.len() < expected_len {
            return Err(DomainError::Validation("Truncated QTS2 payload".into()));
        }
        let ts_off = 28;
        let open_off = ts_off + n * 8;
        let high_off = open_off + n * 16;
        let low_off = high_off + n * 16;
        let close_off = low_off + n * 16;
        let vol_off = close_off + n * 16;

        let read_i64_col = |off: usize| -> Vec<i64> {
            let mut v = Vec::with_capacity(n);
            for i in 0..n {
                let p = off + i * 8;
                v.push(i64::from_le_bytes([
                    bytes[p],
                    bytes[p + 1],
                    bytes[p + 2],
                    bytes[p + 3],
                    bytes[p + 4],
                    bytes[p + 5],
                    bytes[p + 6],
                    bytes[p + 7],
                ]));
            }
            v
        };
        let read_i128_col = |off: usize| -> Vec<i128> {
            let mut v = Vec::with_capacity(n);
            for i in 0..n {
                let p = off + i * 16;
                let mut arr = [0u8; 16];
                arr.copy_from_slice(&bytes[p..p + 16]);
                v.push(i128::from_le_bytes(arr));
            }
            v
        };

        Ok(Some(Self {
            ts_ms: if col_mask & QTS2_COL_TS != 0 {
                read_i64_col(ts_off)
            } else {
                Vec::new()
            },
            open: if col_mask & QTS2_COL_OPEN != 0 {
                read_i128_col(open_off)
            } else {
                Vec::new()
            },
            high: if col_mask & QTS2_COL_HIGH != 0 {
                read_i128_col(high_off)
            } else {
                Vec::new()
            },
            low: if col_mask & QTS2_COL_LOW != 0 {
                read_i128_col(low_off)
            } else {
                Vec::new()
            },
            close: if col_mask & QTS2_COL_CLOSE != 0 {
                read_i128_col(close_off)
            } else {
                Vec::new()
            },
            volume: if col_mask & QTS2_COL_VOLUME != 0 {
                read_i128_col(vol_off)
            } else {
                Vec::new()
            },
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::str::FromStr;

    #[test]
    fn qts2_zone_map_skips_out_of_range_and_projects_only_close_column() {
        let mut shard = Qts2Shard::default();
        let p1 = FixedDecimal::from_str("68000.25").unwrap();
        let p2 = FixedDecimal::from_str("69250.50").unwrap();
        let vol = FixedDecimal::from_str("12.5").unwrap();
        shard
            .append_bar(1_700_000_000, p1, p1, p1, p1, vol)
            .unwrap();
        shard
            .append_bar(1_700_003_600, p2, p2, p2, p2, vol)
            .unwrap();

        let bytes = shard.encode_qts2();
        // Out-of-range query skips decoding entirely.
        assert!(Qts2Shard::decode_projected(
            &bytes,
            Some((1_800_000_000, 1_900_000_000)),
            QTS2_COL_ALL
        )
        .unwrap()
        .is_none());

        // Projected query decodes ONLY ts_ms + close (0 bytes allocated for open/high/low/volume).
        let proj = Qts2Shard::decode_projected(
            &bytes,
            Some((1_700_000_000, 1_700_010_000)),
            QTS2_COL_TS | QTS2_COL_CLOSE,
        )
        .unwrap()
        .unwrap();
        assert_eq!(proj.ts_ms.len(), 2);
        assert_eq!(proj.close[1], p2.raw_scaled());
        assert!(proj.open.is_empty());
        assert!(proj.volume.is_empty());
        assert_eq!(
            Qts2Shard::partition_rel_path("Binance", "BTC/USDT", "1h", "2026-12"),
            "market_series/binance/btc_usdt/1h/2026-12.qts2"
        );
    }
}
