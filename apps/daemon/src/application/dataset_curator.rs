//! Verified SFT/Race-DPO Dataset Curation (`v1.datasets.curate_from_runs`),
//! Pure-Rust Declarative Recipe Validators (`v1.datasets.validate_recipe`),
//! and Custos-Wins External Transcript Import (`v1.import.external`).

use crate::api::{ApiRequest, ApiResponse, LocalApiDispatcher};
use custos_integrations::compute::unsloth_driver::UnslothExecutionDriver;
use custos_storage::ExternalImportMark;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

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
        let mut samples = req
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

        let mut source_session_ids: Vec<String> = Vec::new();
        if samples.is_empty() {
            if let Some(ref store) = self.kernel.sqlite_store {
                if let Ok(sessions) = store.sessions().list_sessions() {
                    for sess in sessions.into_iter().take(64) {
                        let Ok(journal) = store.sessions().get_journal(&sess.id) else {
                            continue;
                        };
                        let conv: Vec<serde_json::Value> = journal
                            .iter()
                            .filter_map(|j| {
                                let from = match j.entry_type.as_str() {
                                    "user_message" | "user" => "human",
                                    "assistant_message" | "assistant" => "gpt",
                                    _ => return None,
                                };
                                let txt = j.entry_data.trim();
                                (!txt.is_empty())
                                    .then(|| serde_json::json!({ "from": from, "value": txt }))
                            })
                            .collect();
                        if conv.len() >= 2 {
                            source_session_ids.push(sess.id.0.clone());
                            samples.push(serde_json::json!({
                                "session_id": sess.id.0,
                                "conversations": conv,
                            }));
                        }
                    }
                }
            }
        }

        // 13-gram shingle deduplication + basic secret redaction
        let mut seen_shingles: HashSet<String> = HashSet::new();
        let mut curated_lines = Vec::new();
        let mut dropped_duplicates = 0usize;

        for rec in samples {
            let serialized = serde_json::to_string(&rec).unwrap_or_default();
            let redacted = redact_common_secrets(&serialized);
            let shingles = extract_13gram_shingles(&redacted);
            let is_dup = !shingles.is_empty() && shingles.iter().any(|s| seen_shingles.contains(s));
            if is_dup {
                dropped_duplicates += 1;
                continue;
            }
            for s in shingles {
                seen_shingles.insert(s);
            }
            curated_lines.push(redacted);
        }

        let mut sealed_urr: Option<String> = None;
        let mut dataset_file_path = "./curated_dataset.jsonl".to_string();
        if !curated_lines.is_empty() {
            if let Ok(ds_store) = self.open_dataset_store_for(target_wb) {
                let ds_id = req
                    .params
                    .get("dataset_id")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                    .map(str::to_string)
                    .unwrap_or_else(|| custos_contracts::new_id("sft"));
                let payload = format!("{}\n", curated_lines.join("\n"));
                if let Ok(handle) = ds_store.write_immutable_dataset(
                    &ds_id,
                    custos_contracts::pipeline::PipelineStage::Gold,
                    custos_contracts::pipeline::DatasetFormat::ZstdJsonLines,
                    Vec::new(),
                    None,
                    curated_lines.len() as u64,
                    payload.as_bytes(),
                ) {
                    if let Ok(Some(path)) = ds_store.dataset_file_path(&handle.urr.id) {
                        dataset_file_path = path.to_string_lossy().to_string();
                    }
                    let urr_str = handle.urr.to_uri();
                    if let Some(ref store) = self.kernel.sqlite_store {
                        let parent = source_session_ids
                            .first()
                            .map(|sid| format!("urr://spine/session/{sid}#journal"))
                            .unwrap_or_else(|| "urr://spine/runs/verified#batch".to_string());
                        let _ = store.sovereign_spine().record_lineage_edge(
                            &custos_storage::ArtifactLineageEdgeRow {
                                id: custos_contracts::new_id("lin"),
                                child_urr: urr_str.clone(),
                                parent_urr: parent,
                                run_id: None,
                                workbench_id: Some(target_wb.to_string()),
                                workspace_id: req
                                    .params
                                    .get("workspace_id")
                                    .and_then(|v| v.as_str())
                                    .map(str::to_string),
                                edge_kind: "curated_training_dataset".into(),
                                created_at: chrono::Utc::now().timestamp(),
                            },
                        );
                    }
                    sealed_urr = Some(urr_str);
                }
            }
        }

        let yaml_handoff = UnslothExecutionDriver::render_training_yaml(
            base_model,
            &dataset_file_path,
            "./outputs/custos-bot-adapter",
            if include_dpo && format == "dpo" {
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
mod tests {
    use super::*;

    #[test]
    fn validates_strict_json_and_unclosed_markdown_fences() {
        assert!(validate_recipe_cell("json", r#"{"ok":true}"#).is_ok());
        assert!(validate_recipe_cell("json", r#"{"x":NaN}"#).is_err());
        assert!(validate_recipe_cell("markdown", "```rust\nfn a(){}\n```").is_ok());
        assert!(validate_recipe_cell("markdown", "```rust\nfn a(){}").is_err());
    }
}
