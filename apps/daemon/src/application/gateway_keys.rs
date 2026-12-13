//! Local/Hybrid Gateway API Key management (`v1.gateway.keys.*`) & Hardware-Fit estimation RPC.

use crate::api::{ApiRequest, ApiResponse, LocalApiDispatcher};
use custos_contracts::{LocalEmbeddingPort, ModelPort, ProviderRequest};
use custos_integrations::local::embeddings::CompositeLocalEmbedder;
use custos_integrations::models::local::local_inference::planning::{
    KvQuantKind, ModelMemorySpec, OffloadPlacementPlanner,
};
use std::sync::Arc;

impl LocalApiDispatcher {
    pub fn with_model_port(mut self, model: Arc<dyn ModelPort>) -> Self {
        self.providers.model = Some(model);
        self
    }

    pub(crate) async fn handle_gateway(&self, req: ApiRequest) -> ApiResponse {
        match req.method.as_str() {
            "v1.gateway.keys.list" => self.handle_gateway_keys_list(req).await,
            "v1.gateway.keys.create" => self.handle_gateway_keys_create(req).await,
            "v1.gateway.keys.revoke" => self.handle_gateway_keys_revoke(req).await,
            "v1.gateway.hardware_fit" => self.handle_gateway_hardware_fit(req).await,
            "v1.gateway.complete" => self.handle_gateway_complete(req).await,
            _ => ApiResponse::error(req.id, format!("Unknown gateway method: {}", req.method)),
        }
    }

    async fn handle_gateway_complete(&self, req: ApiRequest) -> ApiResponse {
        let wire = req
            .params
            .get("wire")
            .and_then(|v| v.as_str())
            .unwrap_or("/v1/chat/completions");
        if wire == "/v1/embeddings" {
            let inputs: Vec<String> = match req.params.get("raw").and_then(|r| r.get("input")) {
                Some(serde_json::Value::Array(items)) => items
                    .iter()
                    .filter_map(|v| v.as_str().map(str::to_string))
                    .collect(),
                Some(serde_json::Value::String(s)) => vec![s.clone()],
                _ => vec![String::new()],
            };
            let embedder = CompositeLocalEmbedder::default();
            return match embedder.embed_batch(&inputs).await {
                Ok(out) => {
                    let data: Vec<serde_json::Value> = out
                        .vectors
                        .into_iter()
                        .enumerate()
                        .map(|(idx, vec)| {
                            serde_json::json!({ "object": "embedding", "index": idx, "embedding": vec })
                        })
                        .collect();
                    ApiResponse::success(
                        req.id,
                        serde_json::json!({
                            "object": "list",
                            "data": data,
                            "model": req.params.get("model").and_then(|v| v.as_str()).unwrap_or(&out.model),
                            "backend": out.backend,
                            "dimension": out.dimension,
                        }),
                    )
                }
                Err(err) => ApiResponse::error(req.id, err.to_string()),
            };
        }
        let Some(ref model_port) = self.providers.model else {
            return ApiResponse::error(req.id, "No active ModelPort configured on daemon");
        };
        let prompt = req
            .params
            .get("prompt")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        if prompt.trim().is_empty() {
            return ApiResponse::error(req.id, "Empty gateway prompt");
        }
        let raw = req.params.get("raw").cloned().unwrap_or_default();
        let mut preq = ProviderRequest::simple(prompt);
        preq.model = req
            .params
            .get("model")
            .and_then(|v| v.as_str())
            .unwrap_or("default")
            .to_string();
        preq.system = raw
            .get("system")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        preq.temperature = raw.get("temperature").and_then(|v| v.as_f64());
        preq.max_tokens = raw
            .get("max_tokens")
            .and_then(|v| v.as_u64())
            .map(|v| v as usize);
        preq.tools = raw.get("tools").and_then(|v| v.as_array()).cloned();
        preq.messages = raw.get("messages").and_then(|v| v.as_array()).cloned();
        match model_port.generate(&preq).await {
            Ok(resp) => {
                let in_tok = resp.input_tokens.unwrap_or(0);
                let out_tok = resp.output_tokens.unwrap_or(resp.tokens_used);
                let payload = match wire {
                    "/v1/messages" => serde_json::json!({
                        "id": format!("msg_{}", custos_contracts::new_id("gw")),
                        "type": "message",
                        "role": "assistant",
                        "model": resp.model_id,
                        "content": [{ "type": "text", "text": resp.content }],
                        "usage": { "input_tokens": in_tok, "output_tokens": out_tok }
                    }),
                    "/v1/responses" => serde_json::json!({
                        "id": format!("resp_{}", custos_contracts::new_id("gw")),
                        "object": "response",
                        "model": resp.model_id,
                        "output_text": resp.content,
                        "usage": { "input_tokens": in_tok, "output_tokens": out_tok }
                    }),
                    _ => serde_json::json!({
                        "id": format!("chatcmpl_{}", custos_contracts::new_id("gw")),
                        "object": "chat.completion",
                        "model": resp.model_id,
                        "choices": [{
                            "index": 0,
                            "message": {
                                "role": "assistant",
                                "content": resp.content,
                                "tool_calls": resp.tool_calls
                            },
                            "finish_reason": "stop"
                        }],
                        "usage": {
                            "prompt_tokens": in_tok,
                            "completion_tokens": out_tok,
                            "total_tokens": resp.total_tokens.unwrap_or(in_tok + out_tok)
                        }
                    }),
                };
                ApiResponse::success(req.id, payload)
            }
            Err(err) => ApiResponse::error(req.id, err.to_string()),
        }
    }

    async fn handle_gateway_keys_list(&self, req: ApiRequest) -> ApiResponse {
        let Some(store) = self.kernel.sqlite_store.as_ref() else {
            return ApiResponse::error(req.id, "SQLite store unavailable");
        };
        match store.gateway_keys().list_keys() {
            Ok(keys) => ApiResponse::success(req.id, serde_json::json!({ "keys": keys })),
            Err(err) => ApiResponse::error(req.id, err.to_string()),
        }
    }

    async fn handle_gateway_keys_create(&self, req: ApiRequest) -> ApiResponse {
        let name = req
            .params
            .get("name")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("cli");
        let allowed_workbenches = parse_str_array(&req.params, "allowed_workbenches");
        let allowed_models = parse_str_array(&req.params, "allowed_models");
        let owner_pid = req.params.get("owner_pid").and_then(|v| v.as_i64());
        let run_budget_tokens = req.params.get("run_budget_tokens").and_then(|v| v.as_u64());
        let expires_at = req.params.get("expires_at").and_then(|v| v.as_str());
        let Some(store) = self.kernel.sqlite_store.as_ref() else {
            return ApiResponse::error(req.id, "SQLite store unavailable");
        };
        let id = custos_contracts::new_id("gkey");
        let raw_key = format!(
            "sk-custos-{}{}",
            uuid::Uuid::new_v4().simple(),
            uuid::Uuid::new_v4().simple()
        );
        match store
            .gateway_keys()
            .create_key(custos_storage::CreateGatewayKeyParams {
                id: &id,
                name,
                raw_key: &raw_key,
                allowed_workbenches: &allowed_workbenches,
                allowed_models: &allowed_models,
                owner_pid,
                run_budget_tokens,
                expires_at,
            }) {
            Ok(record) => ApiResponse::success(
                req.id,
                serde_json::json!({
                    "key": raw_key,
                    "record": record,
                }),
            ),
            Err(err) => ApiResponse::error(req.id, err.to_string()),
        }
    }

    async fn handle_gateway_keys_revoke(&self, req: ApiRequest) -> ApiResponse {
        let Some(id) = req
            .params
            .get("id")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return ApiResponse::error(req.id, "'id' is required");
        };
        let Some(store) = self.kernel.sqlite_store.as_ref() else {
            return ApiResponse::error(req.id, "SQLite store unavailable");
        };
        match store.gateway_keys().revoke_key(id) {
            Ok(revoked) => ApiResponse::success(req.id, serde_json::json!({ "revoked": revoked })),
            Err(err) => ApiResponse::error(req.id, err.to_string()),
        }
    }

    async fn handle_gateway_hardware_fit(&self, req: ApiRequest) -> ApiResponse {
        let spec = ModelMemorySpec {
            total_weight_bytes: req
                .params
                .get("weight_bytes")
                .and_then(|v| v.as_u64())
                .unwrap_or(4 * 1024 * 1024 * 1024),
            num_layers: req
                .params
                .get("num_layers")
                .and_then(|v| v.as_u64())
                .unwrap_or(32) as u32,
            num_kv_heads: req
                .params
                .get("num_kv_heads")
                .and_then(|v| v.as_u64())
                .unwrap_or(8) as u32,
            head_dim: req
                .params
                .get("head_dim")
                .and_then(|v| v.as_u64())
                .unwrap_or(128) as u32,
            context_length: req
                .params
                .get("context_length")
                .and_then(|v| v.as_u64())
                .unwrap_or(8192) as u32,
            parallel_slots: req
                .params
                .get("parallel_slots")
                .and_then(|v| v.as_u64())
                .unwrap_or(1) as u32,
            is_moe: req
                .params
                .get("is_moe")
                .and_then(|v| v.as_bool())
                .unwrap_or(false),
            sliding_window: req
                .params
                .get("sliding_window")
                .and_then(|v| v.as_u64())
                .map(|v| v as u32),
            mla_kv_lora_rank: req
                .params
                .get("mla_kv_lora_rank")
                .and_then(|v| v.as_u64())
                .map(|v| v as u32),
        };
        let avail_vram = req
            .params
            .get("available_vram_bytes")
            .and_then(|v| v.as_u64());
        let avail_ram = req
            .params
            .get("available_ram_bytes")
            .and_then(|v| v.as_u64());
        let kv_quant = match req
            .params
            .get("kv_quant")
            .and_then(|v| v.as_str())
            .unwrap_or("q8_0")
        {
            "f16" => KvQuantKind::F16,
            "q4_0" => KvQuantKind::Q4_0,
            _ => KvQuantKind::Q8_0,
        };
        let plan = OffloadPlacementPlanner::plan(&spec, avail_vram, avail_ram, kv_quant, kv_quant);
        ApiResponse::success(req.id, serde_json::json!(plan))
    }
}

fn parse_str_array(params: &serde_json::Value, key: &str) -> Vec<String> {
    params
        .get(key)
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(str::to_string))
                .collect()
        })
        .unwrap_or_default()
}
