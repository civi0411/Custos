//! Verified SFT/Race-DPO Dataset Curation (`v1.datasets.curate_from_runs`),
//! Pure-Rust Declarative Recipe Validators (`v1.datasets.validate_recipe`),
//! and Custos-Wins External Transcript Import (`v1.import.external`).

use crate::api::{ApiRequest, ApiResponse, LocalApiDispatcher};
use custos_contracts::pipeline::DatasetProvenance;
use custos_integrations::compute::unsloth_driver::UnslothExecutionDriver;
use custos_storage::ExternalImportMark;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

fn validate_curation_selection(params: &serde_json::Value) -> Result<(), &'static str> {
    if params
        .get("consent_granted")
        .and_then(serde_json::Value::as_bool)
        != Some(true)
    {
        return Err(
            "Dataset curation requires explicit consent_granted=true for the selected records",
        );
    }
    if !params
        .get("records")
        .and_then(serde_json::Value::as_array)
        .is_some_and(|records| !records.is_empty())
    {
        return Err("Dataset curation requires an explicit non-empty records array; Custos does not collect session history implicitly");
    }
    Ok(())
}

fn validate_dpo_revisions(
    format: &str,
    _include_dpo: bool,
    params: &serde_json::Value,
) -> Result<(), &'static str> {
    if !format.eq_ignore_ascii_case("dpo") {
        return Ok(());
    }
    if !params
        .get("eval_revision")
        .and_then(serde_json::Value::as_str)
        .is_some_and(|revision| !revision.trim().is_empty())
    {
        return Err("DPO curation requires a pinned evaluation revision (eval_revision)");
    }
    if !params
        .get("grader_revision")
        .and_then(serde_json::Value::as_str)
        .is_some_and(|revision| !revision.trim().is_empty())
    {
        return Err("DPO curation requires a pinned grader revision (grader_revision)");
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ValidationRowResult {
    pub row_index: usize,
    pub is_valid: bool,
    pub error_message: Option<String>,
}

impl LocalApiDispatcher {
    pub(crate) async fn handle_dataset_curation(&self, req: ApiRequest) -> ApiResponse {
        match req.method.as_str() {
            "v1.datasets.curate_from_runs" => self.handle_curate_from_runs(req).await,
            "v1.datasets.validate_recipe" => self.handle_validate_recipe(req).await,
            "v1.import.external" => self.handle_external_import(req).await,
            _ => ApiResponse::error(req.id, format!("Unknown curation method: {}", req.method)),
        }
    }

    async fn handle_curate_from_runs(&self, req: ApiRequest) -> ApiResponse {
        let format = req
            .params
            .get("format")
            .and_then(|v| v.as_str())
            .unwrap_or("sharegpt");
        let base_model = req
            .params
            .get("base_model")
            .and_then(|v| v.as_str())
            .unwrap_or("unsloth/Qwen3-8B-unsloth-bnb-4bit");
        let include_dpo = req
            .params
            .get("include_dpo_races")
            .and_then(|v| v.as_bool())
            .unwrap_or(true);
        if let Err(error) = validate_curation_selection(&req.params) {
            return ApiResponse::error(req.id, error);
        }
        if let Err(error) = validate_dpo_revisions(format, include_dpo, &req.params) {
            return ApiResponse::error(req.id, error);
        }
        if self.kernel.sqlite_store.is_none() {
            return ApiResponse::error(
                req.id,
                "Dataset curation requires the durable SQLite store for consent provenance",
            );
        }
        let samples = req
            .params
            .get("records")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();
        let target_wb = req
            .params
            .get("workbench_id")
            .and_then(|v| v.as_str())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or("research");
        if let Err(denied) = self.require_pack_enabled(target_wb, &req.id) {
            return denied;
        }

        let mut source_session_ids: Vec<String> = samples
            .iter()
            .filter_map(|sample| sample.get("session_id").and_then(|value| value.as_str()))
            .map(str::trim)
            .filter(|session_id| !session_id.is_empty())
            .map(str::to_string)
            .collect();
        let mut unique_sessions = HashSet::new();
        source_session_ids.retain(|session_id| unique_sessions.insert(session_id.clone()));
        if let Some(store) = self.kernel.sqlite_store.as_ref() {
            for session_id in &source_session_ids {
                match store
                    .sessions()
                    .get_session(&custos_contracts::SessionId(session_id.clone()))
                {
                    Ok(Some(_)) => {}
                    Ok(None) => {
                        return ApiResponse::error(
                            req.id,
                            format!(
                                "Selected record references unknown source session '{session_id}'"
                            ),
                        );
                    }
                    Err(error) => {
                        return ApiResponse::error(
                            req.id,
                            format!("Could not verify selected record source session: {error}"),
                        );
                    }
                }
            }
        }
        let serialized_samples = match samples
            .iter()
            .map(serde_json::to_string)
            .collect::<Result<Vec<_>, _>>()
        {
            Ok(serialized) => serialized,
            Err(error) => {
                return ApiResponse::error(
                    req.id,
                    format!("Selected dataset records could not be serialized: {error}"),
                )
            }
        };
        let eval_revision = req
            .params
            .get("eval_revision")
            .and_then(|value| value.as_str())
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string);
        let grader_revision = req
            .params
            .get("grader_revision")
            .and_then(|value| value.as_str())
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string);

        // 13-gram shingle deduplication + basic secret redaction
        let mut seen_shingles: HashSet<String> = HashSet::new();
        let mut curated_lines = Vec::new();
        let mut selected_record_ids = Vec::new();
        let mut selected_record_digests = Vec::new();
        let mut dropped_duplicates = 0usize;

        for (record, serialized) in samples.iter().zip(serialized_samples.iter()) {
            let redacted = redact_common_secrets(serialized);
            let shingles = extract_13gram_shingles(&redacted);
            let is_dup = !shingles.is_empty() && shingles.iter().any(|s| seen_shingles.contains(s));
            if is_dup {
                dropped_duplicates += 1;
                continue;
            }
            for s in shingles {
                seen_shingles.insert(s);
            }
            let digest = custos_contracts::digest(redacted.as_bytes());
            let record_id = record
                .get("id")
                .or_else(|| record.get("record_id"))
                .and_then(serde_json::Value::as_str)
                .map(str::trim)
                .filter(|id| !id.is_empty())
                .map(str::to_string)
                .unwrap_or_else(|| format!("sha256:{digest}"));
            selected_record_digests.push(digest);
            selected_record_ids.push(record_id);
            curated_lines.push(redacted);
        }

        if curated_lines.is_empty() {
            return ApiResponse::error(
                req.id,
                "No usable records remain after curation; no dataset was published",
            );
        }
        let ds_store = match self.open_dataset_store_for(target_wb) {
            Ok(store) => store,
            Err(error) => {
                return ApiResponse::error(
                    req.id,
                    format!("Dataset store is unavailable; curation was not published: {error}"),
                )
            }
        };
        let ds_id = req
            .params
            .get("dataset_id")
            .and_then(|value| value.as_str())
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| custos_contracts::new_id("sft"));
        let payload = format!("{}\n", curated_lines.join("\n"));
        let provenance = DatasetProvenance {
            consent_granted: true,
            curation_policy: "sft-race-dpo-v1; secret-redaction-v1; 13-gram-dedup-v1".into(),
            selected_record_ids,
            selected_record_digests,
            source_session_ids: source_session_ids.clone(),
            eval_revision: eval_revision.clone(),
            grader_revision: grader_revision.clone(),
        };
        let provenance_digest = match serde_json::to_vec(&provenance) {
            Ok(bytes) => custos_contracts::digest(&bytes),
            Err(error) => {
                return ApiResponse::error(
                    req.id,
                    format!("Dataset provenance could not be serialized: {error}"),
                )
            }
        };
        let handle = match ds_store.write_immutable_dataset_with_provenance(
            &ds_id,
            custos_contracts::pipeline::PipelineStage::Gold,
            custos_contracts::pipeline::DatasetFormat::JsonLines,
            Vec::new(),
            None,
            curated_lines.len() as u64,
            payload.as_bytes(),
            Some(provenance),
        ) {
            Ok(handle) => handle,
            Err(error) => {
                return ApiResponse::error(req.id, format!("Dataset publication failed: {error}"))
            }
        };
        let dataset_file_path = match ds_store.dataset_file_path(&handle.urr.id) {
            Ok(Some(path)) => path.to_string_lossy().to_string(),
            Ok(None) => {
                return ApiResponse::error(
                    req.id,
                    "Dataset was sealed but its local payload path could not be resolved",
                )
            }
            Err(error) => {
                return ApiResponse::error(
                    req.id,
                    format!("Dataset was sealed but its payload path lookup failed: {error}"),
                )
            }
        };
        let sealed_urr = handle.urr.to_uri();
        if let Some(store) = self.kernel.sqlite_store.as_ref() {
            let mut parents = source_session_ids
                .iter()
                .map(|session_id| format!("urr://spine/session/{session_id}#journal"))
                .collect::<Vec<_>>();
            if parents.is_empty() {
                parents.push(format!(
                    "urr://spine/consented-records/{}#snapshot",
                    custos_contracts::digest(payload.as_bytes())
                ));
            }
            for parent_urr in parents {
                let edge_id = custos_contracts::digest(
                    format!("{}\0{}\0consented_training_dataset", sealed_urr, parent_urr)
                        .as_bytes(),
                );
                if let Err(error) = store.sovereign_spine().record_lineage_edge(
                    &custos_storage::ArtifactLineageEdgeRow {
                        id: edge_id,
                        child_urr: sealed_urr.clone(),
                        parent_urr,
                        run_id: None,
                        workbench_id: Some(target_wb.to_string()),
                        workspace_id: req
                            .params
                            .get("workspace_id")
                            .and_then(|value| value.as_str())
                            .map(str::to_string),
                        edge_kind: "consented_training_dataset".into(),
                        created_at: chrono::Utc::now().timestamp(),
                    },
                ) {
                    let _ = std::fs::remove_file(&dataset_file_path);
                    return ApiResponse::error(
                        req.id,
                        format!(
                            "Dataset lineage recording failed; orphan dataset removed: {error}"
                        ),
                    );
                }
            }
        }

        let yaml_handoff = UnslothExecutionDriver::render_training_yaml(
            base_model,
            &dataset_file_path,
            "./outputs/custos-bot-adapter",
            if include_dpo && format.eq_ignore_ascii_case("dpo") {
                "dpo"
            } else {
                "qlora"
            },
        );

        ApiResponse::success(
            req.id,
            serde_json::json!({
                "format": format,
                "record_count": curated_lines.len(),
                "dropped_duplicates": dropped_duplicates,
                "urr": sealed_urr,
                "provenance_digest": provenance_digest,
                "eval_revision": eval_revision,
                "grader_revision": grader_revision,
                "dataset_path": dataset_file_path,
                "jsonl_preview": curated_lines.iter().take(5).cloned().collect::<Vec<_>>(),
                "unsloth_train_yaml": yaml_handoff,
            }),
        )
    }

    async fn handle_validate_recipe(&self, req: ApiRequest) -> ApiResponse {
        let validator = req
            .params
            .get("validator")
            .and_then(|v| v.as_str())
            .unwrap_or("json");
        let rows: Vec<String> = req
            .params
            .get("rows")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .map(|v| {
                        v.as_str()
                            .map(str::to_string)
                            .unwrap_or_else(|| v.to_string())
                    })
                    .collect()
            })
            .unwrap_or_default();

        let results: Vec<ValidationRowResult> = rows
            .iter()
            .enumerate()
            .map(|(idx, text)| match validate_recipe_cell(validator, text) {
                Ok(()) => ValidationRowResult {
                    row_index: idx,
                    is_valid: true,
                    error_message: None,
                },
                Err(msg) => ValidationRowResult {
                    row_index: idx,
                    is_valid: false,
                    error_message: Some(msg),
                },
            })
            .collect();

        let valid_count = results.iter().filter(|r| r.is_valid).count();
        ApiResponse::success(
            req.id,
            serde_json::json!({
                "validator": validator,
                "total": results.len(),
                "valid_count": valid_count,
                "results": results,
            }),
        )
    }

    async fn handle_external_import(&self, req: ApiRequest) -> ApiResponse {
        let source = req
            .params
            .get("source")
            .and_then(|v| v.as_str())
            .unwrap_or("claude")
            .to_ascii_lowercase();
        if !matches!(source.as_str(), "claude" | "codex" | "cursor") {
            return ApiResponse::error(req.id, "source must be one of: claude, codex, cursor");
        }
        let external_session_id = req
            .params
            .get("external_session_id")
            .and_then(|v| v.as_str())
            .unwrap_or("local-discovery");
        let revision = req
            .params
            .get("revision")
            .and_then(|v| v.as_str())
            .unwrap_or("rev1");
        let turns_count = req
            .params
            .get("turns_count")
            .and_then(|v| v.as_u64())
            .unwrap_or(0) as usize;

        let Some(store) = self.kernel.sqlite_store.as_ref() else {
            return ApiResponse::error(req.id, "SQLite store unavailable");
        };
        let existing = store
            .gateway_keys()
            .get_import_mark(&source, external_session_id)
            .ok()
            .flatten();
        let custos_session_id = existing
            .as_ref()
            .map(|m| m.custos_session_id.clone())
            .unwrap_or_else(|| format!("{source}-{}", custos_contracts::new_id("sess")));
        let prev_turns = existing.as_ref().map(|m| m.turns_imported).unwrap_or(0);
        let new_turns = turns_count.saturating_sub(prev_turns);

        let mark = ExternalImportMark {
            source: source.clone(),
            external_session_id: external_session_id.to_string(),
            custos_session_id: custos_session_id.clone(),
            turns_imported: turns_count.max(prev_turns),
            revision: revision.to_string(),
            updated_at: chrono::Utc::now().to_rfc3339(),
        };
        if let Err(err) = store.gateway_keys().upsert_import_mark(&mark) {
            return ApiResponse::error(req.id, err.to_string());
        }
        ApiResponse::success(
            req.id,
            serde_json::json!({
                "source": source,
                "custos_session_id": custos_session_id,
                "imported_new_turns": new_turns,
                "custos_wins_preserved": existing.is_some(),
            }),
        )
    }
}

/// Deterministic recipe cell validator (`json`, `markdown`, `sql`).
pub fn validate_recipe_cell(validator: &str, text: &str) -> Result<(), String> {
    if text.trim().is_empty() {
        return Err("Cell is empty".into());
    }
    match validator {
        "json" => {
            if text.contains("NaN") || text.contains("Infinity") {
                return Err("Non-standard JSON NaN/Infinity forbidden".into());
            }
            serde_json::from_str::<serde_json::Value>(text)
                .map(|_| ())
                .map_err(|e| format!("Invalid JSON: {e}"))
        }
        "markdown" => {
            let mut open_fence: Option<(char, usize)> = None;
            for line in text.lines() {
                let t = line.trim_start();
                if let Some((ch, len)) = open_fence {
                    let count = t.chars().take_while(|c| *c == ch).count();
                    if count >= len && t[count..].trim().is_empty() {
                        open_fence = None;
                    }
                } else if t.starts_with("```") {
                    let count = t.chars().take_while(|c| *c == '`').count();
                    open_fence = Some(('`', count));
                } else if t.starts_with("~~~") {
                    let count = t.chars().take_while(|c| *c == '~').count();
                    open_fence = Some(('~', count));
                }
            }
            if open_fence.is_some() {
                Err("Unclosed CommonMark fenced code block".into())
            } else {
                Ok(())
            }
        }
        "sql" => {
            let upper = text.trim().to_ascii_uppercase();
            if [
                "SELECT ", "INSERT ", "UPDATE ", "DELETE ", "CREATE ", "WITH ",
            ]
            .iter()
            .any(|kw| upper.starts_with(kw))
            {
                Ok(())
            } else {
                Err("SQL statement must begin with a recognized SQL verb".into())
            }
        }
        other => Err(format!("Unsupported recipe validator '{other}'")),
    }
}

pub fn extract_13gram_shingles(text: &str) -> Vec<String> {
    let words: Vec<&str> = text.split_whitespace().collect();
    if words.len() < 13 {
        return Vec::new();
    }
    words
        .windows(13)
        .take(64)
        .map(|w| w.join(" ").to_ascii_lowercase())
        .collect()
}

fn redact_common_secrets(raw: &str) -> String {
    let mut out = raw.to_string();
    for prefix in [
        "sk-custos-",
        "sk-unsloth-",
        "ghp_",
        "github_pat_",
        "sk-ant-",
    ] {
        while let Some(pos) = out.find(prefix) {
            let end = out[pos..]
                .find(|c: char| !c.is_ascii_alphanumeric() && c != '_' && c != '-')
                .map(|r| pos + r)
                .unwrap_or(out.len());
            out.replace_range(pos..end, "[REDACTED_SECRET]");
        }
    }
    out
}

#[cfg(test)]
#[path = "dataset_curator_tests.rs"]
mod tests;
