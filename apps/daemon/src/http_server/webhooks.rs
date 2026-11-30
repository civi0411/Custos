//! Webhook ingress (`POST /v1/webhooks/:job_id`) reusing `custos-cloud`
//! `WebhookEnvelopeScrubber` (HMAC-SHA256) and `WebhookWakeRouter::validate_json_depth`.

use custos_cloud::webhook::{WebhookEnvelopeScrubber, WebhookWakeRouter};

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

