//! CAS Checkpoint Store Adapter (F10 / P3 / GPU-F).
//!
//! Provides durable content-addressed storage for checkpoint blobs, manifest publishing,
//! generation-CAS promotion fencing (stopping zombie writers), and corrupt checkpoint quarantining.

use async_trait::async_trait;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use tokio::sync::Mutex;

use custos_contracts::contracts::checkpoint_store::{
    BlobMetadata, CheckpointStorePort, PromotionOutcome, StoreCapabilities,
};
use custos_contracts::{DomainError, TrainingCheckpointManifest};

type BlobMap = HashMap<String, (Vec<u8>, BlobMetadata)>;

/// In-memory and local disk Content-Addressed Checkpoint Store Adapter
#[derive(Clone)]
pub struct CasCheckpointStoreAdapter {
    root_dir: PathBuf,
    blobs: Arc<Mutex<BlobMap>>, // key -> (data, metadata)
    manifests: Arc<Mutex<HashMap<String, TrainingCheckpointManifest>>>, // checkpoint_id -> manifest
    experiment_manifests: Arc<Mutex<HashMap<String, Vec<String>>>>, // experiment_id -> Vec<checkpoint_id>
    promotions: Arc<Mutex<HashMap<String, (u64, String)>>>, // experiment_id -> (generation, checkpoint_id)
}

impl CasCheckpointStoreAdapter {
    pub fn new(root_dir: impl Into<PathBuf>) -> Self {
        Self {
            root_dir: root_dir.into(),
            blobs: Arc::new(Mutex::new(HashMap::new())),
            manifests: Arc::new(Mutex::new(HashMap::new())),
            experiment_manifests: Arc::new(Mutex::new(HashMap::new())),
            promotions: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    fn blob_key(prefix: &str, name: &str) -> String {
        format!(
            "{}/{}",
            prefix.trim_end_matches('/'),
            name.trim_start_matches('/')
        )
    }

    fn validate_safe_rel(segment: &str) -> Result<PathBuf, DomainError> {
        let trimmed = segment.trim().trim_matches('/');
        if trimmed.is_empty() {
            return Err(DomainError::Validation(
                "Checkpoint path segment cannot be empty".into(),
            ));
        }
        let mut clean = PathBuf::new();
        for comp in std::path::Path::new(trimmed).components() {
            match comp {
                std::path::Component::Normal(os) => clean.push(os),
                _ => {
                    return Err(DomainError::Validation(format!(
                        "Checkpoint path traversal rejected in '{segment}'"
                    )))
                }
            }
        }
        Ok(clean)
    }

    fn resolve_disk_target(&self, prefix: &str, name: &str) -> Result<PathBuf, DomainError> {
        let p = Self::validate_safe_rel(prefix)?;
        let n = Self::validate_safe_rel(name)?;
        Ok(self.root_dir.join(p).join(n))
    }
}

#[async_trait]
impl CheckpointStorePort for CasCheckpointStoreAdapter {
    async fn capabilities(&self) -> StoreCapabilities {
        StoreCapabilities {
            supports_conditional_put: true,
            supports_prefix_fencing: true,
            supports_multipart_checksum: true,
        }
    }

    async fn put_blob(
        &self,
        prefix: &str,
        name: &str,
        data: &[u8],
        expected_digest: &str,
    ) -> Result<(), DomainError> {
        // 1. Verify content SHA-256 digest
        let mut hasher = Sha256::new();
        hasher.update(data);
        let actual_digest = format!("{:x}", hasher.finalize());

        if !expected_digest.is_empty() && actual_digest != expected_digest.to_ascii_lowercase() {
            return Err(DomainError::Validation(format!(
                "Blob digest mismatch for '{}/{}': expected {}, got {}",
                prefix, name, expected_digest, actual_digest
            )));
        }

        let disk_target = self.resolve_disk_target(prefix, name)?;
        let key = Self::blob_key(prefix, name);
        let metadata = BlobMetadata {
            size_bytes: data.len() as u64,
            digest: actual_digest,
            created_at_epoch_ms: chrono::Utc::now().timestamp_millis() as u64,
        };

        // 2. Write to local staging filesystem first; keep only bounded small blobs in RAM cache.
        if let Some(parent) = disk_target.parent() {
            let _ = tokio::fs::create_dir_all(parent).await;
        }
        let wrote_disk = tokio::fs::write(&disk_target, data).await.is_ok();

        let mut blobs = self.blobs.lock().await;
        if !wrote_disk || data.len() <= 64 * 1024 {
            if blobs.len() >= 128 && !blobs.contains_key(&key) {
                blobs.retain(|_, (buf, _)| buf.is_empty());
            }
            blobs.insert(key, (data.to_vec(), metadata));
        } else {
            // Store zero-byte placeholder so metadata/digest stays verified in RAM at 0 weight-memory cost!
            blobs.insert(key, (Vec::new(), metadata));
        }

        Ok(())
    }

    async fn get_blob(&self, prefix: &str, name: &str) -> Result<Option<Vec<u8>>, DomainError> {
        let disk_target = self.resolve_disk_target(prefix, name)?;
        let key = Self::blob_key(prefix, name);
        let blobs = self.blobs.lock().await;
        if let Some((data, meta)) = blobs.get(&key) {
            if !data.is_empty() || meta.size_bytes == 0 {
                return Ok(Some(data.clone()));
            }
        }
        drop(blobs);

        if disk_target.exists() {
            if let Ok(bytes) = tokio::fs::read(&disk_target).await {
                return Ok(Some(bytes));
            }
        }
        Ok(None)
    }

    async fn head_blob(
        &self,
        prefix: &str,
        name: &str,
    ) -> Result<Option<BlobMetadata>, DomainError> {
        let disk_target = self.resolve_disk_target(prefix, name)?;
        let key = Self::blob_key(prefix, name);
        let blobs = self.blobs.lock().await;
        if let Some((_, meta)) = blobs.get(&key) {
            return Ok(Some(meta.clone()));
        }
        drop(blobs);

        if disk_target.exists() {
            if let Ok(meta) = tokio::fs::metadata(&disk_target).await {
                return Ok(Some(BlobMetadata {
                    size_bytes: meta.len(),
                    digest: String::new(),
                    created_at_epoch_ms: 0,
                }));
            }
        }
        Ok(None)
    }

    async fn publish_manifest(
        &self,
        prefix: &str,
        manifest: &TrainingCheckpointManifest,
    ) -> Result<(), DomainError> {
        // 1. Validate manifest structural invariants
        manifest.validate()?;

        // 2. Verify all inventoried files are present and match digests
        let blobs = self.blobs.lock().await;
        for file in &manifest.files {
            let disk_target = self.resolve_disk_target(prefix, &file.path)?;
            let key = Self::blob_key(prefix, &file.path);
            if let Some((_, meta)) = blobs.get(&key) {
                if meta.size_bytes != file.size_bytes
                    || meta.digest != file.digest.to_ascii_lowercase()
                {
                    return Err(DomainError::Validation(format!(
                        "Inventoried file '{}' digest/size mismatch in store",
                        file.path
                    )));
                }
            } else if !disk_target.exists() {
                return Err(DomainError::Validation(format!(
                    "Inventoried file '{}' missing from store prefix '{}'",
                    file.path, prefix
                )));
            }
        }
        drop(blobs);

        // 3. Register manifest
        let mut manifests = self.manifests.lock().await;
        manifests.insert(manifest.checkpoint_id.clone(), manifest.clone());

        let mut exp_map = self.experiment_manifests.lock().await;
        // Prefix is usually experiments/{exp_id}/attempts/{attempt_id}/
        let exp_id = prefix
            .strip_prefix("experiments/")
            .and_then(|p| p.split('/').next())
            .unwrap_or("default");

        exp_map
            .entry(exp_id.to_string())
            .or_default()
            .push(manifest.checkpoint_id.clone());

        Ok(())
    }

    async fn promote(
        &self,
        experiment_id: &str,
        checkpoint_id: &str,
        expected_generation: u64,
    ) -> Result<PromotionOutcome, DomainError> {
        // 1. Fetch manifest
        let manifests = self.manifests.lock().await;
        let manifest = match manifests.get(checkpoint_id) {
            Some(m) => m.clone(),
            None => {
                return Err(DomainError::NotFound {
                    kind: "checkpoint_manifest".into(),
                    id: checkpoint_id.to_string(),
                })
            }
        };
        drop(manifests);

        // 2. Pre-resume verification: must have full training state bundle and be CommittedProtected
        if let Err(e) = manifest.validate_for_state_resume() {
            return Ok(PromotionOutcome::Quarantined {
                reason: format!("Checkpoint failed state resume gate: {}", e),
            });
        }

        // 3. Generation CAS fencing: reject stale writers
        let mut promotions = self.promotions.lock().await;
        if let Some((cur_gen, cur_ckpt)) = promotions.get(experiment_id) {
            if expected_generation < *cur_gen {
                return Ok(PromotionOutcome::StaleGeneration {
                    actual_generation: *cur_gen,
                });
            }
            if expected_generation == *cur_gen && cur_ckpt != checkpoint_id {
                return Ok(PromotionOutcome::StaleGeneration {
                    actual_generation: *cur_gen,
                });
            }
        }

        // 4. Promote
        promotions.insert(
            experiment_id.to_string(),
            (expected_generation, checkpoint_id.to_string()),
        );

        Ok(PromotionOutcome::Promoted {
            canonical_step: manifest.global_step,
        })
    }

    async fn list_checkpoints(
        &self,
        experiment_id: &str,
    ) -> Result<Vec<TrainingCheckpointManifest>, DomainError> {
        let exp_map = self.experiment_manifests.lock().await;
        let manifests = self.manifests.lock().await;

        let mut result = Vec::new();
        if let Some(ids) = exp_map.get(experiment_id) {
            for id in ids {
                if let Some(m) = manifests.get(id) {
                    result.push(m.clone());
                }
            }
        }
        result.sort_by_key(|m| m.global_step);
        Ok(result)
    }

    async fn delete_attempt_prefix(&self, prefix: &str) -> Result<(), DomainError> {
        let rel = Self::validate_safe_rel(prefix)?;
        let mut blobs = self.blobs.lock().await;
        let pfx = prefix.trim_end_matches('/');
        blobs.retain(|k, _| !k.starts_with(pfx));

        let disk_dir = self.root_dir.join(rel);
        if disk_dir.exists() {
            let _ = tokio::fs::remove_dir_all(&disk_dir).await;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn rejects_checkpoint_path_traversal_and_drops_large_blobs_from_ram() {
        let tmp = tempfile::tempdir().unwrap();
        let store = CasCheckpointStoreAdapter::new(tmp.path());
        assert!(store
            .put_blob("../escape", "weights.bin", b"bad", "")
            .await
            .is_err());
        assert!(store
            .put_blob("experiments/e1", "../../etc/passwd", b"bad", "")
            .await
            .is_err());

        let big = vec![7u8; 80 * 1024];
        store
            .put_blob("experiments/e1", "adapter.safetensors", &big, "")
            .await
            .unwrap();
        let fetched = store
            .get_blob("experiments/e1", "adapter.safetensors")
            .await
            .unwrap()
            .unwrap();
        assert_eq!(fetched.len(), big.len());
    }
}
