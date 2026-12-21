mod browser;
use custos_sdk::local_api::LocalApiClient;
use custos_sdk::{ensure_daemon_client_async, ApiRequest, DaemonLifecycleState, ProfileResolver};
use std::sync::Arc;
use tokio::sync::RwLock;

fn daemon_bootstrap_lock() -> &'static tokio::sync::Mutex<()> {
    static LOCK: std::sync::OnceLock<tokio::sync::Mutex<()>> = std::sync::OnceLock::new();
    LOCK.get_or_init(|| tokio::sync::Mutex::new(()))
}

#[derive(Clone)]
pub struct DesktopLifecycleManager {
    pub state: Arc<RwLock<DaemonLifecycleState>>,
    pub profile: ProfileResolver,
}

impl DesktopLifecycleManager {
    pub fn new(profile: ProfileResolver, initial: DaemonLifecycleState) -> Self {
        Self {
            state: Arc::new(RwLock::new(initial)),
            profile,
        }
    }

    pub async fn set_state(&self, new_state: DaemonLifecycleState) {
        let mut s = self.state.write().await;
        *s = new_state;
    }

    pub async fn get_state(&self) -> DaemonLifecycleState {
        *self.state.read().await
    }
}

#[tauri::command]
async fn custos_lifecycle_state(
    caller: tauri::Webview,
    lifecycle: tauri::State<'_, DesktopLifecycleManager>,
) -> Result<DaemonLifecycleState, String> {
    browser::authorize(&caller).map_err(|e| e.to_string())?;
    Ok(lifecycle.get_state().await)
}

#[tauri::command]
async fn custos_dispatch(
    caller: tauri::Webview,
    client_state: tauri::State<'_, tokio::sync::RwLock<Arc<LocalApiClient>>>,
    raw_json: String,
) -> Result<String, String> {
    browser::authorize(&caller).map_err(|e| e.to_string())?;
    let client = client_state.read().await.clone();
    let resp = client.dispatch_raw(&raw_json).await;
    Ok(resp)
}

#[tauri::command]
async fn custos_request(
    caller: tauri::Webview,
    client_state: tauri::State<'_, tokio::sync::RwLock<Arc<LocalApiClient>>>,
    lifecycle: tauri::State<'_, DesktopLifecycleManager>,
    method: String,
    params: serde_json::Value,
) -> Result<serde_json::Value, String> {
    browser::authorize(&caller).map_err(|e| e.to_string())?;
    let req_id = params
        .get("command_id")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| custos_contracts::new_id("ipc"));
    let req = ApiRequest {
        id: req_id,
        method,
        params,
    };
    if lifecycle.get_state().await == DaemonLifecycleState::Connecting {
        let _bootstrap_wait = daemon_bootstrap_lock().lock().await;
    }
    let current_client = client_state.read().await.clone();
    let resp = match current_client.send_request(req.clone()).await {
        Ok(r) => {
            lifecycle.set_state(DaemonLifecycleState::Ready).await;
            r
        }
        Err(e) => {
            let _recovery_guard = daemon_bootstrap_lock().lock().await;
            lifecycle.set_state(DaemonLifecycleState::Recovering).await;
            let profile = ProfileResolver::from_env();
            // Re-check whether another concurrent IPC call already recovered the daemon.
            let latest_client = client_state.read().await.clone();
            let recovered_client = if latest_client.ping().await.is_ok() {
                Ok(latest_client)
            } else {
                ensure_daemon_client_async(&profile).await
            };
            if let Ok(new_client) = recovered_client {
                *client_state.write().await = new_client.clone();
                let is_safe_retry = custos_protocol::local_api::is_retry_safe_rpc(&req.method)
                    || (custos_protocol::local_api::classify_rpc_access(&req.method)
                        == custos_protocol::local_api::RpcAccessKind::Mutation
                        && req
                            .params
                            .get("command_id")
                            .and_then(serde_json::Value::as_str)
                            .is_some_and(|id| !id.trim().is_empty()));
                if !is_safe_retry {
                    lifecycle.set_state(DaemonLifecycleState::Ready).await;
                    return Err(format!(
                        "Daemon connection lost during mutation '{}'; reconnected safely without blind retry ({e})",
                        req.method
                    ));
                }
                let retry_resp = new_client.send_request(req).await.map_err(|e2| {
                    tokio::spawn({
                        let lc = lifecycle.inner().clone();
                        async move {
                            lc.set_state(DaemonLifecycleState::Degraded).await;
                        }
                    });
                    format!("{e}; retry failed: {e2}")
                })?;
                lifecycle.set_state(DaemonLifecycleState::Ready).await;
                retry_resp
            } else {
                lifecycle.set_state(DaemonLifecycleState::Degraded).await;
                return Err(e);
            }
        }
    };
    if let Some(err) = resp.error {
        if err.contains("incompatible") || err.contains("schema mismatch") {
            lifecycle
                .set_state(DaemonLifecycleState::Incompatible)
                .await;
        }
        Err(err)
    } else {
        Ok(resp.result.unwrap_or(serde_json::Value::Null))
    }
}

#[tauri::command]
fn custos_http_endpoint(caller: tauri::Webview) -> Result<String, String> {
    browser::authorize(&caller).map_err(|e| e.to_string())?;
    let profile = ProfileResolver::from_env();
    let port = profile
        .read_http_port()
        .ok_or_else(|| "Daemon HTTP endpoint is unavailable".to_string())?;
    Ok(format!("http://127.0.0.1:{port}"))
}

#[tauri::command]
fn custos_ipc_token(caller: tauri::Webview) -> Result<Option<String>, String> {
    browser::authorize(&caller).map_err(|e| e.to_string())?;
    Ok(std::env::var("CUSTOS_IPC_TOKEN")
        .ok()
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty()))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let profile = ProfileResolver::from_env();
    let client = Arc::new(LocalApiClient::from_port(
        profile.read_port().unwrap_or(3000),
    ));
    let lifecycle = DesktopLifecycleManager::new(profile.clone(), DaemonLifecycleState::Connecting);

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(move |app| {
            // Windows: disable native OS titlebar so custom AppTopBar caption controls don't duplicate it,
            // while keeping DWM shadow + Win11 rounded corners & Snap Layout intact.
            #[cfg(target_os = "windows")]
            {
                use tauri::Manager;
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.set_decorations(false);
                    let _ = window.set_shadow(true);
                }
            }

            let app_handle = app.handle().clone();
            let bootstrap_profile = profile.clone();
            std::thread::spawn(move || {
                use tauri::Manager;
                tauri::async_runtime::block_on(async move {
                    let _guard = daemon_bootstrap_lock().lock().await;
                    let client_state =
                        app_handle.state::<tokio::sync::RwLock<Arc<LocalApiClient>>>();
                    let lc = app_handle.state::<DesktopLifecycleManager>();
                    let existing = client_state.read().await.clone();
                    if existing.ping().await.is_ok() {
                        lc.set_state(DaemonLifecycleState::Ready).await;
                        return;
                    }
                    match ensure_daemon_client_async(&bootstrap_profile).await {
                        Ok(connected_client) => {
                            *client_state.write().await = connected_client;
                            lc.set_state(DaemonLifecycleState::Ready).await;
                        }
                        Err(e) => {
                            tracing::warn!(
                                error = %e,
                                "Initial daemon connection failed; desktop will connect lazily on request"
                            );
                            if lc.get_state().await == DaemonLifecycleState::Connecting {
                                lc.set_state(DaemonLifecycleState::Degraded).await;
                            }
                        }
                    }
                });
            });
            Ok(())
        })
        .on_page_load(|view, payload| {
            if view.label() == "main" && payload.event() == tauri::webview::PageLoadEvent::Started {
                use tauri::Manager;
                if let Some(registry) = view.try_state::<browser::BrowserRegistry>() {
                    if let Ok(mut tabs) = registry.0.try_lock() {
                        tabs.clear();
                    }
                }
                for (label, child) in view.app_handle().webviews() {
                    if label.starts_with("browser-") {
                        if let Err(error) = child.close() {
                            tracing::debug!(%label, %error, "Browser cleanup during frontend reload failed");
                        }
                    }
                }
            }
        })
        .manage(tokio::sync::RwLock::new(client))
        .manage(lifecycle)
        .manage(browser::BrowserRegistry::default())
        .invoke_handler(tauri::generate_handler![
            browser::browser_command,
            custos_lifecycle_state,
            custos_http_endpoint,
            custos_ipc_token,
            custos_dispatch,
            custos_request
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
