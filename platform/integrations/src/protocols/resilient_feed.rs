//! Reusable Feed Resilience Decorator Pipeline (Circuit Breaker + Rate Limiter + Coalesced TTL Cache)
//!
//! Shared across Quant (exchange/macro feeds), Research (DOI/OpenAlex/arXiv), and Copilot connectors:
//! - Deduplicates concurrent identical requests in-flight (10 bots asking for `Binance:Swap:BTC/USDT:1m` = 1 HTTP call).
//! - Bounds upstream call rate per source via a sliding window.
//! - Trips a per-source circuit breaker after consecutive failures so degraded venues fail fast without stalling workers.

use std::collections::{HashMap, VecDeque};
use std::future::Future;
use std::hash::Hash;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use custos_contracts::DomainError;
use tokio::sync::broadcast;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CircuitState {
    Closed,
    Open,
    HalfOpen,
}

/// Per-source / per-venue circuit breaker.
pub struct VenueCircuitBreaker {
    failure_threshold: u32,
    cooldown: Duration,
    inner: Mutex<BreakerInner>,
}

struct BreakerInner {
    consecutive_failures: u32,
    opened_at: Option<Instant>,
    half_open_probe_active: bool,
}

impl VenueCircuitBreaker {
    pub fn new(failure_threshold: u32, cooldown: Duration) -> Self {
        Self {
            failure_threshold: failure_threshold.max(1),
            cooldown,
            inner: Mutex::new(BreakerInner {
                consecutive_failures: 0,
                opened_at: None,
                half_open_probe_active: false,
            }),
        }
    }

    pub fn state(&self) -> CircuitState {
        let Ok(guard) = self.inner.lock() else {
            return CircuitState::Open;
        };
        match guard.opened_at {
            None => CircuitState::Closed,
            Some(ts) if ts.elapsed() >= self.cooldown => CircuitState::HalfOpen,
            Some(_) => CircuitState::Open,
        }
    }

    pub fn before_call(&self, source_name: &str) -> Result<(), DomainError> {
        let mut guard = self
            .inner
            .lock()
            .map_err(|_| DomainError::Validation("Circuit breaker mutex poisoned".into()))?;
        if let Some(opened_at) = guard.opened_at {
            if opened_at.elapsed() < self.cooldown {
                return Err(DomainError::Validation(format!(
                    "circuit_open: upstream feed '{source_name}' temporarily tripped"
                )));
            }
            if guard.half_open_probe_active {
                return Err(DomainError::Validation(format!(
                    "circuit_half_open: probe already in flight for '{source_name}'"
                )));
            }
            guard.half_open_probe_active = true;
        }
        Ok(())
    }

    pub fn record_success(&self) {
        if let Ok(mut guard) = self.inner.lock() {
            guard.consecutive_failures = 0;
            guard.opened_at = None;
            guard.half_open_probe_active = false;
        }
    }

    pub fn record_failure(&self) {
        if let Ok(mut guard) = self.inner.lock() {
            guard.consecutive_failures = guard.consecutive_failures.saturating_add(1);
            guard.half_open_probe_active = false;
            if guard.consecutive_failures >= self.failure_threshold {
                guard.opened_at = Some(Instant::now());
            }
        }
    }
}

/// Sliding-window rate limiter protecting external venues from burst bans.
pub struct SlidingWindowRateLimiter {
    max_requests: usize,
    window: Duration,
    timestamps: Mutex<VecDeque<Instant>>,
}

impl SlidingWindowRateLimiter {
    pub fn new(max_requests: usize, window: Duration) -> Self {
        Self {
            max_requests: max_requests.max(1),
            window,
            timestamps: Mutex::new(VecDeque::with_capacity(max_requests.max(1))),
        }
    }

    pub fn try_acquire(&self, source_name: &str) -> Result<(), DomainError> {
        let mut guard = self
            .timestamps
            .lock()
            .map_err(|_| DomainError::Validation("Rate limiter mutex poisoned".into()))?;
        let now = Instant::now();
        while let Some(&front) = guard.front() {
            if now.duration_since(front) >= self.window {
                guard.pop_front();
            } else {
                break;
            }
        }
        if guard.len() >= self.max_requests {
            return Err(DomainError::Validation(format!(
                "rate_limited: source '{source_name}' exceeded {} requests per {:?}",
                self.max_requests, self.window
            )));
        }
        guard.push_back(now);
        Ok(())
    }
}

struct CachedValue<V> {
    value: V,
    inserted_at: Instant,
}

/// Bounded TTL cache with in-flight request coalescing.
pub struct CoalescedTtlCache<K, V> {
    ttl: Duration,
    max_entries: usize,
    entries: Mutex<CacheState<K, V>>,
}

struct CacheState<K, V> {
    values: HashMap<K, CachedValue<V>>,
    order: VecDeque<K>,
    inflight: HashMap<K, broadcast::Sender<Result<V, String>>>,
}

impl<K, V> CoalescedTtlCache<K, V>
where
    K: Eq + Hash + Clone,
    V: Clone,
{
    pub fn new(ttl: Duration, max_entries: usize) -> Self {
        Self {
            ttl,
            max_entries: max_entries.max(1),
            entries: Mutex::new(CacheState {
                values: HashMap::new(),
                order: VecDeque::new(),
                inflight: HashMap::new(),
            }),
        }
    }

    pub fn get_fresh(&self, key: &K) -> Option<V> {
        let mut guard = self.entries.lock().ok()?;
        if let Some(entry) = guard.values.get(key) {
            if entry.inserted_at.elapsed() < self.ttl {
                return Some(entry.value.clone());
            }
        }
        guard.values.remove(key);
        guard.order.retain(|k| k != key);
        None
    }

    pub fn insert(&self, key: K, value: V) {
        let Ok(mut guard) = self.entries.lock() else {
            return;
        };
        if !guard.values.contains_key(&key) {
            while guard.values.len() >= self.max_entries {
                if let Some(oldest) = guard.order.pop_front() {
                    guard.values.remove(&oldest);
                } else {
                    break;
                }
            }
            guard.order.push_back(key.clone());
        }
        guard.values.insert(
            key,
            CachedValue {
                value,
                inserted_at: Instant::now(),
            },
        );
    }
}

/// Composed OOP feed decorator pipeline: Cache + In-Flight Coalescing -> Rate Limiter -> Per-Venue Circuit Breaker.
pub struct ResilientFeedPipeline<K, V> {
    source_name: String,
    cache: CoalescedTtlCache<K, V>,
    limiter: SlidingWindowRateLimiter,
    breaker_threshold: u32,
    breaker_cooldown: Duration,
    breakers: Mutex<HashMap<String, Arc<VenueCircuitBreaker>>>,
}

impl<K, V> ResilientFeedPipeline<K, V>
where
    K: Eq + Hash + Clone,
    V: Clone,
{
    pub fn new(
        source_name: impl Into<String>,
        cache_ttl: Duration,
        cache_max_entries: usize,
        max_requests_per_window: usize,
        rate_window: Duration,
        breaker_threshold: u32,
        breaker_cooldown: Duration,
    ) -> Self {
        let name = source_name.into();
        let mut map = HashMap::new();
        map.insert(
            name.clone(),
            Arc::new(VenueCircuitBreaker::new(
                breaker_threshold,
                breaker_cooldown,
            )),
        );
        Self {
            source_name: name,
            cache: CoalescedTtlCache::new(cache_ttl, cache_max_entries),
            limiter: SlidingWindowRateLimiter::new(max_requests_per_window, rate_window),
            breaker_threshold,
            breaker_cooldown,
            breakers: Mutex::new(map),
        }
    }

    fn breaker_for(&self, partition: &str) -> Arc<VenueCircuitBreaker> {
        let key = if partition.trim().is_empty() {
            self.source_name.as_str()
        } else {
            partition.trim()
        };
        if let Ok(mut guard) = self.breakers.lock() {
            return guard
                .entry(key.to_string())
                .or_insert_with(|| {
                    Arc::new(VenueCircuitBreaker::new(
                        self.breaker_threshold,
                        self.breaker_cooldown,
                    ))
                })
                .clone();
        }
        Arc::new(VenueCircuitBreaker::new(
            self.breaker_threshold,
            self.breaker_cooldown,
        ))
    }

    pub fn breaker_state(&self) -> CircuitState {
        self.partition_breaker_state(&self.source_name)
    }

    pub fn partition_breaker_state(&self, partition: &str) -> CircuitState {
        self.breaker_for(partition).state()
    }

    /// Fetches `key` using the default source circuit breaker partition.
    pub async fn fetch_or_coalesce<F, Fut>(&self, key: K, fetcher: F) -> Result<V, DomainError>
    where
        F: FnOnce() -> Fut,
        Fut: Future<Output = Result<V, DomainError>>,
    {
        let default_partition = self.source_name.clone();
        self.fetch_partitioned(&default_partition, key, fetcher)
            .await
    }

    /// Fetches `key` from cache, joins an active in-flight fetch if one is already running,
    /// or executes `fetcher` guarded by rate-limiting and a per-venue `partition` circuit breaker.
    pub async fn fetch_partitioned<F, Fut>(
        &self,
        partition: &str,
        key: K,
        fetcher: F,
    ) -> Result<V, DomainError>
    where
        F: FnOnce() -> Fut,
        Fut: Future<Output = Result<V, DomainError>>,
    {
        if let Some(hit) = self.cache.get_fresh(&key) {
            return Ok(hit);
        }

        enum FlightAction<V> {
            Leader(broadcast::Sender<Result<V, String>>),
            Follower(broadcast::Receiver<Result<V, String>>),
        }

        let action = {
            let mut guard = self
                .cache
                .entries
                .lock()
                .map_err(|_| DomainError::Validation("Cache mutex poisoned".into()))?;
            if let Some(entry) = guard.values.get(&key) {
                if entry.inserted_at.elapsed() < self.cache.ttl {
                    return Ok(entry.value.clone());
                }
            }
            if let Some(tx) = guard.inflight.get(&key) {
                FlightAction::Follower(tx.subscribe())
            } else {
                let (tx, _) = broadcast::channel(1);
                guard.inflight.insert(key.clone(), tx.clone());
                FlightAction::Leader(tx)
            }
        };

        match action {
            FlightAction::Follower(mut rx) => match rx.recv().await {
                Ok(Ok(val)) => Ok(val),
                Ok(Err(msg)) => Err(DomainError::Validation(msg)),
                Err(_) => Err(DomainError::Validation(
                    "In-flight leader dropped before completing".into(),
                )),
            },
            FlightAction::Leader(tx) => {
                let venue_breaker = self.breaker_for(partition);
                let label = if partition.trim().is_empty() {
                    self.source_name.as_str()
                } else {
                    partition.trim()
                };
                let outcome = async {
                    venue_breaker.before_call(label)?;
                    self.limiter.try_acquire(label)?;
                    match fetcher().await {
                        Ok(val) => {
                            venue_breaker.record_success();
                            self.cache.insert(key.clone(), val.clone());
                            Ok(val)
                        }
                        Err(err) => {
                            venue_breaker.record_failure();
                            Err(err)
                        }
                    }
                }
                .await;

                if let Ok(mut guard) = self.cache.entries.lock() {
                    guard.inflight.remove(&key);
                }
                let broadcast_payload = outcome.clone().map_err(|e| e.to_string());
                let _ = tx.send(broadcast_payload);
                outcome
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;

    #[tokio::test]
    async fn coalesces_concurrent_requests_and_trips_circuit_breaker() {
        let pipeline = Arc::new(ResilientFeedPipeline::<String, u64>::new(
            "binance_swap",
            Duration::from_secs(30),
            64,
            10,
            Duration::from_secs(1),
            2,
            Duration::from_secs(60),
        ));
        let upstream_calls = Arc::new(AtomicUsize::new(0));

        // 8 concurrent callers for the same symbol/timeframe -> exactly 1 upstream invocation!
        let mut handles = Vec::new();
        for _ in 0..8 {
            let p = pipeline.clone();
            let c = upstream_calls.clone();
            handles.push(tokio::spawn(async move {
                p.fetch_or_coalesce("BTCUSDT:1m".to_string(), || async move {
                    c.fetch_add(1, Ordering::SeqCst);
                    tokio::time::sleep(Duration::from_millis(25)).await;
                    Ok(68_500)
                })
                .await
                .unwrap()
            }));
        }
        for h in handles {
            assert_eq!(h.await.unwrap(), 68_500);
        }
        assert_eq!(upstream_calls.load(Ordering::SeqCst), 1);

        // Two consecutive failures trip the circuit breaker into Open state
        for i in 0..2 {
            let res = pipeline
                .fetch_or_coalesce(format!("FAIL_{i}"), || async {
                    Err(DomainError::Validation("502 upstream".into()))
                })
                .await;
            assert!(res.is_err());
        }
        assert_eq!(pipeline.breaker_state(), CircuitState::Open);
        let fast_fail = pipeline
            .fetch_or_coalesce("SOLUSDT:1m".into(), || async { Ok(150) })
            .await;
        assert!(fast_fail.unwrap_err().to_string().contains("circuit_open"));

        // Independent venue partition ('yahoo_equity') stays Closed despite 'binance_swap' being Open!
        assert_eq!(
            pipeline.partition_breaker_state("yahoo_equity"),
            CircuitState::Closed
        );
        let isolated_ok = pipeline
            .fetch_partitioned("yahoo_equity", "AAPL:1d".into(), || async { Ok(210) })
            .await
            .unwrap();
        assert_eq!(isolated_ok, 210);
    }
}
