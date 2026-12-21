//! Pure-Rust cryptographic primitives (`XChaCha20-Poly1305`, `Ed25519`, `X25519`, `BLAKE3`).

use crate::error::ContinuityError;
use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use ed25519_dalek::{Signature, Signer, SigningKey, Verifier, VerifyingKey};
use subtle::ConstantTimeEq;
use x25519_dalek::{PublicKey as X25519Pub, StaticSecret as X25519Secret};
use zeroize::{Zeroize, ZeroizeOnDrop};

#[derive(Clone, Zeroize, ZeroizeOnDrop)]
pub struct Secret32(pub [u8; 32]);

impl Secret32 {
    pub fn random() -> Result<Self, ContinuityError> {
        let mut buf = [0u8; 32];
        getrandom::getrandom(&mut buf)
            .map_err(|e| ContinuityError::Crypto(format!("CSPRNG failed: {e}")))?;
        Ok(Self(buf))
    }

    pub fn as_bytes(&self) -> &[u8; 32] {
        &self.0
    }
}

pub fn random_bytes<const N: usize>() -> Result<[u8; N], ContinuityError> {
    let mut buf = [0u8; N];
    getrandom::getrandom(&mut buf)
        .map_err(|e| ContinuityError::Crypto(format!("CSPRNG failed: {e}")))?;
    Ok(buf)
}

pub fn ct_eq(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && bool::from(a.ct_eq(b))
}

pub fn blake3_hash(data: &[u8]) -> [u8; 32] {
    *blake3::hash(data).as_bytes()
}

pub fn blake3_128(data: &[u8]) -> [u8; 16] {
    let full = blake3::hash(data);
    let mut out = [0u8; 16];
    out.copy_from_slice(&full.as_bytes()[..16]);
    out
}

pub fn blake3_keyed(key: &[u8; 32], data: &[u8]) -> [u8; 32] {
    *blake3::keyed_hash(key, data).as_bytes()
}

pub fn aead_seal(
    key: &[u8; 32],
    nonce: &[u8; 24],
    aad: &[u8],
    plaintext: &[u8],
) -> Result<Vec<u8>, ContinuityError> {
    let cipher = XChaCha20Poly1305::new(key.into());
    cipher
        .encrypt(
            XNonce::from_slice(nonce),
            Payload {
                msg: plaintext,
                aad,
            },
        )
        .map_err(|_| ContinuityError::Crypto("AEAD encryption failed".into()))
}

pub fn aead_open(
    key: &[u8; 32],
    nonce: &[u8; 24],
    aad: &[u8],
    ciphertext: &[u8],
) -> Result<Vec<u8>, ContinuityError> {
    let cipher = XChaCha20Poly1305::new(key.into());
    cipher
        .decrypt(
            XNonce::from_slice(nonce),
            Payload {
                msg: ciphertext,
                aad,
            },
        )
        .map_err(|_| ContinuityError::Crypto("AEAD authentication failed".into()))
}

/// RFC 7748 §6.1: rejects all-zero shared secrets (low-order curve points).
pub fn x25519_ecdh(
    our_secret: &[u8; 32],
    peer_public: &[u8; 32],
) -> Result<Secret32, ContinuityError> {
    let secret = X25519Secret::from(*our_secret);
    let peer = X25519Pub::from(*peer_public);
    let shared = secret.diffie_hellman(&peer);
    if ct_eq(shared.as_bytes(), &[0u8; 32]) {
        return Err(ContinuityError::Crypto(
            "Rejected low-order X25519 public key".into(),
        ));
    }
    Ok(Secret32(*shared.as_bytes()))
}

pub fn x25519_public_from_secret(secret: &[u8; 32]) -> [u8; 32] {
    let s = X25519Secret::from(*secret);
    *X25519Pub::from(&s).as_bytes()
}

pub fn generate_ed25519_keypair() -> Result<(Secret32, [u8; 32]), ContinuityError> {
    let sk_bytes = Secret32::random()?;
    let sk = SigningKey::from_bytes(sk_bytes.as_bytes());
    let pk = sk.verifying_key().to_bytes();
    Ok((sk_bytes, pk))
}

pub fn ed25519_sign(sk_bytes: &[u8; 32], domain_msg: &[u8]) -> [u8; 64] {
    let sk = SigningKey::from_bytes(sk_bytes);
    sk.sign(domain_msg).to_bytes()
}

pub fn ed25519_verify(
    pk_bytes: &[u8; 32],
    domain_msg: &[u8],
    sig_bytes: &[u8; 64],
) -> Result<(), ContinuityError> {
    let vk = VerifyingKey::from_bytes(pk_bytes)
        .map_err(|_| ContinuityError::Crypto("Invalid Ed25519 public key".into()))?;
    let sig = Signature::from_bytes(sig_bytes);
    vk.verify(domain_msg, &sig)
        .map_err(|_| ContinuityError::Crypto("Invalid Ed25519 signature".into()))
}

pub fn sign_x25519_binding(sk_ed: &[u8; 32], pk_x25519: &[u8; 32]) -> [u8; 64] {
    let mut msg = Vec::with_capacity(23 + 32);
    msg.extend_from_slice(b"custos-x25519-bind-v1:");
    msg.extend_from_slice(pk_x25519);
    ed25519_sign(sk_ed, &msg)
}

pub fn verify_x25519_binding(
    pk_ed: &[u8; 32],
    pk_x25519: &[u8; 32],
    binding_sig: &[u8; 64],
) -> Result<(), ContinuityError> {
    let mut msg = Vec::with_capacity(23 + 32);
    msg.extend_from_slice(b"custos-x25519-bind-v1:");
    msg.extend_from_slice(pk_x25519);
    ed25519_verify(pk_ed, &msg, binding_sig)
}
