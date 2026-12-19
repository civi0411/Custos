use custos_protocol::relay::{
    PushDeliveryCounters, ZeroPiiPushAdapter, ZeroPiiPushCommand, ZeroPiiPushGateway,
};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RegisteredPushDevice {
    pub device_id: String,
    pub platform: String,
    pub push_token: String,
}

#[derive(Default)]
pub struct PushDeviceRegistry {
    tokens: Mutex<HashMap<String, RegisteredPushDevice>>,
}

impl PushDeviceRegistry {
    pub fn register(&self, entry: RegisteredPushDevice) -> Result<(), String> {
        let mut guard = self
            .tokens
            .lock()
            .map_err(|_| "lock poisoned".to_string())?;
        guard.insert(entry.device_id.clone(), entry);
        Ok(())
    }

    pub fn get(&self, device_id: &str) -> Option<RegisteredPushDevice> {
        self.tokens
            .lock()
            .ok()
            .and_then(|g| g.get(device_id).cloned())
    }
}

pub struct NoopPushAdapter;

#[async_trait::async_trait]
impl ZeroPiiPushAdapter for NoopPushAdapter {
    async fn send(&self, _cmd: &ZeroPiiPushCommand) -> Result<(), String> {
        Ok(())
    }
}

/// Environment-configured Zero-PII Push Adapter (APNs/FCM relay webhook when configured).
pub struct EnvConfiguredPushAdapter {
    pub registry: Arc<PushDeviceRegistry>,
    pub endpoint: Option<String>,
}

impl EnvConfiguredPushAdapter {
    pub fn from_env(registry: Arc<PushDeviceRegistry>) -> Self {
        Self {
            registry,
            endpoint: std::env::var("CUSTOS_PUSH_UPSTREAM_URL")
                .ok()
                .map(|v| v.trim().to_string())
                .filter(|v| !v.is_empty()),
        }
    }
}

#[async_trait::async_trait]
impl ZeroPiiPushAdapter for EnvConfiguredPushAdapter {
    async fn send(&self, cmd: &ZeroPiiPushCommand) -> Result<(), String> {
        let registered = self
            .registry
            .get(&cmd.device_id)
            .ok_or_else(|| format!("No push token registered for device '{}'.", cmd.device_id))?;
        let endpoint = self.endpoint.as_deref().ok_or_else(|| {
            "Push upstream is not configured (set CUSTOS_PUSH_UPSTREAM_URL).".to_string()
        })?;
        #[cfg(not(feature = "push-http"))]
        {
            let _ = (&registered, endpoint, cmd);
            return Err("push-http feature disabled in pure relay mode".into());
        }
        #[cfg(feature = "push-http")]
        {
            let parsed_endpoint = reqwest::Url::parse(endpoint)
                .map_err(|error| format!("Invalid push upstream URL: {error}"))?;
            let host = parsed_endpoint.host_str().unwrap_or_default();
            let is_loopback_http = parsed_endpoint.scheme() == "http"
                && matches!(host, "localhost" | "127.0.0.1" | "[::1]");
            if parsed_endpoint.scheme() != "https" && !is_loopback_http {
                return Err(
                    "Push upstream must use HTTPS (HTTP is allowed only on loopback).".into(),
                );
            }
            let body = serde_json::json!({
                "device_id": registered.device_id,
                "platform": registered.platform,
                "push_token": registered.push_token,
                "category": cmd.category,
                "badge_count": cmd.badge_count,
            });
            let response = reqwest::Client::new()
                .post(endpoint)
                .json(&body)
                .send()
                .await
                .map_err(|error| format!("Push upstream request failed: {error}"))?;
            if !response.status().is_success() {
                return Err(format!("Push upstream returned {}.", response.status()));
            }
            tracing::info!(
                device_id = %cmd.device_id,
                category = ?cmd.category,
                badge_count = cmd.badge_count,
                "Push upstream accepted notification"
            );
            Ok(())
        }
    }
}

pub struct PushService {
    gateway: ZeroPiiPushGateway,
    pub devices: Arc<PushDeviceRegistry>,
}

impl PushService {
    pub fn new(adapter: Arc<dyn ZeroPiiPushAdapter>) -> Self {
        Self::with_devices(adapter, Arc::new(PushDeviceRegistry::default()))
    }

    pub fn with_devices(
        adapter: Arc<dyn ZeroPiiPushAdapter>,
        devices: Arc<PushDeviceRegistry>,
    ) -> Self {
        Self {
            gateway: ZeroPiiPushGateway::new(adapter),
            devices,
        }
    }

    pub async fn notify(&self, cmd: ZeroPiiPushCommand) -> Result<(), String> {
        self.gateway.dispatch(&cmd).await
    }

    pub fn counters(&self) -> &PushDeliveryCounters {
        &self.gateway.counters
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use custos_protocol::relay::PushCategory;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    #[cfg(feature = "push-http")]
    #[tokio::test]
    async fn configured_push_posts_registered_token_and_reports_acceptance() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            let (mut stream, _) = listener.accept().await.unwrap();
            let mut request = Vec::new();
            let mut chunk = [0u8; 2048];
            loop {
                let size = stream.read(&mut chunk).await.unwrap();
                if size == 0 {
                    break;
                }
                request.extend_from_slice(&chunk[..size]);
                if String::from_utf8_lossy(&request).contains("apns-tok-xyz") {
                    break;
                }
            }
            let request = String::from_utf8_lossy(&request);
            assert!(request.contains("apns-tok-xyz"));
            stream
                .write_all(
                    b"HTTP/1.1 202 Accepted\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                )
                .await
                .unwrap();
        });
        let reg = Arc::new(PushDeviceRegistry::default());
        reg.register(RegisteredPushDevice {
            device_id: "ios-1".into(),
            platform: "ios".into(),
            push_token: "apns-tok-xyz".into(),
        })
        .unwrap();
        let adapter = Arc::new(EnvConfiguredPushAdapter {
            registry: reg.clone(),
            endpoint: Some(format!("http://{addr}/push")),
        });
        let svc = PushService::new(adapter);
        svc.notify(ZeroPiiPushCommand {
            device_id: "ios-1".into(),
            category: PushCategory::PermitApproval,
            badge_count: 2,
        })
        .await
        .unwrap();
        server.await.unwrap();
        assert_eq!(svc.counters().snapshot(), (1, 0, 0));
        assert_eq!(reg.get("ios-1").unwrap().platform, "ios");
    }

    #[tokio::test]
    async fn unconfigured_push_does_not_report_success() {
        let reg = Arc::new(PushDeviceRegistry::default());
        reg.register(RegisteredPushDevice {
            device_id: "ios-1".into(),
            platform: "ios".into(),
            push_token: "apns-tok-xyz".into(),
        })
        .unwrap();
        let adapter = EnvConfiguredPushAdapter {
            registry: reg,
            endpoint: None,
        };
        let error = adapter
            .send(&ZeroPiiPushCommand {
                device_id: "ios-1".into(),
                category: PushCategory::PermitApproval,
                badge_count: 2,
            })
            .await
            .unwrap_err();
        assert!(error.contains("not configured"));
    }

    #[cfg(feature = "push-http")]
    #[tokio::test]
    async fn push_refuses_to_send_tokens_over_external_http() {
        let reg = Arc::new(PushDeviceRegistry::default());
        reg.register(RegisteredPushDevice {
            device_id: "ios-1".into(),
            platform: "ios".into(),
            push_token: "apns-tok-xyz".into(),
        })
        .unwrap();
        let adapter = EnvConfiguredPushAdapter {
            registry: reg,
            endpoint: Some("http://push.example.com/send".into()),
        };
        let error = adapter
            .send(&ZeroPiiPushCommand {
                device_id: "ios-1".into(),
                category: PushCategory::PermitApproval,
                badge_count: 2,
            })
            .await
            .unwrap_err();
        assert!(error.contains("must use HTTPS"));
    }
}
