use crate::{ModelProvider, ModelResponse, ProviderRequest};
use async_trait::async_trait;
use custos_contracts::DomainError;
use std::sync::Arc;

use super::classification::classify_provider;
use super::credentials::{CredentialResolver, EnvCredentialResolver};

#[derive(Clone)]
pub struct RouterModelProvider {
    pub(crate) resolver: Arc<dyn CredentialResolver>,
    pub(crate) http_client: reqwest::Client,
    pub(crate) codex_endpoint: String,
    pub(crate) native_local: Option<Arc<dyn crate::ModelPort>>,
}

impl RouterModelProvider {
    pub fn new(resolver: Arc<dyn CredentialResolver>) -> Self {
        Self {
            resolver,
            codex_endpoint: "https://chatgpt.com/backend-api/codex/responses".into(),
            http_client: reqwest::Client::builder()
                .connect_timeout(std::time::Duration::from_secs(30))
                .read_timeout(std::time::Duration::from_secs(180))
                .build()
                .unwrap_or_default(),
            native_local: None,
        }
    }

    pub fn with_native_local(mut self, native_local: Arc<dyn crate::ModelPort>) -> Self {
        self.native_local = Some(native_local);
        self
    }

    pub fn with_env_fallback() -> Self {
        Self::new(Arc::new(EnvCredentialResolver))
    }

    /// Determines the provider service type from a given model identifier.
    pub fn classify_provider(model: &str) -> &'static str {
        classify_provider(model)
    }

    #[cfg(test)]
    pub(crate) fn responses_payload(req: &ProviderRequest, model: &str) -> serde_json::Value {
        super::classification::responses_payload(req, model)
    }
}

fn is_failover_eligible(err_str: &str) -> bool {
    let lower = err_str.to_ascii_lowercase();
    err_str.contains("429")
        || err_str.contains("401")
        || err_str.contains("403")
        || err_str.contains("500")
        || err_str.contains("502")
        || err_str.contains("503")
        || err_str.contains("504")
        || err_str.contains("529")
        || lower.contains("resource_exhausted")
        || lower.contains("quota exhausted")
        || lower.contains("rate limit")
        || lower.contains("model unavailable")
        || lower.contains("overloaded")
        || lower.contains("connection failed")
        || lower.contains("timed out")
}

#[async_trait]
impl ModelProvider for RouterModelProvider {
    fn provider_id(&self) -> &str {
        "unified-router"
    }

    async fn stream(
        &self,
        req: &ProviderRequest,
    ) -> Result<tokio::sync::mpsc::Receiver<crate::ProviderEvent>, DomainError> {
        let mut routed = req.clone();
        let service = Self::classify_provider(&routed.model);
        let candidate_service = if service == "gemini-oauth" {
            "gemini"
        } else {
            service
        };
        if service == "native-local" {
            routed.provider_account_id = None;
        } else if routed.provider_account_id.is_none() {
            routed.provider_account_id = self
                .resolver
                .select_account(candidate_service, &routed.model)
                .await?;
        }

        let max_retries = 4;
        let mut attempts = 0;
        let mut tried_accounts = std::collections::HashSet::new();
        loop {
            attempts += 1;
            if let Some(ref acc) = routed.provider_account_id {
                tried_accounts.insert(acc.clone());
            }
            match self.dispatch_stream_attempt(&routed).await {
                Ok(rx) => return Ok(rx),
                Err(err) => {
                    let err_str = err.to_string();
                    if is_failover_eligible(&err_str)
                        && attempts < max_retries
                        && service != "native-local"
                    {
                        if let Ok(Some(next_account)) = self
                            .resolver
                            .select_account(candidate_service, &routed.model)
                            .await
                        {
                            if !tried_accounts.contains(&next_account) {
                                tracing::info!(
                                    service,
                                    model = %routed.model,
                                    previous_account = ?routed.provider_account_id,
                                    failover_account = %next_account,
                                    "Transient/account error encountered; auto-failing over to next available account in pool"
                                );
                                routed.provider_account_id = Some(next_account);
                                continue;
                            }
                        }
                    }
                    return Err(err);
                }
            }
        }
    }

    async fn generate(&self, req: &ProviderRequest) -> Result<ModelResponse, DomainError> {
        let mut routed = req.clone();
        let service = Self::classify_provider(&routed.model);
        let candidate_service = if service == "gemini-oauth" {
            "gemini"
        } else {
            service
        };
        if service == "native-local" {
            routed.provider_account_id = None;
        } else if routed.provider_account_id.is_none() {
            routed.provider_account_id = self
                .resolver
                .select_account(candidate_service, &routed.model)
                .await?;
        }

        let max_retries = 4;
        let mut attempts = 0;
        let mut tried_accounts = std::collections::HashSet::new();
        loop {
            attempts += 1;
            if let Some(ref acc) = routed.provider_account_id {
                tried_accounts.insert(acc.clone());
            }
            match self.dispatch_generate_attempt(&routed).await {
                Ok(resp) => return Ok(resp),
                Err(err) => {
                    let err_str = err.to_string();
                    if is_failover_eligible(&err_str)
                        && attempts < max_retries
                        && service != "native-local"
                    {
                        if let Ok(Some(next_account)) = self
                            .resolver
                            .select_account(candidate_service, &routed.model)
                            .await
                        {
                            if !tried_accounts.contains(&next_account) {
                                tracing::info!(
                                    service,
                                    model = %routed.model,
                                    previous_account = ?routed.provider_account_id,
                                    failover_account = %next_account,
                                    "Transient/account error encountered; auto-failing over to next available account in pool"
                                );
                                routed.provider_account_id = Some(next_account);
                                continue;
                            }
                        }
                    }
                    return Err(err);
                }
            }
        }
    }

    async fn execute_turn(
        &self,
        req: crate::turn::ModelTurnRequest,
    ) -> Result<tokio::sync::mpsc::Receiver<crate::turn::ModelTurnEvent>, DomainError> {
        let service = Self::classify_provider(&req.requested_model);
        if service == "native-local" {
            let local = self.native_local.as_ref().ok_or_else(|| {
                DomainError::Validation(
                    "Native local inference runtime is not configured".to_string(),
                )
            })?;
            return local.execute_turn(req).await;
        }

        let flat_prompt = req
            .structured_messages
            .iter()
            .map(|m| {
                m.content
                    .iter()
                    .filter_map(|c| match c {
                        crate::conversation::message::MessageContentBlock::Text(t) => {
                            Some(t.text.clone())
                        }
                        _ => None,
                    })
                    .collect::<Vec<_>>()
                    .join("\n")
            })
            .collect::<Vec<_>>()
            .join("\n\n");

        let mut provider_req = crate::request::ProviderRequest::new(
            req.attempt_id.to_string(),
            req.task_id.to_string(),
            1,
            flat_prompt,
            req.requested_model.clone(),
        );
        let candidate_service = if service == "gemini-oauth" {
            "gemini"
        } else {
            service
        };
        provider_req.provider_account_id = self
            .resolver
            .select_account(candidate_service, &provider_req.model)
            .await?;

        match self.send_stream_request(&provider_req).await {
            Ok((resp, wire, actual_provider, actual_model)) => {
                Ok(crate::routing::streaming::stream_turn_response_observed(
                    resp,
                    req.attempt_id,
                    actual_provider,
                    actual_model,
                    wire,
                    std::time::Duration::from_secs(45),
                ))
            }
            Err(err) => {
                let (tx, rx) = tokio::sync::mpsc::channel(2);
                let attempt_id = req.attempt_id;
                let provider_id = self.provider_id().to_string();
                let requested_model = req.requested_model.clone();
                tokio::spawn(async move {
                    let _ = tx
                        .send(crate::turn::ModelTurnEvent {
                            attempt_id,
                            sequence: 1,
                            actual_provider: Some(provider_id),
                            actual_model: Some(requested_model),
                            actual_transport: None,
                            delta: crate::turn::TurnDelta::Failed {
                                error_class: "router_error".to_string(),
                                message: err.to_string(),
                            },
                            usage_certainty: None,
                            provider_response_id: None,
                        })
                        .await;
                });
                Ok(rx)
            }
        }
    }
}

#[async_trait]
impl custos_contracts::inference::ModelPort for RouterModelProvider {
    fn provider_id(&self) -> &str {
        "unified-router"
    }

    async fn generate(
        &self,
        req: &custos_contracts::inference::ProviderRequest,
    ) -> Result<custos_contracts::inference::ModelResponse, DomainError> {
        let json_val =
            serde_json::to_value(req).map_err(|e| DomainError::Validation(e.to_string()))?;
        let internal_req: crate::request::ProviderRequest =
            serde_json::from_value(json_val).map_err(|e| DomainError::Validation(e.to_string()))?;
        let resp = <Self as ModelProvider>::generate(self, &internal_req).await?;
        let resp_json =
            serde_json::to_value(&resp).map_err(|e| DomainError::Validation(e.to_string()))?;
        serde_json::from_value(resp_json).map_err(|e| DomainError::Validation(e.to_string()))
    }

    async fn stream(
        &self,
        req: &custos_contracts::inference::ProviderRequest,
    ) -> Result<
        custos_contracts::inference::EventReceiver<custos_contracts::inference::ProviderEvent>,
        DomainError,
    > {
        let json_val =
            serde_json::to_value(req).map_err(|e| DomainError::Validation(e.to_string()))?;
        let internal_req: crate::request::ProviderRequest =
            serde_json::from_value(json_val).map_err(|e| DomainError::Validation(e.to_string()))?;
        let mut internal_rx = <Self as ModelProvider>::stream(self, &internal_req).await?;
        let (tx, rx) = tokio::sync::mpsc::channel(16);
        tokio::spawn(async move {
            loop {
                tokio::select! {
                    _ = tx.closed() => break,
                    maybe_ev = internal_rx.recv() => {
                        let Some(ev) = maybe_ev else { break; };
                        if let Ok(mapped) = serde_json::from_value::<
                            custos_contracts::inference::ProviderEvent,
                        >(serde_json::to_value(&ev).unwrap_or_default())
                        {
                            if tx.send(mapped).await.is_err() {
                                break;
                            }
                        }
                    }
                }
            }
        });
        Ok(crate::models::contracts::stream_bridge::from_tokio(rx))
    }
}
