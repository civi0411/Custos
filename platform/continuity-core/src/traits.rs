//! Zero-I/O storage & transport traits for Continuity Core.

use crate::error::ContinuityError;
use crate::grant::GrantEnvelope;

pub trait BundleStorePort {
    fn put_bundle(&self, bundle_hash: &[u8; 32], wire_bytes: &[u8]) -> Result<(), ContinuityError>;
    fn get_bundle(&self, bundle_hash: &[u8; 32]) -> Result<Option<Vec<u8>>, ContinuityError>;
}

pub trait MailboxPort {
    fn post_grant(&self, envelope: &GrantEnvelope) -> Result<(), ContinuityError>;
    fn list_grants(
        &self,
        recipient_key_id: &[u8; 16],
        since_seq: u64,
    ) -> Result<Vec<GrantEnvelope>, ContinuityError>;
}
