//! 120-byte fixed `OuterHeader` for `CSTB v1`.

use crate::error::ContinuityError;

pub const CSTB_MAGIC: &[u8; 4] = b"CSTB";
pub const CSTB_VERSION: u16 = 1;
pub const OUTER_HEADER_LEN: usize = 120;

pub const FLAG_PADDED: u16 = 1 << 0;
pub const FLAG_HAS_XET_REFS: u16 = 1 << 1;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OuterHeader {
    pub flags: u16,
    pub epoch: u64,
    pub opaque_stream_id: [u8; 32],
    pub created_at_bucket: i64,
    pub parent_bundle_hash: [u8; 32],
    pub sender_ed25519_pub: [u8; 32],
}

impl OuterHeader {
    pub fn floor_bucket_ms(ts_ms: i64) -> i64 {
        ts_ms.div_euclid(60_000) * 60_000
    }

    pub fn encode_into(&self, out: &mut Vec<u8>) {
        out.extend_from_slice(CSTB_MAGIC);
        out.extend_from_slice(&CSTB_VERSION.to_le_bytes());
        out.extend_from_slice(&self.flags.to_le_bytes());
        out.extend_from_slice(&self.epoch.to_le_bytes());
        out.extend_from_slice(&self.opaque_stream_id);
        out.extend_from_slice(&self.created_at_bucket.to_le_bytes());
        out.extend_from_slice(&self.parent_bundle_hash);
        out.extend_from_slice(&self.sender_ed25519_pub);
    }

    pub fn decode(bytes: &[u8]) -> Result<Self, ContinuityError> {
        if bytes.len() < OUTER_HEADER_LEN {
            return Err(ContinuityError::Format(
                "Truncated CSTB outer header".into(),
            ));
        }
        if &bytes[0..4] != CSTB_MAGIC {
            return Err(ContinuityError::Format("Invalid CSTB magic".into()));
        }
        let version = u16::from_le_bytes([bytes[4], bytes[5]]);
        if version != CSTB_VERSION {
            return Err(ContinuityError::Format(format!(
                "Unsupported CSTB version {version}"
            )));
        }
        let flags = u16::from_le_bytes([bytes[6], bytes[7]]);
        let epoch = u64::from_le_bytes(bytes[8..16].try_into().unwrap());
        let mut opaque_stream_id = [0u8; 32];
        opaque_stream_id.copy_from_slice(&bytes[16..48]);
        let created_at_bucket = i64::from_le_bytes(bytes[48..56].try_into().unwrap());
        let mut parent_bundle_hash = [0u8; 32];
        parent_bundle_hash.copy_from_slice(&bytes[56..88]);
        let mut sender_ed25519_pub = [0u8; 32];
        sender_ed25519_pub.copy_from_slice(&bytes[88..120]);
        Ok(Self {
            flags,
            epoch,
            opaque_stream_id,
            created_at_bucket,
            parent_bundle_hash,
            sender_ed25519_pub,
        })
    }
}
