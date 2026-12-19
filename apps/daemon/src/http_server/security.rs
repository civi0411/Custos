use std::sync::atomic::{AtomicU16, Ordering};

const CUSTOS_UI_PORTS: &[&str] = &["1420", "1421", "3000", "4173"];
static ACTIVE_LAN_GATEWAY_PORT: AtomicU16 = AtomicU16::new(0);

pub fn set_lan_gateway_port(port: Option<u16>) {
    ACTIVE_LAN_GATEWAY_PORT.store(port.unwrap_or(0), Ordering::SeqCst);
}

pub fn active_lan_gateway_port() -> Option<u16> {
    match ACTIVE_LAN_GATEWAY_PORT.load(Ordering::SeqCst) {
        0 => None,
        p => Some(p),
    }
}

fn has_enforced_ipc_token() -> bool {
    std::env::var("CUSTOS_IPC_TOKEN")
        .ok()
        .is_some_and(|v| !v.trim().is_empty())
}

fn is_custom_allowed_origin(lower_origin: &str) -> bool {
    std::env::var("CUSTOS_ALLOWED_ORIGINS")
        .ok()
        .is_some_and(|raw| {
            raw.split(',')
                .map(|entry| entry.trim().to_ascii_lowercase())
                .any(|entry| !entry.is_empty() && entry == lower_origin)
        })
}

fn is_loopback_peer(ip: std::net::IpAddr) -> bool {
    match ip {
        std::net::IpAddr::V4(v4) => v4.is_loopback(),
        std::net::IpAddr::V6(v6) => {
            v6.is_loopback() || v6.to_ipv4_mapped().is_some_and(|v4| v4.is_loopback())
        }
    }
}

pub(super) fn is_allowed_local_origin(origin: &str) -> bool {
    let lower = origin.trim().to_ascii_lowercase();
    if matches!(
        lower.as_str(),
        "tauri://localhost" | "http://tauri.localhost" | "https://tauri.localhost"
    ) || is_custom_allowed_origin(&lower)
    {
        return true;
    }

    let Some(authority) = lower
        .strip_prefix("http://")
        .or_else(|| lower.strip_prefix("https://"))
    else {
        return false;
    };

    // An Origin is scheme + authority only. Parse this narrow local profile
    // strictly instead of using a prefix match: `localhost.evil` and
    // `127.0.0.1.attacker.test` must never inherit local-client trust.
    if authority.is_empty() || authority.contains(['/', '?', '#', '@']) {
        return false;
    }

    if has_enforced_ipc_token() {
        if matches!(authority, "localhost" | "127.0.0.1" | "[::1]") {
            return true;
        }
        return ["localhost:", "127.0.0.1:", "[::1]:"]
            .iter()
            .find_map(|prefix| authority.strip_prefix(prefix))
            .is_some_and(|port| {
                !port.is_empty() && port.bytes().all(|byte| byte.is_ascii_digit())
            });
    }

    // Without CUSTOS_IPC_TOKEN, only trusted Custos UI ports (plus active LAN gateway port) are accepted on loopback.
    ["localhost:", "127.0.0.1:", "[::1]:"]
        .iter()
        .find_map(|prefix| authority.strip_prefix(prefix))
        .is_some_and(|port| {
            CUSTOS_UI_PORTS.contains(&port)
                || active_lan_gateway_port().is_some_and(|gp| port == gp.to_string())
        })
}

pub fn is_allowed_origin(origin: &str) -> bool {
    if is_allowed_local_origin(origin) {
        return true;
    }

    let lower = origin.trim().to_ascii_lowercase();
    let Some(authority) = lower
        .strip_prefix("http://")
        .or_else(|| lower.strip_prefix("https://"))
    else {
        return false;
    };
    if authority.is_empty() || authority.contains(['/', '?', '#', '@']) {
        return false;
    }

    is_allowed_lan_origin(authority)
}

fn is_allowed_lan_origin(authority: &str) -> bool {
    let host = if let Some(rest) = authority.strip_prefix('[') {
        match rest.split_once(']') {
            Some((h, "")) => h,
            Some((h, port_part))
                if port_part
                    .strip_prefix(':')
                    .is_some_and(|p| !p.is_empty() && p.bytes().all(|b| b.is_ascii_digit())) =>
            {
                h
            }
            _ => return false,
        }
    } else if let Some((h, p)) = authority.rsplit_once(':') {
        if p.is_empty() || !p.bytes().all(|b| b.is_ascii_digit()) {
            return false;
        }
        h
    } else {
        authority
    };
    let Ok(ip) = host.parse::<std::net::IpAddr>() else {
        return false;
    };
    !is_loopback_peer(ip) && super::caller_scope::is_allowed_remote_ip(ip, false)
}

pub fn is_authorized_ipc_client(
    peer_ip: std::net::IpAddr,
    origin: Option<&str>,
    auth_header: Option<&str>,
    custom_token_header: Option<&str>,
    query_token: Option<&str>,
) -> bool {
    // 1. Strict Origin check: if an Origin header is present, it MUST be an allowed origin
    if let Some(org) = origin {
        if !is_allowed_origin(org) {
            return false;
        }
    }

    // 2. Token enforcement: if CUSTOS_IPC_TOKEN is mandated, origin cannot bypass it
    if let Ok(expected_token) = std::env::var("CUSTOS_IPC_TOKEN") {
        let expected = expected_token.trim();
        if !expected.is_empty() {
            let provided = auth_header
                .and_then(|h| {
                    h.strip_prefix("Bearer ")
                        .or_else(|| h.strip_prefix("bearer "))
                })
                .map(|s| s.trim())
                .or_else(|| custom_token_header.map(|s| s.trim()))
                .or_else(|| query_token.map(|s| s.trim()));

            return provided.is_some_and(|p| {
                let a = p.as_bytes();
                let b = expected.as_bytes();
                a.len() == b.len()
                    && a.iter()
                        .zip(b.iter())
                        .fold(0u8, |acc, (x, y)| acc | (x ^ y))
                        == 0
            });
        }
    }

    // 3. Default loopback allowance when CUSTOS_IPC_TOKEN is not strictly enforced:
    // require a loopback peer AND (if Origin is set) a trusted local UI origin.
    is_loopback_peer(peer_ip) && origin.is_none_or(is_allowed_local_origin)
}
