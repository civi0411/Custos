use super::super::*;
use custos_engine::bridge::BridgeService;
use custos_engine::session::SessionManager;
use custos_engine::TaskService;
use std::sync::Arc;
#[tokio::test]
async fn provider_usage_reads_durable_runs_without_duplicates_or_secrets() {
    use custos_engine::contracts::storage::RunPort;
    let store = Arc::new(custos_storage::SqliteTaskStore::new_in_memory().unwrap());
    let service = Arc::new(TaskService::new(store.clone()));
    let sessions = Arc::new(SessionManager::with_store(store.clone()));
    let bridge = Arc::new(BridgeService::new(sessions.clone(), service.clone()));
    let dispatcher = LocalApiDispatcher::new(service, sessions, bridge)
        .with_sqlite_store(store.clone())
        .with_usage_runs(store.clone())
        .with_providers(Arc::new(store.providers().clone()));
    let response = dispatcher
        .handle_request(ApiRequest::new(
            "task",
            "v1.tasks.create",
            serde_json::json!({"title":"Usage fixture"}),
        ))
        .await;
    let id = response.result.as_ref().unwrap()["id"]
        .as_str()
        .unwrap()
        .to_string();
    let mut run = custos_contracts::Run::new(id, 1);
    run.metadata = serde_json::json!({"actual_mode":"model","provider_account_id":"account-A","requested_model":"ollama/test","usage":{"input_tokens":7,"output_tokens":3,"total_tokens":10},"secret":"never-export"});
    store.save_run(&mut run).await.unwrap();
    for _ in 0..2 {
        let report = dispatcher
            .handle_request(ApiRequest::new(
                "usage",
                "v1.providers.usage",
                serde_json::json!({}),
            ))
            .await;
        assert!(report.is_success());
        let value = report.result.unwrap();
        assert_eq!(value["records"].as_array().unwrap().len(), 1);
        assert_eq!(value["records"][0]["account_id"], "account-A");
        assert_eq!(value["records"][0]["total_tokens"], 10);
        assert!(!value.to_string().contains("never-export"));
    }
    run.metadata["usage"] = serde_json::Value::Null;
    run.metadata["failure_reason"] = serde_json::json!("429 RESOURCE_EXHAUSTED");
    store.save_run(&mut run).await.unwrap();
    let value = dispatcher
        .handle_request(ApiRequest::new(
            "usage",
            "v1.providers.usage",
            serde_json::json!({"force_refresh": true}),
        ))
        .await
        .result
        .unwrap();
    assert!(value["records"][0]["total_tokens"].is_null());
    assert_eq!(value["records"][0]["rate_limited"], true);
}

#[tokio::test]
async fn provider_usage_drops_old_quota_cache_after_credential_rotation_and_dispatcher_restart() {
    use custos_contracts::OAuthTokenRecord;
    use std::sync::Arc;

    let store = Arc::new(custos_storage::SqliteTaskStore::new_in_memory().unwrap());
    let service = Arc::new(TaskService::new(store.clone()));
    let sessions = Arc::new(SessionManager::with_store(store.clone()));
    let bridge = Arc::new(BridgeService::new(sessions.clone(), service.clone()));
    let repo = Arc::new(store.providers().clone());
    let credentials = crate::credential_tests::fake_credentials(repo.clone());
    let dispatcher = LocalApiDispatcher::new(service.clone(), sessions.clone(), bridge.clone())
        .with_sqlite_store(store.clone())
        .with_usage_runs(store.clone())
        .with_providers(repo.clone())
        .with_credentials(credentials.clone());

    let saved = dispatcher
        .handle_request(ApiRequest::new(
            "provider",
            "v1.providers.save",
            serde_json::json!({
                "id": "local-account",
                "service_type": "local",
                "name": "Local inference",
                "status": "active"
            }),
        ))
        .await;
    assert!(saved.is_success(), "{:?}", saved.error);

    let token = |value: &str| OAuthTokenRecord {
        provider_id: "local-account".into(),
        service_type: "local".into(),
        access_token: value.into(),
        refresh_token: None,
        expires_at: i64::MAX / 2,
        token_type: "bearer".into(),
        scope: None,
        created_at: 1,
        updated_at: if value == "first-generation" { 2 } else { 3 },
    };
    credentials
        .save_oauth_token(&token("first-generation"))
        .await
        .unwrap();

    let quota_request = || {
        ApiRequest::new(
            "usage",
            "v1.providers.usage",
            serde_json::json!({"include_quota": true}),
        )
    };
    let initial = dispatcher.handle_request(quota_request()).await;
    assert!(initial.is_success(), "{:?}", initial.error);
    let initial = initial.result.unwrap();
    assert_eq!(initial["quotas"][0]["status"], "not_applicable");
    let initial_fetched_at = initial["quotas"][0]["fetched_at"].clone();

    credentials
        .save_oauth_token(&token("second-generation"))
        .await
        .unwrap();

    let no_quota_request = || ApiRequest::new("usage", "v1.providers.usage", serde_json::json!({}));
    let (first, second) = tokio::join!(
        dispatcher.handle_request(no_quota_request()),
        dispatcher.handle_request(no_quota_request()),
    );
    for response in [first, second] {
        assert!(response.is_success(), "{:?}", response.error);
        assert!(response.result.unwrap()["quotas"]
            .as_array()
            .unwrap()
            .is_empty());
    }

    // A newly composed dispatcher models daemon restart: the in-memory quota
    // snapshot must not be restored from durable provider/run data.
    let restarted = LocalApiDispatcher::new(service, sessions, bridge)
        .with_sqlite_store(store.clone())
        .with_usage_runs(store)
        .with_providers(repo)
        .with_credentials(credentials);
    let after_restart = restarted.handle_request(quota_request()).await;
    assert!(after_restart.is_success(), "{:?}", after_restart.error);
    let after_restart = after_restart.result.unwrap();
    assert_eq!(after_restart["quotas"][0]["status"], "not_applicable");
    assert_ne!(after_restart["quotas"][0]["fetched_at"], initial_fetched_at);
}

#[tokio::test]
async fn provider_usage_rejects_quota_response_when_credentials_rotate_during_probe() {
    use custos_contracts::OAuthTokenRecord;
    use std::sync::atomic::{AtomicUsize, Ordering};

    struct BlockingQuotaProbe {
        calls: AtomicUsize,
        probe_started: tokio::sync::Notify,
        release_probe: tokio::sync::Semaphore,
    }

    #[async_trait::async_trait]
    impl crate::application::providers::usage::UsageQuotaProbe for BlockingQuotaProbe {
        async fn probe(
            &self,
            _service: &str,
            _token: &str,
        ) -> Result<serde_json::Value, custos_contracts::DomainError> {
            let call = self.calls.fetch_add(1, Ordering::SeqCst);
            if call == 0 {
                return Ok(serde_json::json!({
                    "status": "available",
                    "windows": [{"name":"weekly","used_percent":20.0}],
                    "source": "test"
                }));
            }
            self.probe_started.notify_one();
            self.release_probe
                .acquire()
                .await
                .map_err(|error| custos_contracts::DomainError::Validation(error.to_string()))?
                .forget();
            Ok(serde_json::json!({
                "status": "available",
                "windows": [{"name":"weekly","used_percent":70.0}],
                "source": "test"
            }))
        }
    }

    let store = Arc::new(custos_storage::SqliteTaskStore::new_in_memory().unwrap());
    let service = Arc::new(TaskService::new(store.clone()));
    let sessions = Arc::new(SessionManager::with_store(store.clone()));
    let bridge = Arc::new(BridgeService::new(sessions.clone(), service.clone()));
    let repo = Arc::new(store.providers().clone());
    let credentials = crate::credential_tests::fake_credentials(repo.clone());
    let probe = Arc::new(BlockingQuotaProbe {
        calls: AtomicUsize::new(0),
        probe_started: tokio::sync::Notify::new(),
        release_probe: tokio::sync::Semaphore::new(0),
    });
    let dispatcher = Arc::new(
        LocalApiDispatcher::new(service, sessions, bridge)
            .with_sqlite_store(store.clone())
            .with_usage_runs(store)
            .with_providers(repo.clone())
            .with_credentials(credentials.clone())
            .with_usage_quota_probe(probe.clone()),
    );

    let saved = dispatcher
        .handle_request(ApiRequest::new(
            "provider",
            "v1.providers.save",
            serde_json::json!({
                "id": "copilot-account",
                "service_type": "copilot",
                "name": "Copilot account",
                "status": "active"
            }),
        ))
        .await;
    assert!(saved.is_success(), "{:?}", saved.error);
    assert_eq!(repo.list_providers().unwrap().len(), 1);

    let token = |value: &str, updated_at| OAuthTokenRecord {
        provider_id: "copilot-account".into(),
        service_type: "copilot".into(),
        access_token: value.into(),
        refresh_token: None,
        expires_at: i64::MAX / 2,
        token_type: "bearer".into(),
        scope: None,
        created_at: 1,
        updated_at,
    };
    let mut provider_config = repo.get_provider("copilot-account").unwrap().unwrap();
    provider_config.status = "active".into();
    provider_config.api_key_masked = "oauth".into();
    credentials
        .save_oauth_connection(&token("token-generation-1", 2), Some(&provider_config))
        .await
        .unwrap();
    assert_eq!(repo.list_providers().unwrap()[0].status, "active");
    let quota_request = || {
        ApiRequest::new(
            "usage",
            "v1.providers.usage",
            serde_json::json!({"include_quota":true,"force_refresh":true}),
        )
    };
    let initial = dispatcher.handle_request(quota_request()).await;
    assert!(initial.is_success(), "{:?}", initial.error);
    let initial_result = initial.result.unwrap();
    assert_eq!(
        initial_result["quotas"][0]["windows"][0]["used_percent"], 20.0,
        "unexpected quota payload: {}",
        initial_result["quotas"]
    );

    let probe_started = probe.probe_started.notified();
    let pending_dispatcher = dispatcher.clone();
    let pending =
        tokio::spawn(async move { pending_dispatcher.handle_request(quota_request()).await });
    probe_started.await;
    credentials
        .save_oauth_token(&token("token-generation-2", 3))
        .await
        .unwrap();
    probe.release_probe.add_permits(1);

    let stale_response = pending.await.unwrap();
    assert!(!stale_response.is_success());
    assert!(stale_response
        .error
        .as_deref()
        .is_some_and(|error| error.contains("credentials changed")));

    let local_only = dispatcher
        .handle_request(ApiRequest::new(
            "usage-local",
            "v1.providers.usage",
            serde_json::json!({}),
        ))
        .await;
    assert!(local_only.is_success(), "{:?}", local_only.error);
    assert!(local_only.result.unwrap()["quotas"]
        .as_array()
        .is_some_and(Vec::is_empty));
}

#[tokio::test]
async fn provider_usage_probes_six_accounts_with_a_four_request_concurrency_cap() {
    use custos_contracts::OAuthTokenRecord;
    use std::sync::atomic::{AtomicUsize, Ordering};

    struct SixAccountQuotaProbe {
        started: AtomicUsize,
        active: AtomicUsize,
        max_active: AtomicUsize,
        started_notify: tokio::sync::Notify,
        release: tokio::sync::Semaphore,
    }

    #[async_trait::async_trait]
    impl crate::application::providers::usage::UsageQuotaProbe for SixAccountQuotaProbe {
        async fn probe(
            &self,
            _service: &str,
            _token: &str,
        ) -> Result<serde_json::Value, custos_contracts::DomainError> {
            let active = self.active.fetch_add(1, Ordering::SeqCst) + 1;
            self.max_active.fetch_max(active, Ordering::SeqCst);
            self.started.fetch_add(1, Ordering::SeqCst);
            self.started_notify.notify_waiters();
            self.release
                .acquire()
                .await
                .map_err(|error| custos_contracts::DomainError::Validation(error.to_string()))?
                .forget();
            self.active.fetch_sub(1, Ordering::SeqCst);
            Ok(serde_json::json!({
                "status": "available",
                "windows": [{"name":"weekly","used_percent":20.0}],
                "source": "six-account-test"
            }))
        }
    }

    let store = Arc::new(custos_storage::SqliteTaskStore::new_in_memory().unwrap());
    let service = Arc::new(TaskService::new(store.clone()));
    let sessions = Arc::new(SessionManager::with_store(store.clone()));
    let bridge = Arc::new(BridgeService::new(sessions.clone(), service.clone()));
    let repo = Arc::new(store.providers().clone());
    let credentials = crate::credential_tests::fake_credentials(repo.clone());
    let probe = Arc::new(SixAccountQuotaProbe {
        started: AtomicUsize::new(0),
        active: AtomicUsize::new(0),
        max_active: AtomicUsize::new(0),
        started_notify: tokio::sync::Notify::new(),
        release: tokio::sync::Semaphore::new(0),
    });
    let dispatcher = Arc::new(
        LocalApiDispatcher::new(service, sessions, bridge)
            .with_sqlite_store(store.clone())
            .with_usage_runs(store)
            .with_providers(repo.clone())
            .with_credentials(credentials.clone())
            .with_usage_quota_probe(probe.clone()),
    );

    for index in 0..6 {
        let provider_id = format!("copilot-account-{index}");
        let saved = dispatcher
            .handle_request(ApiRequest::new(
                format!("provider-{index}"),
                "v1.providers.save",
                serde_json::json!({
                    "id": provider_id,
                    "service_type": "copilot",
                    "name": format!("Copilot account {index}"),
                    "status": "active"
                }),
            ))
            .await;
        assert!(saved.is_success(), "{:?}", saved.error);

        let mut provider_config = repo
            .get_provider(&provider_id)
            .unwrap()
            .expect("saved provider exists");
        provider_config.status = "active".into();
        provider_config.api_key_masked = "oauth".into();
        let token = OAuthTokenRecord {
            provider_id,
            service_type: "copilot".into(),
            access_token: format!("test-token-{index}"),
            refresh_token: None,
            expires_at: i64::MAX / 2,
            token_type: "bearer".into(),
            scope: None,
            created_at: 1,
            updated_at: 2,
        };
        credentials
            .save_oauth_connection(&token, Some(&provider_config))
            .await
            .unwrap();
    }

    let usage_dispatcher = dispatcher.clone();
    let request = tokio::spawn(async move {
        usage_dispatcher
            .handle_request(ApiRequest::new(
                "six-account-usage",
                "v1.providers.usage",
                serde_json::json!({ "include_quota": true, "force_refresh": true }),
            ))
            .await
    });

    while probe.started.load(Ordering::SeqCst) < 4 {
        let notified = probe.started_notify.notified();
        if probe.started.load(Ordering::SeqCst) >= 4 {
            break;
        }
        notified.await;
    }
    assert_eq!(probe.started.load(Ordering::SeqCst), 4);
    assert_eq!(probe.active.load(Ordering::SeqCst), 4);
    assert_eq!(probe.max_active.load(Ordering::SeqCst), 4);

    probe.release.add_permits(6);
    let response = request.await.unwrap();
    assert!(response.is_success(), "{:?}", response.error);
    let quotas = response.result.unwrap()["quotas"]
        .as_array()
        .unwrap()
        .clone();
    assert_eq!(quotas.len(), 6);
    assert!(quotas.iter().all(|row| row["status"] == "available"));
    assert_eq!(probe.started.load(Ordering::SeqCst), 6);
    assert_eq!(probe.active.load(Ordering::SeqCst), 0);
    assert_eq!(probe.max_active.load(Ordering::SeqCst), 4);
}

#[path = "providers_catalog_tests.rs"]
mod catalog;
