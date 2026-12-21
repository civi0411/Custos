//! 133-byte fixed `KeyWrapEntry` (`X25519`, `Argon2id`, `EpochKey`, `WrkRecovery`).

use crate::crypto::{
    aead_open, aead_seal, blake3_128, random_bytes, x25519_ecdh, x25519_public_from_secret,
    Secret32,
};
use crate::error::ContinuityError;
use crate::hkdf_bip39::hkdf_expand_32;
use argon2::{Algorithm, Argon2, Params, Version};

pub const KEY_WRAP_ENTRY_LEN: usize = 133;
pub const MAX_KEY_WRAPS: usize = 64;

#[repr(u8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum KdfKind {
    X25519 = 0x01,
    Argon2id = 0x02,
    EpochKey = 0x03,
    WrkRecovery = 0x04,
}

impl KdfKind {
    pub fn from_u8(v: u8) -> Result<Self, ContinuityError> {
        match v {
            0x01 => Ok(Self::X25519),
            0x02 => Ok(Self::Argon2id),
            0x03 => Ok(Self::EpochKey),
            0x04 => Ok(Self::WrkRecovery),
            _ => Err(ContinuityError::Format(format!(
                "Unknown KdfKind 0x{v:02x}"
            ))),
        }
    }
}

pub enum WrapTarget<'a> {
    X25519 {
        recipient_x25519_pub: &'a [u8; 32],
    },
    Argon2id {
        passphrase: &'a [u8],
        m_kib: u32,
        t_cost: u16,
        p_cost: u16,
    },
    EpochKey {
        epoch_key: &'a [u8; 32],
        epoch: u64,
    },
    WrkRecovery {
        wrk_recovery_wrap_key: &'a [u8; 32],
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct KeyWrapEntry {
    pub kdf_kind: KdfKind,
    pub recipient_key_id: [u8; 16],
    pub salt_or_eph_pk: [u8; 32],
    pub argon2_params: [u8; 12],
    pub wrap_nonce: [u8; 24],
    pub wrapped_bk: [u8; 48],
}

pub fn validate_argon2_params(raw: &[u8; 12]) -> Result<(u32, u16, u16), ContinuityError> {
    let m_kib = u32::from_le_bytes(raw[0..4].try_into().unwrap());
    let t_cost = u16::from_le_bytes(raw[4..6].try_into().unwrap());
    let p_cost = u16::from_le_bytes(raw[6..8].try_into().unwrap());
    if !(8_192..=262_144).contains(&m_kib)
        || !(1..=10).contains(&t_cost)
        || !(1..=8).contains(&p_cost)
    {
        return Err(ContinuityError::Validation(format!(
            "Argon2id params out of safe bounds: m={m_kib}, t={t_cost}, p={p_cost}"
        )));
    }
    Ok((m_kib, t_cost, p_cost))
}

fn derive_argon2_key(
    passphrase: &[u8],
    salt: &[u8; 32],
    raw_params: &[u8; 12],
) -> Result<Secret32, ContinuityError> {
    let (m_kib, t_cost, p_cost) = validate_argon2_params(raw_params)?;
    let params = Params::new(m_kib, u32::from(t_cost), u32::from(p_cost), Some(32))
        .map_err(|e| ContinuityError::Crypto(format!("Invalid Argon2id params: {e}")))?;
    let a2 = Argon2::new(Algorithm::Argon2id, Version::V0x13, params);
    let mut out = [0u8; 32];
    a2.hash_password_into(passphrase, salt, &mut out)
        .map_err(|e| ContinuityError::Crypto(format!("Argon2id KDF failed: {e}")))?;
    Ok(Secret32(out))
}

impl KeyWrapEntry {
    pub fn build_wrap_aad(
        opaque_stream_id: &[u8; 32],
        epoch: u64,
        kdf_kind: KdfKind,
        recipient_key_id: &[u8; 16],
        salt_or_eph_pk: &[u8; 32],
        argon2_params: &[u8; 12],
    ) -> Vec<u8> {
        let mut aad = Vec::with_capacity(101);
        aad.extend_from_slice(opaque_stream_id);
        aad.extend_from_slice(&epoch.to_le_bytes());
        aad.push(kdf_kind as u8);
        aad.extend_from_slice(recipient_key_id);
        aad.extend_from_slice(salt_or_eph_pk);
        aad.extend_from_slice(argon2_params);
        aad
    }

    pub fn seal_target(
        bk: &[u8; 32],
        opaque_stream_id: &[u8; 32],
        bundle_epoch: u64,
        target: &WrapTarget<'_>,
    ) -> Result<Self, ContinuityError> {
        let wrap_nonce = random_bytes::<24>()?;
        let (kdf_kind, recipient_key_id, salt_or_eph_pk, argon2_params, kek) = match target {
            WrapTarget::X25519 {
                recipient_x25519_pub,
            } => {
                let eph_sk = Secret32::random()?;
                let eph_pk = x25519_public_from_secret(eph_sk.as_bytes());
                let shared = x25519_ecdh(eph_sk.as_bytes(), recipient_x25519_pub)?;
                let kid = blake3_128(*recipient_x25519_pub);
                let kek = hkdf_expand_32(Some(&kid), shared.as_bytes(), b"custos:wrap-x25519:v1")?;
                (KdfKind::X25519, kid, eph_pk, [0u8; 12], kek)
            }
            WrapTarget::Argon2id {
                passphrase,
                m_kib,
                t_cost,
                p_cost,
            } => {
                let salt = random_bytes::<32>()?;
                let mut params = [0u8; 12];
                params[0..4].copy_from_slice(&m_kib.to_le_bytes());
                params[4..6].copy_from_slice(&t_cost.to_le_bytes());
                params[6..8].copy_from_slice(&p_cost.to_le_bytes());
                let kek = derive_argon2_key(passphrase, &salt, &params)?;
                (KdfKind::Argon2id, [0u8; 16], salt, params, kek)
            }
            WrapTarget::EpochKey { epoch_key, epoch } => {
                let salt = random_bytes::<32>()?;
                let mut kid = [0u8; 16];
                kid[0..8].copy_from_slice(&epoch.to_le_bytes());
                let mut info = Vec::with_capacity(22);
                info.extend_from_slice(b"custos:wrap-epoch:");
                info.extend_from_slice(&epoch.to_le_bytes());
                let kek = hkdf_expand_32(Some(&salt), *epoch_key, &info)?;
                (KdfKind::EpochKey, kid, salt, [0u8; 12], kek)
            }
            WrapTarget::WrkRecovery {
                wrk_recovery_wrap_key,
            } => {
                let salt = random_bytes::<32>()?;
                let kek = hkdf_expand_32(
                    Some(&salt),
                    *wrk_recovery_wrap_key,
                    b"custos:wrap-recovery:v1",
                )?;
                (
                    KdfKind::WrkRecovery,
                    *b"CUSTOS_RECOVERY\0",
                    salt,
                    [0u8; 12],
                    kek,
                )
            }
        };

        let aad = Self::build_wrap_aad(
            opaque_stream_id,
            bundle_epoch,
            kdf_kind,
            &recipient_key_id,
            &salt_or_eph_pk,
            &argon2_params,
        );
        let ct = aead_seal(kek.as_bytes(), &wrap_nonce, &aad, bk)?;
        let wrapped_bk: [u8; 48] = ct
            .try_into()
            .map_err(|_| ContinuityError::Format("Wrapped BK must be 48 bytes".into()))?;
        Ok(Self {
            kdf_kind,
            recipient_key_id,
            salt_or_eph_pk,
            argon2_params,
            wrap_nonce,
            wrapped_bk,
        })
    }

    pub fn open_with_x25519(
        &self,
        opaque_stream_id: &[u8; 32],
        bundle_epoch: u64,
        recipient_sk_x25519: &[u8; 32],
    ) -> Result<Secret32, ContinuityError> {
        if self.kdf_kind != KdfKind::X25519 {
            return Err(ContinuityError::Format("Entry is not X25519".into()));
        }
        let shared = x25519_ecdh(recipient_sk_x25519, &self.salt_or_eph_pk)?;
        let kek = hkdf_expand_32(
            Some(&self.recipient_key_id),
            shared.as_bytes(),
            b"custos:wrap-x25519:v1",
        )?;
        self.decrypt_bk(&kek, opaque_stream_id, bundle_epoch)
    }

    pub fn open_with_passphrase(
        &self,
        opaque_stream_id: &[u8; 32],
        bundle_epoch: u64,
        passphrase: &[u8],
    ) -> Result<Secret32, ContinuityError> {
        if self.kdf_kind != KdfKind::Argon2id {
            return Err(ContinuityError::Format("Entry is not Argon2id".into()));
        }
        let kek = derive_argon2_key(passphrase, &self.salt_or_eph_pk, &self.argon2_params)?;
        self.decrypt_bk(&kek, opaque_stream_id, bundle_epoch)
    }

    pub fn open_with_epoch_key(
        &self,
        opaque_stream_id: &[u8; 32],
        bundle_epoch: u64,
        epoch_key: &[u8; 32],
        epoch: u64,
    ) -> Result<Secret32, ContinuityError> {
        if self.kdf_kind != KdfKind::EpochKey {
            return Err(ContinuityError::Format("Entry is not EpochKey".into()));
        }
        let mut info = Vec::with_capacity(22);
        info.extend_from_slice(b"custos:wrap-epoch:");
        info.extend_from_slice(&epoch.to_le_bytes());
        let kek = hkdf_expand_32(Some(&self.salt_or_eph_pk), epoch_key, &info)?;
        self.decrypt_bk(&kek, opaque_stream_id, bundle_epoch)
    }

    pub fn open_with_wrk_recovery(
        &self,
        opaque_stream_id: &[u8; 32],
        bundle_epoch: u64,
        wrk_recovery_wrap_key: &[u8; 32],
    ) -> Result<Secret32, ContinuityError> {
        if self.kdf_kind != KdfKind::WrkRecovery {
            return Err(ContinuityError::Format("Entry is not WrkRecovery".into()));
        }
        let kek = hkdf_expand_32(
            Some(&self.salt_or_eph_pk),
            wrk_recovery_wrap_key,
            b"custos:wrap-recovery:v1",
        )?;
        self.decrypt_bk(&kek, opaque_stream_id, bundle_epoch)
    }

    fn decrypt_bk(
        &self,
        kek: &Secret32,
        opaque_stream_id: &[u8; 32],
        bundle_epoch: u64,
    ) -> Result<Secret32, ContinuityError> {
        let aad = Self::build_wrap_aad(
            opaque_stream_id,
            bundle_epoch,
            self.kdf_kind,
            &self.recipient_key_id,
            &self.salt_or_eph_pk,
            &self.argon2_params,
        );
        let plain = aead_open(kek.as_bytes(), &self.wrap_nonce, &aad, &self.wrapped_bk)?;
        let arr: [u8; 32] = plain
            .try_into()
            .map_err(|_| ContinuityError::Format("Unwrapped BK must be 32 bytes".into()))?;
        Ok(Secret32(arr))
    }

    pub fn encode_into(&self, out: &mut Vec<u8>) {
        out.push(self.kdf_kind as u8);
        out.extend_from_slice(&self.recipient_key_id);
        out.extend_from_slice(&self.salt_or_eph_pk);
        out.extend_from_slice(&self.argon2_params);
        out.extend_from_slice(&self.wrap_nonce);
        out.extend_from_slice(&self.wrapped_bk);
    }

    pub fn decode(bytes: &[u8]) -> Result<Self, ContinuityError> {
        if bytes.len() < KEY_WRAP_ENTRY_LEN {
            return Err(ContinuityError::Format("Truncated KeyWrapEntry".into()));
        }
        let kdf_kind = KdfKind::from_u8(bytes[0])?;
        let mut recipient_key_id = [0u8; 16];
        recipient_key_id.copy_from_slice(&bytes[1..17]);
        let mut salt_or_eph_pk = [0u8; 32];
        salt_or_eph_pk.copy_from_slice(&bytes[17..49]);
        let mut argon2_params = [0u8; 12];
        argon2_params.copy_from_slice(&bytes[49..61]);
        let mut wrap_nonce = [0u8; 24];
        wrap_nonce.copy_from_slice(&bytes[61..85]);
        let mut wrapped_bk = [0u8; 48];
        wrapped_bk.copy_from_slice(&bytes[85..133]);
        Ok(Self {
            kdf_kind,
            recipient_key_id,
            salt_or_eph_pk,
            argon2_params,
            wrap_nonce,
            wrapped_bk,
        })
    }
}
