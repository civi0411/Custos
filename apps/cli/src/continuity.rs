//! Dual-Mode Continuity CLI (`custos continuity export|resume|inspect`).
//! Works Standalone (0 daemon, 0 SQLite) over `.git` + `.cstb` or Attached via `LocalApiClient`.

use clap::Subcommand;
use custos_continuity_core::{
    generate_ed25519_keypair, hex_encode, CstbBundle, EpochKey, OuterHeader, SecretGate,
    SecretScanReport, SecretVerdict, WrapTarget, FLAG_PADDED,
};
use custos_contracts::continuity::{ContinuityManifest, SafeRelPath, UncommittedDelta};
use custos_contracts::evidence::causal_blame::CanonicalPodId;
use custos_sdk::local_api::LocalApiClient;
use ed25519_dalek::SigningKey;
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::path::Path;

use crate::commands::send_rpc;

#[derive(Debug, Subcommand)]
pub enum ContinuityCommand {
    /// Export encrypted `.cstb` Continuity Capsule (Standalone or Attached)
    Export {
        #[arg(long)]
        output: String,
        #[arg(long)]
        passphrase: Option<String>,
        #[arg(long, default_value = "default")]
        workspace_id: String,
        #[arg(long, default_value = "coding")]
        workbench: String,
    },
    /// Resume `.cstb` Capsule into an isolated CoW worktree
    Resume {
        bundle_path: String,
        #[arg(long)]
        passphrase: Option<String>,
    },
    /// Inspect `.cstb` Capsule in RAM without mutating disk
    Inspect {
        bundle_path: String,
        #[arg(long)]
        passphrase: Option<String>,
    },
}

pub async fn execute_continuity(
    client: Option<&LocalApiClient>,
    cmd: ContinuityCommand,
) -> Result<Value, String> {
    match cmd {
        ContinuityCommand::Export {
            output,
            passphrase,
            workspace_id,
            workbench,
        } => run_export_command(client, output, passphrase, workspace_id, workbench).await,
        ContinuityCommand::Resume {
            bundle_path,
            passphrase,
        } => run_inspect_or_resume(client, bundle_path, passphrase, true).await,
        ContinuityCommand::Inspect {
            bundle_path,
            passphrase,
        } => run_inspect_or_resume(client, bundle_path, passphrase, false).await,
    }
}

pub async fn run_export_command(
    client: Option<&LocalApiClient>,
    output: String,
    passphrase: Option<String>,
    workspace_id: String,
    workbench: String,
) -> Result<Value, String> {
    if let Some(c) = client {
        let cwd = std::env::current_dir()
            .map(|p| p.to_string_lossy().to_string())
            .ok();
        return send_rpc(
            c,
            "cli-export",
            "v1.continuity.export",
            json!({
                "workspace_id": workspace_id,
                "workbench": workbench,
                "workspace_root": cwd,
                "output_path": output,
                "passphrase": passphrase,
            }),
        )
        .await;
    }

    // Standalone mode: seal current repo diff directly with Argon2id passphrase
    let pw = passphrase.ok_or_else(|| {
        "Standalone export requires --passphrase (or run while custos-daemon is running)"
            .to_string()
    })?;
    let wb = CanonicalPodId::from_alias(&workbench).unwrap_or(CanonicalPodId::Coding);
    let git_diff = std::process::Command::new("git")
        .args(["diff", "HEAD"])
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default();

    let mut report = SecretScanReport::default();
    SecretGate::scan_text("HEAD.diff", &git_diff, &mut report);
    match SecretGate::evaluate(report) {
        SecretVerdict::Clean => {}
        SecretVerdict::Blocked { reason, .. } => {
            return Err(format!("SecretGate blocked standalone export: {reason:?}"));
        }
        SecretVerdict::NeedsPermit { reason, .. } => {
            return Err(format!("SecretGate requires redaction/permit: {reason:?}"));
        }
    }

    let mut deltas = Vec::new();
    if !git_diff.trim().is_empty() {
        if let Ok(path) = SafeRelPath::try_new("HEAD.diff") {
            deltas.push(UncommittedDelta {
                path,
                edit_ops: git_diff,
                deleted: false,
            });
        }
    }
    let manifest = ContinuityManifest {
        schema_version: 1,
        workspace_id,
        workbench: wb,
        session_id: None,
        created_at_ms: std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as i64,
        head_oid: None,
        uncommitted_deltas: deltas,
        inline_chunks: Vec::new(),
        xet_refs: Vec::new(),
        grounded_facts: Vec::new(),
        redaction_receipts: Vec::new(),
        inference_tier: None,
        unknown_fields: BTreeMap::new(),
    };
    let (sk, pk) = generate_ed25519_keypair().map_err(|e| e.to_string())?;
    let signing = SigningKey::from_bytes(sk.as_bytes());
    let ep = EpochKey::new_random(0).map_err(|e| e.to_string())?;
    let header = OuterHeader {
        flags: FLAG_PADDED,
        epoch: 0,
        opaque_stream_id: [0u8; 32],
        created_at_bucket: OuterHeader::floor_bucket_ms(manifest.created_at_ms),
        parent_bundle_hash: [0u8; 32],
        sender_ed25519_pub: pk,
    };
    let (bundle, wire) = CstbBundle::seal(
        &manifest,
        header,
        &[
            WrapTarget::Argon2id {
                passphrase: pw.as_bytes(),
                m_kib: 65_536,
                t_cost: 2,
                p_cost: 1,
            },
            WrapTarget::EpochKey {
                epoch_key: ep.key.as_bytes(),
                epoch: 0,
            },
        ],
        &signing,
    )
    .map_err(|e| e.to_string())?;
    std::fs::write(Path::new(&output), &wire).map_err(|e| e.to_string())?;
    Ok(json!({
        "mode": "standalone",
        "bundle_hash": hex_encode(&bundle.bundle_hash),
        "output": output,
        "size_bytes": wire.len(),
    }))
}

pub async fn run_inspect_or_resume(
    client: Option<&LocalApiClient>,
    bundle_path: String,
    passphrase: Option<String>,
    resume: bool,
) -> Result<Value, String> {
    if let Some(c) = client {
        let cwd = std::env::current_dir()
            .map(|p| p.to_string_lossy().to_string())
            .ok();
        let method = if resume {
            "v1.continuity.resume"
        } else {
            "v1.continuity.inspect"
        };
        return send_rpc(
            c,
            "cli-continuity",
            method,
            json!({ "bundle_path": bundle_path, "passphrase": passphrase, "workspace_root": cwd }),
        )
        .await;
    }

    if resume {
        return Err(
            "Standalone `continuity resume` requires a running custos daemon; inspect works offline."
                .to_string(),
        );
    }

    let wire = std::fs::read(&bundle_path).map_err(|e| e.to_string())?;
    let bundle = CstbBundle::decode(&wire).map_err(|e| e.to_string())?;
    let pw =
        passphrase.ok_or_else(|| "Standalone inspect/resume requires --passphrase".to_string())?;
    let mut bk = None;
    for kw in &bundle.key_wraps {
        if let Ok(k) = kw.open_with_passphrase(
            &bundle.header.opaque_stream_id,
            bundle.header.epoch,
            pw.as_bytes(),
        ) {
            bk = Some(k);
            break;
        }
    }
    let bk = bk.ok_or_else(|| "Invalid passphrase for bundle".to_string())?;
    let manifest: ContinuityManifest = bundle
        .open_with_bk(bk.as_bytes())
        .map_err(|e| e.to_string())?;
    Ok(json!({
        "mode": "standalone",
        "bundle_hash": hex_encode(&bundle.bundle_hash),
        "manifest": manifest,
    }))
}
