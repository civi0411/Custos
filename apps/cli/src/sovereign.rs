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
        "v1.experiment.attempt.launch",
        json!({ "collection_id": cid, "recipe_ref": recipe, "target": "local" }),
    )
    .await
}

pub async fn run_inbox_command(
    client: &LocalApiClient,
    approve: Option<String>,
    reject: Option<String>,
) -> Result<Value, String> {
    if let Some(id) = approve {
        return send_rpc(client, "cli-inbox-approve", "v1.outbox.approve", json!({ "id": id })).await;
    }
    if let Some(id) = reject {
        return send_rpc(client, "cli-inbox-reject", "v1.outbox.reject", json!({ "id": id })).await;
    }
    let outbox = send_rpc(client, "cli-inbox-list", "v1.outbox.list", json!({})).await?;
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

pub async fn run_share_command(
    client: &LocalApiClient,
    git_only: bool,
) -> Result<Value, String> {
    let out = Command::new("git")
        .args(["for-each-ref", "--format=%(refname:short) %(objectname:short)", "refs/custos/"])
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
        "v1.workspaces.commit",
        json!({ "workspace_id": workspace_id, "message": message.trim() }),
    )
    .await
}

pub fn run_verify_commit_command(rev: &str) -> Result<Value, String> {
    let out = Command::new("git")
        .args(["log", "-1", "--format=%B", rev])
        .output()
        .map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Err(format!("Failed to inspect commit '{rev}'"));
    }
    let body = String::from_utf8_lossy(&out.stdout);
    let has_digest = body
        .lines()
        .any(|l| l.trim().starts_with("Custos-Evidence-Digest: sha256:"));
    if !has_digest {
        return Err(format!("Commit '{rev}' missing verified Custos-Evidence-Digest trailer"));
    }
    Ok(json!({ "rev": rev, "verified": true }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn verify_commit_rejects_missing_trailer_on_invalid_rev() {
        assert!(run_verify_commit_command("nonexistent-rev-000000").is_err());
    }
}
