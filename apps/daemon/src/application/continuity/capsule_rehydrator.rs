//! Non-clobbering Capsule Rehydrator: inspects `.cstb` in RAM and materializes into an
//! isolated CoW Git worktree via `ShadowGitPort` without overwriting the active working tree.

use custos_continuity_core::{hex_encode, CstbBundle, Secret32};
use custos_contracts::continuity::ContinuityManifest;
use custos_contracts::{DomainError, ShadowGitPort};
use custos_integrations::filesystem::workspace::LocalShadowGitAdapter;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, serde::Serialize)]
pub(crate) struct CapsulePreview {
    pub bundle_hash: String,
    pub epoch: u64,
    pub sender_ed25519_pub_hex: String,
    pub manifest: ContinuityManifest,
}

pub(crate) fn open_capsule_in_ram(
    wire_bytes: &[u8],
    passphrase: Option<&[u8]>,
    epoch_key: Option<&[u8; 32]>,
    wrk_recovery_key: Option<&[u8; 32]>,
) -> Result<CapsulePreview, DomainError> {
    let bundle =
        CstbBundle::decode(wire_bytes).map_err(|e| DomainError::Validation(e.to_string()))?;
    let mut bk: Option<Secret32> = None;

    for kw in &bundle.key_wraps {
        if let Some(pw) = passphrase {
            if let Ok(k) =
                kw.open_with_passphrase(&bundle.header.opaque_stream_id, bundle.header.epoch, pw)
            {
                bk = Some(k);
                break;
            }
        }
        if let Some(ek) = epoch_key {
            if let Ok(k) = kw.open_with_epoch_key(
                &bundle.header.opaque_stream_id,
                bundle.header.epoch,
                ek,
                bundle.header.epoch,
            ) {
                bk = Some(k);
                break;
            }
        }
        if let Some(rk) = wrk_recovery_key {
            if let Ok(k) =
                kw.open_with_wrk_recovery(&bundle.header.opaque_stream_id, bundle.header.epoch, rk)
            {
                bk = Some(k);
                break;
            }
        }
    }

    let bk = bk.ok_or_else(|| {
        DomainError::Unauthorized("No matching key or passphrase to decrypt bundle".into())
    })?;
    let manifest: ContinuityManifest = bundle
        .open_with_bk(bk.as_bytes())
        .map_err(|e| DomainError::Validation(e.to_string()))?;

    Ok(CapsulePreview {
        bundle_hash: hex_encode(&bundle.bundle_hash),
        epoch: bundle.header.epoch,
        sender_ed25519_pub_hex: hex_encode(&bundle.header.sender_ed25519_pub),
        manifest,
    })
}

pub(crate) fn resume_into_isolated_worktree(
    parent_root: &Path,
    preview: &CapsulePreview,
) -> Result<PathBuf, DomainError> {
    let short_hash = &preview.bundle_hash[..preview.bundle_hash.len().min(12)];
    let target_dir = custos_protocol::profile::custos_home_dir()
        .join("continuity-resumed")
        .join(format!("cap_{short_hash}"));
    if !target_dir.exists() {
        if let Some(parent) = target_dir.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let git = LocalShadowGitAdapter::new();
        git.worktree_add_detach(parent_root, &target_dir, "HEAD")?;
    }
    for chunk in &preview.manifest.inline_chunks {
        let dest = target_dir.join(chunk.path.as_str());
        if let Some(parent) = dest.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        std::fs::write(&dest, &chunk.plaintext)
            .map_err(|e| DomainError::Validation(format!("Failed writing resumed chunk: {e}")))?;
    }
    Ok(target_dir)
}
