//! Cached, non-blocking provider token usage & OAuth quota probe handler (`v1.providers.usage`).

use crate::api::*;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};

const LOCAL_USAGE_CACHE_TTL: Duration = Duration::from_secs(60);
const QUOTA_PROBE_CACHE_TTL: Duration = Duration::from_secs(300);

type CachedUsageEntry = (Instant, bool, serde_json::Value);

static PROVIDER_USAGE_CACHE: OnceLock<tokio::sync::Mutex<Option<CachedUsageEntry>>> =
    OnceLock::new();
static PROVIDER_USAGE_STORE_ID: AtomicUsize = AtomicUsize::new(0);

fn usage_cache() -> &'static tokio::sync::Mutex<Option<CachedUsageEntry>> {
    PROVIDER_USAGE_CACHE.get_or_init(|| tokio::sync::Mutex::new(None))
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

impl LocalApiDispatcher {
    pub(super) async fn handle_providers_usage(&self, req: ApiRequest) -> ApiResponse {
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

        if let Some(sid) = store_id {
            if !force_refresh && PROVIDER_USAGE_STORE_ID.load(Ordering::Relaxed) == sid {
                let guard = usage_cache().lock().await;
                if let Some((cached_at, cached_has_quota, ref payload)) = *guard {
                    let ttl = if include_quota {
                        QUOTA_PROBE_CACHE_TTL
                    } else {
                        LOCAL_USAGE_CACHE_TTL
                    };
                    if (!include_quota || cached_has_quota) && cached_at.elapsed() < ttl {
                        return ApiResponse::success(req.id, payload.clone());
                    }
                }
            }
        }

        let records = if let Some(sqlite) = self.kernel.sqlite_store.clone() {
            match tokio::task::spawn_blocking(move || {
                sqlite
                    .runs()
                    .list_recent_runs_bounded(2_500)
                    .map(aggregate_usage_records)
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
            aggregate_usage_records(acc)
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
                for provider in providers {
                    if provider.status == "unconfigured" {
                        continue;
                    }
                    quotas
                        .push(self.collect_provider_quota_snapshot(&repo, &provider).await);
                }
            }
        }

        let payload = serde_json::json!({
            "records": records,
            "quotas": quotas,
            "fetched_at": chrono::Utc::now(),
        });

        if let Some(sid) = store_id {
            let mut guard = usage_cache().lock().await;
            PROVIDER_USAGE_STORE_ID.store(sid, Ordering::Relaxed);
            *guard = Some((Instant::now(), include_quota, payload.clone()));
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
        let is_local_service =
            matches!(provider.service_type.as_str(), "local" | "ollama" | "lmstudio");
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
                    let refreshed =
                        match custos_integrations::connectors::oauth::oauth_settings(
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
                match custos_integrations::routing::probe::probe_account_quota(
                    &provider.service_type,
                    &token.access_token,
                )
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
