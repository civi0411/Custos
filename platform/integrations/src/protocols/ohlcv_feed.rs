//! Public OHLCV Historical Market Feed HTTP Client (Binance, Yahoo Finance v8, Stooq CSV).

use custos_contracts::DomainError;
use serde::{Deserialize, Serialize};
use std::time::Duration;

/// Neutral OHLCV candle parsed from a public market data feed.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FetchedOhlcvCandle {
    pub timestamp: i64,
    pub open: f64,
    pub high: f64,
    pub low: f64,
    pub close: f64,
    pub volume: f64,
}

/// Neutral batch of historical OHLCV candles fetched from a public market endpoint.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FetchedOhlcvBatch {
    pub symbol: String,
    pub timeframe: String,
    pub source: String,
    pub candles: Vec<FetchedOhlcvCandle>,
}

fn percent_encode(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len() + 8);
    for b in raw.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            use std::fmt::Write;
            let _ = write!(&mut out, "%{b:02X}");
        }
    }
    out
}

pub fn resolve_crypto_binance_symbol(symbol: &str) -> Option<String> {
    if matches!(symbol, "BTC-USD" | "ETH-USD" | "SOL-USD" | "BNB-USD") {
        return Some(format!("{}USDT", symbol.trim_end_matches("-USD")));
    }
    if symbol.ends_with("USDT") || symbol.ends_with("USDC") || symbol.ends_with("BUSD") {
        return Some(symbol.replace(['-', '/'], ""));
    }
    None
}

fn val_as_f64(v: &serde_json::Value) -> Option<f64> {
    v.as_f64()
        .or_else(|| v.as_str().and_then(|s| s.trim().parse::<f64>().ok()))
        .filter(|x| x.is_finite())
}

pub fn parse_binance_klines(val: &serde_json::Value) -> Result<Vec<FetchedOhlcvCandle>, String> {
    let rows = val
        .as_array()
        .ok_or_else(|| "Binance klines payload is not a JSON array".to_string())?;
    let mut bars = Vec::with_capacity(rows.len());
    for row in rows {
        let Some(arr) = row.as_array() else {
            continue;
        };
        if arr.len() < 6 {
            continue;
        }
        let Some(open_time_ms) = arr[0].as_i64() else {
            continue;
        };
        let (Some(open), Some(high), Some(low), Some(close), Some(volume)) = (
            val_as_f64(&arr[1]),
            val_as_f64(&arr[2]),
            val_as_f64(&arr[3]),
            val_as_f64(&arr[4]),
            val_as_f64(&arr[5]),
        ) else {
            continue;
        };
        if open <= 0.0 || high <= 0.0 || low <= 0.0 || close <= 0.0 || volume < 0.0 {
            continue;
        }
        bars.push(FetchedOhlcvCandle {
            timestamp: open_time_ms / 1000,
            open,
            high,
            low,
            close,
            volume,
        });
    }
    if bars.is_empty() {
        return Err("Binance returned zero valid OHLCV bars".into());
    }
    Ok(bars)
}

pub fn parse_yahoo_chart(val: &serde_json::Value) -> Result<Vec<FetchedOhlcvCandle>, String> {
    let result = val
        .get("chart")
        .and_then(|c| c.get("result"))
        .and_then(|r| r.as_array())
        .and_then(|a| a.first())
        .ok_or_else(|| "Yahoo chart response missing result[0]".to_string())?;
    let timestamps = result
        .get("timestamp")
        .and_then(|t| t.as_array())
        .ok_or_else(|| "Yahoo chart response missing timestamp array".to_string())?;
    let quote = result
        .get("indicators")
        .and_then(|ind| ind.get("quote"))
        .and_then(|q| q.as_array())
        .and_then(|a| a.first())
        .ok_or_else(|| "Yahoo chart response missing quote[0]".to_string())?;

    let opens = quote.get("open").and_then(|v| v.as_array());
    let highs = quote.get("high").and_then(|v| v.as_array());
    let lows = quote.get("low").and_then(|v| v.as_array());
    let closes = quote.get("close").and_then(|v| v.as_array());
    let volumes = quote.get("volume").and_then(|v| v.as_array());

    let (Some(opens), Some(highs), Some(lows), Some(closes)) = (opens, highs, lows, closes) else {
        return Err("Yahoo chart quote missing OHLC arrays".into());
    };

    let mut bars = Vec::with_capacity(timestamps.len());
    for (idx, ts_val) in timestamps.iter().enumerate() {
        let Some(ts) = ts_val.as_i64() else {
            continue;
        };
        let (Some(open), Some(high), Some(low), Some(close)) = (
            opens.get(idx).and_then(val_as_f64),
            highs.get(idx).and_then(val_as_f64),
            lows.get(idx).and_then(val_as_f64),
            closes.get(idx).and_then(val_as_f64),
        ) else {
            continue;
        };
        let volume = volumes
            .and_then(|v| v.get(idx))
            .and_then(val_as_f64)
            .unwrap_or(0.0);
        if open <= 0.0 || high <= 0.0 || low <= 0.0 || close <= 0.0 || volume < 0.0 {
            continue;
        }
        bars.push(FetchedOhlcvCandle {
            timestamp: ts,
            open,
            high,
            low,
            close,
            volume,
        });
    }
    if bars.is_empty() {
        return Err("Yahoo chart returned zero valid OHLCV bars".into());
    }
    Ok(bars)
}

fn aggregate_bars_to_4h(hourly: Vec<FetchedOhlcvCandle>) -> Vec<FetchedOhlcvCandle> {
    let mut out: Vec<FetchedOhlcvCandle> = Vec::new();
    for bar in hourly {
        let bucket_ts = bar.timestamp - bar.timestamp.rem_euclid(14_400);
        if let Some(last) = out.last_mut().filter(|b| b.timestamp == bucket_ts) {
            last.high = last.high.max(bar.high);
            last.low = last.low.min(bar.low);
            last.close = bar.close;
            last.volume += bar.volume;
        } else {
            out.push(FetchedOhlcvCandle {
                timestamp: bucket_ts,
                open: bar.open,
                high: bar.high,
                low: bar.low,
                close: bar.close,
                volume: bar.volume,
            });
        }
    }
    out
}

pub fn parse_stooq_csv(csv: &str) -> Result<Vec<FetchedOhlcvCandle>, String> {
    let mut bars = Vec::new();
    for (idx, line) in csv.lines().enumerate() {
        let trimmed = line.trim();
        if trimmed.is_empty()
            || (idx == 0 && trimmed.to_ascii_lowercase().starts_with("date,"))
            || trimmed.eq_ignore_ascii_case("no data")
        {
            continue;
        }
        let cols: Vec<&str> = trimmed.split(',').collect();
        if cols.len() < 5 {
            continue;
        }
        let Ok(date) = chrono::NaiveDate::parse_from_str(cols[0].trim(), "%Y-%m-%d") else {
            continue;
        };
        let Some(dt) = date.and_hms_opt(0, 0, 0) else {
            continue;
        };
        let (Ok(open), Ok(high), Ok(low), Ok(close)) = (
            cols[1].trim().parse::<f64>(),
            cols[2].trim().parse::<f64>(),
            cols[3].trim().parse::<f64>(),
            cols[4].trim().parse::<f64>(),
        ) else {
            continue;
        };
        let volume = cols
            .get(5)
            .and_then(|v| v.trim().parse::<f64>().ok())
            .filter(|v| v.is_finite() && *v >= 0.0)
            .unwrap_or(0.0);
        if !open.is_finite()
            || !high.is_finite()
            || !low.is_finite()
            || !close.is_finite()
            || open <= 0.0
            || high <= 0.0
            || low <= 0.0
            || close <= 0.0
        {
            continue;
        }
        bars.push(FetchedOhlcvCandle {
            timestamp: dt.and_utc().timestamp(),
            open,
            high,
            low,
            close,
            volume,
        });
    }
    bars.sort_by_key(|b| b.timestamp);
    bars.dedup_by_key(|b| b.timestamp);
    if bars.is_empty() {
        return Err("Stooq CSV returned zero valid OHLCV bars".into());
    }
    Ok(bars)
}

async fn fetch_crypto_bars(
    client: &reqwest::Client,
    bin_sym: &str,
    timeframe: &str,
    limit: usize,
) -> Result<(Vec<FetchedOhlcvCandle>, &'static str), String> {
    let endpoints = [
        (
            "binance_vision",
            "https://data-api.binance.vision/api/v3/klines",
        ),
        ("binance", "https://api.binance.com/api/v3/klines"),
    ];
    let mut last_err = String::new();
    for (source, base) in endpoints {
        let url = format!(
            "{base}?symbol={}&interval={}&limit={limit}",
            percent_encode(bin_sym),
            percent_encode(timeframe)
        );
        match client.get(&url).send().await {
            Ok(resp) if resp.status().is_success() => {
                match resp.json::<serde_json::Value>().await {
                    Ok(json) => match parse_binance_klines(&json) {
                        Ok(bars) => return Ok((bars, source)),
                        Err(e) => last_err = e,
                    },
                    Err(e) => last_err = format!("{source} JSON parse error: {e}"),
                }
            }
            Ok(resp) => last_err = format!("{source} HTTP {}", resp.status()),
            Err(e) => last_err = format!("{source} request failed: {e}"),
        }
    }
    Err(format!(
        "Failed fetching crypto bars for '{bin_sym}': {last_err}"
    ))
}

async fn fetch_equity_bars(
    client: &reqwest::Client,
    symbol: &str,
    timeframe: &str,
) -> Result<(Vec<FetchedOhlcvCandle>, &'static str), String> {
    let (yf_tf, yf_range) = match timeframe {
        "1d" => ("1d", "2y"),
        "4h" => ("1h", "1y"),
        "1h" => ("1h", "6mo"),
        _ => ("1d", "2y"),
    };
    let yf_url = format!(
        "https://query1.finance.yahoo.com/v8/finance/chart/{}?interval={yf_tf}&range={yf_range}",
        percent_encode(symbol)
    );
    let mut yf_err = String::new();
    match client.get(&yf_url).send().await {
        Ok(resp) if resp.status().is_success() => match resp.json::<serde_json::Value>().await {
            Ok(json) => match parse_yahoo_chart(&json) {
                Ok(mut bars) => {
                    if timeframe == "4h" {
                        bars = aggregate_bars_to_4h(bars);
                    }
                    if !bars.is_empty() {
                        return Ok((bars, "yahoo_finance"));
                    }
                }
                Err(e) => yf_err = e,
            },
            Err(e) => yf_err = format!("Yahoo JSON error: {e}"),
        },
        Ok(resp) => yf_err = format!("Yahoo HTTP {}", resp.status()),
        Err(e) => yf_err = format!("Yahoo request failed: {e}"),
    }

    if timeframe == "1d" {
        let stooq_sym = if symbol.contains('.') || symbol.starts_with('^') {
            symbol.to_ascii_lowercase()
        } else {
            format!("{}.us", symbol.to_ascii_lowercase())
        };
        let stooq_url = format!(
            "https://stooq.com/q/d/l/?s={}&i=d",
            percent_encode(&stooq_sym)
        );
        match client.get(&stooq_url).send().await {
            Ok(resp) if resp.status().is_success() => match resp.text().await {
                Ok(csv) => match parse_stooq_csv(&csv) {
                    Ok(bars) => return Ok((bars, "stooq")),
                    Err(stooq_err) => {
                        return Err(format!(
                            "Public market lookup failed ({yf_err}; Stooq fallback: {stooq_err})"
                        ))
                    }
                },
                Err(e) => {
                    return Err(format!(
                        "Public market lookup failed ({yf_err}; Stooq read failed: {e})"
                    ))
                }
            },
            Ok(resp) => {
                return Err(format!(
                    "Public market lookup failed ({yf_err}; Stooq HTTP {})",
                    resp.status()
                ))
            }
            Err(e) => {
                return Err(format!(
                    "Public market lookup failed ({yf_err}; Stooq request failed: {e})"
                ))
            }
        }
    }

    Err(format!(
        "Failed fetching market bars for '{symbol}': {yf_err}"
    ))
}

/// Concrete HTTP OHLCV feed client residing in `custos-integrations`.
#[derive(Clone)]
pub struct HttpOhlcvFeedClient {
    client: Option<reqwest::Client>,
}

impl Default for HttpOhlcvFeedClient {
    fn default() -> Self {
        Self::new()
    }
}

impl HttpOhlcvFeedClient {
    pub fn new() -> Self {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(12))
            .user_agent("Mozilla/5.0 (compatible; CustosQuant/0.1)")
            .build()
            .ok();
        Self { client }
    }

    pub async fn fetch_bars(
        &self,
        symbol: &str,
        timeframe: &str,
        limit: usize,
    ) -> Result<FetchedOhlcvBatch, DomainError> {
        let normalized_symbol = symbol.trim().to_uppercase();
        if normalized_symbol.is_empty() {
            return Err(DomainError::Validation("Symbol cannot be empty".into()));
        }
        let normalized_tf = timeframe.trim().to_ascii_lowercase();
        if !matches!(normalized_tf.as_str(), "1d" | "4h" | "1h") {
            return Err(DomainError::Validation(format!(
                "Unsupported timeframe '{normalized_tf}'; expected '1d', '4h', or '1h'"
            )));
        }
        let bounded_limit = limit.clamp(20, 500);
        let client = self.client.as_ref().ok_or_else(|| {
            DomainError::Validation("HTTP client initialization unavailable".into())
        })?;

        tracing::debug!(
            symbol = %normalized_symbol,
            timeframe = %normalized_tf,
            limit = bounded_limit,
            "Fetching public OHLCV bars"
        );

        let fetched = if let Some(bin_sym) = resolve_crypto_binance_symbol(&normalized_symbol) {
            fetch_crypto_bars(client, &bin_sym, &normalized_tf, bounded_limit).await
        } else {
            fetch_equity_bars(client, &normalized_symbol, &normalized_tf).await
        };

        let (mut candles, source_name) = fetched.map_err(DomainError::Validation)?;
        // Enforce ClosedBarInvariant: discard any trailing still-forming live candle.
        let tf_secs: i64 = match normalized_tf.as_str() {
            "1h" => 3_600,
            "4h" => 14_400,
            _ => 86_400,
        };
        let now_secs = chrono::Utc::now().timestamp();
        candles.retain(|b| b.timestamp.saturating_add(tf_secs) <= now_secs);
        candles.sort_by_key(|b| b.timestamp);
        candles.dedup_by_key(|b| b.timestamp);
        if candles.len() > bounded_limit {
            candles = candles.split_off(candles.len() - bounded_limit);
        }

        Ok(FetchedOhlcvBatch {
            symbol: normalized_symbol,
            timeframe: normalized_tf,
            source: source_name.to_string(),
            candles,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_crypto_and_equity_symbols() {
        assert_eq!(
            resolve_crypto_binance_symbol("BTCUSDT"),
            Some("BTCUSDT".into())
        );
        assert_eq!(
            resolve_crypto_binance_symbol("ETH-USD"),
            Some("ETHUSDT".into())
        );
        assert_eq!(
            resolve_crypto_binance_symbol("SOLUSDC"),
            Some("SOLUSDC".into())
        );
        assert_eq!(resolve_crypto_binance_symbol("AAPL"), None);
        assert_eq!(resolve_crypto_binance_symbol("SPY"), None);
    }

    #[test]
    fn parses_binance_klines_to_unix_seconds() {
        let payload = serde_json::json!([
            [
                1704067200000_i64,
                "42283.50",
                "42700.00",
                "42100.10",
                "42550.25",
                "12450.5",
                1704153599999_i64
            ],
            [
                1704153600000_i64,
                "42550.25",
                "45100.00",
                "42400.00",
                "44950.00",
                "28300.0",
                1704239999999_i64
            ]
        ]);
        let bars = parse_binance_klines(&payload).unwrap();
        assert_eq!(bars.len(), 2);
        assert_eq!(bars[0].timestamp, 1704067200);
        assert_eq!(bars[0].open, 42283.50);
        assert_eq!(bars[1].timestamp, 1704153600);
        assert_eq!(bars[1].close, 44950.00);
    }

    #[test]
    fn parses_yahoo_chart_filtering_null_bars_and_stooq_csv() {
        let yf = serde_json::json!({
            "chart": {
                "result": [{
                    "timestamp": [1704205800, 1704292200, 1704378600],
                    "indicators": {
                        "quote": [{
                            "open": [472.16, null, 467.85],
                            "high": [473.20, null, 469.00],
                            "low": [469.60, null, 466.80],
                            "close": [470.52, null, 467.28],
                            "volume": [84320000, null, 68420000]
                        }]
                    }
                }]
            }
        });
        let yf_bars = parse_yahoo_chart(&yf).unwrap();
        assert_eq!(yf_bars.len(), 2);
        assert_eq!(yf_bars[0].timestamp, 1704205800);
        assert_eq!(yf_bars[1].close, 467.28);

        let csv = "Date,Open,High,Low,Close,Volume\n2024-01-04,467.49,470.44,466.43,469.33,89310000\n2024-01-03,467.85,469.00,466.80,467.28,68420000\n";
        let stooq_bars = parse_stooq_csv(csv).unwrap();
        assert_eq!(stooq_bars.len(), 2);
        assert!(stooq_bars[0].timestamp < stooq_bars[1].timestamp);
        assert_eq!(stooq_bars[0].close, 467.28);
        assert_eq!(stooq_bars[1].close, 469.33);
    }
}
