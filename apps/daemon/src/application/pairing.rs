//! Mobile QR Pairing & Device Registry (`v1.pairing.*`).
//!
//! Uses single-use pairing tickets with TTL and monotonic `authority_epoch`
//! so revoking a mobile device immediately invalidates its session.

use super::*;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::RwLock;
use std::time::{SystemTime, UNIX_EPOCH};

const OFFER_TTL_SECS: u64 = 300;

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// Detects the machine's real LAN IPv4 address (no packets sent) + active daemon HTTP port
/// so mobile QR pairing codes work out-of-the-box on local Wi-Fi instead of embedding `localhost`.
fn detect_lan_endpoint() -> String {
    let port: u16 = std::env::var("CUSTOS_HTTP_PORT")
        .ok()
        .and_then(|v| v.trim().parse().ok())
        .or_else(|| {
            let home = std::env::var("HOME").ok()?;
            let raw = std::fs::read_to_string(
                std::path::PathBuf::from(home).join(".custos/profiles/default/daemon.http_port"),
            )
            .ok()?;
            raw.trim().parse().ok()
        })
        .unwrap_or(3000);
    let ip = std::net::UdpSocket::bind("0.0.0.0:0")
        .ok()
        .and_then(|sock| {
            sock.connect("8.8.8.8:80").ok()?;
            Some(sock.local_addr().ok()?.ip().to_string())
        })
        .filter(|addr| !addr.starts_with("127."))
        .unwrap_or_else(|| "127.0.0.1".to_string());
    format!("http://{ip}:{port}")
}

#[derive(Debug, Clone, Serialize)]
pub struct PairingOfferRecord {
    pub ticket: String,
    pub host_id: String,
    pub authority_epoch: u64,
    pub expires_at: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct PairedDeviceRecord {
    pub device_id: String,
    pub device_name: String,
    pub public_key_hex: String,
    #[serde(skip_serializing)]
    pub token_hash: String,
    pub push_token: Option<String>,
    pub paired_at: u64,
    pub authority_epoch: u64,
    pub revoked: bool,
}

pub struct PairingRegistry {
    host_id: String,
    host_pk_hex: String,
    authority_epoch: AtomicU64,
    offers: RwLock<HashMap<String, PairingOfferRecord>>,
    devices: RwLock<HashMap<String, PairedDeviceRecord>>,
}

impl Default for PairingRegistry {
    fn default() -> Self {
        Self::new()
    }
}

impl PairingRegistry {
    pub fn new() -> Self {
        Self {
            host_id: new_id("host"),
            host_pk_hex: custos_contracts::digest(new_id("pk").as_bytes()),
            authority_epoch: AtomicU64::new(1),
            offers: RwLock::new(HashMap::new()),
            devices: RwLock::new(HashMap::new()),
        }
    }

    pub fn current_epoch(&self) -> u64 {
        self.authority_epoch.load(Ordering::SeqCst)
    }

    pub fn create_offer(&self, lan_endpoint: Option<&str>, relay_url: Option<&str>) -> serde_json::Value {
        let ticket = new_id("tkt").replace('-', "");
        let epoch = self.current_epoch();
        let expires_at = now_secs() + OFFER_TTL_SECS;
        if let Ok(mut guard) = self.offers.write() {
            guard.retain(|_, o| o.expires_at > now_secs());
            guard.insert(
                ticket.clone(),
                PairingOfferRecord {
                    ticket: ticket.clone(),
                    host_id: self.host_id.clone(),
                    authority_epoch: epoch,
                    expires_at,
                },
            );
        }
        let mut uri = format!(
            "custos://pair?host={}&pk={}&epoch={}&ticket={}",
            self.host_id, self.host_pk_hex, epoch, ticket
        );
        if let Some(lan) = lan_endpoint.filter(|s| !s.trim().is_empty()) {
            uri.push_str(&format!("&lan={lan}"));
        }
        if let Some(relay) = relay_url.filter(|s| !s.trim().is_empty()) {
            uri.push_str(&format!("&relay={relay}"));
        }
        serde_json::json!({
            "host_id": self.host_id,
            "public_key_hex": self.host_pk_hex,
            "authority_epoch": epoch,
            "ticket": ticket,
            "expires_at": expires_at,
            "uri": uri,
        })
    }

    pub fn exchange_ticket(
        &self,
        ticket: &str,
        device_name: &str,
        public_key_hex: &str,
        push_token: Option<String>,
        requested_token: Option<String>,
    ) -> Result<serde_json::Value, String> {
        let offer = {
            let mut guard = self.offers.write().map_err(|e| e.to_string())?;
            guard
                .remove(ticket.trim())
                .ok_or_else(|| "Invalid or already used pairing ticket".to_string())?
        };
        if offer.expires_at < now_secs() {
            return Err("Pairing ticket expired".into());
        }
        let device_id = new_id("mob");
        let epoch = self.current_epoch();
        let device_token = requested_token
            .filter(|t| !t.trim().is_empty())
            .unwrap_or_else(|| new_id("tok").replace('-', ""));
        let record = PairedDeviceRecord {
            device_id: device_id.clone(),
            device_name: if device_name.trim().is_empty() {
                "Custos Mobile".into()
            } else {
                device_name.trim().to_string()
            },
            public_key_hex: public_key_hex.to_string(),
            token_hash: custos_contracts::digest(device_token.as_bytes()),
            push_token,
            paired_at: now_secs(),
            authority_epoch: epoch,
            revoked: false,
        };
        if let Ok(mut guard) = self.devices.write() {
            guard.insert(device_id.clone(), record);
        }
        Ok(serde_json::json!({
            "deviceId": device_id,
            "device_id": device_id,
            "device_token": device_token,
            "host_id": self.host_id,
            "authority_epoch": epoch,
        }))
    }

    pub fn list_devices(&self) -> serde_json::Value {
        let devices: Vec<PairedDeviceRecord> = self
            .devices
            .read()
            .map(|g| g.values().cloned().collect())
            .unwrap_or_default();
        serde_json::json!({
            "host_id": self.host_id,
            "authority_epoch": self.current_epoch(),
            "devices": devices,
        })
    }

    pub fn revoke_device(&self, device_id: &str) -> Result<u64, String> {
        let mut guard = self.devices.write().map_err(|e| e.to_string())?;
        let dev = guard
            .get_mut(device_id)
            .ok_or_else(|| format!("Unknown device_id '{device_id}'"))?;
        dev.revoked = true;
        let next_epoch = self.authority_epoch.fetch_add(1, Ordering::SeqCst) + 1;
        Ok(next_epoch)
    }

    pub fn is_valid_paired_token(&self, token: &str) -> bool {
        let trimmed = token.trim();
        if trimmed.is_empty() {
            return false;
        }
        let target_hash = custos_contracts::digest(trimmed.as_bytes());
        let current_epoch = self.current_epoch();
        self.devices.read().ok().is_some_and(|g| {
            g.values()
                .any(|d| !d.revoked && d.authority_epoch == current_epoch && d.token_hash == target_hash)
        })
    }
}

#[derive(Deserialize)]
struct ExchangeParams {
    ticket: Option<String>,
    device_name: Option<String>,
    public_key_hex: Option<String>,
    push_token: Option<String>,
    #[serde(rename = "deviceToken")]
    device_token: Option<String>,
}

impl LocalApiDispatcher {
    pub(crate) async fn handle_pairing(&self, req: ApiRequest) -> ApiResponse {
        match req.method.as_str() {
            "v1.pairing.offer.create" => {
                let raw_lan = req.params.get("lan_endpoint").and_then(|v| v.as_str()).map(str::trim);
                let auto_lan = detect_lan_endpoint();
                let effective_lan = match raw_lan {
                    Some(v) if !v.is_empty() && !v.contains("localhost") && !v.contains("127.0.0.1") => v,
                    _ => auto_lan.as_str(),
                };
                let relay = req.params.get("relay_url").and_then(|v| v.as_str());
                let mut offer = self.kernel.pairing.create_offer(Some(effective_lan), relay);
                offer["lan_endpoint"] = serde_json::json!(effective_lan);
                if let Some(store) = self.kernel.sqlite_store.as_ref() {
                    if let Ok(state) = store.mobile_pairing().ensure_host_state(
                        offer["host_id"].as_str().unwrap_or("host"),
                        offer["public_key_hex"].as_str().unwrap_or(""),
                    ) {
                        let old_host = offer["host_id"].as_str().unwrap_or("").to_string();
                        let old_epoch = offer["authority_epoch"].as_u64().unwrap_or(1);
                        offer["host_id"] = serde_json::json!(state.host_id);
                        offer["authority_epoch"] = serde_json::json!(state.authority_epoch);
                        if let Some(uri) = offer["uri"].as_str() {
                            let updated = uri
                                .replace(&format!("host={old_host}"), &format!("host={}", state.host_id))
                                .replace(&format!("epoch={old_epoch}"), &format!("epoch={}", state.authority_epoch));
                            offer["uri"] = serde_json::json!(updated);
                        }
                    }
                }
                ApiResponse::success(req.id, offer)
            }
            "v1.pairing.exchange" => {
                let p: ExchangeParams = match serde_json::from_value(req.params) {
                    Ok(v) => v,
                    Err(e) => return ApiResponse::error(req.id, format!("Invalid pairing params: {e}")),
                };
                let ticket = p.ticket.unwrap_or_default();
                let name = p.device_name.unwrap_or_else(|| "Custos Mobile".into());
                let pk = p.public_key_hex.unwrap_or_default();
                let push_tok = p.push_token.clone();
                match self
                    .kernel
                    .pairing
                    .exchange_ticket(&ticket, &name, &pk, p.push_token, p.device_token)
                {
                    Ok(val) => {
                        if let Some(store) = self.kernel.sqlite_store.as_ref() {
                            let dev_id = val["device_id"].as_str().unwrap_or("");
                            let tok = val["device_token"].as_str().unwrap_or("");
                            let epoch = val["authority_epoch"].as_u64().unwrap_or(1);
                            let _ = store.mobile_pairing().ensure_host_state(
                                val["host_id"].as_str().unwrap_or("host"),
                                "",
                            );
                            let _ = store.mobile_pairing().insert_device(
                                dev_id,
                                &name,
                                &pk,
                                tok,
                                push_tok.as_deref(),
                                now_secs(),
                                epoch,
                            );
                        }
                        ApiResponse::success(req.id, val)
                    }
                    Err(err) => ApiResponse::error(req.id, err),
                }
            }
            "v1.pairing.devices.list" => {
                if let Some(store) = self.kernel.sqlite_store.as_ref() {
                    if let (Ok(state), Ok(devices)) = (
                        store.mobile_pairing().ensure_host_state("host-local", ""),
                        store.mobile_pairing().list_devices(),
                    ) {
                        return ApiResponse::success(
                            req.id,
                            serde_json::json!({
                                "host_id": state.host_id,
                                "authority_epoch": state.authority_epoch,
                                "devices": devices,
                            }),
                        );
                    }
                }
                ApiResponse::success(req.id, self.kernel.pairing.list_devices())
            }
            "v1.pairing.devices.revoke" => {
                let Some(device_id) = req.params.get("device_id").and_then(|v| v.as_str()) else {
                    return ApiResponse::error(req.id, "Missing device_id");
                };
                if let Some(store) = self.kernel.sqlite_store.as_ref() {
                    if let Ok(epoch) = store.mobile_pairing().revoke_device(device_id) {
                        let _ = self.kernel.pairing.revoke_device(device_id);
                        return ApiResponse::success(
                            req.id,
                            serde_json::json!({ "revoked": true, "authority_epoch": epoch }),
                        );
                    }
                }
                match self.kernel.pairing.revoke_device(device_id) {
                    Ok(epoch) => ApiResponse::success(
                        req.id,
                        serde_json::json!({ "revoked": true, "authority_epoch": epoch }),
                    ),
                    Err(err) => ApiResponse::error(req.id, err),
                }
            }
            _ => ApiResponse::error(req.id, format!("Unknown pairing method: {}", req.method)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pairing_ticket_is_single_use_and_revoke_bumps_epoch() {
        let reg = PairingRegistry::new();
        let offer = reg.create_offer(Some("http://192.168.1.10:7777"), None);
        let ticket = offer["ticket"].as_str().unwrap().to_string();
        assert!(offer["uri"].as_str().unwrap().starts_with("custos://pair?"));

        let res = reg
            .exchange_ticket(&ticket, "iPhone 16 Pro", "pk-hex-1", None, None)
            .unwrap();
        let dev_id = res["device_id"].as_str().unwrap().to_string();
        assert_eq!(res["authority_epoch"].as_u64().unwrap(), 1);

        // Replay must fail
        assert!(reg
            .exchange_ticket(&ticket, "Evil Clone", "pk-hex-2", None, None)
            .is_err());

        // Revoke bumps epoch
        let next_epoch = reg.revoke_device(&dev_id).unwrap();
        assert_eq!(next_epoch, 2);
        assert_eq!(reg.current_epoch(), 2);
    }
}
