//! 4-step QR (< 240B URI) + 6-char Crockford SAS Pairing (`A7X-3K9`).

use base64::{engine::general_purpose::URL_SAFE_NO_PAD as B64URL, Engine as _};
use custos_continuity_core::{
    blake3_128, compute_sas_code, generate_ed25519_keypair, random_bytes, sign_x25519_binding,
    verify_x25519_binding, x25519_ecdh, x25519_public_from_secret, Secret32,
};
use custos_contracts::continuity::ContinuityDeviceId;
use custos_contracts::DomainError;
use custos_storage::{ContinuityDeviceRecord, SqliteTaskStore};

#[derive(Debug, Clone, serde::Serialize)]
pub(crate) struct SasPairingOffer {
    pub channel_id: String,
    pub qr_uri: String,
    pub pairing_nonce_b64: String,
    pub pk_ed_desktop_b64: String,
    pub pk_x_desktop_b64: String,
    pub x25519_binding_sig_b64: String,
}

#[derive(Debug, Clone, serde::Serialize)]
pub(crate) struct SasPairingConfirmResult {
    pub device_id: String,
    pub sas_code: String,
}

pub(crate) fn create_compact_pairing_offer(
    channel_id: &str,
    endpoint_hint: Option<&str>,
) -> Result<(SasPairingOffer, Secret32, [u8; 32], Secret32, [u8; 16]), DomainError> {
    let (sk_ed, pk_ed) =
        generate_ed25519_keypair().map_err(|e| DomainError::Validation(e.to_string()))?;
    let sk_x = Secret32::random().map_err(|e| DomainError::Validation(e.to_string()))?;
    let pk_x = x25519_public_from_secret(sk_x.as_bytes());
    let bind_sig = sign_x25519_binding(sk_ed.as_bytes(), &pk_x);
    let nonce = random_bytes::<16>().map_err(|e| DomainError::Validation(e.to_string()))?;

    let mut qr_uri = format!(
        "custos://pair?v=1&c={}&ed={}&x={}&s={}&n={}",
        channel_id,
        B64URL.encode(pk_ed),
        B64URL.encode(pk_x),
        B64URL.encode(bind_sig),
        B64URL.encode(nonce),
    );
    if let Some(ep) = endpoint_hint.filter(|s| !s.is_empty()) {
        let encoded: String = ep
            .bytes()
            .map(|b| match b {
                b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                    (b as char).to_string()
                }
                _ => format!("%{b:02X}"),
            })
            .collect();
        qr_uri.push_str(&format!("&e={encoded}"));
    }
    let offer = SasPairingOffer {
        channel_id: channel_id.to_string(),
        qr_uri,
        pairing_nonce_b64: B64URL.encode(nonce),
        pk_ed_desktop_b64: B64URL.encode(pk_ed),
        pk_x_desktop_b64: B64URL.encode(pk_x),
        x25519_binding_sig_b64: B64URL.encode(bind_sig),
    };
    Ok((offer, sk_ed, pk_ed, sk_x, nonce))
}

pub(crate) fn complete_sas_pairing(
    store: &SqliteTaskStore,
    workspace_id: &str,
    current_epoch: u64,
    sk_x_desktop: &Secret32,
    pk_ed_desktop: &[u8; 32],
    pairing_nonce: &[u8; 16],
    pk_ed_mobile: &[u8; 32],
    pk_x_mobile: &[u8; 32],
    x25519_bind_sig_mobile: &[u8; 64],
    label: Option<&str>,
    holds_wrk_backup: bool,
) -> Result<SasPairingConfirmResult, DomainError> {
    verify_x25519_binding(pk_ed_mobile, pk_x_mobile, x25519_bind_sig_mobile)
        .map_err(|e| DomainError::Unauthorized(e.to_string()))?;
    let shared = x25519_ecdh(sk_x_desktop.as_bytes(), pk_x_mobile)
        .map_err(|e| DomainError::Unauthorized(e.to_string()))?;
    let sas_code = compute_sas_code(&shared, pairing_nonce, pk_ed_desktop, pk_ed_mobile)
        .map_err(|e| DomainError::Validation(e.to_string()))?;

    let kid = blake3_128(pk_x_mobile);
    let dev_id = ContinuityDeviceId::from_entropy16(&kid);
    let now = chrono::Utc::now().timestamp_millis();
    store.continuity().upsert_device(&ContinuityDeviceRecord {
        device_id: dev_id.as_str().to_string(),
        workspace_id: workspace_id.to_string(),
        role: "own_device".into(),
        holds_wrk_backup,
        pubkey_ed25519: pk_ed_mobile.to_vec(),
        pubkey_x25519: pk_x_mobile.to_vec(),
        x25519_binding_sig: x25519_bind_sig_mobile.to_vec(),
        recipient_key_id: kid.to_vec(),
        label: label.map(str::to_string),
        paired_at: now,
        last_seen_at: Some(now),
        epoch_at_pair: current_epoch,
        status: "active".into(),
        iroh_node_id: None,
        revoked_at: None,
    })?;
    Ok(SasPairingConfirmResult {
        device_id: dev_id.as_str().to_string(),
        sas_code,
    })
}
