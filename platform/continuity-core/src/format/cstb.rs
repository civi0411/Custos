//! Atomic `CSTB v1` container (`seal`, `decode`, `open_with_bk`) with 96B Ed25519 trailer.

use super::header::{OuterHeader, OUTER_HEADER_LEN};
use super::key_wrap::{KeyWrapEntry, WrapTarget, KEY_WRAP_ENTRY_LEN, MAX_KEY_WRAPS};
use super::padding::{compress_and_pad, unpad_and_decompress, MAX_MANIFEST_BYTES};
use crate::crypto::{
    aead_open, aead_seal, blake3_hash, ct_eq, ed25519_verify, random_bytes, Secret32,
};
use crate::error::ContinuityError;
use ed25519_dalek::{Signer, SigningKey};
use serde::{de::DeserializeOwned, Serialize};

pub const TRAILER_LEN: usize = 96;
pub const MAX_BODY_CT_LEN: usize = MAX_MANIFEST_BYTES + 16;

#[derive(Debug, Clone)]
pub struct CstbBundle {
    pub header: OuterHeader,
    pub key_wraps: Vec<KeyWrapEntry>,
    pub body_nonce: [u8; 24],
    pub body_ciphertext: Vec<u8>,
    pub bundle_hash: [u8; 32],
    pub bundle_sig: [u8; 64],
    body_aad: Vec<u8>,
}

impl CstbBundle {
    pub fn seal<T: Serialize>(
        manifest: &T,
        header: OuterHeader,
        wrap_targets: &[WrapTarget<'_>],
        sender_sk_ed25519: &SigningKey,
    ) -> Result<(Self, Vec<u8>), ContinuityError> {
        let bk = Secret32::random()?;
        Self::seal_with_key(manifest, header, wrap_targets, sender_sk_ed25519, &bk)
    }

    pub fn seal_with_key<T: Serialize>(
        manifest: &T,
        header: OuterHeader,
        wrap_targets: &[WrapTarget<'_>],
        sender_sk_ed25519: &SigningKey,
        bk: &Secret32,
    ) -> Result<(Self, Vec<u8>), ContinuityError> {
        if wrap_targets.is_empty() || wrap_targets.len() > MAX_KEY_WRAPS {
            return Err(ContinuityError::Validation(format!(
                "wrap_targets count {} must be in 1..={MAX_KEY_WRAPS}",
                wrap_targets.len()
            )));
        }

        let mut key_wraps = Vec::with_capacity(wrap_targets.len());
        for target in wrap_targets {
            key_wraps.push(KeyWrapEntry::seal_target(
                bk.as_bytes(),
                &header.opaque_stream_id,
                header.epoch,
                target,
            )?);
        }

        let raw_msgpack = rmp_serde::to_vec_named(manifest)
            .map_err(|e| ContinuityError::Format(format!("MsgPack serialize failed: {e}")))?;
        let padded = compress_and_pad(&raw_msgpack)?;
        let body_nonce = random_bytes::<24>()?;

        let mut wire =
            Vec::with_capacity(OUTER_HEADER_LEN + 2 + key_wraps.len() * KEY_WRAP_ENTRY_LEN + 32);
        header.encode_into(&mut wire);
        wire.extend_from_slice(&(key_wraps.len() as u16).to_le_bytes());
        for kw in &key_wraps {
            kw.encode_into(&mut wire);
        }
        wire.extend_from_slice(&body_nonce);

        let body_ct_len = padded
            .len()
            .checked_add(16)
            .ok_or_else(|| ContinuityError::Format("Ciphertext len overflow".into()))?;
        if body_ct_len > MAX_BODY_CT_LEN {
            return Err(ContinuityError::Format(
                "Body ciphertext exceeds MAX_BODY_CT_LEN".into(),
            ));
        }
        wire.extend_from_slice(&(body_ct_len as u64).to_le_bytes());

        let body_aad = wire.clone();
        let body_ciphertext = aead_seal(bk.as_bytes(), &body_nonce, &body_aad, &padded)?;
        wire.extend_from_slice(&body_ciphertext);

        let bundle_hash = blake3_hash(&wire);
        let mut sig_msg = Vec::with_capacity(15 + 32);
        sig_msg.extend_from_slice(b"custos-cstb-v1:");
        sig_msg.extend_from_slice(&bundle_hash);
        let bundle_sig = sender_sk_ed25519.sign(&sig_msg).to_bytes();

        wire.extend_from_slice(&bundle_hash);
        wire.extend_from_slice(&bundle_sig);

        let bundle = Self {
            header,
            key_wraps,
            body_nonce,
            body_ciphertext,
            bundle_hash,
            bundle_sig,
            body_aad,
        };
        Ok((bundle, wire))
    }

    pub fn decode(wire: &[u8]) -> Result<Self, ContinuityError> {
        let min_len = OUTER_HEADER_LEN + 2 + KEY_WRAP_ENTRY_LEN + 24 + 8 + 16 + TRAILER_LEN;
        if wire.len() < min_len {
            return Err(ContinuityError::Format(
                "CSTB bundle shorter than minimum wire length".into(),
            ));
        }
        let header = OuterHeader::decode(&wire[..OUTER_HEADER_LEN])?;
        let wrap_count =
            u16::from_le_bytes([wire[OUTER_HEADER_LEN], wire[OUTER_HEADER_LEN + 1]]) as usize;
        if wrap_count == 0 || wrap_count > MAX_KEY_WRAPS {
            return Err(ContinuityError::Format(format!(
                "Invalid wrap_count {wrap_count}"
            )));
        }

        let wraps_start = OUTER_HEADER_LEN + 2;
        let wraps_bytes = wrap_count
            .checked_mul(KEY_WRAP_ENTRY_LEN)
            .ok_or_else(|| ContinuityError::Format("wrap_count overflow".into()))?;
        let wraps_end = wraps_start
            .checked_add(wraps_bytes)
            .ok_or_else(|| ContinuityError::Format("wraps_end overflow".into()))?;
        let body_hdr_end = wraps_end
            .checked_add(32)
            .ok_or_else(|| ContinuityError::Format("body_hdr_end overflow".into()))?;
        if body_hdr_end > wire.len() {
            return Err(ContinuityError::Format(
                "Truncated key wraps or body header".into(),
            ));
        }

        let mut key_wraps = Vec::with_capacity(wrap_count);
        for i in 0..wrap_count {
            let off = wraps_start + i * KEY_WRAP_ENTRY_LEN;
            key_wraps.push(KeyWrapEntry::decode(&wire[off..off + KEY_WRAP_ENTRY_LEN])?);
        }

        let mut body_nonce = [0u8; 24];
        body_nonce.copy_from_slice(&wire[wraps_end..wraps_end + 24]);
        let ct_len_u64 = u64::from_le_bytes(wire[wraps_end + 24..body_hdr_end].try_into().unwrap());
        let ct_len = usize::try_from(ct_len_u64)
            .map_err(|_| ContinuityError::Format("body_ct_len exceeds addressable usize".into()))?;
        if !(16..=MAX_BODY_CT_LEN).contains(&ct_len) {
            return Err(ContinuityError::Format(format!(
                "Invalid body_ct_len {ct_len}"
            )));
        }

        let body_end = body_hdr_end
            .checked_add(ct_len)
            .ok_or_else(|| ContinuityError::Format("body_end overflow".into()))?;
        let expected_total = body_end
            .checked_add(TRAILER_LEN)
            .ok_or_else(|| ContinuityError::Format("total length overflow".into()))?;
        if expected_total != wire.len() {
            return Err(ContinuityError::Format(format!(
                "CSTB wire length mismatch: expected {expected_total}, got {}",
                wire.len()
            )));
        }

        let computed_hash = blake3_hash(&wire[..body_end]);
        let mut bundle_hash = [0u8; 32];
        bundle_hash.copy_from_slice(&wire[body_end..body_end + 32]);
        if !ct_eq(&computed_hash, &bundle_hash) {
            return Err(ContinuityError::Crypto("CSTB bundle_hash mismatch".into()));
        }

        let mut bundle_sig = [0u8; 64];
        bundle_sig.copy_from_slice(&wire[body_end + 32..expected_total]);
        let mut sig_msg = Vec::with_capacity(15 + 32);
        sig_msg.extend_from_slice(b"custos-cstb-v1:");
        sig_msg.extend_from_slice(&bundle_hash);
        ed25519_verify(&header.sender_ed25519_pub, &sig_msg, &bundle_sig)?;

        Ok(Self {
            header,
            key_wraps,
            body_nonce,
            body_ciphertext: wire[body_hdr_end..body_end].to_vec(),
            bundle_hash,
            bundle_sig,
            body_aad: wire[..body_hdr_end].to_vec(),
        })
    }

    pub fn open_with_bk<T: DeserializeOwned>(&self, bk: &[u8; 32]) -> Result<T, ContinuityError> {
        let padded = aead_open(bk, &self.body_nonce, &self.body_aad, &self.body_ciphertext)?;
        let raw_msgpack = unpad_and_decompress(&padded)?;
        rmp_serde::from_slice(&raw_msgpack)
            .map_err(|e| ContinuityError::Format(format!("MsgPack deserialize failed: {e}")))
    }
}
