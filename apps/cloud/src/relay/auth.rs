use ed25519_dalek::{Signature, Verifier, VerifyingKey};

pub fn decode_hex<const N: usize>(hex_str: &str) -> Result<[u8; N], String> {
    let s = hex_str.trim();
    if s.len() != N * 2 {
        return Err(format!("expected {} hex chars, got {}", N * 2, s.len()));
    }
    let mut out = [0u8; N];
    for i in 0..N {
        let byte = u8::from_str_radix(&s[i * 2..i * 2 + 2], 16)
            .map_err(|_| format!("invalid hex at offset {}", i * 2))?;
        out[i] = byte;
    }
    Ok(out)
}

pub fn verify_blake3_hash(bytes: &[u8], expected_hex: &str) -> Result<(), String> {
    let expected = decode_hex::<32>(expected_hex)?;
    let actual = blake3::hash(bytes);
    if actual.as_bytes() != &expected {
        return Err("BLAKE3 digest mismatch".to_string());
    }
    Ok(())
}

pub fn verify_ed25519_sig(pk_hex: &str, msg: &[u8], sig_hex: &str) -> Result<(), String> {
    let pk_bytes = decode_hex::<32>(pk_hex)?;
    let sig_bytes = decode_hex::<64>(sig_hex)?;
    let vk =
        VerifyingKey::from_bytes(&pk_bytes).map_err(|e| format!("invalid Ed25519 key: {e}"))?;
    let sig = Signature::from_bytes(&sig_bytes);
    vk.verify(msg, &sig)
        .map_err(|_| "Ed25519 signature verification failed".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blake3_hash_verification_rejects_tamper() {
        let payload = b"opaque-ciphertext-bundle";
        let hash = blake3::hash(payload).to_hex().to_string();
        assert!(verify_blake3_hash(payload, &hash).is_ok());
        assert!(verify_blake3_hash(b"tampered", &hash).is_err());
    }

    #[test]
    fn ed25519_verification_rejects_invalid_signature() {
        // Zero key/sig must fail verification cleanly without panicking.
        let pk = "00".repeat(32);
        let sig = "00".repeat(64);
        assert!(verify_ed25519_sig(&pk, b"hello", &sig).is_err());
    }
}
