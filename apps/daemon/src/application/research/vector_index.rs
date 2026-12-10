//! Rebuildable Research Dense Vector Index (`CVI1`) & Sidecar Search RPCs.
//!
//! Stores L2-normalized embedding matrices under `<data_root>/workbenches/research/indexes/<index_id>.cvi`
//! (deletable at any time via `v1.datasets.clear_indexes` without touching `wb_research.sqlite`).

use std::time::Duration;

use base64::Engine as _;
use custos_contracts::pipeline::DenseVectorIndex;
use custos_contracts::LocalEmbeddingPort;
use custos_integrations::local::embeddings::CompositeLocalEmbedder;
use custos_protocol::worker::{WorkerBudget, WorkerOperation};

use crate::api::*;

impl LocalApiDispatcher {
    pub(crate) async fn handle_research_vector_index(&self, req: ApiRequest) -> ApiResponse {
        match req.method.as_str() {
            "v1.research.index.upsert_vectors" => {
                let ds_store = match self.open_dataset_store_for("research") {
                    Ok(s) => s,
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                };
                let index_id = req
                    .params
                    .get("index_id")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or("literature_passages");
                let entries = match req.params.get("entries").and_then(|v| v.as_array()) {
                    Some(arr) if !arr.is_empty() => arr,
                    _ => return ApiResponse::error(req.id, "Missing non-empty 'entries' array"),
                };
                let first_vec_len = entries
                    .first()
                    .and_then(|e| e.get("vector"))
                    .and_then(|v| v.as_array())
                    .map(|a| a.len())
                    .unwrap_or(0);
                let dim = req
                    .params
                    .get("dim")
                    .and_then(|v| v.as_u64())
                    .map(|d| d as usize)
                    .unwrap_or(first_vec_len);
                if dim == 0 {
                    return ApiResponse::error(req.id, "Vector dimension must be > 0");
                }

                let mut index = match ds_store.read_rebuildable_vector_index(index_id) {
                    Ok(Some(existing)) if existing.dimension == dim => existing,
                    Ok(_) => match DenseVectorIndex::new(dim) {
                        Ok(idx) => idx,
                        Err(e) => return ApiResponse::error(req.id, e.to_string()),
                    },
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                };

                for item in entries {
                    let id = match item.get("id").and_then(|v| v.as_str()) {
                        Some(s) if !s.trim().is_empty() => s,
                        _ => return ApiResponse::error(req.id, "Each vector entry requires 'id'"),
                    };
                    let vec_vals: Vec<f32> = match item.get("vector").and_then(|v| v.as_array()) {
                        Some(arr) => arr
                            .iter()
                            .filter_map(|x| x.as_f64().map(|f| f as f32))
                            .collect(),
                        None => {
                            return ApiResponse::error(
                                req.id,
                                format!("Entry '{id}' missing numeric 'vector'"),
                            )
                        }
                    };
                    if let Err(e) = index.upsert(id, &vec_vals) {
                        return ApiResponse::error(req.id, e.to_string());
                    }
                }

                match ds_store.write_rebuildable_rvi2_index(index_id, "upsert", &index) {
                    Ok(_path) => {
                        let bytes = index.encode_rvi2_sq8("upsert").len() as u64;
                        ApiResponse::success(
                            req.id,
                            serde_json::json!({
                                "index_id": index_id,
                                "dim": index.dimension,
                                "total_vectors": index.ids.len(),
                                "bytes": bytes,
                            }),
                        )
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.research.index.search_vectors" => {
                let ds_store = match self.open_dataset_store_for("research") {
                    Ok(s) => s,
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                };
                let index_id = req
                    .params
                    .get("index_id")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or("literature_passages");
                let top_k = req
                    .params
                    .get("top_k")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(5) as usize;
                let query: Vec<f32> = match req.params.get("query").and_then(|v| v.as_array()) {
                    Some(arr) if !arr.is_empty() => arr
                        .iter()
                        .filter_map(|x| x.as_f64().map(|f| f as f32))
                        .collect(),
                    _ => return ApiResponse::error(req.id, "Missing non-empty 'query' vector"),
                };

                let Some(index) = (match ds_store.read_rebuildable_vector_index(index_id) {
                    Ok(v) => v,
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                }) else {
                    return ApiResponse::success(
                        req.id,
                        serde_json::json!({
                            "index_id": index_id,
                            "executed_in": "empty_index",
                            "hits": [],
                        }),
                    );
                };

                let cvi_path = ds_store
                    .vector_index_file_path(index_id)
                    .ok()
                    .flatten()
                    .map(|p| p.to_string_lossy().to_string());
                let payload = if let Some(ref p) = cvi_path {
                    serde_json::json!({
                        "cvi1_path": p,
                        "query": query,
                        "top_k": top_k,
                    })
                } else {
                    let cvi_bytes = index.encode_cvi1();
                    serde_json::json!({
                        "cvi1_base64": base64::engine::general_purpose::STANDARD.encode(&cvi_bytes),
                        "query": query,
                        "top_k": top_k,
                    })
                };
                let op = WorkerOperation::new(
                    custos_contracts::new_id("wop"),
                    "research",
                    "0.1.0",
                    "research.vector_topk_search",
                    payload,
                    WorkerBudget::default(),
                );
                let pkg_dir = self.kernel.sqlite_store.as_deref().and_then(|s| {
                    crate::application::packs::WorkbenchWorkerSupervisor::resolve_installed_package_dir(
                        s, "research",
                    )
                });

                if let Ok(obs) = self
                    .workbenches
                    .worker_supervisor
                    .invoke(op, pkg_dir.as_deref(), Duration::from_secs(15))
                    .await
                {
                    if obs.success {
                        return ApiResponse::success(
                            req.id,
                            serde_json::json!({
                                "index_id": index_id,
                                "executed_in": "sidecar_worker",
                                "wall_ms": obs.resource_usage.wall_ms,
                                "hits": obs
                                    .output
                                    .as_ref()
                                    .and_then(|v| v.get("hits"))
                                    .cloned()
                                    .unwrap_or_else(|| serde_json::json!([])),
                            }),
                        );
                    }
                    return ApiResponse::error(
                        req.id,
                        obs.error
                            .unwrap_or_else(|| "Research vector search worker failed".into()),
                    );
                }

                // Fallback when sidecar binary is absent in isolated unit tests
                match index.search_top_k(&query, top_k) {
                    Ok(hits) => ApiResponse::success(
                        req.id,
                        serde_json::json!({
                            "index_id": index_id,
                            "executed_in": "in_process_fallback",
                            "hits": hits,
                        }),
                    ),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.research.index.rebuild_from_sources" => {
                let Some(repo) = self.research_repo() else {
                    return ApiResponse::error(req.id, "Research repository not active");
                };
                let ds_store = match self.open_dataset_store_for("research") {
                    Ok(s) => s,
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                };
                let index_id = req
                    .params
                    .get("index_id")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or("literature_passages");
                let sources = match repo.list_sources() {
                    Ok(s) => s,
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                };
                let mut entries: Vec<(String, String)> = Vec::new();
                for src in &sources {
                    let src_text = format!(
                        "{} {}",
                        src.title,
                        src.abstract_text.as_deref().unwrap_or("")
                    );
                    entries.push((format!("src:{}", src.id), src_text));
                    if let Ok(anchors) = repo.list_anchors_for_source(&src.id) {
                        for anc in anchors {
                            entries.push((format!("anc:{}", anc.id), anc.exact_text));
                        }
                    }
                }
                let texts: Vec<String> = entries.iter().map(|(_, t)| t.clone()).collect();
                let embedder = CompositeLocalEmbedder::default();
                let embedded = match embedder.embed_batch(&texts).await {
                    Ok(out) => out,
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                };
                let mut index = match DenseVectorIndex::new(embedded.dimension.max(1)) {
                    Ok(i) => i,
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                };
                for ((id, _), vec) in entries.into_iter().zip(embedded.vectors) {
                    let _ = index.upsert(id, &vec);
                }
                match ds_store.write_rebuildable_rvi2_index(index_id, &embedded.model, &index) {
                    Ok(_) => {
                        let bytes = index.encode_rvi2_sq8(&embedded.model).len() as u64;
                        ApiResponse::success(
                            req.id,
                            serde_json::json!({
                                "index_id": index_id,
                                "dim": index.dimension,
                                "backend": embedded.backend,
                                "model": embedded.model,
                                "total_vectors": index.ids.len(),
                                "bytes": bytes,
                            }),
                        )
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.research.index.search_hybrid" => {
                let query_text = match req
                    .params
                    .get("query_text")
                    .or_else(|| req.params.get("query"))
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                {
                    Some(q) => q.trim(),
                    None => return ApiResponse::error(req.id, "Missing non-empty 'query_text'"),
                };
                let index_id = req
                    .params
                    .get("index_id")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or("literature_passages");
                let top_k = req
                    .params
                    .get("top_k")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(10) as usize;
                let candidate_k = top_k.saturating_mul(3).max(10);

                // 1. FTS5 BM25 lexical ranking
                let bm25_hits = self
                    .research_repo()
                    .and_then(|repo| repo.search_passages_fts(query_text, candidate_k).ok())
                    .unwrap_or_default();

                // 2. Dense CVI1 vector ranking (auto-embed with trigram_embed_64 if no explicit vector)
                let query_vec: Option<Vec<f32>> = req
                    .params
                    .get("query_vector")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|x| x.as_f64().map(|f| f as f32))
                            .collect::<Vec<_>>()
                    })
                    .filter(|v| !v.is_empty());

                let ds_opt = self.open_dataset_store_for("research").ok();
                let idx_name = index_id.to_string();
                let existing_index = match ds_opt {
                    Some(ds) => tokio::task::spawn_blocking(move || {
                        ds.read_rebuildable_vector_index(&idx_name).ok().flatten()
                    })
                    .await
                    .ok()
                    .flatten(),
                    None => None,
                };
                let mut vector_degraded_reason: Option<String> = None;
                let vec_hits = if let Some(idx) = existing_index {
                    let qv = if let Some(explicit) = query_vec {
                        Some(explicit)
                    } else {
                        CompositeLocalEmbedder::default()
                            .embed_query_for_dimension(query_text, idx.dimension)
                            .await
                    };
                    match qv {
                        Some(v) if v.len() == idx.dimension => {
                            tokio::task::spawn_blocking(move || {
                                idx.search_top_k(&v, candidate_k).unwrap_or_default()
                            })
                            .await
                            .unwrap_or_default()
                        }
                        _ => {
                            vector_degraded_reason = Some(format!(
                                "Embedding dimension mismatch or local embedder offline (index expects {}d); fell back to BM25 FTS5",
                                idx.dimension
                            ));
                            Vec::new()
                        }
                    }
                } else {
                    Vec::new()
                };

                // 3. Reciprocal Rank Fusion (RRF, k = 60)
                const RRF_K: f64 = 60.0;
                #[derive(Default)]
                struct RrfAcc {
                    rrf_score: f64,
                    source_id: Option<String>,
                    snippet: Option<String>,
                    bm25_rank: Option<usize>,
                    vector_rank: Option<usize>,
                    vector_score: Option<f32>,
                }
                let mut merged: std::collections::HashMap<String, RrfAcc> =
                    std::collections::HashMap::new();
                for (rank, (doc_id, source_id, _bm25, snippet)) in bm25_hits.into_iter().enumerate()
                {
                    let e = merged.entry(doc_id).or_default();
                    e.rrf_score += 1.0 / (RRF_K + (rank + 1) as f64);
                    e.bm25_rank = Some(rank + 1);
                    e.source_id = Some(source_id);
                    e.snippet = Some(snippet);
                }
                for (rank, hit) in vec_hits.into_iter().enumerate() {
                    let e = merged.entry(hit.id).or_default();
                    e.rrf_score += 1.0 / (RRF_K + (rank + 1) as f64);
                    e.vector_rank = Some(rank + 1);
                    e.vector_score = Some(hit.score);
                }

                let mut ranked: Vec<(String, RrfAcc)> = merged.into_iter().collect();
                ranked.sort_by(|a, b| {
                    b.1.rrf_score
                        .partial_cmp(&a.1.rrf_score)
                        .unwrap_or(std::cmp::Ordering::Equal)
                });
                ranked.truncate(top_k);
                // Hydrate source_id & snippet for vector-only hits so semantic matches never return null metadata.
                if ranked.iter().any(|(_, acc)| acc.snippet.is_none()) {
                    if let Some(repo) = self.research_repo() {
                        let all_sources = repo.list_sources().unwrap_or_default();
                        for (doc_id, acc) in &mut ranked {
                            if acc.snippet.is_none() {
                                if let Some(sid) = doc_id.strip_prefix("src:") {
                                    if let Some(src) = all_sources.iter().find(|s| s.id == sid) {
                                        acc.source_id = Some(src.id.clone());
                                        acc.snippet = Some(
                                            src.abstract_text
                                                .as_deref()
                                                .filter(|t| !t.trim().is_empty())
                                                .unwrap_or(&src.title)
                                                .chars()
                                                .take(280)
                                                .collect(),
                                        );
                                    }
                                } else if let Some(aid) = doc_id.strip_prefix("anc:") {
                                    'outer: for src in &all_sources {
                                        if let Ok(anchors) = repo.list_anchors_for_source(&src.id) {
                                            if let Some(anc) =
                                                anchors.into_iter().find(|a| a.id == aid)
                                            {
                                                acc.source_id = Some(src.id.clone());
                                                acc.snippet = Some(
                                                    anc.exact_text.chars().take(280).collect(),
                                                );
                                                break 'outer;
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                let hits_json: Vec<serde_json::Value> = ranked
                    .into_iter()
                    .map(|(id, acc)| {
                        serde_json::json!({
                            "id": id,
                            "source_id": acc.source_id,
                            "rrf_score": acc.rrf_score,
                            "bm25_rank": acc.bm25_rank,
                            "vector_rank": acc.vector_rank,
                            "vector_score": acc.vector_score,
                            "snippet": acc.snippet,
                        })
                    })
                    .collect();
                ApiResponse::success(
                    req.id,
                    serde_json::json!({
                        "index_id": index_id,
                        "fusion": "rrf_60",
                        "vector_degraded_reason": vector_degraded_reason,
                        "hits": hits_json,
                    }),
                )
            }
            other => ApiResponse::error(
                req.id,
                format!("Unknown research vector index method: {other}"),
            ),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use custos_storage::SqliteTaskStore;
    use custos_workbench_research::{
        ClaimEvidenceLink, ClaimGroundingLevel, EvidenceRelation, PassageAnchor, ResearchClaim,
        SourceRecord,
    };
    use std::sync::Arc;

    #[tokio::test]
    async fn hybrid_search_rrf_and_source_hash_mutation_staleness_cascade() {
        let store = Arc::new(SqliteTaskStore::new_in_memory().unwrap());
        let task_service = Arc::new(TaskService::new(store.clone()));
        let session_manager = Arc::new(SessionManager::with_store(store.clone()));
        let bridge_service = Arc::new(BridgeService::new(
            session_manager.clone(),
            task_service.clone(),
        ));
        let repo = Arc::new(custos_workbench_research::ResearchRepository::from_raw(
            store.db().writer_arc(),
        ));
        let dispatcher = LocalApiDispatcher::new(task_service, session_manager, bridge_service)
            .with_sqlite_store(store.clone())
            .with_shared_capabilities(Arc::new(store.shared_capabilities().clone()))
            .with_research(repo.clone());

        let src = SourceRecord {
            id: "src-fts-1".into(),
            source_type: "paper".into(),
            title: "Deterministic Quantized Attention Mechanisms".into(),
            doi: None,
            authors: vec!["Ada".into()],
            year: Some(2026),
            content_hash: "sha256:v1".into(),
            local_path: None,
            verified: true,
            abstract_text: Some("We analyze quantized attention stability under WAL.".into()),
            full_text: None,
            created_at: 100,
        };
        repo.save_source(&src).unwrap();
        let anchor = PassageAnchor {
            id: "anc-fts-1".into(),
            source_id: src.id.clone(),
            source_title: Some(src.title.clone()),
            section_title: Some("Abstract".into()),
            page_number: Some(1),
            start_offset: 0,
            end_offset: 32,
            exact_text: "Quantized attention improves throughput".into(),
            passage_hash: "sha256:anc_v1".into(),
        };
        repo.save_anchor(&anchor).unwrap();
        let claim = ResearchClaim {
            id: "clm-fts-1".into(),
            statement: "Quantized attention improves throughput".into(),
            level: ClaimGroundingLevel::L2Verified,
            confidence_score: 0.92,
            invariants: vec![],
            evidence_links: vec![ClaimEvidenceLink {
                passage_anchor_id: anchor.id.clone(),
                source_title: Some(src.title.clone()),
                exact_text: Some(anchor.exact_text.clone()),
                relation: EvidenceRelation::Supports,
                rationale: "Verified".into(),
                verified_by: "alce".into(),
            }],
            sealed_proof_uri: Some("cas://proof1".into()),
            created_at: 100,
        };
        repo.save_claim(&claim).unwrap();

        let hybrid = dispatcher
            .handle_research_vector_index(ApiRequest::new(
                "h1",
                "v1.research.index.search_hybrid",
                serde_json::json!({ "query_text": "quantized attention", "top_k": 5 }),
            ))
            .await;
        assert!(hybrid.is_success(), "{:?}", hybrid.error);
        let hits = hybrid.result.unwrap()["hits"].as_array().cloned().unwrap();
        assert!(
            !hits.is_empty(),
            "FTS5 hybrid search should match indexed source/anchor"
        );

        // Mutate anchor text via RPC -> must downgrade L2Verified claim back to L1Cited!
        let mut_res = dispatcher
            .handle_research_sources(ApiRequest::new(
                "m1",
                METHOD_RESEARCH_ANCHORS_SAVE,
                serde_json::json!({
                    "id": "anc-fts-1",
                    "source_id": "src-fts-1",
                    "source_title": "Deterministic Quantized Attention Mechanisms",
                    "section_title": "Abstract",
                    "page_number": 1,
                    "start_offset": 0,
                    "end_offset": 40,
                    "exact_text": "Revised passage claiming different results",
                    "passage_hash": "sha256:anc_v2"
                }),
            ))
            .await;
        assert!(mut_res.is_success(), "{:?}", mut_res.error);
        assert_eq!(mut_res.result.unwrap()["downgraded_claims"], 1);
        let updated_claim = repo
            .list_claims()
            .unwrap()
            .into_iter()
            .find(|c| c.id == "clm-fts-1")
            .unwrap();
        assert_eq!(updated_claim.level, ClaimGroundingLevel::L1Cited);
        assert!(updated_claim.sealed_proof_uri.is_none());
    }
}
