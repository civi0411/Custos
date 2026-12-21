//! Sovereign CLI subcommands: `code`, `run`, `inbox`, `share`, `ship`, `verify-commit`.

use custos_sdk::local_api::LocalApiClient;
use serde_json::{json, Value};
use std::process::Command;

use crate::commands::send_rpc;
use crate::start;

pub async fn run_code_command(
    client: &LocalApiClient,
    with: String,
    model: Option<String>,
) -> Result<Value, String> {
    start::run_start_command(client, with, model, false, false, 32768, true).await
}

pub async fn run_experiment_command(
    client: &LocalApiClient,
    recipe: String,
    collection_id: Option<String>,
) -> Result<Value, String> {
    let cid = collection_id.unwrap_or_else(|| "default".to_string());
    send_rpc(
        client,
        "cli-run",
        "v1.experiment.attempt.reproduce",
        json!({ "collection_id": cid, "recipe_ref": recipe, "target": "local" }),
    )
    .await
}

pub async fn run_inbox_command(
    client: &LocalApiClient,
    approve: Option<String>,
    reject: Option<String>,
) -> Result<Value, String> {
    if let Some(_id) = approve {
        return Err(
            "CLI outbox approval RPC is not wired yet; approve in Custos Desktop Outbox.".into(),
        );
    }
    if let Some(_id) = reject {
        return Err(
            "CLI outbox rejection RPC is not wired yet; reject in Custos Desktop Outbox.".into(),
        );
    }
    let outbox = send_rpc(
        client,
        "cli-inbox-list",
        "v1.assistant.outbox.list",
        json!({}),
    )
    .await?;
    let personas = send_rpc(
        client,
        "cli-inbox-personas",
        "v1.personas.items.list",
        json!({ "bucket": "needs_you" }),
    )
    .await
    .ok();
    Ok(json!({
        "outbox": outbox,
        "escalations": personas,
    }))
}

pub async fn run_share_command(client: &LocalApiClient, git_only: bool) -> Result<Value, String> {
    let out = Command::new("git")
        .args([
            "for-each-ref",
            "--format=%(refname:short) %(objectname:short)",
            "refs/custos/",
        ])
        .output();
    let refs: Vec<String> = out
        .ok()
        .filter(|o| o.status.success())
        .map(|o| {
            String::from_utf8_lossy(&o.stdout)
                .lines()
                .map(str::trim)
                .filter(|l| !l.is_empty())
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default();
    let _ = client;
    Ok(json!({
        "transport": if git_only { "git_only_refs" } else { "p2p_or_git_fallback" },
        "custos_refs": refs,
    }))
}

pub async fn run_ship_command(
    client: &LocalApiClient,
    workspace_id: String,
    message: String,
) -> Result<Value, String> {
    send_rpc(
        client,
        "cli-ship",
        "v1.git.projection.ship",
        json!({
            "workspace_root": workspace_id,
            "subject": message.trim(),
        }),
    )
    .await
}

pub fn run_verify_commit_command(rev: &str) -> Result<Value, String> {
    if rev.trim().is_empty() || rev.starts_with('-') {
        return Err(format!("Invalid git revision '{rev}'"));
    }
    let out = Command::new("git")
        .env("GIT_TERMINAL_PROMPT", "0")
        .args([
            "log",
            "-1",
            "--format=%(trailers:key=Custos-Evidence-Digest,valueonly)",
            rev,
            "--",
        ])
        .output()
        .map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Err(format!("Failed to inspect commit '{rev}'"));
    }
    let digest = String::from_utf8_lossy(&out.stdout).trim().to_string();
    verify_commit_trailer_format(rev, digest)
}

fn verify_commit_trailer_format(rev: &str, digest: String) -> Result<Value, String> {
    let hex_part = digest.strip_prefix("sha256:").unwrap_or("");
    if hex_part.len() != 64 || !hex_part.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err(format!(
            "Commit '{rev}' missing valid Custos-Evidence-Digest: sha256:<64-hex> trailer"
        ));
    }
    Ok(json!({
        "rev": rev,
        "verification_level": "trailer_format_only",
        "trailer_format_valid": true,
        "evidence_verified": false,
        "verified": false,
        "evidence_digest": digest,
        "warnings": ["Only trailer syntax was checked. Commit signature and execution evidence were not verified."],
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn verify_commit_rejects_missing_trailer_on_invalid_rev() {
        assert!(run_verify_commit_command("nonexistent-rev-000000").is_err());
    }

    #[test]
    fn verify_commit_does_not_claim_evidence_verification_from_trailer_alone() {
        let report = verify_commit_trailer_format("HEAD", format!("sha256:{}", "a".repeat(64)))
            .expect("trailer format accepted");
        assert_eq!(report["trailer_format_valid"], true);
        assert_eq!(report["evidence_verified"], false);
        assert_eq!(report["verified"], false);
    }
}
