//! Composite Neural & Deterministic Local Embedder (`LocalEmbeddingPort`)
//!
//! Resolution order:
//! 1. Active `llama-server` sidecar `/v1/embeddings` (when healthy & embedding-enabled)
//! 2. Local Ollama `/api/embed` (using preferred local embedding model if installed)
//! 3. Zero-setup offline 64-dim L2-normalized character trigram fallback (`trigram_embed_64`)

use async_trait::async_trait;
use custos_contracts::{DomainError, EmbeddingBatchOutput, LocalEmbeddingPort};
use std::time::Duration;

use super::sidecar::{ephemeral_sidecar_api_key, get_sidecar_port, is_sidecar_healthy};

pub struct CompositeLocalEmbedder {
    http: reqwest::Client,
    ollama_base: String,
}

impl Default for CompositeLocalEmbedder {
    fn default() -> Self {
        Self {
            http: reqwest::Client::builder()
                .timeout(Duration::from_secs(10))
                .build()
                .unwrap_or_default(),
            ollama_base: std::env::var("OLLAMA_HOST")
                .ok()
                .map(|s| s.trim().trim_end_matches('/').to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "http://127.0.0.1:11434".to_string()),
        }
    }
}

impl CompositeLocalEmbedder {
    async fn try_sidecar_embeddings(&self, texts: &[String]) -> Option<EmbeddingBatchOutput> {
        let port = get_sidecar_port();
        if port == 0 || !is_sidecar_healthy().await {
            return None;
        }
        let url = format!("http://127.0.0.1:{port}/v1/embeddings");
        let resp = self
            .http
            .post(&url)
            .bearer_auth(ephemeral_sidecar_api_key())
            .json(&serde_json::json!({ "input": texts }))
            .send()
            .await
            .ok()?;
        if !resp.status().is_success() {
            return None;
        }
        let json: serde_json::Value = resp.json().await.ok()?;
        let data = json.get("data")?.as_array()?;
        let mut vectors = Vec::with_capacity(texts.len());
        for item in data {
            let arr = item.get("embedding")?.as_array()?;
            let vec: Vec<f32> = arr
                .iter()
                .filter_map(|v| v.as_f64().map(|f| f as f32))
                .collect();
            if vec.is_empty() {
                return None;
            }
            vectors.push(l2_normalize(vec));
        }
        let dim = vectors.first().map(Vec::len).unwrap_or(0);
        if vectors.len() != texts.len() || dim == 0 {
            return None;
        }
        Some(EmbeddingBatchOutput {
            vectors,
            backend: "llama_sidecar".into(),
            model: "local-sidecar".into(),
            dimension: dim,
        })
    }

    async fn detect_ollama_embed_model(&self) -> Option<String> {
        let tags_url = format!("{}/api/tags", self.ollama_base);
        let resp = self.http.get(&tags_url).send().await.ok()?;
        if !resp.status().is_success() {
            return None;
        }
        let json: serde_json::Value = resp.json().await.ok()?;
        let models = json.get("models")?.as_array()?;
        let names: Vec<&str> = models
            .iter()
            .filter_map(|m| m.get("name").and_then(|n| n.as_str()))
            .collect();
        for preferred in [
            "nomic-embed-text",
            "bge-m3",
            "mxbai-embed-large",
            "snowflake-arctic-embed",
        ] {
            if let Some(hit) = names
                .iter()
                .find(|n| n.to_ascii_lowercase().contains(preferred))
            {
                return Some((*hit).to_string());
            }
        }
        None
    }

    async fn try_ollama_embeddings(&self, texts: &[String]) -> Option<EmbeddingBatchOutput> {
        let model = self.detect_ollama_embed_model().await?;
        let url = format!("{}/api/embed", self.ollama_base);
        let resp = self
            .http
            .post(&url)
            .json(&serde_json::json!({ "model": model, "input": texts }))
            .send()
            .await
            .ok()?;
        if !resp.status().is_success() {
            return None;
        }
        let json: serde_json::Value = resp.json().await.ok()?;
        let arr = json.get("embeddings")?.as_array()?;
        let mut vectors = Vec::with_capacity(texts.len());
        for row in arr {
            let vals = row.as_array()?;
            let vec: Vec<f32> = vals
                .iter()
                .filter_map(|v| v.as_f64().map(|f| f as f32))
                .collect();
            if vec.is_empty() {
                return None;
            }
            vectors.push(l2_normalize(vec));
        }
        let dim = vectors.first().map(Vec::len).unwrap_or(0);
        if vectors.len() != texts.len() || dim == 0 {
            return None;
        }
        Some(EmbeddingBatchOutput {
            vectors,
            backend: "ollama".into(),
            model,
            dimension: dim,
        })
    }

    /// Embeds a query matching `target_dim`: uses neural backends when `target_dim != 64` or when matching,
    /// safely falling back to `trigram_embed_64` when `target_dim == 64`.
    pub async fn embed_query_for_dimension(
        &self,
        query: &str,
        target_dim: usize,
    ) -> Option<Vec<f32>> {
        if let Ok(out) = self.embed_batch(&[query.to_string()]).await {
            if out.dimension == target_dim {
                return out.vectors.into_iter().next();
            }
        }
        if target_dim == 64 {
            return Some(trigram_embed_64(query));
        }
        None
    }
}

#[async_trait]
impl LocalEmbeddingPort for CompositeLocalEmbedder {
    fn provider_name(&self) -> &str {
        "composite-local-embedder"
    }

    async fn embed_batch(&self, texts: &[String]) -> Result<EmbeddingBatchOutput, DomainError> {
        if texts.is_empty() {
            return Ok(EmbeddingBatchOutput {
                vectors: Vec::new(),
                backend: "trigram_64".into(),
                model: "custos-trigram-64".into(),
                dimension: 64,
            });
        }
        if let Some(sidecar) = self.try_sidecar_embeddings(texts).await {
            return Ok(sidecar);
        }
        if let Some(ollama) = self.try_ollama_embeddings(texts).await {
            return Ok(ollama);
        }
        let vectors = texts.iter().map(|t| trigram_embed_64(t)).collect();
        Ok(EmbeddingBatchOutput {
            vectors,
            backend: "trigram_64".into(),
            model: "custos-trigram-64".into(),
            dimension: 64,
        })
    }
}

/// Deterministic offline 64-dim L2-normalized character-trigram feature embedding.
pub fn trigram_embed_64(text: &str) -> Vec<f32> {
    let mut vec = vec![0.0f32; 64];
    let lower: Vec<u8> = text.to_ascii_lowercase().bytes().collect();
    if lower.len() < 3 {
        if !lower.is_empty() {
            vec[(lower[0] as usize) % 64] = 1.0;
        }
        return vec;
    }
    for win in lower.windows(3) {
        let h = ((win[0] as usize)
            .wrapping_mul(31)
            .wrapping_add((win[1] as usize).wrapping_mul(17))
            .wrapping_add(win[2] as usize))
            % 64;
        vec[h] += 1.0;
    }
    l2_normalize(vec)
}

fn l2_normalize(mut v: Vec<f32>) -> Vec<f32> {
    let norm = v.iter().map(|x| x * x).sum::<f32>().sqrt();
    if norm > 1e-8 {
        for x in &mut v {
            *x /= norm;
        }
    }
    v
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn trigram_fallback_returns_unit_normalized_64d_vectors() {
        let embedder = CompositeLocalEmbedder::default();
        let out = embedder
            .embed_batch(&[
                "quantization kernel fusion".into(),
                "kv cache unified".into(),
            ])
            .await
            .unwrap();
        assert_eq!(out.vectors.len(), 2);
        assert!(out.dimension >= 64);
        let norm: f32 = out.vectors[0].iter().map(|x| x * x).sum::<f32>().sqrt();
        assert!((norm - 1.0).abs() < 1e-3);
    }
}
