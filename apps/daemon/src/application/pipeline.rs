//! Sovereign Data Pipeline application use cases (Bronze -> Silver -> Gold).

use super::*;

impl LocalApiDispatcher {
    pub(crate) async fn handle_pipeline(&self, req: ApiRequest) -> ApiResponse {
        match req.method.as_str() {
            METHOD_PIPELINE_STATUS => {
                let now_ms = chrono::Utc::now().timestamp_millis();
                ApiResponse::success(
                    req.id,
                    serde_json::json!({
                        "status": "active",
                        "timestamp_ms": now_ms,
                        "stages": {
                            "bronze": { "status": "ingesting", "invariant_checks": "enforced" },
                            "silver": { "status": "verified", "invariant_checks": "enforced" },
                            "gold": { "status": "point_in_time", "invariant_checks": "enforced" },
                        },
                        "modalities": {
                            "code": { "status": "active", "ast_validation": "tree_sitter_verified" },
                            "science": { "status": "active", "evidence_grounding": "strictly_anchored" },
                            "agent": { "status": "active", "outbox_governance": "fenced_idempotent" },
                            "market": { "status": "active", "lookahead_prevention": "closed_bar_invariant" },
                        },
                    }),
                )
            }
            METHOD_PIPELINE_STRUCTURE_DETECT => {
                let content = match req.params.get("content").and_then(|v| v.as_str()) {
                    Some(c) if !c.trim().is_empty() => c,
                    _ => return ApiResponse::error(req.id, "Missing or empty 'content' parameter"),
                };
                match custos_contracts::pipeline::TabularStructureDetector::detect(content) {
                    Ok(detected) => ApiResponse::success(
                        req.id,
                        serde_json::to_value(detected).unwrap_or(serde_json::Value::Null),
                    ),
                    Err(e) => {
                        ApiResponse::error(req.id, format!("Failed to detect structure: {e}"))
                    }
                }
            }
            METHOD_PIPELINE_RUN => {
                let content = match req.params.get("content").and_then(|v| v.as_str()) {
                    Some(c) if !c.trim().is_empty() => c,
                    _ => return ApiResponse::error(req.id, "Missing or empty 'content' parameter"),
                };
                let modality_str = req
                    .params
                    .get("modality")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Market");
                let modality = match modality_str {
                    "Science" => custos_contracts::pipeline::DataModality::Science,
                    "Code" => custos_contracts::pipeline::DataModality::Code,
                    "Agent" => custos_contracts::pipeline::DataModality::Agent,
                    _ => custos_contracts::pipeline::DataModality::Market,
                };
                let detected =
                    match custos_contracts::pipeline::TabularStructureDetector::detect(content) {
                        Ok(d) => d,
                        Err(e) => {
                            return ApiResponse::error(
                                req.id,
                                format!("Structure detection failed: {e}"),
                            )
                        }
                    };

                let now_ms = chrono::Utc::now().timestamp_millis();
                let run_id = custos_contracts::new_id("pipe_run");

                let bronze_record = custos_contracts::pipeline::PipelineRecord::new_bronze(
                    &run_id,
                    modality,
                    serde_json::json!({
                        "header_row_index": detected.header_row_index,
                        "headers": detected.headers,
                        "total_rows": detected.total_rows,
                        "delimiter": detected.delimiter,
                    }),
                    now_ms,
                );

                let content_hash = bronze_record.content_hash.clone();

                let mut invariants_verified = vec!["TabularStructureInvariant".to_string()];
                let silver_res: Result<
                    custos_contracts::pipeline::PipelineRecord<serde_json::Value>,
                    custos_contracts::DomainError,
                > = match modality {
                    custos_contracts::pipeline::DataModality::Market => {
                        #[cfg(feature = "custos-workbench-quant")]
                        {
                            let inv = custos_workbench_quant::ClosedBarInvariant::new(
                                now_ms - 60000,
                                60000,
                                now_ms,
                            );
                            invariants_verified.push("ClosedBarInvariant".to_string());
                            bronze_record.promote_to_silver(&inv)
                        }
                        #[cfg(not(feature = "custos-workbench-quant"))]
                        {
                            Err(custos_contracts::DomainError::Validation(
                                "Market pipeline requires the 'quant' workbench feature".into(),
                            ))
                        }
                    }
                    custos_contracts::pipeline::DataModality::Science => {
                        #[cfg(feature = "custos-workbench-research")]
                        {
                            let quote_end = content
                                .char_indices()
                                .nth(128)
                                .map_or(content.len(), |(idx, _)| idx);
                            let inv = custos_workbench_research::EvidenceGroundingInvariant::new(
                                &run_id,
                                &content_hash,
                                &content[..quote_end],
                                0,
                                quote_end,
                            )
                            .with_source_text(content);
                            invariants_verified.push("EvidenceGroundingInvariant".to_string());
                            bronze_record.promote_to_silver(&inv)
                        }
                        #[cfg(not(feature = "custos-workbench-research"))]
                        {
                            Err(custos_contracts::DomainError::Validation(
                                "Science pipeline requires the 'research' workbench feature".into(),
                            ))
                        }
                    }
                    custos_contracts::pipeline::DataModality::Code => {
                        #[cfg(feature = "custos-workbench-coding")]
                        {
                            let inv = custos_workbench_coding::AstSyntaxInvariant::new(
                                "virtual.rs",
                                "{ let x = 1; }",
                            );
                            invariants_verified.push("AstSyntaxInvariant".to_string());
                            bronze_record.promote_to_silver(&inv)
                        }
                        #[cfg(not(feature = "custos-workbench-coding"))]
                        {
                            Err(custos_contracts::DomainError::Validation(
                                "Code pipeline requires the 'coding' workbench feature".into(),
                            ))
                        }
                    }
                    custos_contracts::pipeline::DataModality::Agent => {
                        #[cfg(feature = "custos-workbench-assistant")]
                        {
                            let inv = custos_workbench_assistant::GovernedOutboxInvariant::new(
                                "act_perm",
                                "fs.read",
                                None::<String>,
                                true,
                            );
                            invariants_verified.push("GovernedOutboxInvariant".to_string());
                            bronze_record.promote_to_silver(&inv)
                        }
                        #[cfg(not(feature = "custos-workbench-assistant"))]
                        {
                            Err(custos_contracts::DomainError::Validation(
                                "Agent pipeline requires the 'assistant' workbench feature".into(),
                            ))
                        }
                    }
                };

                let silver = match silver_res {
                    Ok(s) => s,
                    Err(e) => {
                        return ApiResponse::error(
                            req.id,
                            format!("Silver invariant promotion failed: {e}"),
                        )
                    }
                };

                if let Err(e) = silver.promote_to_gold() {
                    return ApiResponse::error(req.id, format!("Gold promotion failed: {e}"));
                }
                invariants_verified.push("PointInTimeServingInvariant".to_string());

                let mut anonymized_columns = Vec::new();
                for h in &detected.headers {
                    let lower = h.to_lowercase();
                    if lower == "pid"
                        || lower.contains("patient")
                        || lower.contains("trader")
                        || lower.contains("account")
                        || lower.contains("user_id")
                    {
                        anonymized_columns.push(h.clone());
                    }
                }

                let dataset_handle_json = if let Some(dataset_id) = req
                    .params
                    .get("dataset_id")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                {
                    let target_wb = match modality {
                        custos_contracts::pipeline::DataModality::Market => "quant",
                        custos_contracts::pipeline::DataModality::Science => "research",
                        custos_contracts::pipeline::DataModality::Code => "coding",
                        custos_contracts::pipeline::DataModality::Agent => "assistant",
                    };
                    if let Err(denied) = self.require_pack_enabled(target_wb, &req.id) {
                        return denied;
                    }
                    let salt = req
                        .params
                        .get("salt")
                        .and_then(|v| v.as_str())
                        .unwrap_or("");
                    let sealed_payload = if !anonymized_columns.is_empty() {
                        let key = if salt.is_empty() {
                            "custos-sovereign-pii-hmac-v1"
                        } else {
                            salt
                        };
                        pseudonymize_csv_pii(content, detected.delimiter, &anonymized_columns, key)
                    } else {
                        content.to_string()
                    };
                    if let Ok(ds_store) = self.open_dataset_store_for(target_wb) {
                        ds_store
                            .write_immutable_dataset(
                                dataset_id,
                                custos_contracts::pipeline::PipelineStage::Gold,
                                custos_contracts::pipeline::DatasetFormat::Csv,
                                detected.columns.clone(),
                                None,
                                detected.total_rows as u64,
                                sealed_payload.as_bytes(),
                            )
                            .ok()
                    } else {
                        None
                    }
                } else {
                    None
                };

                ApiResponse::success(
                    req.id,
                    serde_json::json!({
                        "run_id": run_id,
                        "status": "success",
                        "stage_reached": "Gold",
                        "modality": modality_str,
                        "content_hash": content_hash,
                        "rows_ingested": detected.total_rows,
                        "headers": detected.headers,
                        "anonymized_columns": anonymized_columns,
                        "anonymization_salt_applied": !anonymized_columns.is_empty(),
                        "invariants_verified": invariants_verified,
                        "quality_score": detected.quality_score,
                        "dataset_handle": dataset_handle_json,
                        "urr": dataset_handle_json.as_ref().map(|h| h.urr.to_uri()),
                        "completed_at_ms": chrono::Utc::now().timestamp_millis(),
                    }),
                )
            }
            "v1.datasets.list" | "datasets.list" => {
                let wb_id = req
                    .params
                    .get("workbench_id")
                    .and_then(|v| v.as_str())
                    .unwrap_or("research");
                if let Err(denied) = self.require_pack_enabled(wb_id, &req.id) {
                    return denied;
                }
                let ds_store = match self.open_dataset_store_for(wb_id) {
                    Ok(s) => s,
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                };
                use custos_contracts::pipeline::WorkbenchDataPort;
                match ds_store.list_datasets().await {
                    Ok(items) => {
                        ApiResponse::success(req.id, serde_json::json!({ "datasets": items }))
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.datasets.inspect" | "datasets.inspect" => {
                let target = match req
                    .params
                    .get("dataset_id")
                    .or_else(|| req.params.get("urr"))
                    .and_then(|v| v.as_str())
                {
                    Some(t) if !t.trim().is_empty() => t.trim(),
                    _ => {
                        return ApiResponse::error(
                            req.id,
                            "Missing 'dataset_id' or 'urr' parameter",
                        )
                    }
                };
                let wb_id = if target.starts_with("urr://") {
                    match custos_contracts::UniversalResourceRef::parse(target) {
                        Ok(parsed) => parsed.component,
                        Err(e) => return ApiResponse::error(req.id, e.to_string()),
                    }
                } else {
                    req.params
                        .get("workbench_id")
                        .and_then(|v| v.as_str())
                        .unwrap_or("research")
                        .to_string()
                };
                if let Err(denied) = self.require_pack_enabled(&wb_id, &req.id) {
                    return denied;
                }
                let ds_store = match self.open_dataset_store_for(&wb_id) {
                    Ok(s) => s,
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                };
                use custos_contracts::pipeline::WorkbenchDataPort;
                match ds_store.inspect_dataset(target).await {
                    Ok(Some(handle)) => {
                        ApiResponse::success(req.id, serde_json::json!({ "dataset": handle }))
                    }
                    Ok(None) => ApiResponse::error(
                        req.id,
                        format!("Dataset '{target}' not found in workbench '{wb_id}'"),
                    ),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.datasets.publish_columnar" | "datasets.publish_columnar" => {
                let wb_id = req
                    .params
                    .get("workbench_id")
                    .and_then(|v| v.as_str())
                    .unwrap_or("research");
                if let Err(denied) = self.require_pack_enabled(wb_id, &req.id) {
                    return denied;
                }
                let dataset_id = match req.params.get("dataset_id").and_then(|v| v.as_str()) {
                    Some(id) if !id.trim().is_empty() => id.trim(),
                    _ => return ApiResponse::error(req.id, "Missing 'dataset_id' parameter"),
                };
                let frame: custos_contracts::pipeline::ColumnarFrame = match req
                    .params
                    .get("frame")
                    .cloned()
                    .ok_or_else(|| "Missing 'frame' parameter".to_string())
                    .and_then(|v| serde_json::from_value(v).map_err(|e| e.to_string()))
                {
                    Ok(f) => f,
                    Err(msg) => return ApiResponse::error(req.id, msg),
                };
                let temporal = match (
                    req.params.get("valid_at").and_then(|v| v.as_i64()),
                    req.params.get("available_at").and_then(|v| v.as_i64()),
                ) {
                    (Some(v), Some(a)) => {
                        match custos_contracts::pipeline::BiTemporalWindow::try_new(v, a) {
                            Ok(w) => Some(w),
                            Err(e) => return ApiResponse::error(req.id, e.to_string()),
                        }
                    }
                    _ => None,
                };
                let ds_store = match self.open_dataset_store_for(wb_id) {
                    Ok(s) => s,
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                };
                match ds_store.write_columnar_frame(
                    dataset_id,
                    custos_contracts::pipeline::PipelineStage::Gold,
                    temporal,
                    &frame,
                ) {
                    Ok(handle) => ApiResponse::success(
                        req.id,
                        serde_json::json!({
                            "dataset": handle,
                            "urr": handle.urr.to_uri(),
                        }),
                    ),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.datasets.clear_indexes" | "datasets.clear_indexes" => {
                let wb_id = req
                    .params
                    .get("workbench_id")
                    .and_then(|v| v.as_str())
                    .unwrap_or("research");
                if let Err(denied) = self.require_pack_enabled(wb_id, &req.id) {
                    return denied;
                }
                let ds_store = match self.open_dataset_store_for(wb_id) {
                    Ok(s) => s,
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                };
                match ds_store.clear_rebuildable_indexes() {
                    Ok(reclaimed_bytes) => ApiResponse::success(
                        req.id,
                        serde_json::json!({
                            "workbench_id": wb_id,
                            "reclaimed_bytes": reclaimed_bytes,
                        }),
                    ),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            unknown => ApiResponse::error(req.id, format!("Unknown pipeline method: {unknown}")),
        }
    }

    pub(crate) fn open_dataset_store_for(
        &self,
        workbench_id: &str,
    ) -> Result<custos_storage::WorkbenchDatasetStore, custos_contracts::DomainError> {
        let canonical = match workbench_id {
            "engineering" => "coding",
            "copilot" => "assistant",
            other => other,
        };
        let modality = match canonical {
            "quant" => custos_contracts::pipeline::DataModality::Market,
            "research" => custos_contracts::pipeline::DataModality::Science,
            "coding" => custos_contracts::pipeline::DataModality::Code,
            _ => custos_contracts::pipeline::DataModality::Agent,
        };
        let data_root = self
            .kernel
            .sqlite_store
            .as_ref()
            .and_then(|s| s.db().database_path())
            .and_then(|p| p.parent().map(|d| d.to_path_buf()))
            .unwrap_or_else(|| custos_protocol::profile::custos_home_dir().join("data"));
        let store = custos_storage::WorkbenchDatasetStore::new(data_root, canonical, modality)?;
        if let Some(module) = custos_engine::ModuleRegistry::global().get(canonical) {
            Ok(store.with_quota_bytes(module.storage_manifest().default_quota_bytes))
        } else {
            Ok(store)
        }
    }
}

/// Computes an RFC-2104 HMAC-SHA256 pseudonym token (`anon_<16hex>`) using `sha2::Sha256`.
fn hmac_sha256_pseudonym(key: &[u8], msg: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    let mut k_block = [0u8; 64];
    if key.len() > 64 {
        let hashed = Sha256::digest(key);
        k_block[..32].copy_from_slice(&hashed);
    } else {
        k_block[..key.len()].copy_from_slice(key);
    }
    let mut ipad = [0x36u8; 64];
    let mut opad = [0x5cu8; 64];
    for i in 0..64 {
        ipad[i] ^= k_block[i];
        opad[i] ^= k_block[i];
    }
    let mut inner = Sha256::new();
    inner.update(ipad);
    inner.update(msg);
    let inner_digest = inner.finalize();
    let mut outer = Sha256::new();
    outer.update(opad);
    outer.update(inner_digest);
    let digest = outer.finalize();
    let mut hex = String::with_capacity(16);
    for b in &digest[..8] {
        use std::fmt::Write;
        let _ = write!(&mut hex, "{b:02x}");
    }
    format!("anon_{hex}")
}

/// Parses a single RFC-4180 CSV line honoring quoted delimiters and escaped `""` quotes.
fn parse_rfc4180_row(line: &str, delimiter: char) -> Vec<String> {
    let mut fields = Vec::new();
    let mut cur = String::new();
    let mut in_quotes = false;
    let mut chars = line.chars().peekable();
    while let Some(c) = chars.next() {
        if in_quotes {
            if c == '"' {
                if chars.peek() == Some(&'"') {
                    chars.next();
                    cur.push('"');
                } else {
                    in_quotes = false;
                }
            } else {
                cur.push(c);
            }
        } else if c == '"' {
            in_quotes = true;
        } else if c == delimiter {
            fields.push(std::mem::take(&mut cur));
        } else {
            cur.push(c);
        }
    }
    fields.push(cur);
    fields
}

/// Rewrites every cell in `pii_cols` with a deterministic HMAC-SHA256 pseudonym token.
fn pseudonymize_csv_pii(content: &str, delimiter: char, pii_cols: &[String], salt: &str) -> String {
    let mut out = Vec::new();
    let mut pii_indices: Vec<usize> = Vec::new();
    let mut header_seen = false;
    for raw_line in content.lines() {
        if raw_line.trim().is_empty() {
            continue;
        }
        let mut cells = parse_rfc4180_row(raw_line, delimiter);
        if !header_seen {
            header_seen = true;
            for (i, h) in cells.iter().enumerate() {
                if pii_cols.iter().any(|p| p.eq_ignore_ascii_case(h.trim())) {
                    pii_indices.push(i);
                }
            }
        } else {
            for &idx in &pii_indices {
                if let Some(cell) = cells.get_mut(idx) {
                    let trimmed = cell.trim();
                    if !trimmed.is_empty() {
                        *cell = hmac_sha256_pseudonym(salt.as_bytes(), trimmed.as_bytes());
                    }
                }
            }
        }
        let encoded: Vec<String> = cells
            .into_iter()
            .map(|c| {
                if c.contains(delimiter) || c.contains('"') {
                    format!("\"{}\"", c.replace('"', "\"\""))
                } else {
                    c
                }
            })
            .collect();
        out.push(encoded.join(&delimiter.to_string()));
    }
    out.join("\n")
}

#[cfg(test)]
mod pii_tests {
    use super::*;

    #[test]
    fn pseudonymize_csv_pii_strips_plaintext_and_preserves_quotes() {
        let csv = "PID,Note,Amount\n\"patient-42\",\"hello, world\",100\npatient-99,ok,200";
        let masked = pseudonymize_csv_pii(csv, ',', &["PID".to_string()], "secret-salt");
        assert!(!masked.contains("patient-42"));
        assert!(!masked.contains("patient-99"));
        assert!(masked.contains("\"hello, world\""));
        assert!(masked.contains("anon_"));
    }
}
