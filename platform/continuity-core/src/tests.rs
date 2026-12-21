use super::*;
use ed25519_dalek::SigningKey;
use serde::{Deserialize, Serialize};
use std::io::Write;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct TestManifest {
    workspace_id: String,
    note: String,
    #[serde(with = "serde_bytes")]
    payload: Vec<u8>,
}

fn sample_header(sender_pub: [u8; 32], epoch: u64) -> OuterHeader {
    OuterHeader {
        flags: FLAG_PADDED,
        epoch,
        opaque_stream_id: [0x11; 32],
        created_at_bucket: OuterHeader::floor_bucket_ms(1_700_000_012_345),
        parent_bundle_hash: [0u8; 32],
        sender_ed25519_pub: sender_pub,
    }
}

#[test]
fn cstb_roundtrip_x25519_argon2_epoch_recovery() {
    let (sk_bytes, pk_bytes) = generate_ed25519_keypair().unwrap();
    let sk = SigningKey::from_bytes(sk_bytes.as_bytes());

    let wrk = Secret32::random().unwrap();
    let recovery_wrap = derive_wrk_recovery_wrap_key(&wrk).unwrap();
    let epoch0 = EpochKey::new_random(0).unwrap();
    let dev_x_sk = Secret32::random().unwrap();
    let dev_x_pk = x25519_public_from_secret(dev_x_sk.as_bytes());

    let m = TestManifest {
        workspace_id: "ws_1".into(),
        note: "Xin chào Việt Nam".into(),
        payload: vec![42; 512],
    };
    let (_bundle, wire) = CstbBundle::seal(
        &m,
        sample_header(pk_bytes, 0),
        &[
            WrapTarget::X25519 {
                recipient_x25519_pub: &dev_x_pk,
            },
            WrapTarget::Argon2id {
                passphrase: b"correct-horse",
                m_kib: 8192,
                t_cost: 1,
                p_cost: 1,
            },
            WrapTarget::EpochKey {
                epoch_key: epoch0.key.as_bytes(),
                epoch: 0,
            },
            WrapTarget::WrkRecovery {
                wrk_recovery_wrap_key: recovery_wrap.as_bytes(),
            },
        ],
        &sk,
    )
    .unwrap();

    let decoded = CstbBundle::decode(&wire).unwrap();
    let bk_x = decoded.key_wraps[0]
        .open_with_x25519(&[0x11; 32], 0, dev_x_sk.as_bytes())
        .unwrap();
    let bk_a = decoded.key_wraps[1]
        .open_with_passphrase(&[0x11; 32], 0, b"correct-horse")
        .unwrap();
    let bk_e = decoded.key_wraps[2]
        .open_with_epoch_key(&[0x11; 32], 0, epoch0.key.as_bytes(), 0)
        .unwrap();
    let bk_r = decoded.key_wraps[3]
        .open_with_wrk_recovery(&[0x11; 32], 0, recovery_wrap.as_bytes())
        .unwrap();
    assert_eq!(
        decoded
            .open_with_bk::<TestManifest>(bk_x.as_bytes())
            .unwrap(),
        m
    );
    assert_eq!(
        decoded
            .open_with_bk::<TestManifest>(bk_a.as_bytes())
            .unwrap(),
        m
    );
    assert_eq!(
        decoded
            .open_with_bk::<TestManifest>(bk_e.as_bytes())
            .unwrap(),
        m
    );
    assert_eq!(
        decoded
            .open_with_bk::<TestManifest>(bk_r.as_bytes())
            .unwrap(),
        m
    );
}

#[test]
fn cstb_tamper_1bit_header_or_keywrap_fails() {
    let (sk_bytes, pk_bytes) = generate_ed25519_keypair().unwrap();
    let sk = SigningKey::from_bytes(sk_bytes.as_bytes());
    let ep = EpochKey::new_random(0).unwrap();
    let m = TestManifest {
        workspace_id: "ws".into(),
        note: "ok".into(),
        payload: vec![],
    };
    let (_b, mut wire) = CstbBundle::seal(
        &m,
        sample_header(pk_bytes, 0),
        &[WrapTarget::EpochKey {
            epoch_key: ep.key.as_bytes(),
            epoch: 0,
        }],
        &sk,
    )
    .unwrap();
    wire[10] ^= 0x01; // flip bit in header
    assert!(CstbBundle::decode(&wire).is_err());
    wire[10] ^= 0x01;
    wire[130] ^= 0x01; // flip bit in key_wrap
    assert!(CstbBundle::decode(&wire).is_err());
}

#[test]
fn cstb_body_len_u64_max_no_panic_and_zstd_bomb_rejected() {
    let (sk_bytes, pk_bytes) = generate_ed25519_keypair().unwrap();
    let sk = SigningKey::from_bytes(sk_bytes.as_bytes());
    let ep = EpochKey::new_random(0).unwrap();
    let m = TestManifest {
        workspace_id: "ws".into(),
        note: "ok".into(),
        payload: vec![],
    };
    let (_b, mut wire) = CstbBundle::seal(
        &m,
        sample_header(pk_bytes, 0),
        &[WrapTarget::EpochKey {
            epoch_key: ep.key.as_bytes(),
            epoch: 0,
        }],
        &sk,
    )
    .unwrap();
    let len_off = 120 + 2 + 133 + 24;
    wire[len_off..len_off + 8].copy_from_slice(&u64::MAX.to_le_bytes());
    assert!(CstbBundle::decode(&wire).is_err());

    // Zstd bomb (> 256 MiB decompressed) rejected by bounded streaming decoder
    let mut enc = zstd::stream::Encoder::new(Vec::new(), 1).unwrap();
    let zeros = vec![0u8; 1024 * 1024];
    for _ in 0..257 {
        enc.write_all(&zeros).unwrap();
    }
    let bomb_zstd = enc.finish().unwrap();
    let mut padded = vec![0u8; 4 + bomb_zstd.len()];
    padded[0..4].copy_from_slice(&(bomb_zstd.len() as u32).to_le_bytes());
    padded[4..].copy_from_slice(&bomb_zstd);
    assert!(format::unpad_and_decompress(&padded).is_err());
}

#[test]
fn x25519_low_order_point_rejected_and_wrk_24words_recovers_epoch3() {
    let sk = Secret32::random().unwrap();
    assert!(x25519_ecdh(sk.as_bytes(), &[0u8; 32]).is_err());

    let wrk = Secret32::random().unwrap();
    let words = encode_wrk_recovery_words(&wrk);
    let restored_wrk = decode_wrk_recovery_words(&words).unwrap();
    let rec_wrap = derive_wrk_recovery_wrap_key(&restored_wrk).unwrap();

    let e0 = EpochKey::new_random(0).unwrap();
    let e1 = e0.next_random_seeded().unwrap();
    let e2 = e1.next_random_seeded().unwrap();
    let e3 = e2.next_random_seeded().unwrap();

    let (sk_bytes, pk_bytes) = generate_ed25519_keypair().unwrap();
    let signing = SigningKey::from_bytes(sk_bytes.as_bytes());
    let m = TestManifest {
        workspace_id: "ws".into(),
        note: "epoch3".into(),
        payload: vec![1, 2],
    };
    let (_b, wire) = CstbBundle::seal(
        &m,
        sample_header(pk_bytes, 3),
        &[
            WrapTarget::EpochKey {
                epoch_key: e3.key.as_bytes(),
                epoch: 3,
            },
            WrapTarget::WrkRecovery {
                wrk_recovery_wrap_key: rec_wrap.as_bytes(),
            },
        ],
        &signing,
    )
    .unwrap();
    let dec = CstbBundle::decode(&wire).unwrap();
    assert!(dec.key_wraps[0]
        .open_with_epoch_key(&[0x11; 32], 3, e0.key.as_bytes(), 0)
        .is_err());
    let bk = dec.key_wraps[1]
        .open_with_wrk_recovery(&[0x11; 32], 3, rec_wrap.as_bytes())
        .unwrap();
    assert_eq!(dec.open_with_bk::<TestManifest>(bk.as_bytes()).unwrap(), m);
}

#[test]
fn grant_envelope_tamper_rejected_and_secret_gate_surfaces() {
    let (sk_bytes, pk_bytes) = generate_ed25519_keypair().unwrap();
    let bob_sk = Secret32::random().unwrap();
    let bob_pk = x25519_public_from_secret(bob_sk.as_bytes());
    let mut env = GrantEnvelope::seal(
        "gr_0123456789abcdefghjkmnpqrs",
        [0x22; 32],
        &[0x33; 32],
        &bob_pk,
        1,
        0,
        2_000_000,
        sk_bytes.as_bytes(),
        pk_bytes,
    )
    .unwrap();
    assert!(env
        .verify_and_open(1_000_000, bob_sk.as_bytes(), |_| true)
        .is_ok());
    env.capability_mask = 0xffff;
    assert!(env
        .verify_and_open(1_000_000, bob_sk.as_bytes(), |_| true)
        .is_err());

    let mut clean_rep = SecretScanReport::default();
    SecretGate::scan_text(
        "Cargo.lock",
        "checksum = \"abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890\"",
        &mut clean_rep,
    );
    SecretGate::scan_text(
        "notes.md",
        "Xin chào tiếng Việt có dấu ă â đ ê ô ơ ư hoàn toàn bình thường.",
        &mut clean_rep,
    );
    assert_eq!(SecretGate::evaluate(clean_rep), SecretVerdict::Clean);

    let mut env_rep = SecretScanReport::default();
    SecretGate::scan_text(".env.local", "FOO=bar", &mut env_rep);
    assert!(matches!(
        SecretGate::evaluate(env_rep),
        SecretVerdict::Blocked {
            reason: BlockReason::SensitiveEnvFile,
            ..
        }
    ));

    let mut key_rep = SecretScanReport::default();
    SecretGate::scan_text(
        "diff.txt",
        "-----BEGIN OPENSSH PRIVATE KEY-----\nabc",
        &mut key_rep,
    );
    assert!(matches!(
        SecretGate::evaluate(key_rep),
        SecretVerdict::Blocked {
            reason: BlockReason::PrivateKeyDetected,
            ..
        }
    ));
}
