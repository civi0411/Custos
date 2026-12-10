//! Manual browser presentation. Agent browser execution remains daemon-owned.
use std::collections::{HashMap, VecDeque};
use std::sync::OnceLock;
use tauri::webview::{NewWindowResponse, PageLoadEvent, WebviewBuilder};
use tauri::{Emitter, LogicalPosition, LogicalSize, Manager, Rect, Webview, WebviewUrl};

const MAX_CHILD_WEBVIEWS: usize = 4;
static WEBVIEW_LRU: OnceLock<std::sync::Mutex<VecDeque<String>>> = OnceLock::new();

fn webview_label(id: &str) -> String {
    format!("browser-{id}")
}

fn touch_webview_lru(id: &str) {
    let lru = WEBVIEW_LRU.get_or_init(|| std::sync::Mutex::new(VecDeque::new()));
    if let Ok(mut guard) = lru.lock() {
        guard.retain(|k| k != id);
        guard.push_back(id.to_string());
    }
}

fn remove_webview_lru(id: &str) {
    if let Some(lru) = WEBVIEW_LRU.get() {
        if let Ok(mut guard) = lru.lock() {
            guard.retain(|k| k != id);
        }
    }
}

fn evict_lru_if_needed(
    app: &tauri::AppHandle,
    tabs: &mut HashMap<String, String>,
    incoming_id: &str,
) {
    let lru = WEBVIEW_LRU.get_or_init(|| std::sync::Mutex::new(VecDeque::new()));
    while tabs.len() >= MAX_CHILD_WEBVIEWS {
        let victim = lru
            .lock()
            .ok()
            .and_then(|mut g| {
                let pos = g.iter().position(|id| id != incoming_id)?;
                g.remove(pos)
            });
        let Some(victim_id) = victim else {
            break;
        };
        let victim_label = webview_label(&victim_id);
        if let Some(old_view) = app.get_webview(&victim_label) {
            let _ = old_view.close();
        }
        tabs.remove(&victim_id);
    }
}

#[derive(Default)]
pub struct BrowserRegistry(pub tokio::sync::Mutex<HashMap<String, String>>);

#[derive(Debug, thiserror::Error)]
pub enum BrowserError {
    #[error("Browser commands require the main application webview")]
    Forbidden,
    #[error("Invalid browser request: {0}")]
    Invalid(String),
    #[error(transparent)]
    Native(#[from] tauri::Error),
}

#[derive(serde::Deserialize)]
pub struct BrowserRequest {
    id: String,
    action: String,
    instance: Option<String>,
    user_agent: Option<String>,
    contain_fullscreen: Option<bool>,
    url: Option<String>,
    x: Option<f64>,
    y: Option<f64>,
    width: Option<f64>,
    height: Option<f64>,
    zoom: Option<f64>,
    visible: Option<bool>,
    allow_localhost: Option<bool>,
}

#[derive(Clone, serde::Serialize)]
pub struct BrowserState {
    pub id: String,
    pub instance: Option<String>,
    pub url: String,
    pub loading: bool,
    pub error: Option<String>,
}

fn is_blocked_browser_host(host: &str, allow_localhost: bool) -> bool {
    let lower = host
        .trim()
        .trim_start_matches('[')
        .trim_end_matches(']')
        .trim_end_matches('.')
        .to_ascii_lowercase();
    if let Ok(ip) = lower.parse::<std::net::IpAddr>() {
        return match ip {
            std::net::IpAddr::V4(v4) => {
                if v4.is_loopback() {
                    !allow_localhost
                } else {
                    let [a, b, _, _] = v4.octets();
                    v4.is_private()
                        || v4.is_link_local()
                        || v4.is_unspecified()
                        || v4.is_multicast()
                        || (a == 100 && (64..=127).contains(&b))
                }
            }
            std::net::IpAddr::V6(v6) => {
                if v6.is_loopback() {
                    !allow_localhost
                } else if let Some(v4) = v6.to_ipv4_mapped() {
                    is_blocked_browser_host(&v4.to_string(), allow_localhost)
                } else {
                    let s0 = v6.segments()[0];
                    v6.is_unspecified()
                        || v6.is_multicast()
                        || (s0 & 0xfe00) == 0xfc00
                        || (s0 & 0xffc0) == 0xfe80
                }
            }
        };
    }
    if lower == "localhost" || lower.ends_with(".localhost") {
        return !allow_localhost;
    }
    lower.ends_with(".local") || lower.ends_with(".internal") || lower.ends_with(".home.arpa")
}

fn allowed_url(url: &tauri::Url, allow_localhost: bool) -> bool {
    if url.as_str() == "about:blank" {
        return true;
    }
    if !matches!(url.scheme(), "http" | "https") {
        return false;
    }
    match url.host_str() {
        Some(host) => !is_blocked_browser_host(host, allow_localhost),
        None => false,
    }
}

fn parse_url(raw: &str, allow_localhost: bool) -> Result<tauri::Url, BrowserError> {
    let url = tauri::Url::parse(raw).map_err(|e| BrowserError::Invalid(e.to_string()))?;
    if !allowed_url(&url, allow_localhost) {
        return Err(BrowserError::Invalid(
            "Only public HTTP/HTTPS URLs and about:blank are allowed (private/metadata hosts blocked)".into(),
        ));
    }
    Ok(url)
}

fn emit(app: &tauri::AppHandle, state: BrowserState) {
    if let Err(error) = app.emit_to("main", "custos-browser-state", state) {
        tracing::debug!(%error, "Browser state delivery failed");
    }
}

pub fn authorize(caller: &Webview) -> Result<(), BrowserError> {
    if caller.label() == "main" {
        Ok(())
    } else {
        Err(BrowserError::Forbidden)
    }
}

async fn execute(
    caller: Webview,
    registry: tauri::State<'_, BrowserRegistry>,
    req: BrowserRequest,
) -> Result<Option<String>, BrowserError> {
    authorize(&caller)?;
    if req.id.is_empty()
        || req.id.len() > 100
        || !req
            .id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-')
    {
        return Err(BrowserError::Invalid("Invalid tab identity".into()));
    }
    // Async commands run off the main thread: add_child dispatches to that thread.
    let mut tabs = registry.0.lock().await;
    let app = caller.app_handle();
    let label = format!("browser-{}", req.id);
    tracing::debug!(tab_id = %req.id, action = %req.action, "Manual browser command");
    if req.action == "close" {
        if let Some(view) = app.get_webview(&label) {
            view.close()?;
        }
        tabs.remove(&req.id);
        remove_webview_lru(&req.id);
        return Ok(None);
    }
    let allow_localhost = req.allow_localhost.unwrap_or(false);
    if req.action == "create" && app.get_webview(&label).is_none() {
        evict_lru_if_needed(&app, &mut tabs, &req.id);
        let url = parse_url(req.url.as_deref().unwrap_or("about:blank"), allow_localhost)?;
        let navigation_app = app.clone();
        let navigation_id = req.id.clone();
        let navigation_instance = req.instance.clone();
        let popup_app = app.clone();
        let popup_id = req.id.clone();
        let popup_instance = req.instance.clone();
        let load_app = app.clone();
        let load_id = req.id.clone();
        let load_instance = req.instance.clone();
        let builder = WebviewBuilder::new(&label, WebviewUrl::External(url.clone()));
        let builder = if req.contain_fullscreen == Some(true) {
            builder.initialization_script_for_all_frames(include_str!("browser_fullscreen.js"))
        } else {
            builder
        };
        let builder = if let Some(user_agent) = req.user_agent.as_deref() {
            if user_agent.len() > 512 || user_agent.chars().any(char::is_control) {
                return Err(BrowserError::Invalid("Invalid browser user agent".into()));
            }
            builder.user_agent(user_agent)
        } else {
            builder
        };
        let builder = builder
            .on_navigation(move |url| {
                let allowed = allowed_url(url, allow_localhost);
                if !allowed {
                    emit(
                        &navigation_app,
                        BrowserState {
                            id: navigation_id.clone(),
                            instance: navigation_instance.clone(),
                            url: url.to_string(),
                            loading: false,
                            error: Some("Unsupported navigation scheme was blocked".into()),
                        },
                    );
                }
                allowed
            })
            .on_new_window(move |url, _| {
                emit(
                    &popup_app,
                    BrowserState {
                        id: popup_id.clone(),
                        instance: popup_instance.clone(),
                        url: url.to_string(),
                        loading: false,
                        error: Some(
                            "Popup blocked. Open its address in a Browser tab instead.".into(),
                        ),
                    },
                );
                NewWindowResponse::Deny
            })
            .on_page_load(move |view, payload| {
                let current_url = payload.url().to_string();
                let still_exists = view
                    .app_handle()
                    .get_webview(&webview_label(&load_id))
                    .is_some();
                if still_exists {
                    if let Some(registry) = view.try_state::<BrowserRegistry>() {
                        if let Ok(mut tabs) = registry.0.try_lock() {
                            tabs.insert(load_id.clone(), current_url.clone());
                        }
                    }
                }
                emit(
                    &load_app,
                    BrowserState {
                        id: load_id.clone(),
                        instance: load_instance.clone(),
                        url: current_url,
                        loading: payload.event() == PageLoadEvent::Started,
                        error: None,
                    },
                );
            });
        let view = caller.window().add_child(
            builder,
            LogicalPosition::new(-10000.0, -10000.0),
            LogicalSize::new(1.0, 1.0),
        )?;
        view.hide()?;
        tabs.insert(req.id.clone(), url.to_string());
        touch_webview_lru(&req.id);
    }
    touch_webview_lru(&req.id);
    let view = app
        .get_webview(&label)
        .ok_or_else(|| BrowserError::Invalid("Browser tab is not open".into()))?;
    match req.action.as_str() {
        "create" | "state" => {}
        "navigate" => {
            let target = parse_url(
                req.url
                    .as_deref()
                    .ok_or_else(|| BrowserError::Invalid("Missing URL".into()))?,
                allow_localhost,
            )?;
            tabs.insert(req.id.clone(), target.to_string());
            view.navigate(target)?;
        }
        "back" => view.eval("window.history.back()")?,
        "forward" => view.eval("window.history.forward()")?,
        "reload" => view.reload()?,
        "layout" => {
            let (x, y, width, height) = (
                req.x.unwrap_or(0.0),
                req.y.unwrap_or(0.0),
                req.width.unwrap_or(0.0),
                req.height.unwrap_or(0.0),
            );
            if ![x, y, width, height].iter().all(|v| v.is_finite()) || width < 0.0 || height < 0.0 {
                return Err(BrowserError::Invalid("Invalid bounds".into()));
            }
            if req.visible == Some(true) && width > 0.0 && height > 0.0 {
                view.set_bounds(Rect {
                    position: LogicalPosition::new(x, y).into(),
                    size: LogicalSize::new(width, height).into(),
                })?;
                view.show()?;
            } else {
                view.hide()?;
            }
        }
        "zoom" => {
            let zoom = req.zoom.unwrap_or(1.0);
            if !zoom.is_finite() || !(0.1..=4.0).contains(&zoom) {
                return Err(BrowserError::Invalid("Invalid zoom".into()));
            }
            view.set_zoom(zoom)?;
        }
        _ => return Err(BrowserError::Invalid("Unknown browser action".into())),
    }
    let current_url = tabs.get(&req.id).cloned();
    Ok(current_url)
}

#[tauri::command]
pub async fn browser_command(
    caller: Webview,
    registry: tauri::State<'_, BrowserRegistry>,
    request: BrowserRequest,
) -> Result<Option<String>, String> {
    execute(caller, registry, request)
        .await
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn navigation_is_limited_to_manual_web_content() {
        for url in ["https://example.com", "about:blank"] {
            assert!(parse_url(url, false).is_ok());
        }
        assert!(parse_url("http://localhost:5173", false).is_err());
        assert!(parse_url("http://localhost:5173", true).is_ok());
        assert!(parse_url("http://169.254.169.254/latest/meta-data", true).is_err());
        assert!(parse_url("http://192.168.1.10/admin", true).is_err());
        for url in [
            "file:///secret",
            "javascript:alert(1)",
            "tauri://localhost",
            "about:config",
            "data:text/html,hi",
            "not a url",
        ] {
            assert!(parse_url(url, false).is_err());
        }
    }
}
