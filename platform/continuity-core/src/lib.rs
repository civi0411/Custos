//! Zero-I/O Custos Continuity Core (`CSTB v1`, E2EE key hierarchy, pure SecretGate).

pub mod crypto;
pub mod epoch;
pub mod error;
pub mod format;
pub mod grant;
pub mod hkdf_bip39;
pub mod secret_gate;
pub mod traits;

pub use crypto::{
    aead_open, aead_seal, blake3_128, blake3_hash, blake3_keyed, ct_eq, ed25519_sign,
    ed25519_verify, generate_ed25519_keypair, random_bytes, sign_x25519_binding,
    verify_x25519_binding, x25519_ecdh, x25519_public_from_secret, Secret32,
};

pub fn hex_encode(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

pub fn hex_decode(raw: &str) -> Result<Vec<u8>, ContinuityError> {
    if raw.len() % 2 != 0 {
        return Err(ContinuityError::Format("Odd hex length".into()));
    }
    let mut out = Vec::with_capacity(raw.len() / 2);
    for chunk in raw.as_bytes().chunks(2) {
        let s = std::str::from_utf8(chunk)
            .map_err(|_| ContinuityError::Format("Invalid UTF-8 hex".into()))?;
        let b = u8::from_str_radix(s, 16)
            .map_err(|_| ContinuityError::Format("Invalid hex byte".into()))?;
        out.push(b);
    }
    Ok(out)
}
pub use epoch::EpochKey;
pub use error::ContinuityError;
pub use format::{
    CstbBundle, KdfKind, KeyWrapEntry, OuterHeader, WrapTarget, FLAG_HAS_XET_REFS, FLAG_PADDED,
    MAX_BODY_CT_LEN, MAX_MANIFEST_BYTES,
};
pub use grant::GrantEnvelope;
pub use hkdf_bip39::{
    compute_sas_code, decode_wrk_recovery_words, derive_local_epoch_store_key,
    derive_opaque_stream_id, derive_stream_id_key, derive_wrk_recovery_wrap_key,
    encode_wrk_recovery_words,
};
pub use secret_gate::{
    BlockReason, PermitReason, SecretFinding, SecretFindingKind, SecretGate, SecretScanReport,
    SecretVerdict,
};
pub use traits::{BundleStorePort, MailboxPort};

#[cfg(test)]
mod tests;
