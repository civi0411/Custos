//! Cached, non-blocking provider token usage & OAuth quota probe handler (`v1.providers.usage`).

use crate::api::*;
use futures::{stream, StreamExt};
use std::sync::Arc;
use std::time::{Duration, Instant};

const LOCAL_USAGE_CACHE_TTL: Duration = Duration::from_secs(60);
const QUOTA_PROBE_CACHE_TTL: Duration = Duration::from_secs(300);
const QUOTA_FAILURE_CACHE_TTL: Duration = Duration::from_secs(30);

#[async_trait::async_trait]
pub(crate) trait UsageQuotaProbe: Send + Sync {
    async fn probe(
        &self,
        service: &str,
        token: &str,
    ) -> Result<serde_json::Value, custos_contracts::DomainError>;
}

pub(crate) struct LiveUsageQuotaProbe;

#[async_trait::async_trait]
impl UsageQuotaProbe for LiveUsageQuotaProbe {
    async fn probe(
        &self,
        service: &str,
        token: &str,
    ) -> Result<serde_json::Value, custos_contracts::DomainError> {
        custos_integrations::routing::probe::probe_account_quota(service, token).await
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct UsageCacheKey {
    store_id: usize,
    provider_repo_id: usize,
    credential_service_id: usize,
    credential_generation: u64,
}

struct CachedUsageEntry {
    key: UsageCacheKey,
    local_fetched_at: Instant,
    quota_fetched_at: Option<Instant>,
    payload: serde_json::Value,
}

impl CachedUsageEntry {
    fn matches_key(&self, key: UsageCacheKey) -> bool {
        self.key == key
    }
}

impl UsageCacheKey {
    fn matches_credential_generation(self, current: u64) -> bool {
        self.credential_generation == current
    }
}

#[derive(Clone, Default)]
pub(crate) struct ProviderUsageCache {
    state: Arc<tokio::sync::Mutex<Option<CachedUsageEntry>>>,
    refresh_lock: Arc<tokio::sync::Mutex<()>>,
}

fn merge_quota_cache(
    payload: &mut serde_json::Value,
    include_quota: bool,
    previous: Option<&CachedUsageEntry>,
    now: Instant,
) -> Option<Instant> {
    if include_quota {
        return Some(now);
    }
    if let Some(previous) = previous {
        payload["quotas"] = previous.payload["quotas"].clone();
        previous.quota_fetched_at
    } else {
        None
    }
}

fn aggregate_usage_records(all_runs: Vec<custos_contracts::Run>) -> Vec<serde_json::Value> {
    let mut records = Vec::new();
    for run in all_runs {
        let is_model_mode =
            run.metadata.get("actual_mode").and_then(|v| v.as_str()) == Some("model");
        if !is_model_mode && run.metadata.get("usage").is_none() {
            continue;
        }
        if run
            .metadata
            .get("model_id")
            .and_then(|v| v.as_str())
            .is_some_and(|id| id.starts_with("custos-"))
        {
            continue;
        }
        let usage = run
            .metadata
            .get("usage")
            .cloned()
            .unwrap_or(serde_json::Value::Null);
        let failure = run
            .metadata
            .get("failure_reason")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        records.push(serde_json::json!({
            "id": run.id,
            "account_id": run.metadata.get("provider_account_id"),
            "model": run.metadata.get("model_id").or_else(|| run.metadata.get("requested_model")),
            "status": run.status.to_string(),
            "recorded_at": run.started_at,
            "input_tokens": usage.get("input_tokens"),
            "output_tokens": usage.get("output_tokens"),
            "cached_read_tokens": run.metadata.get("cached_read_tokens").or_else(|| usage.get("cached_read_tokens")),
            "total_tokens": usage.get("total_tokens"),
            "rate_limited": failure.contains("429") || failure.contains("RESOURCE_EXHAUSTED")
        }));
    }
    records
}

fn retain_last_good_quota_samples(
    current: &mut [serde_json::Value],
    previous: Option<&serde_json::Value>,
) {
    let Some(previous) = previous.and_then(serde_json::Value::as_array) else {
        return;
    };
    for snapshot in current
        .iter_mut()
        .filter(|snapshot| snapshot["status"] != "available")
    {
        let Some(old) = previous
            .iter()
            .find(|old| old["account_id"] == snapshot["account_id"])
        else {
            continue;
        };
        let last_good = old.get("last_good").cloned().unwrap_or_else(|| {
            serde_json::json!({
                "windows": old["windows"],
                "fetched_at": old["fetched_at"],
                "source": old["source"],
            })
        });
        if last_good["windows"]
            .as_array()
            .is_some_and(|windows| !windows.is_empty())
        {
            snapshot["last_good"] = last_good;
        }
    }
}

impl LocalApiDispatcher {
    pub(super) async fn handle_providers_usage(&self, req: ApiRequest) -> ApiResponse {
        let _refresh_guard = self.providers.usage_cache.refresh_lock.lock().await;
        let include_quota = req
            .params
            .get("include_quota")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        let force_refresh = req
            .params
            .get("force_refresh")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);

        let store_id = self
            .kernel
            .sqlite_store
            .as_ref()
            .map(|s| Arc::as_ptr(s) as usize);
        let credential_generation = self
            .providers
            .credentials
            .as_ref()
            .map(|credentials| credentials.generation_fingerprint())
            .transpose();
        let cache_key = store_id.and_then(|store_id| {
            credential_generation
                .ok()
                .map(|credential_generation| UsageCacheKey {
                    store_id,
                    provider_repo_id: self
                        .providers
                        .repo
                        .as_ref()
                        .map_or(0, |repo| Arc::as_ptr(repo) as usize),
                    credential_service_id: self
                        .providers
                        .credentials
                        .as_ref()
                        .map_or(0, |credentials| Arc::as_ptr(credentials) as usize),
                    credential_generation: credential_generation.unwrap_or_default(),
                })
        });

        if let Some(key) = cache_key {
            if !force_refresh {
                let guard = self.providers.usage_cache.state.lock().await;
                if let Some(cached) = guard.as_ref().filter(|cached| cached.matches_key(key)) {
                    let local_is_fresh = cached.local_fetched_at.elapsed() < LOCAL_USAGE_CACHE_TTL;
                    let quota_ttl = if cached.payload["quotas"]
                        .as_array()
                        .is_some_and(|rows| rows.iter().any(|row| row["status"] == "unavailable"))
                    {
                        QUOTA_FAILURE_CACHE_TTL
                    } else {
                        QUOTA_PROBE_CACHE_TTL
                    };
                    let quota_is_fresh = cached
                        .quota_fetched_at
                        .is_some_and(|fetched_at| fetched_at.elapsed() < quota_ttl);
                    if local_is_fresh && (!include_quota || quota_is_fresh) {
                        return ApiResponse::success(req.id, cached.payload.clone());
                    }
                }
            }
        }

        let (records, total_runs) = if let Some(sqlite) = self.kernel.sqlite_store.clone() {
            match tokio::task::spawn_blocking(move || {
                let total = sqlite.runs().count_runs()?;
                let records = sqlite
                    .runs()
                    .list_recent_runs_bounded(2_500)
                    .map(aggregate_usage_records)?;
                Ok::<_, custos_contracts::DomainError>((records, total))
            })
            .await
            {
                Ok(Ok(recs)) => recs,
                Ok(Err(e)) => return ApiResponse::error(req.id, e.to_string()),
                Err(e) => {
                    return ApiResponse::error(
                        req.id,
                        format!("Provider usage aggregation failed: {e}"),
                    )
                }
            }
        } else if let Some(store) = &self.kernel.usage_runs {
            let tasks = match self.kernel.task_service.list_tasks().await {
                Ok(tasks) => tasks,
                Err(e) => return ApiResponse::error(req.id, e.to_string()),
            };
            let mut acc = Vec::new();
            for task in tasks {
                match store.list_runs_for_task(&task.id).await {
                    Ok(runs) => acc.extend(runs),
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                }
            }
            let total = acc.len();
            acc.sort_by_key(|run| std::cmp::Reverse(run.started_at));
            acc.truncate(2_500);
            (aggregate_usage_records(acc), total)
        } else {
            return ApiResponse::error(req.id, "Usage store unavailable");
        };

        let mut quotas = Vec::new();
        if include_quota {
            if let Some(repo) = self.providers.repo.clone() {
                let repo_for_list = repo.clone();
                let providers =
                    match tokio::task::spawn_blocking(move || repo_for_list.list_providers()).await
                    {
                        Ok(Ok(p)) => p,
                        Ok(Err(e)) => return ApiResponse::error(req.id, e.to_string()),
                        Err(e) => {
                            return ApiResponse::error(
                                req.id,
                                format!("Provider list task failed: {e}"),
                            )
                        }
                    };
                quotas = stream::iter(providers.into_iter().filter(|p| p.status != "unconfigured"))
                    .map(|provider| {
                        let repo = repo.clone();
                        async move {
                            let account_id = provider.id.clone();
                            match tokio::time::timeout(
                                Duration::from_secs(10),
                                self.collect_provider_quota_snapshot(&repo, &provider),
                            )
                            .await
                            {
                                Ok(snapshot) => snapshot,
                                Err(_) => serde_json::json!({
                                    "account_id": account_id,
                                    "status": "unavailable",
                                    "windows": [],
                                    "fetched_at": chrono::Utc::now(),
                                    "message": "Quota check timed out; try refreshing this account later."
                                }),
                            }
                        }
                    })
                    .buffer_unordered(4)
                    .collect()
                    .await;
            }
        }
        // Credential rotation is independent of the usage refresh lock. A
        // quota probe may finish with an old token, and even a local-only
        // refresh could otherwise carry forward an old quota sample. Verify
        // the generation before retaining or caching any snapshot.
        if let (Some(key), Some(credentials)) = (cache_key, self.providers.credentials.as_ref()) {
            match credentials.generation_fingerprint() {
                Ok(current) if key.matches_credential_generation(current) => {}
                Ok(_) => {
                    return ApiResponse::error(
                        req.id,
                        "Provider credentials changed during usage refresh; retry to refresh the current account state",
                    )
                }
                Err(error) => {
                    return ApiResponse::error(
                        req.id,
                        format!("Could not verify provider credentials after usage refresh: {error}"),
                    )
                }
            }
        }

        if include_quota {
            let previous_quotas = if let Some(key) = cache_key {
                let guard = self.providers.usage_cache.state.lock().await;
                guard
                    .as_ref()
                    .filter(|cached| cached.matches_key(key))
                    .map(|cached| cached.payload["quotas"].clone())
            } else {
                None
            };
            retain_last_good_quota_samples(&mut quotas, previous_quotas.as_ref());
        }

        let mut payload = serde_json::json!({
            "records": records,
            "quotas": quotas,
            "history": {
                "source_runs": total_runs,
                "limit": 2_500,
                "truncated": total_runs > 2_500,
            },
            "fetched_at": chrono::Utc::now(),
        });

        if let Some(key) = cache_key {
            let mut guard = self.providers.usage_cache.state.lock().await;
            let now = Instant::now();
            let previous = guard.as_ref().filter(|cached| cached.matches_key(key));
            let quota_fetched_at = merge_quota_cache(&mut payload, include_quota, previous, now);
            *guard = Some(CachedUsageEntry {
                key,
                local_fetched_at: now,
                quota_fetched_at,
                payload: payload.clone(),
            });
        }

        tracing::debug!(
            request_id = %req.id,
            include_quota,
            force_refresh,
            "Provider usage snapshot loaded"
        );
        ApiResponse::success(req.id, payload)
    }

    async fn collect_provider_quota_snapshot(
        &self,
        repo: &ProviderRepository,
        provider: &custos_contracts::ProviderConfig,
    ) -> serde_json::Value {
        let is_local_service = matches!(
            provider.service_type.as_str(),
            "local" | "ollama" | "lmstudio"
        );
        let mut snapshot = serde_json::json!({
            "account_id": provider.id,
            "status": if is_local_service { "not_applicable" } else { "unsupported" },
            "windows": [],
            "fetched_at": chrono::Utc::now(),
            "message": if is_local_service {
                "Local inference has no vendor quota."
            } else {
                "No live quota sample has been collected for this account."
            }
        });
        if is_local_service {
            return snapshot;
        }
        match self.read_provider_token(&provider.id).await {
            Ok(Some(mut token))
                if token.refresh_token.is_some()
                    || provider.api_key_masked == "oauth"
                    || matches!(
                        provider.service_type.as_str(),
                        "copilot" | "antigravity" | "gemini" | "google"
                    ) =>
            {
                if token.is_expired(120) && token.refresh_token.is_some() {
                    let refreshed = match custos_integrations::connectors::oauth::oauth_settings(
                        &token.service_type,
                    ) {
                        Ok(settings) => {
                            custos_integrations::connectors::oauth::OAuthPkceManager::new(
                                &settings.0,
                                &settings.1,
                            )
                            .refresh_token(&settings.2, &token)
                            .await
                        }
                        Err(e) => Err(e),
                    };
                    match refreshed {
                        Ok(value) => {
                            if let Err(e) = self.refresh_provider_token(&token, &value).await {
                                snapshot["status"] = serde_json::json!("unavailable");
                                snapshot["error"] = serde_json::json!(e.to_string());
                                return snapshot;
                            }
                            token = value;
                        }
                        Err(_) => {
                            snapshot["status"] = serde_json::json!("unavailable");
                            snapshot["message"] =
                                serde_json::json!("Reconnect account to refresh quota");
                            return snapshot;
                        }
                    }
                }
                match self
                    .providers
                    .quota_probe
                    .probe(&provider.service_type, &token.access_token)
                    .await
                {
                    Ok(value) => {
                        if value["status"] == "available"
                            && value["windows"].as_array().is_some_and(|windows| {
                                !windows.is_empty()
                                    && windows.iter().all(|w| {
                                        w["used_percent"]
                                            .as_f64()
                                            .is_some_and(|used| (0.0..100.0).contains(&used))
                                    })
                            })
                        {
                            if let Ok(scope) =
                                crate::runtime::provider_catalog_scope(repo, &provider.id)
                            {
                                if let Err(error) =
                                    self.providers.model_availability.quota_recovered(&scope)
                                {
                                    tracing::debug!(%error, "Quota recovery projection failed");
                                }
                            }
                        }
                        snapshot["status"] = value["status"].clone();
                        snapshot["windows"] = value["windows"].clone();
                        snapshot["source"] = value["source"].clone();
                        snapshot["message"] = value["message"].clone();
                    }
                    Err(e) => {
                        snapshot["status"] = serde_json::json!("unavailable");
                        snapshot["error"] = serde_json::json!(e.to_string());
                    }
                }
            }
            Ok(None) => {
                snapshot["status"] = serde_json::json!("unavailable");
                snapshot["message"] =
                    serde_json::json!("No stored provider credential is available.");
            }
            Err(_) => {
                snapshot["status"] = serde_json::json!("unavailable");
                snapshot["message"] =
                    serde_json::json!("The stored provider credential could not be read.");
            }
            Ok(Some(_)) => {
                snapshot["status"] = serde_json::json!("unsupported");
                snapshot["message"] = serde_json::json!(match provider.service_type.as_str() {
                    "openai" | "anthropic" | "gemini" =>
                        "This API-key credential has no passive account quota check; request limits are not currently collected from model responses.",
                    _ => "This credential type does not expose a compatible passive quota check.",
                });
            }
        }
        snapshot
    }
}

#[cfg(test)]
mod cache_tests {
    use super::*;

    fn cache_key(credential_generation: u64) -> UsageCacheKey {
        UsageCacheKey {
            store_id: 1,
            provider_repo_id: 2,
            credential_service_id: 3,
            credential_generation,
        }
    }

    #[test]
    fn credential_generation_change_cannot_reuse_a_previous_snapshot() {
        let previous = CachedUsageEntry {
            key: cache_key(4),
            local_fetched_at: Instant::now(),
            quota_fetched_at: Some(Instant::now()),
            payload: serde_json::json!({"quotas": [{"account_id": "old-account"}]}),
        };

        assert!(previous.matches_key(cache_key(4)));
        assert!(!previous.matches_key(cache_key(5)));
        assert!(cache_key(4).matches_credential_generation(4));
        assert!(!cache_key(4).matches_credential_generation(5));
    }

    #[test]
    fn local_refresh_preserves_quota_snapshot_and_original_freshness() {
        let now = Instant::now();
        let quota_fetched_at = now - QUOTA_PROBE_CACHE_TTL + Duration::from_secs(10);
        let previous = CachedUsageEntry {
            key: UsageCacheKey {
                store_id: 1,
                provider_repo_id: 2,
                credential_service_id: 3,
                credential_generation: 4,
            },
            local_fetched_at: now - LOCAL_USAGE_CACHE_TTL,
            quota_fetched_at: Some(quota_fetched_at),
            payload: serde_json::json!({"quotas": [{"account_id": "provider-a"}]}),
        };
        let mut refreshed = serde_json::json!({"records": [], "quotas": []});

        let retained_at = merge_quota_cache(&mut refreshed, false, Some(&previous), now);

        assert_eq!(refreshed["quotas"][0]["account_id"], "provider-a");
        assert_eq!(retained_at, Some(quota_fetched_at));
        assert!(retained_at.unwrap().elapsed() < QUOTA_PROBE_CACHE_TTL);
    }

    #[test]
    fn quota_refresh_starts_a_new_quota_freshness_window() {
        let now = Instant::now();
        let mut payload = serde_json::json!({"quotas": []});

        assert_eq!(merge_quota_cache(&mut payload, true, None, now), Some(now));
    }

    #[test]
    fn failed_quota_probe_retains_last_good_windows_with_original_timestamp() {
        let mut current = vec![serde_json::json!({
            "account_id": "provider-a",
            "status": "unavailable",
            "windows": [],
            "fetched_at": "new-error-time"
        })];
        let previous = serde_json::json!([{
            "account_id": "provider-a",
            "status": "available",
            "windows": [{"name": "weekly", "used_percent": 25.0}],
            "fetched_at": "last-good-time",
            "source": "provider"
        }]);

        retain_last_good_quota_samples(&mut current, Some(&previous));

        assert_eq!(current[0]["status"], "unavailable");
        assert_eq!(current[0]["last_good"]["windows"][0]["used_percent"], 25.0);
        assert_eq!(current[0]["last_good"]["fetched_at"], "last-good-time");
        assert_eq!(current[0]["fetched_at"], "new-error-time");
    }
}
