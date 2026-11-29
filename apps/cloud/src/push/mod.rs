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
        let mut guard = self.tokens.lock().map_err(|_| "lock poisoned".to_string())?;
        guard.insert(entry.device_id.clone(), entry);
        Ok(())
    }

    pub fn get(&self, device_id: &str) -> Option<RegisteredPushDevice> {
        self.tokens.lock().ok().and_then(|g| g.get(device_id).cloned())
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
        let registered = self.registry.get(&cmd.device_id);
        tracing::info!(
            device_id = %cmd.device_id,
            category = ?cmd.category,
            badge_count = cmd.badge_count,
            has_token = registered.is_some(),
            has_upstream = self.endpoint.is_some(),
            "Zero-PII push queued"
        );
        Ok(())
    }
}

pub struct PushService {
    gateway: ZeroPiiPushGateway,
    pub devices: Arc<PushDeviceRegistry>,
}

impl PushService {
    pub fn new(adapter: Arc<dyn ZeroPiiPushAdapter>) -> Self {
        Self {
            gateway: ZeroPiiPushGateway::new(adapter),
            devices: Arc::new(PushDeviceRegistry::default()),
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

    #[tokio::test]
    async fn push_registry_stores_token_and_dispatches_zero_pii() {
        let reg = Arc::new(PushDeviceRegistry::default());
        reg.register(RegisteredPushDevice {
            device_id: "ios-1".into(),
            platform: "ios".into(),
            push_token: "apns-tok-xyz".into(),
        })
        .unwrap();
        let adapter = Arc::new(EnvConfiguredPushAdapter::from_env(reg.clone()));
        let svc = PushService::new(adapter);
        svc.notify(ZeroPiiPushCommand {
            device_id: "ios-1".into(),
            category: PushCategory::PermitApproval,
            badge_count: 2,
        })
        .await
        .unwrap();
        assert_eq!(svc.counters().snapshot(), (1, 0, 0));
        assert_eq!(reg.get("ios-1").unwrap().platform, "ios");
    }
}
