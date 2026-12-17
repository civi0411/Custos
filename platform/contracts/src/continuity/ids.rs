//! Crockford Base32 validated Continuity IDs & Git OID types.

use crate::DomainError;
use serde::{Deserialize, Serialize};

const CROCKFORD_LOWER: &[u8; 32] = b"0123456789abcdefghjkmnpqrstvwxyz";

fn is_crockford_char(b: u8) -> bool {
    CROCKFORD_LOWER.contains(&b)
}

pub fn encode_crockford(bytes: &[u8]) -> String {
    let mut out = String::new();
    let mut buffer: u32 = 0;
    let mut bits: u8 = 0;
    for &byte in bytes {
        buffer = (buffer << 8) | u32::from(byte);
        bits += 8;
        while bits >= 5 {
            bits -= 5;
            let idx = ((buffer >> bits) & 0x1f) as usize;
            out.push(CROCKFORD_LOWER[idx] as char);
        }
    }
    if bits > 0 {
        let idx = ((buffer << (5 - bits)) & 0x1f) as usize;
        out.push(CROCKFORD_LOWER[idx] as char);
    }
    out
}

pub fn validate_prefixed_crockford(raw: &str, prefix: &str) -> Result<(), DomainError> {
    let Some(body) = raw.strip_prefix(prefix) else {
        return Err(DomainError::Validation(format!(
            "ID '{raw}' must start with '{prefix}'"
        )));
    };
    if body.len() != 26 || !body.as_bytes().iter().copied().all(is_crockford_char) {
        return Err(DomainError::Validation(format!(
            "ID '{raw}' must have 26 lowercase Crockford Base32 chars after '{prefix}'"
        )));
    }
    Ok(())
}

macro_rules! crockford_id {
    ($name:ident, $prefix:expr) => {
        #[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
        pub struct $name(String);

        impl $name {
            pub fn from_validated(raw: impl Into<String>) -> Result<Self, DomainError> {
                let s = raw.into();
                validate_prefixed_crockford(&s, $prefix)?;
                Ok(Self(s))
            }

            pub fn from_entropy16(bytes: &[u8; 16]) -> Self {
                let mut code = encode_crockford(bytes);
                code.truncate(26);
                while code.len() < 26 {
                    code.push('0');
                }
                Self(format!("{}{}", $prefix, code))
            }

            pub fn as_str(&self) -> &str {
                &self.0
            }
        }
    };
}

crockford_id!(GrantId, "gr_");
crockford_id!(ContinuityDeviceId, "dv_");

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", content = "oid", rename_all = "snake_case")]
pub enum GitOid {
    Sha1(#[serde(with = "serde_bytes")] [u8; 20]),
    Sha256(#[serde(with = "serde_bytes")] [u8; 32]),
}
