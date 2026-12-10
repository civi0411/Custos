//! Cryptographic loopback identity handshake (`GET /api/auth/identity?nonce=...`).
//!
//! Proves via RFC 2104 HMAC-SHA256 over a `0600` profile identity secret that the process
//! bound to `(ip, port)` belongs to the same OS user, preventing local port-squatting.

use sha2::{Digest, Sha256};
use std::sync::OnceLock;

static PROCESS_IDENTITY_SECRET: OnceLock<String> = OnceLock::new();

/// Loads or creates the per-profile `0600` daemon identity secret (`daemon.identity`).
pub fn daemon_identity_secret() -> &'static str {
    PROCESS_IDENTITY_SECRET.get_or_init(|| {
        let profile = custos_protocol::profile::ProfileResolver::from_env();
        let path = profile.profile_dir().join("daemon.identity");
        if let Ok(existing) = std::fs::read_to_string(&path) {
            let trimmed = existing.trim();
            if trimmed.len() >= 32 {
                return trimmed.to_string();
            }
        }
        let generated = format!(
            "{}{}",
            uuid::Uuid::new_v4().simple(),
            uuid::Uuid::new_v4().simple()
        );
        let _ = profile.ensure_dir();
        if std::fs::write(&path, &generated).is_ok() {
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600));
            }
        }
        generated
    })
}

/// Computes `HMAC-SHA256(secret, "nonce|ip|port")` as lowercase hex without external HMAC crates.
pub fn compute_identity_proof(secret: &str, nonce: &str, bind_ip: &str, bind_port: u16) -> String {
    let msg = format!("{nonce}|{bind_ip}|{bind_port}");
    hmac_sha256_hex(secret.as_bytes(), msg.as_bytes())
}

pub fn hmac_sha256_hex(key: &[u8], msg: &[u8]) -> String {
    const BLOCK_SIZE: usize = 64;
    let mut k_block = [0u8; BLOCK_SIZE];
    if key.len() > BLOCK_SIZE {
        let digest = Sha256::digest(key);
        k_block[..32].copy_from_slice(&digest);
    } else {
        k_block[..key.len()].copy_from_slice(key);
    }

    let mut ipad = [0x36u8; BLOCK_SIZE];
    let mut opad = [0x5cu8; BLOCK_SIZE];
    for i in 0..BLOCK_SIZE {
        ipad[i] ^= k_block[i];
        opad[i] ^= k_block[i];
    }

    let mut inner = Sha256::new();
    inner.update(ipad);
    inner.update(msg);
    let inner_hash = inner.finalize();

    let mut outer = Sha256::new();
    outer.update(opad);
    outer.update(inner_hash);
    format!("{:x}", outer.finalize())
}

/// Verifies a hex proof in constant time.
pub fn verify_identity_proof(
    secret: &str,
    nonce: &str,
    bind_ip: &str,
    bind_port: u16,
    provided_hex: &str,
) -> bool {
    let expected = compute_identity_proof(secret, nonce, bind_ip, bind_port);
    if expected.len() != provided_hex.len() {
        return false;
    }
    let mut diff = 0u8;
    for (a, b) in expected.bytes().zip(provided_hex.bytes()) {
        diff |= a ^ b;
    }
    diff == 0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn identity_proof_roundtrip_and_tamper_rejection() {
        let secret = "0123456789abcdef0123456789abcdef";
        let proof = compute_identity_proof(secret, "nonce_abc", "127.0.0.1", 3000);
        assert!(verify_identity_proof(
            secret,
            "nonce_abc",
            "127.0.0.1",
            3000,
            &proof
        ));
        assert!(!verify_identity_proof(
            secret,
            "nonce_abc",
            "127.0.0.1",
            3001,
            &proof
        ));
        assert!(!verify_identity_proof(
            secret,
            "nonce_xyz",
            "127.0.0.1",
            3000,
            &proof
        ));
    }
}
