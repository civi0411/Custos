//! Research-workbench application handlers (sources, claims, experiment runs, recipes & synthesis).

pub mod lookup;
pub mod reviews;
pub mod runs;
pub mod sources;
pub mod synthesis_audit;
pub mod vector_index;

use crate::api::*;

impl LocalApiDispatcher {
    pub(crate) async fn handle_research(&self, req: ApiRequest) -> ApiResponse {
        if let Err(denied) = self.require_pack_enabled("research", &req.id) {
            return denied;
        }
        match req.method.as_str() {
            METHOD_RESEARCH_SOURCES_LOOKUP => self.handle_research_lookup(req).await,

            METHOD_RESEARCH_SOURCES_LIST
            | METHOD_RESEARCH_SOURCES_SAVE
            | METHOD_RESEARCH_ANCHORS_LIST
            | METHOD_RESEARCH_ANCHORS_SAVE
            | METHOD_RESEARCH_CLAIMS_LIST
            | METHOD_RESEARCH_CLAIMS_SAVE
            | METHOD_RESEARCH_LINEAGE_LIST => self.handle_research_sources(req).await,

            METHOD_RESEARCH_RUNS_LIST
            | METHOD_RESEARCH_RUNS_SAVE
            | "v1.research.executions.list"
            | "v1.research.executions.get"
            | "v1.research.executions.resume.assess" => self.handle_research_runs(req).await,

            "v1.research.recipes.list"
            | "v1.research.recipes.save"
            | "v1.research.recipes.get"
            | "v1.research.synthesis.audit"
            | METHOD_RESEARCH_HANDOFF_CODING
            | METHOD_SYNTHESIS_PROPOSALS_LIST
            | METHOD_SYNTHESIS_PROPOSALS_GET
            | METHOD_SYNTHESIS_PROPOSALS_SAVE
            | METHOD_SYNTHESIS_HANDOFF_EXECUTE => self.handle_research_reviews(req).await,

            "v1.research.index.upsert_vectors"
            | "v1.research.index.search_vectors"
            | "v1.research.index.rebuild_from_sources"
            | "v1.research.index.search_hybrid" => self.handle_research_vector_index(req).await,

            "v1.research.index.remove_vector" => {
                let id = match req.params.get("id").and_then(|v| v.as_str()) {
                    Some(s) if !s.trim().is_empty() => s,
                    _ => return ApiResponse::error(req.id, "Missing non-empty 'id'"),
                };
                let index_id = req
                    .params
                    .get("index_id")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or("literature_passages");
                let ds_store = match self.open_dataset_store_for("research") {
                    Ok(s) => s,
                    Err(e) => return ApiResponse::error(req.id, e.to_string()),
                };
                let mut removed = false;
                let mut remaining = 0usize;
                if let Ok(Some(mut idx)) = ds_store.read_rebuildable_vector_index(index_id) {
                    removed = idx.remove(id);
                    remaining = idx.len();
                    if removed {
                        let _ =
                            ds_store.write_rebuildable_rvi2_index(index_id, "incremental", &idx);
                    }
                }
                ApiResponse::success(
                    req.id,
                    serde_json::json!({ "removed": removed, "total_vectors": remaining }),
                )
            }

            unknown => ApiResponse::error(
                req.id,
                format!("Unknown research handler method: {unknown}"),
            ),
        }
    }

    /// Incrementally updates or removes an entry in `literature_passages` whenever a source or anchor changes.
    pub(crate) async fn sync_research_vector_entry(&self, entry_id: &str, text: Option<&str>) {
        let Ok(ds_store) = self.open_dataset_store_for("research") else {
            return;
        };
        let Ok(Some(mut idx)) = ds_store.read_rebuildable_vector_index("literature_passages")
        else {
            return;
        };
        match text.map(str::trim).filter(|s| !s.is_empty()) {
            Some(clean_text) => {
                use custos_contracts::LocalEmbeddingPort;
                let embedder =
                    custos_integrations::local::embeddings::CompositeLocalEmbedder::default();
                if let Ok(embedded) = embedder.embed_batch(&[clean_text.to_string()]).await {
                    if embedded.dimension == idx.dimension {
                        if let Some(v) = embedded.vectors.first() {
                            if idx.upsert(entry_id, v).is_ok() {
                                let _ = ds_store.write_rebuildable_rvi2_index(
                                    "literature_passages",
                                    &embedded.model,
                                    &idx,
                                );
                            }
                        }
                    }
                }
            }
            None => {
                if idx.remove(entry_id) {
                    let _ = ds_store.write_rebuildable_rvi2_index(
                        "literature_passages",
                        "incremental",
                        &idx,
                    );
                }
            }
        }
    }
}
