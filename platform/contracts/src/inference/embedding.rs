//! Zero-I/O Local & Hybrid Text Embedding Port Contracts.

use crate::DomainError;
use async_trait::async_trait;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EmbeddingBatchOutput {
    pub vectors: Vec<Vec<f32>>,
    pub backend: String,
    pub model: String,
    pub dimension: usize,
}

#[async_trait]
pub trait LocalEmbeddingPort: Send + Sync {
    fn provider_name(&self) -> &str;
    async fn embed_batch(&self, texts: &[String]) -> Result<EmbeddingBatchOutput, DomainError>;
}
