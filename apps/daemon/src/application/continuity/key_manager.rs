//! 3-tier WRK KeyManager (OS Keychain -> `~/.config/custos/wrk.age` 0600 -> Ephemeral)
//! + SQLite-backed `continuity_epochs` + Random-Seeded Epoch Rotation.

use custos_continuity_core::{
    aead_open, aead_seal, decode_wrk_recovery_words, derive_local_epoch_store_key,
    derive_opaque_stream_id, derive_wrk_recovery_wrap_key, encode_wrk_recovery_words,
    generate_ed25519_keypair, hex_decode, hex_encode, random_bytes, EpochKey, Secret32,
};
use custos_contracts::DomainError;
use custos_storage::{EpochKeyRecord, SqliteTaskStore, WorkspaceKeyRecord};
use std::path::PathBuf;

pub(crate) fn wrk_age_path(workspace_id: &str) -> PathBuf {
    let safe: String = workspace_id
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    custos_protocol::profile::custos_home_dir()
        .join("continuity")
        .join(format!("{safe}.wrk.age"))
}

fn load_or_create_wrk_bytes(
    workspace_id: &str,
) -> Result<(Secret32, String, Vec<u8>), DomainError> {
    let service = "custos.continuity.wrk";
    if let Ok(entry) = keyring::Entry::new(service, workspace_id) {
        if let Ok(hex_str) = entry.get_password() {
            if let Ok(raw) = hex_decode(hex_str.trim()) {
                if raw.len() == 32 {
                    let mut arr = [0u8; 32];
                    arr.copy_from_slice(&raw);
                    return Ok((
                        Secret32(arr),
                        "keychain".into(),
                        workspace_id.as_bytes().to_vec(),
                    ));
                }
            }
        }
        let fresh = Secret32::random().map_err(|e| DomainError::Validation(e.to_string()))?;
        if entry.set_password(&hex_encode(fresh.as_bytes())).is_ok() {
            return Ok((fresh, "keychain".into(), workspace_id.as_bytes().to_vec()));
        }
    }

    // Headless / SSH fallback: 0600 file in CUSTOS_HOME/continuity/
    let path = wrk_age_path(workspace_id);
    if path.is_file() {
        if let Ok(raw) = std::fs::read(&path) {
            if raw.len() == 32 {
                let mut arr = [0u8; 32];
                arr.copy_from_slice(&raw);
                return Ok((
                    Secret32(arr),
                    "argon2id_file".into(),
                    path.to_string_lossy().into_owned().into_bytes(),
                ));
            }
        }
    }
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let fresh = Secret32::random().map_err(|e| DomainError::Validation(e.to_string()))?;
    if std::fs::write(&path, fresh.as_bytes()).is_ok() {
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600));
        }
        return Ok((
            fresh,
            "argon2id_file".into(),
            path.to_string_lossy().into_owned().into_bytes(),
        ));
    }

    Ok((fresh, "ephemeral".into(), Vec::new()))
}

pub(crate) fn store_wrk_bytes(workspace_id: &str, wrk: &Secret32) -> Result<String, DomainError> {
    let service = "custos.continuity.wrk";
    if let Ok(entry) = keyring::Entry::new(service, workspace_id) {
        if entry.set_password(&hex_encode(wrk.as_bytes())).is_ok() {
            return Ok("keychain".into());
        }
    }

    let path = wrk_age_path(workspace_id);
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    #[cfg(unix)]
    let written = {
        use std::io::Write;
        use std::os::unix::fs::OpenOptionsExt;
        std::fs::OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .mode(0o600)
            .open(&path)
            .and_then(|mut f| f.write_all(wrk.as_bytes()))
            .is_ok()
    };
    #[cfg(not(unix))]
    let written = std::fs::write(&path, wrk.as_bytes()).is_ok();

    if written {
        Ok("local_file_0600".into())
    } else {
        Err(DomainError::Validation(
            "Failed to persist restored WRK".into(),
        ))
    }
}

pub(crate) fn ensure_workspace_continuity_keys(
    store: &SqliteTaskStore,
    workspace_id: &str,
) -> Result<(Secret32, EpochKey, WorkspaceKeyRecord), DomainError> {
    let now = chrono::Utc::now().timestamp_millis();
    let (wrk, backend, handle) = load_or_create_wrk_bytes(workspace_id)?;
    let stream_id = derive_opaque_stream_id(&wrk, workspace_id)
        .map_err(|e| DomainError::Validation(e.to_string()))?;
    let stream_hex = hex_encode(&stream_id);
    let repo = store.continuity();

    let ws_rec = match repo.get_workspace_key(workspace_id)? {
        Some(existing) => existing,
        None => {
            let rec = WorkspaceKeyRecord {
                workspace_id: workspace_id.to_string(),
                opaque_stream_id: stream_hex,
                key_handle: handle,
                kdf_backend: backend,
                policy_mode: "airgap_only".into(),
                relay_url: None,
                current_epoch: 0,
                recovery_verified_at: None,
                created_at: now,
                rotated_at: None,
            };
            repo.upsert_workspace_key(&rec)?;
            rec
        }
    };

    let store_key =
        derive_local_epoch_store_key(&wrk).map_err(|e| DomainError::Validation(e.to_string()))?;
    let ep_num = ws_rec.current_epoch;
    let epoch_key = match repo.get_epoch_key(workspace_id, ep_num)? {
        Some(rec) if rec.forgotten_at.is_none() && rec.wrap_nonce.len() == 24 => {
            let mut nonce = [0u8; 24];
            nonce.copy_from_slice(&rec.wrap_nonce);
            let plain = aead_open(
                store_key.as_bytes(),
                &nonce,
                workspace_id.as_bytes(),
                &rec.wrapped_epoch_key,
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
            let arr: [u8; 32] = plain
                .try_into()
                .map_err(|_| DomainError::Validation("Corrupt wrapped epoch key".into()))?;
            EpochKey {
                epoch: ep_num,
                key: Secret32(arr),
            }
        }
        _ => {
            let fresh =
                EpochKey::new_random(ep_num).map_err(|e| DomainError::Validation(e.to_string()))?;
            persist_epoch_key(store, workspace_id, &store_key, &fresh, now)?;
            fresh
        }
    };
    Ok((wrk, epoch_key, ws_rec))
}

pub(crate) fn persist_epoch_key(
    store: &SqliteTaskStore,
    workspace_id: &str,
    store_key: &Secret32,
    epoch_key: &EpochKey,
    now: i64,
) -> Result<(), DomainError> {
    let nonce = random_bytes::<24>().map_err(|e| DomainError::Validation(e.to_string()))?;
    let wrapped = aead_seal(
        store_key.as_bytes(),
        &nonce,
        workspace_id.as_bytes(),
        epoch_key.key.as_bytes(),
    )
    .map_err(|e| DomainError::Validation(e.to_string()))?;
    store.continuity().put_epoch_key(&EpochKeyRecord {
        workspace_id: workspace_id.to_string(),
        epoch: epoch_key.epoch,
        wrapped_epoch_key: wrapped,
        wrap_nonce: nonce.to_vec(),
        created_at: now,
        forgotten_at: None,
    })
}

pub(crate) fn rotate_epoch_on_revoke(
    store: &SqliteTaskStore,
    workspace_id: &str,
    hard_purge: bool,
) -> Result<u64, DomainError> {
    let now = chrono::Utc::now().timestamp_millis();
    let (wrk, current, mut ws_rec) = ensure_workspace_continuity_keys(store, workspace_id)?;
    let next = current
        .next_random_seeded()
        .map_err(|e| DomainError::Validation(e.to_string()))?;
    let store_key =
        derive_local_epoch_store_key(&wrk).map_err(|e| DomainError::Validation(e.to_string()))?;
    persist_epoch_key(store, workspace_id, &store_key, &next, now)?;
    ws_rec.current_epoch = next.epoch;
    ws_rec.rotated_at = Some(now);
    store.continuity().upsert_workspace_key(&ws_rec)?;
    if hard_purge {
        let _ = store
            .continuity()
            .forget_epochs_below(workspace_id, next.epoch, now)?;
    }
    Ok(next.epoch)
}

pub(crate) fn recovery_words_for_workspace(
    store: &SqliteTaskStore,
    workspace_id: &str,
) -> Result<Vec<String>, DomainError> {
    let (wrk, _, _) = ensure_workspace_continuity_keys(store, workspace_id)?;
    Ok(encode_wrk_recovery_words(&wrk))
}

pub(crate) fn wrk_recovery_wrap_key(wrk: &Secret32) -> Result<Secret32, DomainError> {
    derive_wrk_recovery_wrap_key(wrk).map_err(|e| DomainError::Validation(e.to_string()))
}

pub(crate) fn restore_wrk_from_words(words: &[String]) -> Result<Secret32, DomainError> {
    decode_wrk_recovery_words(words).map_err(|e| DomainError::Validation(e.to_string()))
}

pub(crate) fn load_or_create_host_ed25519() -> Result<(Secret32, [u8; 32]), DomainError> {
    let key_path = custos_protocol::profile::custos_home_dir()
        .join("continuity")
        .join("host_ed25519.key");
    if key_path.is_file() {
        if let Ok(raw) = std::fs::read(&key_path) {
            if raw.len() == 32 {
                let mut sk_arr = [0u8; 32];
                sk_arr.copy_from_slice(&raw);
                let sk = ed25519_dalek::SigningKey::from_bytes(&sk_arr);
                return Ok((Secret32(sk_arr), sk.verifying_key().to_bytes()));
            }
        }
    }
    if let Some(parent) = key_path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let (sk, pk) =
        generate_ed25519_keypair().map_err(|e| DomainError::Validation(e.to_string()))?;
    if std::fs::write(&key_path, sk.as_bytes()).is_ok() {
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(&key_path, std::fs::Permissions::from_mode(0o600));
        }
    }
    Ok((sk, pk))
}
