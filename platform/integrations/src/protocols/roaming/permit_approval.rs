//! Ed25519-signed remote permit approval (`SignedPermitApproval`) over `iroh` roaming identities.

use iroh::{PublicKey, Signature};
use serde::{Deserialize, Serialize};

use crate::roaming::error::RoamingError;
use crate::roaming::identity::RoamingIdentity;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SignedPermitApproval {
    pub permit_id: String,
    pub frontier_digest: String,
    pub arguments_digest: String,
    pub approved_at: i64,
    pub signer_public_key_hex: String,
    pub signature_hex: String,
}

impl SignedPermitApproval {
    fn canonical_payload(
        permit_id: &str,
        frontier_digest: &str,
        arguments_digest: &str,
        approved_at: i64,
    ) -> Vec<u8> {
        format!("custos.permit.approval.v1|{permit_id}|{frontier_digest}|{arguments_digest}|{approved_at}")
            .into_bytes()
    }

    pub fn sign(
        identity: &RoamingIdentity,
        permit_id: impl Into<String>,
        frontier_digest: impl Into<String>,
        arguments_digest: impl Into<String>,
        approved_at: i64,
    ) -> Self {
        let permit_id = permit_id.into();
        let frontier_digest = frontier_digest.into();
        let arguments_digest = arguments_digest.into();
        let msg =
            Self::canonical_payload(&permit_id, &frontier_digest, &arguments_digest, approved_at);
        let sig = identity.secret_key().sign(&msg);
        let pub_bytes = *identity.public_key().as_bytes();
        Self {
            permit_id,
            frontier_digest,
            arguments_digest,
            approved_at,
            signer_public_key_hex: hex_encode(&pub_bytes),
            signature_hex: hex_encode(&sig.to_bytes()),
        }
    }

    pub fn verify(&self) -> Result<PublicKey, RoamingError> {
        let pub_vec = hex_decode(&self.signer_public_key_hex, 32)?;
        let sig_vec = hex_decode(&self.signature_hex, 64)?;
        let pub_arr: [u8; 32] = pub_vec
            .try_into()
            .map_err(|_| RoamingError::Identity("Invalid public key length".into()))?;
        let sig_arr: [u8; 64] = sig_vec
            .try_into()
            .map_err(|_| RoamingError::Identity("Invalid signature length".into()))?;
        let pk = PublicKey::from_bytes(&pub_arr)
            .map_err(|e| RoamingError::Identity(format!("Invalid Ed25519 key: {e}")))?;
        let sig = Signature::from_bytes(&sig_arr);
        let msg = Self::canonical_payload(
            &self.permit_id,
            &self.frontier_digest,
            &self.arguments_digest,
            self.approved_at,
        );
        pk.verify(&msg, &sig).map_err(|e| {
            RoamingError::Identity(format!("Permit approval signature invalid: {e}"))
        })?;
        Ok(pk)
    }
}

fn hex_encode(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn hex_decode(raw: &str, expected_len: usize) -> Result<Vec<u8>, RoamingError> {
    if raw.len() != expected_len * 2 {
        return Err(RoamingError::Identity(format!(
            "Expected {} hex chars, got {}",
            expected_len * 2,
            raw.len()
        )));
    }
    let mut out = Vec::with_capacity(expected_len);
    for chunk in raw.as_bytes().chunks(2) {
        let s = std::str::from_utf8(chunk)
            .map_err(|_| RoamingError::Identity("Invalid UTF-8 in hex".into()))?;
        let b = u8::from_str_radix(s, 16)
            .map_err(|_| RoamingError::Identity("Invalid hex byte".into()))?;
        out.push(b);
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn signed_permit_approval_verifies_and_rejects_tampering() {
        let id = RoamingIdentity::generate();
        let mut approval =
            SignedPermitApproval::sign(&id, "perm_1", "front_abc", "args_xyz", 1700000000);
        assert!(approval.verify().is_ok());

        approval.arguments_digest = "tampered".into();
        assert!(approval.verify().is_err());
    }
}
