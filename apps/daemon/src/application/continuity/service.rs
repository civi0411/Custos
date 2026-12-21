//! Continuity RPC Dispatcher (`v1.continuity.*`): crash-safe atomic `.tmp + fsync + rename`,
//! SecretGate Fail-Closed, CoW Worktree Resume, Devices/Revoke, Recovery Words & SAS Pairing.

use super::capsule_builder::build_workspace_manifest;
use super::capsule_rehydrator::{open_capsule_in_ram, resume_into_isolated_worktree};
use super::key_manager::{
    ensure_workspace_continuity_keys, load_or_create_host_ed25519, recovery_words_for_workspace,
    rotate_epoch_on_revoke, wrk_recovery_wrap_key,
};
use super::pairing_sas::{
    complete_sas_pairing, create_compact_pairing_offer, SasPairingConfirmation,
};
use super::secret_gate_runtime::{evaluate_and_prepare_manifest, SecretGateResolution};
use crate::api::{ApiRequest, ApiResponse, LocalApiDispatcher};
use custos_continuity_core::{
    hex_decode, hex_encode, CstbBundle, OuterHeader, Secret32, WrapTarget, FLAG_PADDED,
};
use custos_contracts::evidence::causal_blame::CanonicalPodId;
use custos_contracts::DomainError;
use custos_storage::{ContinuityBundleRecord, ContinuityRelayOpRecord};
use ed25519_dalek::SigningKey;
use std::collections::HashMap;
use std::io::Write;
use std::path::Path;
use std::sync::{Mutex, OnceLock};

struct PendingPairingOffer {
    pk_ed_d: [u8; 32],
    sk_x_d: Secret32,
    nonce: [u8; 16],
    created_at_ms: i64,
}

const PAIRING_OFFER_TTL_MS: i64 = 5 * 60 * 1000;

fn pending_pairing_offers() -> &'static Mutex<HashMap<String, PendingPairingOffer>> {
    static OFFERS: OnceLock<Mutex<HashMap<String, PendingPairingOffer>>> = OnceLock::new();
    OFFERS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn atomic_write_bundle(dest: &Path, bytes: &[u8]) -> Result<(), DomainError> {
    if let Some(parent) = dest.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| DomainError::Validation(format!("Failed creating export dir: {e}")))?;
    }
    let tmp = dest.with_extension("cstb.tmp");
    {
        let mut f = std::fs::File::create(&tmp)
            .map_err(|e| DomainError::Validation(format!("Failed creating tmp bundle: {e}")))?;
        f.write_all(bytes)
            .map_err(|e| DomainError::Validation(format!("Failed writing tmp bundle: {e}")))?;
        f.sync_all()
            .map_err(|e| DomainError::Validation(format!("Failed fsync tmp bundle: {e}")))?;
    }
    std::fs::rename(&tmp, dest)
        .map_err(|e| DomainError::Validation(format!("Failed atomic rename bundle: {e}")))?;
    Ok(())
}

fn read_bundle_wire(params: &serde_json::Value) -> Result<Vec<u8>, String> {
    if let Some(b64) = params.get("bundle_bytes_base64").and_then(|v| v.as_str()) {
        use base64::Engine as _;
        return base64::engine::general_purpose::STANDARD
            .decode(b64.trim())
            .map_err(|e| format!("Invalid bundle_bytes_base64: {e}"));
    }
    let path = params
        .get("bundle_path")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "bundle_path or bundle_bytes_base64 is required".to_string())?;
    std::fs::read(path).map_err(|e| format!("Failed reading bundle file: {e}"))
}

impl LocalApiDispatcher {
    pub(crate) async fn handle_continuity(&self, req: ApiRequest) -> ApiResponse {
        let Some(store) = self.kernel.sqlite_store.as_ref() else {
            return ApiResponse::error(req.id, "SQLite store unavailable");
        };
        match req.method.as_str() {
            "v1.continuity.export" => {
                let ws_id = req
                    .params
                    .get("workspace_id")
                    .and_then(|v| v.as_str())
                    .unwrap_or("default");
                let wb_raw = req
                    .params
                    .get("workbench")
                    .and_then(|v| v.as_str())
                    .unwrap_or("coding");
                let wb = CanonicalPodId::from_alias(wb_raw).unwrap_or(CanonicalPodId::Coding);
                let session_id = req.params.get("session_id").and_then(|v| v.as_str());
                let ws_root = req
                    .params
                    .get("workspace_root")
                    .and_then(|v| v.as_str())
                    .map(Path::new);
                let out_path = req
                    .params
                    .get("output_path")
                    .and_then(|v| v.as_str())
                    .map(Path::new);
                let passphrase = req
                    .params
                    .get("passphrase")
                    .and_then(|v| v.as_str())
                    .map(str::as_bytes);
                let resolution = match req.params.get("secret_mode").and_then(|v| v.as_str()) {
                    Some("redact") => SecretGateResolution::RedactOnExportCopy,
                    Some("allowlist") => SecretGateResolution::AllowlistWithPermit,
                    _ => SecretGateResolution::EnforceFailClosed,
                };
                let permit_id = req.params.get("permit_id").and_then(|v| v.as_str());

                let mut manifest = match build_workspace_manifest(ws_id, wb, session_id, ws_root) {
                    Ok(m) => m,
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                };
                match evaluate_and_prepare_manifest(store, &mut manifest, resolution, permit_id) {
                    Ok(Some(blocked)) => {
                        return ApiResponse::success(
                            req.id,
                            serde_json::json!({ "status": "secret_gate", "verdict": blocked }),
                        );
                    }
                    Ok(None) => {}
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                }

                let Ok((wrk, epoch_key, ws_rec)) = ensure_workspace_continuity_keys(store, ws_id)
                else {
                    return ApiResponse::error(
                        req.id,
                        "Failed initializing workspace continuity keys",
                    );
                };
                let Ok(rec_wrap) = wrk_recovery_wrap_key(&wrk) else {
                    return ApiResponse::error(req.id, "Failed deriving recovery wrap key");
                };
                let Ok((sk_ed, pk_ed)) = load_or_create_host_ed25519() else {
                    return ApiResponse::error(req.id, "Failed loading host signing key");
                };
                let signing_key = SigningKey::from_bytes(sk_ed.as_bytes());
                let mut stream_arr = [0u8; 32];
                if let Ok(decoded) = hex_decode(&ws_rec.opaque_stream_id) {
                    if decoded.len() == 32 {
                        stream_arr.copy_from_slice(&decoded);
                    }
                }
                let header = OuterHeader {
                    flags: FLAG_PADDED,
                    epoch: epoch_key.epoch,
                    opaque_stream_id: stream_arr,
                    created_at_bucket: OuterHeader::floor_bucket_ms(manifest.created_at_ms),
                    parent_bundle_hash: [0u8; 32],
                    sender_ed25519_pub: pk_ed,
                };
                let mut targets = vec![
                    WrapTarget::EpochKey {
                        epoch_key: epoch_key.key.as_bytes(),
                        epoch: epoch_key.epoch,
                    },
                    WrapTarget::WrkRecovery {
                        wrk_recovery_wrap_key: rec_wrap.as_bytes(),
                    },
                ];
                if let Some(pw) = passphrase {
                    targets.push(WrapTarget::Argon2id {
                        passphrase: pw,
                        m_kib: 65_536,
                        t_cost: 2,
                        p_cost: 1,
                    });
                }
                let mode = req
                    .params
                    .get("mode")
                    .and_then(|v| v.as_str())
                    .unwrap_or("airgap");
                let teammate_pub: Option<[u8; 32]> = if mode == "teammate" {
                    let Some(rk) = req.params.get("recipient_key_id").and_then(|v| v.as_str())
                    else {
                        return ApiResponse::error(
                            req.id,
                            "recipient_key_id (64-hex X25519 pubkey) is required for teammate mode",
                        );
                    };
                    let Ok(bytes) = hex_decode(rk.trim()) else {
                        return ApiResponse::error(req.id, "Invalid hex in recipient_key_id");
                    };
                    let Ok(arr) = <[u8; 32]>::try_from(bytes) else {
                        return ApiResponse::error(
                            req.id,
                            "recipient_key_id must be a 32-byte X25519 public key",
                        );
                    };
                    Some(arr)
                } else {
                    None
                };
                let Ok(bk) = custos_continuity_core::Secret32::random() else {
                    return ApiResponse::error(req.id, "Failed generating bundle key");
                };
                let Ok((bundle, wire)) =
                    CstbBundle::seal_with_key(&manifest, header, &targets, &signing_key, &bk)
                else {
                    return ApiResponse::error(req.id, "Failed sealing CSTB bundle");
                };
                let hash_hex = hex_encode(&bundle.bundle_hash);
                let default_path = custos_protocol::profile::custos_home_dir()
                    .join("continuity-exports")
                    .join(format!("{}.cstb", &hash_hex[..16]));
                let dest = out_path.unwrap_or(&default_path);
                if let Err(e) = atomic_write_bundle(dest, &wire) {
                    return ApiResponse::error(req.id, e.to_string());
                }
                let now = chrono::Utc::now().timestamp_millis();
                let mut minted_grant_id: Option<String> = None;
                if let Some(recip_x25519) = teammate_pub {
                    let cap_mask = req
                        .params
                        .get("capability_mask")
                        .and_then(|v| v.as_u64())
                        .unwrap_or(0b0011) as u16;
                    let expires_ms = req
                        .params
                        .get("expires_at_ms")
                        .and_then(|v| v.as_i64())
                        .unwrap_or(now + 86_400_000);
                    let grant_id = format!("gr_{}", uuid::Uuid::new_v4().simple());
                    match custos_continuity_core::GrantEnvelope::seal(
                        &grant_id,
                        bundle.bundle_hash,
                        bk.as_bytes(),
                        &recip_x25519,
                        cap_mask,
                        epoch_key.epoch,
                        expires_ms,
                        sk_ed.as_bytes(),
                        pk_ed,
                    ) {
                        Ok(env) => {
                            let _ = store.continuity().insert_grant(
                                &custos_storage::ContinuityGrantRecord {
                                    grant_id: env.grant_id.clone(),
                                    bundle_hash: hash_hex.clone(),
                                    recipient_key_id: env.recipient_key_id.to_vec(),
                                    recipient_device: None,
                                    ephemeral_pk_x25519: env.ephemeral_pk_x25519.to_vec(),
                                    wrap_nonce: env.wrap_nonce.to_vec(),
                                    wrapped_bundle_key: env.wrapped_bundle_key.clone(),
                                    capability_mask: env.capability_mask,
                                    epoch: env.epoch,
                                    expires_at: env.expires_at_ms,
                                    created_at: now,
                                },
                            );
                            minted_grant_id = Some(env.grant_id);
                        }
                        Err(e) => {
                            return ApiResponse::error(
                                req.id,
                                format!("Failed sealing teammate grant: {e}"),
                            )
                        }
                    }
                }
                let _ = store.continuity().insert_bundle(&ContinuityBundleRecord {
                    bundle_hash: hash_hex.clone(),
                    workspace_id: ws_id.to_string(),
                    opaque_stream_id: ws_rec.opaque_stream_id,
                    session_id: session_id.map(str::to_string),
                    workbench: wb.ui_workbench_id().to_string(),
                    schema_version: 1,
                    size_bytes: wire.len() as u64,
                    epoch: epoch_key.epoch,
                    parent_bundle_hash: None,
                    source: "export".into(),
                    local_file_path: Some(dest.to_string_lossy().to_string()),
                    status: "available".into(),
                    created_at: now,
                    created_by_device: None,
                });
                let _ = store.continuity().log_relay_op(&ContinuityRelayOpRecord {
                    workspace_id: ws_id.to_string(),
                    op_kind: "export".into(),
                    bundle_hash: Some(hash_hex.clone()),
                    grant_id: minted_grant_id.clone(),
                    device_id: None,
                    permit_id: permit_id.map(str::to_string),
                    timestamp: now,
                    success: true,
                    error_kind: None,
                    detail: None,
                });
                ApiResponse::success(
                    req.id,
                    serde_json::json!({
                        "status": "ok",
                        "bundle_hash": hash_hex,
                        "path": dest.to_string_lossy(),
                        "size_bytes": wire.len(),
                        "epoch": epoch_key.epoch,
                        "grant_id": minted_grant_id,
                    }),
                )
            }
            "v1.continuity.inspect" => {
                let wire = match read_bundle_wire(&req.params) {
                    Ok(w) => w,
                    Err(e) => return ApiResponse::error(req.id, e),
                };
                let ws_id = req
                    .params
                    .get("workspace_id")
                    .and_then(|v| v.as_str())
                    .unwrap_or("default");
                let passphrase = req
                    .params
                    .get("passphrase")
                    .and_then(|v| v.as_str())
                    .map(str::as_bytes);
                let keys = ensure_workspace_continuity_keys(store, ws_id).ok();
                let ep_bytes = keys.as_ref().map(|(_, e, _)| *e.key.as_bytes());
                let rec_bytes = keys
                    .as_ref()
                    .and_then(|(w, _, _)| wrk_recovery_wrap_key(w).ok())
                    .map(|s| *s.as_bytes());
                match open_capsule_in_ram(&wire, passphrase, ep_bytes.as_ref(), rec_bytes.as_ref())
                {
                    Ok(preview) => ApiResponse::success(req.id, serde_json::json!(preview)),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.continuity.resume" => {
                let wire = match read_bundle_wire(&req.params) {
                    Ok(w) => w,
                    Err(e) => return ApiResponse::error(req.id, e),
                };
                let Some(ws_root) = req.params.get("workspace_root").and_then(|v| v.as_str())
                else {
                    return ApiResponse::error(req.id, "workspace_root is required");
                };
                let ws_id = req
                    .params
                    .get("workspace_id")
                    .and_then(|v| v.as_str())
                    .unwrap_or("default");
                let passphrase = req
                    .params
                    .get("passphrase")
                    .and_then(|v| v.as_str())
                    .map(str::as_bytes);
                let keys = ensure_workspace_continuity_keys(store, ws_id).ok();
                let ep_bytes = keys.as_ref().map(|(_, e, _)| *e.key.as_bytes());
                let rec_bytes = keys
                    .as_ref()
                    .and_then(|(w, _, _)| wrk_recovery_wrap_key(w).ok())
                    .map(|s| *s.as_bytes());
                let preview = match open_capsule_in_ram(
                    &wire,
                    passphrase,
                    ep_bytes.as_ref(),
                    rec_bytes.as_ref(),
                ) {
                    Ok(p) => p,
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                };
                match resume_into_isolated_worktree(Path::new(ws_root), &preview) {
                    Ok(wt) => ApiResponse::success(
                        req.id,
                        serde_json::json!({ "worktree_path": wt.to_string_lossy(), "preview": preview }),
                    ),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.continuity.devices.list" => {
                let ws_id = req
                    .params
                    .get("workspace_id")
                    .and_then(|v| v.as_str())
                    .unwrap_or("default");
                match store.continuity().list_devices(ws_id) {
                    Ok(devices) => ApiResponse::success(
                        req.id,
                        serde_json::json!({
                            "devices": devices.into_iter().map(|d| serde_json::json!({
                                "device_id": d.device_id,
                                "label": d.label,
                                "role": d.role,
                                "status": d.status,
                                "holds_wrk_backup": d.holds_wrk_backup,
                                "epoch_at_pair": d.epoch_at_pair,
                                "paired_at": d.paired_at,
                            })).collect::<Vec<_>>()
                        }),
                    ),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.continuity.devices.revoke" => {
                let ws_id = req
                    .params
                    .get("workspace_id")
                    .and_then(|v| v.as_str())
                    .unwrap_or("default");
                let Some(device_id) = req.params.get("device_id").and_then(|v| v.as_str()) else {
                    return ApiResponse::error(req.id, "device_id is required");
                };
                let hard_purge = req
                    .params
                    .get("hard_purge")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                let now = chrono::Utc::now().timestamp_millis();
                let _ = store.continuity().revoke_device(ws_id, device_id, now);
                match rotate_epoch_on_revoke(store, ws_id, hard_purge) {
                    Ok(new_epoch) => ApiResponse::success(
                        req.id,
                        serde_json::json!({ "revoked": true, "new_epoch": new_epoch }),
                    ),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.continuity.recovery.words" => {
                let ws_id = req
                    .params
                    .get("workspace_id")
                    .and_then(|v| v.as_str())
                    .unwrap_or("default");
                match recovery_words_for_workspace(store, ws_id) {
                    Ok(words) => {
                        ApiResponse::success(req.id, serde_json::json!({ "words": words }))
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.continuity.recovery.restore" => {
                let ws_id = req
                    .params
                    .get("workspace_id")
                    .and_then(|v| v.as_str())
                    .unwrap_or("default");
                let words: Vec<String> = match req.params.get("words").and_then(|v| v.as_array()) {
                    Some(arr) => arr
                        .iter()
                        .filter_map(|v| v.as_str().map(str::to_string))
                        .collect(),
                    None => return ApiResponse::error(req.id, "words array is required"),
                };
                match super::key_manager::restore_wrk_from_words(&words) {
                    Ok(wrk) => match super::key_manager::store_wrk_bytes(ws_id, &wrk) {
                        Ok(backend) => ApiResponse::success(
                            req.id,
                            serde_json::json!({ "valid": true, "restored": true, "backend": backend }),
                        ),
                        Err(e) => ApiResponse::error(req.id, e.to_string()),
                    },
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.continuity.pairing.offer" => {
                let ch = format!("pair_{}", uuid::Uuid::new_v4().simple());
                let ep = req.params.get("endpoint_hint").and_then(|v| v.as_str());
                match create_compact_pairing_offer(&ch, ep) {
                    Ok(material) => {
                        let now = chrono::Utc::now().timestamp_millis();
                        if let Ok(mut guard) = pending_pairing_offers().lock() {
                            guard.retain(|_, v| now - v.created_at_ms < PAIRING_OFFER_TTL_MS);
                            guard.insert(
                                ch,
                                PendingPairingOffer {
                                    pk_ed_d: material.desktop_ed25519_public_key,
                                    sk_x_d: material.desktop_x25519_secret,
                                    nonce: material.nonce,
                                    created_at_ms: now,
                                },
                            );
                        }
                        ApiResponse::success(req.id, serde_json::json!(material.offer))
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.continuity.pairing.confirm" => {
                let ws_id = req
                    .params
                    .get("workspace_id")
                    .and_then(|v| v.as_str())
                    .unwrap_or("default");
                let challenge_id = match req
                    .params
                    .get("challenge_id")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                {
                    Some(id) => id,
                    None => {
                        return ApiResponse::error(
                            req.id,
                            "challenge_id from pairing.offer is required",
                        )
                    }
                };
                let now = chrono::Utc::now().timestamp_millis();
                let offer = pending_pairing_offers().lock().ok().and_then(|mut guard| {
                    guard.retain(|_, v| now - v.created_at_ms < PAIRING_OFFER_TTL_MS);
                    guard.remove(challenge_id)
                });
                let Some(offer) = offer else {
                    return ApiResponse::error(
                        req.id,
                        "Pairing offer not found, already consumed, or expired",
                    );
                };
                let (_, ep, _) = match ensure_workspace_continuity_keys(store, ws_id) {
                    Ok(v) => v,
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                };
                let (pk_ed_d, sk_x_d, nonce) = (offer.pk_ed_d, offer.sk_x_d, offer.nonce);
                let label = req.params.get("label").and_then(|v| v.as_str());
                let holds_wrk = req
                    .params
                    .get("holds_wrk_backup")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                // Decode mobile keys from base64 if supplied
                let (pk_ed_m, pk_x_m, sig_m) = match (
                    req.params.get("pk_ed_mobile").and_then(|v| v.as_str()),
                    req.params.get("pk_x_mobile").and_then(|v| v.as_str()),
                    req.params
                        .get("x25519_binding_sig")
                        .and_then(|v| v.as_str()),
                ) {
                    (Some(a), Some(b), Some(c)) => {
                        use base64::{
                            engine::general_purpose::URL_SAFE_NO_PAD as B64URL, Engine as _,
                        };
                        let (Ok(va), Ok(vb), Ok(vc)) =
                            (B64URL.decode(a), B64URL.decode(b), B64URL.decode(c))
                        else {
                            return ApiResponse::error(
                                req.id,
                                "Invalid base64url mobile key material",
                            );
                        };
                        let (Ok(aa), Ok(ab), Ok(ac)) = (
                            <[u8; 32]>::try_from(va),
                            <[u8; 32]>::try_from(vb),
                            <[u8; 64]>::try_from(vc),
                        ) else {
                            return ApiResponse::error(req.id, "Invalid mobile key lengths");
                        };
                        (aa, ab, ac)
                    }
                    _ => {
                        return ApiResponse::error(
                            req.id,
                            "pk_ed_mobile, pk_x_mobile, and x25519_binding_sig are required",
                        )
                    }
                };
                match complete_sas_pairing(SasPairingConfirmation {
                    store,
                    workspace_id: ws_id,
                    current_epoch: ep.epoch,
                    desktop_x25519_secret: &sk_x_d,
                    desktop_ed25519_public_key: &pk_ed_d,
                    pairing_nonce: &nonce,
                    mobile_ed25519_public_key: &pk_ed_m,
                    mobile_x25519_public_key: &pk_x_m,
                    mobile_x25519_binding_signature: &sig_m,
                    label,
                    holds_wrk_backup: holds_wrk,
                }) {
                    Ok(res) => ApiResponse::success(req.id, serde_json::json!(res)),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            _ => ApiResponse::error(req.id, format!("Unknown continuity method: {}", req.method)),
        }
    }
}
