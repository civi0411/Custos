//! Unified `publish_artifact` tool execution:
//! stores raw bytes in `FsArtifactStore` (CAS), pins hash via `artifact_lineage`,
//! records scoped metadata in `artifact_versions`, enforces pod domain ownership (Law L4),
//! and returns a slim envelope + digest to save model context tokens.

use super::DaemonGovernedToolExecutor;
use custos_contracts::{
    digest, new_id, truncate_str_to_char_boundary, ArtifactLineageNode, ArtifactVersionRecord,
    DomainError, UniversalResourceRef,
};
use custos_storage::ArtifactLineageEdgeRow;

pub(crate) const MAX_ARTIFACT_CONTENT_BYTES: usize = 1_048_576; // 1 MiB
pub(crate) const MAX_ARTIFACT_STRUCTURED_BYTES: usize = 262_144; // 256 KiB
pub(crate) const MAX_ARTIFACT_DIGEST_CHARS: usize = 1024;

pub(crate) fn is_valid_core_kind(kind: &str) -> bool {
    matches!(
        kind,
        "html" | "react" | "svg" | "mermaid" | "markdown" | "code" | "csv" | "diff"
    )
}

pub(crate) fn canonical_workbench_id(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "engineering" | "code" | "coding" => "coding".into(),
        "copilot" | "chat" | "assistant" => "assistant".into(),
        "research" => "research".into(),
        "quant" => "quant".into(),
        other if !other.is_empty() => other.into(),
        _ => "assistant".into(),
    }
}

fn mime_for_kind(kind: &str) -> &'static str {
    match kind {
        "html" => "text/html",
        "react" => "text/tsx",
        "svg" => "image/svg+xml",
        "mermaid" => "text/vnd.mermaid",
        "markdown" => "text/markdown",
        "csv" => "text/csv",
        "diff" => "text/x-diff",
        _ => "text/plain",
    }
}

fn normalize_artifact_domain(raw: &str) -> &str {
    match raw {
        "copilot.draft" => "assistant.draft",
        "copilot.brief" => "assistant.brief",
        "copilot.flow" => "assistant.schedule",
        "research.evidence" | "research.table" => "research.evidence_table",
        "research.method" | "research.figure" => "research.chart",
        "quant.playground" | "quant.spec" => "quant.formula",
        "quant.risk_matrix" => "quant.backtest_csv",
        other => other,
    }
}

pub(crate) fn resolve_enabled_domain(
    requested: Option<&str>,
    registry: &custos_engine::ModuleRegistry,
) -> (Option<String>, Option<String>) {
    let Some(raw) = requested.map(str::trim).filter(|s| !s.is_empty()) else {
        return (None, None);
    };
    let canonical = normalize_artifact_domain(raw);
    let active = registry.list();
    let owned = active
        .iter()
        .any(|m| m.artifact_domains().contains(&canonical));
    if owned {
        (Some(canonical.to_string()), None)
    } else {
        (
            None,
            Some(format!(
                "Domain '{raw}' is not registered on any enabled workbench pod; stored as core kind only"
            )),
        )
    }
}

fn build_default_digest(title: &str, kind: &str, content: &str) -> String {
    let first_line = content
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty())
        .unwrap_or("");
    let raw = format!("{title} ({kind}, {} bytes): {first_line}", content.len());
    let truncated = truncate_str_to_char_boundary(&raw, MAX_ARTIFACT_DIGEST_CHARS);
    truncated.to_string()
}

impl DaemonGovernedToolExecutor {
    pub(crate) async fn execute_publish_artifact(
        &self,
        ctx: &custos_engine::agent::runtime_port::InvocationContext,
        params: &serde_json::Value,
    ) -> Result<serde_json::Value, DomainError> {
        let store = self.sqlite_store.as_ref().ok_or_else(|| {
            DomainError::Validation("SqliteTaskStore is not configured on tool executor".into())
        })?;
        let raw_id = params
            .get("artifact_id")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim();
        let title = params
            .get("title")
            .and_then(|v| v.as_str())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or("Artifact")
            .trim();
        let kind = params
            .get("kind")
            .and_then(|v| v.as_str())
            .unwrap_or("markdown")
            .trim()
            .to_ascii_lowercase();
        if !is_valid_core_kind(&kind) {
            return Err(DomainError::Validation(format!(
                "Unsupported artifact kind: {kind}"
            )));
        }

        let content = params.get("content").and_then(|v| v.as_str()).unwrap_or("");
        if content.trim().is_empty() {
            return Err(DomainError::Validation(
                "publish_artifact requires non-empty content".into(),
            ));
        }
        if content.len() > MAX_ARTIFACT_CONTENT_BYTES {
            return Err(DomainError::Validation(format!(
                "Artifact content exceeds maximum size of {} bytes",
                MAX_ARTIFACT_CONTENT_BYTES
            )));
        }

        let structured_json = match params.get("structured").filter(|v| !v.is_null()) {
            Some(val) => {
                let s = serde_json::to_string(val).map_err(|e| {
                    DomainError::Validation(format!("Invalid structured JSON: {e}"))
                })?;
                if s.len() > MAX_ARTIFACT_STRUCTURED_BYTES {
                    return Err(DomainError::Validation(format!(
                        "Artifact structured payload exceeds {} bytes",
                        MAX_ARTIFACT_STRUCTURED_BYTES
                    )));
                }
                Some(s)
            }
            None => None,
        };

        let digest_text = match params
            .get("digest")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            Some(d) => truncate_str_to_char_boundary(d, MAX_ARTIFACT_DIGEST_CHARS).to_string(),
            None => build_default_digest(title, &kind, content),
        };

        let (resolved_domain, domain_warning) = resolve_enabled_domain(
            params.get("domain").and_then(|v| v.as_str()),
            custos_engine::ModuleRegistry::global(),
        );

        let slug: String = if raw_id.is_empty() {
            title
                .to_ascii_lowercase()
                .chars()
                .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
                .collect::<String>()
                .trim_matches('-')
                .to_string()
        } else {
            raw_id.to_string()
        };
        let final_id = if slug.is_empty() { new_id("art") } else { slug };
        let artifact_path = format!("artifacts/{final_id}.{kind}");
        let mime = mime_for_kind(&kind);

        // 1. Write content bytes into FsArtifactStore (CAS)
        let cas = self.resolve_cas_store();
        let cas_ref = cas.put(content.as_bytes(), Some(mime.to_string())).await?;
        let cas_sha256 = cas_ref.hash;
        let size_bytes = content.len() as u64;

        // 2. Resolve ScopeEnvelope from Run metadata + Task + InvocationContext
        let run_meta = store
            .runs()
            .get_run(&ctx.run_id)
            .ok()
            .flatten()
            .map(|r| r.metadata)
            .unwrap_or(serde_json::Value::Null);
        let task_rec = store.tasks().get_task(&ctx.task_id).ok().flatten();
        let meta_str = |key: &str| -> Option<String> {
            run_meta
                .get(key)
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
        };
        let workspace_id = meta_str("workspace_id").or_else(|| {
            task_rec
                .as_ref()
                .and_then(|t| t.metadata.get("workspace_id"))
                .and_then(|v| v.as_str())
                .map(str::to_string)
        });
        let room_id = meta_str("room_id");
        let session_id = meta_str("session_id").or_else(|| {
            task_rec
                .as_ref()
                .and_then(|t| t.metadata.get("conversation_session_id"))
                .and_then(|v| v.as_str())
                .map(str::to_string)
        });
        let pack_from_task = task_rec.as_ref().and_then(|t| {
            t.contract
                .as_ref()
                .map(|c| c.pack_id.as_str())
                .filter(|s| !s.trim().is_empty())
                .or_else(|| t.metadata.get("pack_id").and_then(|v| v.as_str()))
                .map(str::to_string)
        });
        let raw_wb = meta_str("workbench_id").or_else(|| meta_str("lens"));
        let author_persona_id = ctx
            .actor
            .strip_prefix("persona:")
            .or_else(|| ctx.actor.strip_prefix("persona_sub:"))
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let workbench_id =
            canonical_workbench_id(raw_wb.or(pack_from_task).as_deref().unwrap_or("assistant"));

        // 3. Increment version and pin CAS hash via `artifact_lineage` + `artifact_versions`
        let shared = store.shared_capabilities();
        let existing = shared
            .list_artifact_lineage(&artifact_path)
            .unwrap_or_default();
        let next_ver = existing.last().map(|n| n.version + 1).unwrap_or(1);
        let parent_hash = existing.last().map(|n| n.content_hash.clone());
        let now_ts = chrono::Utc::now().timestamp();

        shared.record_artifact_lineage(&ArtifactLineageNode {
            artifact_path: artifact_path.clone(),
            version: next_ver,
            content_hash: cas_sha256.clone(),
            produced_by_run_id: Some(ctx.run_id.clone()),
            parent_version_hash: parent_hash.clone(),
            timestamp: now_ts,
        })?;

        let language = params
            .get("language")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let source_urr = params
            .get("source_urr")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);

        let record = ArtifactVersionRecord {
            artifact_id: final_id.clone(),
            version: next_ver,
            artifact_path: artifact_path.clone(),
            kind: kind.clone(),
            domain: resolved_domain.clone(),
            title: title.to_string(),
            language: language.clone(),
            mime: Some(mime.to_string()),
            cas_sha256: cas_sha256.clone(),
            size_bytes,
            structured_json,
            digest: Some(digest_text.clone()),
            source_urr,
            profile_id: meta_str("profile_id"),
            project_id: meta_str("project_id"),
            workspace_id: workspace_id.clone(),
            session_id,
            task_id: (!ctx.task_id.trim().is_empty()).then(|| ctx.task_id.clone()),
            room_id,
            run_id: (!ctx.run_id.trim().is_empty()).then(|| ctx.run_id.clone()),
            workbench_id: Some(workbench_id.clone()),
            author: "agent".into(),
            author_persona_id,
            created_at: now_ts,
        };
        store.sovereign_spine().insert_artifact_version(&record)?;

        if let Some(ref p_hash) = parent_hash.filter(|h| h.len() == 64) {
            let child_urr =
                UniversalResourceRef::new(&workbench_id, "artifact", &final_id, &cas_sha256)
                    .to_uri();
            let parent_id = params
                .get("parent_artifact_id")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
                .unwrap_or(&final_id);
            let parent_urr =
                UniversalResourceRef::new(&workbench_id, "artifact", parent_id, p_hash).to_uri();
            let _ = store
                .sovereign_spine()
                .record_lineage_edge(&ArtifactLineageEdgeRow {
                    id: digest(format!("{child_urr}->{parent_urr}:revision").as_bytes()),
                    child_urr,
                    parent_urr,
                    run_id: Some(ctx.run_id.clone()),
                    workbench_id: Some(workbench_id.clone()),
                    workspace_id,
                    edge_kind: "revision".into(),
                    created_at: now_ts,
                });
        }

        // 4. Return slim metadata + digest to model (content lives in CAS; SurfaceProjector reads tool_args)
        let mut out = serde_json::json!({
            "artifact_id": final_id,
            "artifact_path": artifact_path,
            "version": next_ver,
            "content_hash": cas_sha256,
            "cas_sha256": cas_sha256,
            "size_bytes": size_bytes,
            "title": title,
            "kind": kind,
            "domain": resolved_domain,
            "language": language,
            "digest": digest_text,
            "workbench_id": workbench_id,
            "updated_at": chrono::Utc::now().to_rfc3339(),
        });
        if let Some(warn) = domain_warning {
            out["domain_warning"] = serde_json::Value::String(warn);
        }
        Ok(out)
    }
}
