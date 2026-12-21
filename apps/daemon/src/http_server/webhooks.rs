//! Webhook ingress (`POST /v1/webhooks/:job_id`) reusing `custos-cloud`
//! `WebhookEnvelopeScrubber` (HMAC-SHA256) and `WebhookWakeRouter::validate_json_depth`.

use custos_cloud::webhook::{WebhookEnvelopeScrubber, WebhookWakeRouter};
use std::sync::Arc;
use tokio::net::TcpStream;

use super::handler::{read_request_body, write_json_response};
use crate::api::LocalApiDispatcher;
use crate::custos_local_api::ApiRequest;

pub(super) async fn handle_webhook_post(
    stream: &mut TcpStream,
    api: &Arc<LocalApiDispatcher>,
    path: &str,
    header_str: &str,
    initial_body: &[u8],
    content_length: usize,
    cors_origin_header: &str,
) -> Result<(), Box<dyn std::error::Error>> {
    let Some(body_bytes) =
        read_request_body(stream, initial_body, content_length, cors_origin_header).await?
    else {
        return Ok(());
    };
    let sig_header = header_str
        .lines()
        .find_map(|line| {
            let (k, v) = line.split_once(':')?;
            k.trim()
                .eq_ignore_ascii_case("x-hub-signature-256")
                .then(|| v.trim().to_string())
        })
        .unwrap_or_default();
    let secret = std::env::var("CUSTOS_WEBHOOK_SECRET").unwrap_or_default();
    if secret.trim().is_empty() {
        let err_body = serde_json::json!({ "error": "Webhook secret not configured" }).to_string();
        return write_json_response(stream, "401 Unauthorized", "", &err_body).await;
    }
    let (status, payload) = match WebhookIngressVerifier::verify_github_and_parse(
        secret.as_bytes(),
        &body_bytes,
        &sig_header,
    ) {
        Ok(parsed_payload) => {
            let job_id = path
                .trim_start_matches("/v1/webhooks/")
                .split('?')
                .next()
                .unwrap_or_default()
                .to_string();
            let caller_scope = format!("webhook:{job_id}");
            let dispatch_res = api
                .handle_request_with_caller_scope(
                    ApiRequest::new(
                        custos_contracts::new_id("whook"),
                        crate::custos_local_api::METHOD_AUTOMATION_JOBS_RUN,
                        serde_json::json!({
                            "job_id": job_id,
                            "webhook_payload": parsed_payload,
                        }),
                    ),
                    &caller_scope,
                )
                .await;
            if let Some(err) = dispatch_res.error {
                let http_status = if err.to_ascii_lowercase().contains("not found") {
                    "404 Not Found"
                } else {
                    "400 Bad Request"
                };
                (
                    http_status,
                    serde_json::json!({ "accepted": false, "job_id": job_id, "error": err })
                        .to_string(),
                )
            } else {
                (
                    "202 Accepted",
                    serde_json::json!({
                        "accepted": true,
                        "job_id": job_id,
                        "dispatched": dispatch_res.result
                    })
                    .to_string(),
                )
            }
        }
        Err(_) => (
            "401 Unauthorized",
            serde_json::json!({ "error": "Invalid webhook signature or payload" }).to_string(),
        ),
    };
    write_json_response(stream, status, "", &payload).await
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum WebhookVerifyError {
    InvalidSignature,
    PayloadTooDeep,
    InvalidJson(String),
}

pub struct WebhookIngressVerifier;

impl WebhookIngressVerifier {
    /// Verifies GitHub `X-Hub-Signature-256` and checks JSON depth before parsing
    /// untrusted external payloads.
    pub fn verify_github_and_parse(
        secret: &[u8],
        body: &[u8],
        signature_header: &str,
    ) -> Result<serde_json::Value, WebhookVerifyError> {
        if !WebhookEnvelopeScrubber::verify_github_signature(secret, body, signature_header) {
            return Err(WebhookVerifyError::InvalidSignature);
        }
        let val: serde_json::Value = serde_json::from_slice(body)
            .map_err(|e| WebhookVerifyError::InvalidJson(e.to_string()))?;
        if !WebhookWakeRouter::validate_json_depth(&val) {
            return Err(WebhookVerifyError::PayloadTooDeep);
        }
        Ok(val)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use custos_cloud::webhook::hmac_sha256;

    #[test]
    fn webhook_verifier_rejects_bad_sig_and_accepts_valid_github_payload() {
        let secret = b"whsec_test";
        let body = br#"{"action":"opened","number":42}"#;
        let mac = hmac_sha256(secret, body);
        let sig = format!(
            "sha256={}",
            mac.iter().map(|b| format!("{b:02x}")).collect::<String>()
        );
        assert!(WebhookIngressVerifier::verify_github_and_parse(secret, body, &sig).is_ok());
        assert_eq!(
            WebhookIngressVerifier::verify_github_and_parse(secret, body, "sha256=deadbeef"),
            Err(WebhookVerifyError::InvalidSignature)
        );
    }
}
