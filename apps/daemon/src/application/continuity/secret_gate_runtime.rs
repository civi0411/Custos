//! Fail-Closed runtime SecretGate wrapper over `ContinuityManifest` + raw chunks.

use custos_continuity_core::{SecretGate, SecretScanReport, SecretVerdict};
use custos_contracts::continuity::ContinuityManifest;
use custos_contracts::DomainError;
use custos_storage::{ContinuityRelayOpRecord, SqliteTaskStore};

const REDACT_PREFIXES: &[&str] = &[
    "ghp_",
    "github_pat_",
    "sk-ant-",
    "sk-",
    "xoxb-",
    "xoxp-",
    "xoxa-",
    "xoxr-",
    "xoxs-",
    "AKIA",
    "npm_",
    "AIza",
];

fn redact_tokens_in_text(input: &str) -> (String, usize) {
    let mut out = input.to_string();
    let mut count = 0usize;
    for prefix in REDACT_PREFIXES {
        while let Some(pos) = out.find(prefix) {
            let end = out[pos..]
                .find(|c: char| c.is_whitespace() || matches!(c, '"' | '\'' | ',' | ';'))
                .map(|rel| pos + rel)
                .unwrap_or(out.len());
            if end.saturating_sub(pos) < 16 {
                break;
            }
            out.replace_range(pos..end, "[REDACTED]");
            count += 1;
        }
    }
    (out, count)
}

pub(crate) fn scan_manifest_and_chunks(manifest: &ContinuityManifest) -> SecretVerdict {
    let mut report = SecretScanReport::default();
    for delta in &manifest.uncommitted_deltas {
        SecretGate::scan_text(delta.path.as_str(), &delta.edit_ops, &mut report);
    }
    for chunk in &manifest.inline_chunks {
        SecretGate::scan_bytes(chunk.path.as_str(), &chunk.plaintext, &mut report);
    }
    for xr in &manifest.xet_refs {
        SecretGate::scan_text(xr.path.as_str(), "", &mut report);
    }
    SecretGate::evaluate(report)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum SecretGateResolution {
    EnforceFailClosed,
    RedactOnExportCopy,
    AllowlistWithPermit,
}

pub(crate) fn evaluate_and_prepare_manifest(
    store: &SqliteTaskStore,
    manifest: &mut ContinuityManifest,
    resolution: SecretGateResolution,
    permit_id: Option<&str>,
) -> Result<Option<SecretVerdict>, DomainError> {
    let verdict = scan_manifest_and_chunks(manifest);
    let now = chrono::Utc::now().timestamp_millis();
    match &verdict {
        SecretVerdict::Clean => Ok(None),
        SecretVerdict::Blocked { reason, findings } => {
            let _ = store.continuity().log_relay_op(&ContinuityRelayOpRecord {
                workspace_id: manifest.workspace_id.clone(),
                op_kind: "secret_blocked".into(),
                bundle_hash: None,
                grant_id: None,
                device_id: None,
                permit_id: permit_id.map(str::to_string),
                timestamp: now,
                success: false,
                error_kind: Some(format!("{reason:?}")),
                detail: Some(serde_json::json!({ "count": findings.len() }).to_string()),
            });
            Ok(Some(verdict))
        }
        SecretVerdict::NeedsPermit { findings, .. } => match resolution {
            SecretGateResolution::EnforceFailClosed => {
                let _ = store.continuity().log_relay_op(&ContinuityRelayOpRecord {
                    workspace_id: manifest.workspace_id.clone(),
                    op_kind: "secret_blocked".into(),
                    bundle_hash: None,
                    grant_id: None,
                    device_id: None,
                    permit_id: permit_id.map(str::to_string),
                    timestamp: now,
                    success: false,
                    error_kind: Some("NeedsPermit".into()),
                    detail: Some(serde_json::json!({ "count": findings.len() }).to_string()),
                });
                Ok(Some(verdict))
            }
            SecretGateResolution::RedactOnExportCopy => {
                let mut total_redacted = 0usize;
                for delta in &mut manifest.uncommitted_deltas {
                    let (clean, n) = redact_tokens_in_text(&delta.edit_ops);
                    delta.edit_ops = clean;
                    total_redacted += n;
                }
                for chunk in &mut manifest.inline_chunks {
                    if let Ok(txt) = std::str::from_utf8(&chunk.plaintext) {
                        let (clean, n) = redact_tokens_in_text(txt);
                        if n > 0 {
                            chunk.plaintext = clean.into_bytes();
                            chunk.blake3 = custos_continuity_core::blake3_hash(&chunk.plaintext);
                            total_redacted += n;
                        }
                    }
                }
                manifest.redaction_receipts.push(format!(
                    "redacted:{total_redacted}:permit:{}",
                    permit_id.unwrap_or("none")
                ));
                Ok(None)
            }
            SecretGateResolution::AllowlistWithPermit => {
                let Some(valid_permit_id) = permit_id.map(str::trim).filter(|s| !s.is_empty())
                else {
                    return Err(DomainError::Unauthorized(
                        "Explicit allowlist requires a non-empty Permit ID".into(),
                    ));
                };
                manifest
                    .redaction_receipts
                    .push(format!("allowlisted:permit:{valid_permit_id}"));
                Ok(None)
            }
        },
    }
}
