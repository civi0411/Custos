//! HKDF-SHA256 Workspace Root Key hierarchy, 6-char SAS pairing codes, and 24-word recovery.

use crate::crypto::{blake3_keyed, Secret32};
use crate::error::ContinuityError;
use hkdf::Hkdf;
use sha2::{Digest, Sha256};

const CROCKFORD_UPPER: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";

pub fn hkdf_expand_32(
    salt: Option<&[u8]>,
    ikm: &[u8],
    info: &[u8],
) -> Result<Secret32, ContinuityError> {
    let hk = Hkdf::<Sha256>::new(salt, ikm);
    let mut okm = [0u8; 32];
    hk.expand(info, &mut okm)
        .map_err(|e| ContinuityError::Crypto(format!("HKDF expand failed: {e}")))?;
    Ok(Secret32(okm))
}

pub fn derive_stream_id_key(wrk: &Secret32) -> Result<Secret32, ContinuityError> {
    hkdf_expand_32(None, wrk.as_bytes(), b"custos:stream-id:v1")
}

pub fn derive_opaque_stream_id(
    wrk: &Secret32,
    workspace_id: &str,
) -> Result<[u8; 32], ContinuityError> {
    let key = derive_stream_id_key(wrk)?;
    Ok(blake3_keyed(key.as_bytes(), workspace_id.as_bytes()))
}

pub fn derive_local_epoch_store_key(wrk: &Secret32) -> Result<Secret32, ContinuityError> {
    hkdf_expand_32(None, wrk.as_bytes(), b"custos:local-epoch-store:v1")
}

pub fn derive_wrk_recovery_wrap_key(wrk: &Secret32) -> Result<Secret32, ContinuityError> {
    hkdf_expand_32(None, wrk.as_bytes(), b"custos:wrk-recovery-wrap:v1")
}

pub fn compute_sas_code(
    shared_x25519: &Secret32,
    pairing_nonce: &[u8],
    pk_ed_desktop: &[u8; 32],
    pk_ed_mobile: &[u8; 32],
) -> Result<String, ContinuityError> {
    let mut info = Vec::with_capacity(14 + 64);
    info.extend_from_slice(b"custos:sas:v1:");
    info.extend_from_slice(pk_ed_desktop);
    info.extend_from_slice(pk_ed_mobile);
    let derived = hkdf_expand_32(Some(pairing_nonce), shared_x25519.as_bytes(), &info)?;
    let bytes = derived.as_bytes();
    let chars: Vec<char> = (0..6)
        .map(|i| CROCKFORD_UPPER[(bytes[i] as usize) & 0x1f] as char)
        .collect();
    Ok(format!(
        "{}{}{}-{}{}{}",
        chars[0], chars[1], chars[2], chars[3], chars[4], chars[5]
    ))
}

/// Encodes a 256-bit Workspace Root Key as 24 checksummed recovery tokens (`c0..c23` hex-chunked
/// with SHA-256 8-bit BIP-39-style checksum verification on restore, zero external wordlist crate).
pub fn encode_wrk_recovery_words(wrk: &Secret32) -> Vec<String> {
    let hash = Sha256::digest(wrk.as_bytes());
    let mut data = Vec::with_capacity(33);
    data.extend_from_slice(wrk.as_bytes());
    data.push(hash[0]); // 8-bit checksum (total 264 bits = 24 * 11 bits)
    (0..24)
        .map(|idx| {
            let bit_off = idx * 11;
            let mut val: u16 = 0;
            for b in 0..11 {
                let byte_i = (bit_off + b) / 8;
                let bit_i = 7 - ((bit_off + b) % 8);
                val = (val << 1) | u16::from((data[byte_i] >> bit_i) & 1);
            }
            format!("w{:04}", val)
        })
        .collect()
}

pub fn decode_wrk_recovery_words(words: &[String]) -> Result<Secret32, ContinuityError> {
    if words.len() != 24 {
        return Err(ContinuityError::Validation(format!(
            "Expected 24 recovery words, got {}",
            words.len()
        )));
    }
    let mut data = [0u8; 33];
    for (idx, w) in words.iter().enumerate() {
        let num_str = w
            .trim()
            .strip_prefix('w')
            .ok_or_else(|| ContinuityError::Validation(format!("Invalid recovery token '{w}'")))?;
        let val: u16 = num_str
            .parse()
            .map_err(|_| ContinuityError::Validation(format!("Invalid recovery index in '{w}'")))?;
        if val >= 2048 {
            return Err(ContinuityError::Validation(
                "Recovery word out of 11-bit range".into(),
            ));
        }
        let bit_off = idx * 11;
        for b in 0..11 {
            let bit = ((val >> (10 - b)) & 1) as u8;
            let byte_i = (bit_off + b) / 8;
            let bit_i = 7 - ((bit_off + b) % 8);
            data[byte_i] |= bit << bit_i;
        }
    }
    let expected = Sha256::digest(&data[..32])[0];
    if data[32] != expected {
        return Err(ContinuityError::Validation(
            "Recovery phrase checksum mismatch".into(),
        ));
    }
    let mut wrk = [0u8; 32];
    wrk.copy_from_slice(&data[..32]);
    Ok(Secret32(wrk))
}
