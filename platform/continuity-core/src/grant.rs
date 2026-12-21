//! Signed `GrantEnvelope` preventing relay privilege escalation on `capability_mask` / `expires_at_ms`.

use crate::crypto::{
    aead_open, aead_seal, blake3_128, ed25519_sign, ed25519_verify, random_bytes, x25519_ecdh,
    x25519_public_from_secret, Secret32,
};
use crate::error::ContinuityError;
use crate::hkdf_bip39::hkdf_expand_32;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GrantEnvelope {
    pub grant_id: String,
    #[serde(with = "serde_bytes")]
    pub bundle_hash: [u8; 32],
    #[serde(with = "serde_bytes")]
    pub sender_ed25519_pub: [u8; 32],
    #[serde(with = "serde_bytes")]
    pub recipient_key_id: [u8; 16],
    #[serde(with = "serde_bytes")]
    pub ephemeral_pk_x25519: [u8; 32],
    #[serde(with = "serde_bytes")]
    pub wrap_nonce: [u8; 24],
    #[serde(with = "serde_bytes")]
    pub wrapped_bundle_key: Vec<u8>,
    pub capability_mask: u16,
    pub epoch: u64,
    pub expires_at_ms: i64,
    #[serde(with = "serde_bytes")]
    pub grant_sig_ed25519: [u8; 64],
}

impl GrantEnvelope {
    #[allow(clippy::too_many_arguments)]
    pub fn build_aad(
        grant_id: &str,
        bundle_hash: &[u8; 32],
        sender_ed25519_pub: &[u8; 32],
        recipient_key_id: &[u8; 16],
        ephemeral_pk_x25519: &[u8; 32],
        capability_mask: u16,
        epoch: u64,
        expires_at_ms: i64,
    ) -> Vec<u8> {
        let gid = grant_id.as_bytes();
        let mut out = Vec::with_capacity(4 + gid.len() + 32 + 32 + 16 + 32 + 2 + 8 + 8);
        out.extend_from_slice(&(gid.len() as u32).to_le_bytes());
        out.extend_from_slice(gid);
        out.extend_from_slice(bundle_hash);
        out.extend_from_slice(sender_ed25519_pub);
        out.extend_from_slice(recipient_key_id);
        out.extend_from_slice(ephemeral_pk_x25519);
        out.extend_from_slice(&capability_mask.to_le_bytes());
        out.extend_from_slice(&epoch.to_le_bytes());
        out.extend_from_slice(&expires_at_ms.to_le_bytes());
        out
    }

    #[allow(clippy::too_many_arguments)]
    pub fn seal(
        grant_id: impl Into<String>,
        bundle_hash: [u8; 32],
        bundle_key: &[u8; 32],
        recipient_x25519_pub: &[u8; 32],
        capability_mask: u16,
        epoch: u64,
        expires_at_ms: i64,
        sender_sk_ed25519: &[u8; 32],
        sender_ed25519_pub: [u8; 32],
    ) -> Result<Self, ContinuityError> {
        let grant_id = grant_id.into();
        let eph_sk = Secret32::random()?;
        let ephemeral_pk_x25519 = x25519_public_from_secret(eph_sk.as_bytes());
        let shared = x25519_ecdh(eph_sk.as_bytes(), recipient_x25519_pub)?;
        let recipient_key_id = blake3_128(recipient_x25519_pub);
        let wrap_key = hkdf_expand_32(
            Some(&recipient_key_id),
            shared.as_bytes(),
            b"custos:grant-wrap:v1",
        )?;
        let wrap_nonce = random_bytes::<24>()?;
        let aad = Self::build_aad(
            &grant_id,
            &bundle_hash,
            &sender_ed25519_pub,
            &recipient_key_id,
            &ephemeral_pk_x25519,
            capability_mask,
            epoch,
            expires_at_ms,
        );
        let wrapped_bundle_key = aead_seal(wrap_key.as_bytes(), &wrap_nonce, &aad, bundle_key)?;
        let mut sig_msg = Vec::with_capacity(16 + aad.len());
        sig_msg.extend_from_slice(b"custos-grant-v1:");
        sig_msg.extend_from_slice(&aad);
        let grant_sig_ed25519 = ed25519_sign(sender_sk_ed25519, &sig_msg);
        Ok(Self {
            grant_id,
            bundle_hash,
            sender_ed25519_pub,
            recipient_key_id,
            ephemeral_pk_x25519,
            wrap_nonce,
            wrapped_bundle_key,
            capability_mask,
            epoch,
            expires_at_ms,
            grant_sig_ed25519,
        })
    }

    pub fn verify_signature(&self) -> Result<(), ContinuityError> {
        let aad = Self::build_aad(
            &self.grant_id,
            &self.bundle_hash,
            &self.sender_ed25519_pub,
            &self.recipient_key_id,
            &self.ephemeral_pk_x25519,
            self.capability_mask,
            self.epoch,
            self.expires_at_ms,
        );
        let mut sig_msg = Vec::with_capacity(16 + aad.len());
        sig_msg.extend_from_slice(b"custos-grant-v1:");
        sig_msg.extend_from_slice(&aad);
        ed25519_verify(&self.sender_ed25519_pub, &sig_msg, &self.grant_sig_ed25519)
    }

    pub fn verify_and_open(
        &self,
        now_ms: i64,
        recipient_sk_x25519: &[u8; 32],
        is_member: impl Fn(&[u8; 32]) -> bool,
    ) -> Result<Secret32, ContinuityError> {
        if now_ms >= self.expires_at_ms {
            return Err(ContinuityError::Expired("GrantEnvelope expired".into()));
        }
        self.verify_signature()?;
        if !is_member(&self.sender_ed25519_pub) {
            return Err(ContinuityError::Validation(
                "Grant sender is not an active workspace member".into(),
            ));
        }
        let shared = x25519_ecdh(recipient_sk_x25519, &self.ephemeral_pk_x25519)?;
        let wrap_key = hkdf_expand_32(
            Some(&self.recipient_key_id),
            shared.as_bytes(),
            b"custos:grant-wrap:v1",
        )?;
        let aad = Self::build_aad(
            &self.grant_id,
            &self.bundle_hash,
            &self.sender_ed25519_pub,
            &self.recipient_key_id,
            &self.ephemeral_pk_x25519,
            self.capability_mask,
            self.epoch,
            self.expires_at_ms,
        );
        let bk = aead_open(
            wrap_key.as_bytes(),
            &self.wrap_nonce,
            &aad,
            &self.wrapped_bundle_key,
        )?;
        let arr: [u8; 32] = bk
            .try_into()
            .map_err(|_| ContinuityError::Format("Unwrapped BK must be 32 bytes".into()))?;
        Ok(Secret32(arr))
    }
}
