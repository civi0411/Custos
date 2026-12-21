//! Random-Seeded Epoch Keys (`EpochKey_{n+1}` uses CSPRNG `seed` as secret IKM).

use crate::crypto::Secret32;
use crate::error::ContinuityError;
use crate::hkdf_bip39::hkdf_expand_32;
use zeroize::{Zeroize, ZeroizeOnDrop};

#[derive(Clone, Zeroize, ZeroizeOnDrop)]
pub struct EpochKey {
    pub epoch: u64,
    pub key: Secret32,
}

impl EpochKey {
    pub fn new_random(epoch: u64) -> Result<Self, ContinuityError> {
        Ok(Self {
            epoch,
            key: Secret32::random()?,
        })
    }

    /// Random-seeded rotation: `seed = CSPRNG(32B)` is the secret `IKM`, and `EpochKey_n` is `salt`.
    /// A revoked device holding `EpochKey_n` cannot derive `EpochKey_{n+1}` without `seed`.
    pub fn next_random_seeded(&self) -> Result<Self, ContinuityError> {
        let next_epoch = self
            .epoch
            .checked_add(1)
            .ok_or_else(|| ContinuityError::Validation("Epoch overflow".into()))?;
        let seed = Secret32::random()?;
        let mut info = Vec::with_capacity(16 + 8);
        info.extend_from_slice(b"custos:epoch:v1:");
        info.extend_from_slice(&next_epoch.to_le_bytes());
        let next_key = hkdf_expand_32(Some(self.key.as_bytes()), seed.as_bytes(), &info)?;
        Ok(Self {
            epoch: next_epoch,
            key: next_key,
        })
    }

    pub fn derive_xet_chunk_key(
        &self,
        plaintext_blake3: &[u8; 32],
    ) -> Result<Secret32, ContinuityError> {
        hkdf_expand_32(
            Some(plaintext_blake3),
            self.key.as_bytes(),
            b"custos:xet-chunk:v1",
        )
    }
}
