use super::ArtifactStore;
use async_trait::async_trait;
use custos_contracts::{digest, new_id, ArtifactRef, DomainError};
use std::path::PathBuf;

const MAX_SAFE_CAS_READ: u64 = 256 * 1024 * 1024; // 256 MiB

#[cfg(test)]
fn exit_cas_publication_child_at(stage: &str) {
    if std::env::var("CUSTOS_CAS_PUBLISH_CRASH_STAGE").as_deref() == Ok(stage) {
        std::process::exit(87);
    }
}

pub struct FsArtifactStore {
    base_dir: PathBuf,
}

impl FsArtifactStore {
    pub fn new(base_dir: PathBuf) -> Self {
        Self { base_dir }
    }

    fn validate_hash(hash: &str) -> Result<(), DomainError> {
        if hash.len() != 64 || !hash.chars().all(|c| c.is_ascii_hexdigit()) {
            return Err(DomainError::Validation(format!(
                "invalid CAS hash '{}': must be 64 hex characters",
                hash
            )));
        }
        if hash.contains('/') || hash.contains('\\') || hash.contains("..") {
            return Err(DomainError::Validation(format!(
                "path traversal detected in CAS key '{}'",
                hash
            )));
        }
        Ok(())
    }

    pub fn enforce_quota_bytes(&self, max_bytes: u64) -> Result<u64, DomainError> {
        self.enforce_quota_bytes_preserving(max_bytes, &std::collections::HashSet::new())
    }

    /// Enforces `max_bytes` on the CAS directory while never evicting hashes in `pinned_hashes`
    /// (e.g. active `artifact_lineage` or sealed L3 proofs).
    pub fn enforce_quota_bytes_preserving(
        &self,
        max_bytes: u64,
        pinned_hashes: &std::collections::HashSet<String>,
    ) -> Result<u64, DomainError> {
        if !self.base_dir.exists() {
            return Ok(0);
        }

        let now = std::time::SystemTime::now();
        let stale_cutoff = now
            .checked_sub(std::time::Duration::from_secs(3600))
            .unwrap_or(std::time::UNIX_EPOCH);

        let mut reclaimed_bytes: u64 = 0;
        let mut total_bytes: u64 = 0;
        let mut blobs: Vec<(std::time::SystemTime, u64, PathBuf)> = Vec::new();
        let mut dirs = vec![self.base_dir.clone()];

        while let Some(dir) = dirs.pop() {
            let entries = std::fs::read_dir(&dir)
                .map_err(|e| DomainError::Validation(format!("failed to read CAS dir: {e}")))?;
            for entry_res in entries {
                let Ok(entry) = entry_res else { continue };
                let Ok(ft) = entry.file_type() else { continue };
                let path = entry.path();
                if ft.is_dir() {
                    dirs.push(path);
                    continue;
                }
                if !ft.is_file() {
                    continue;
                }
                let Ok(meta) = entry.metadata() else { continue };
                let size = meta.len();
                let mtime = meta.modified().unwrap_or(std::time::UNIX_EPOCH);
                let name = entry.file_name();
                let name_str = name.to_string_lossy();
                let is_staging = name_str.contains(".tmp") || name_str.ends_with(".part");

                if is_staging {
                    if mtime <= stale_cutoff && std::fs::remove_file(&path).is_ok() {
                        reclaimed_bytes = reclaimed_bytes.saturating_add(size);
                    }
                    continue;
                }

                total_bytes = total_bytes.saturating_add(size);
                blobs.push((mtime, size, path));
            }
        }

        if total_bytes > max_bytes {
            blobs.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.2.cmp(&b.2)));
            for (_, size, path) in blobs {
                if total_bytes <= max_bytes {
                    break;
                }
                if let Some(fname) = path.file_name().and_then(|n| n.to_str()) {
                    if pinned_hashes.contains(fname) {
                        continue;
                    }
                }
                if std::fs::remove_file(&path).is_ok() {
                    total_bytes = total_bytes.saturating_sub(size);
                    reclaimed_bytes = reclaimed_bytes.saturating_add(size);
                }
            }
        }

        Ok(reclaimed_bytes)
    }
}

#[async_trait]
impl ArtifactStore for FsArtifactStore {
    async fn put(&self, data: &[u8], mime: Option<String>) -> Result<ArtifactRef, DomainError> {
        let hash = digest(data);
        Self::validate_hash(&hash)?;

        let id = new_id("art");
        let path = self.base_dir.join(&hash);
        let temp_path = self
            .base_dir
            .join(format!("{}.tmp.{}", hash, new_id("tmp")));
        let size_bytes = data.len() as u64;

        tokio::fs::create_dir_all(&self.base_dir)
            .await
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        // Stage bytes and atomically link the digest path without replacing an
        // existing object. Concurrent identical puts are idempotent; corrupt
        // existing bytes are reported and never overwritten.
        if let Err(error) = tokio::fs::write(&temp_path, data).await {
            let _ = tokio::fs::remove_file(&temp_path).await;
            return Err(DomainError::Validation(error.to_string()));
        }
        #[cfg(test)]
        exit_cas_publication_child_at("before_link");
        match tokio::fs::hard_link(&temp_path, &path).await {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {
                let existing = match tokio::fs::read(&path).await {
                    Ok(existing) => existing,
                    Err(read_error) => {
                        let _ = tokio::fs::remove_file(&temp_path).await;
                        return Err(DomainError::Validation(format!(
                            "failed verifying existing CAS object {hash}: {read_error}"
                        )));
                    }
                };
                let existing_hash = digest(&existing);
                if existing_hash != hash || existing.len() as u64 != size_bytes {
                    let _ = tokio::fs::remove_file(&temp_path).await;
                    return Err(DomainError::Validation(format!(
                        "existing CAS object failed integrity verification: expected {hash}, got {existing_hash}"
                    )));
                }
            }
            Err(error) => {
                let _ = tokio::fs::remove_file(&temp_path).await;
                return Err(DomainError::Validation(format!(
                    "failed to publish CAS object without overwriting: {error}"
                )));
            }
        }
        #[cfg(test)]
        exit_cas_publication_child_at("after_link");
        let _ = tokio::fs::remove_file(&temp_path).await;

        Ok(ArtifactRef {
            id,
            kind: custos_contracts::ArtifactKind::Other,
            hash,
            path: path.to_string_lossy().to_string(),
            size_bytes,
            mime,
        })
    }

    async fn get(&self, hash: &str) -> Result<Option<Vec<u8>>, DomainError> {
        Self::validate_hash(hash)?;

        let path = self.base_dir.join(hash);
        if !path.exists() {
            return Ok(None);
        }

        let metadata = tokio::fs::metadata(&path)
            .await
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        if metadata.len() > MAX_SAFE_CAS_READ {
            return Err(DomainError::Validation(format!(
                "CAS artifact exceeds maximum read limit of 256 MiB (size: {} bytes)",
                metadata.len()
            )));
        }

        let data = tokio::fs::read(&path)
            .await
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        let actual_hash = digest(&data);
        if actual_hash != hash {
            return Err(DomainError::Validation(format!(
                "CAS digest mismatch for artifact: expected {}, found {}",
                hash, actual_hash
            )));
        }

        Ok(Some(data))
    }

    async fn exists(&self, hash: &str) -> Result<bool, DomainError> {
        Self::validate_hash(hash)?;
        Ok(self.base_dir.join(hash).exists())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[tokio::test]
    async fn test_cas_put_and_get_success() {
        let dir = tempdir().unwrap();
        let store = FsArtifactStore::new(dir.path().to_path_buf());

        let payload = b"trusted cas payload content";
        let art_ref = store.put(payload, Some("text/plain".into())).await.unwrap();

        assert_eq!(art_ref.size_bytes, payload.len() as u64);
        assert_eq!(art_ref.hash, digest(payload));

        let retrieved = store.get(&art_ref.hash).await.unwrap();
        assert_eq!(retrieved, Some(payload.to_vec()));
        assert!(store.exists(&art_ref.hash).await.unwrap());
    }

    #[tokio::test]
    async fn cas_put_replay_never_overwrites_existing_object() {
        let dir = tempdir().unwrap();
        let store = FsArtifactStore::new(dir.path().to_path_buf());
        let payload = b"content-addressed bytes";
        let artifact = store.put(payload, None).await.unwrap();

        let replay = store.put(payload, None).await.unwrap();
        assert_eq!(replay.hash, artifact.hash);
        assert_eq!(
            store.get(&artifact.hash).await.unwrap(),
            Some(payload.to_vec())
        );

        tokio::fs::write(&artifact.path, b"corrupt bytes")
            .await
            .unwrap();
        assert!(store.put(payload, None).await.is_err());
        assert!(store.get(&artifact.hash).await.is_err());
    }

    #[tokio::test]
    async fn cas_publication_recovers_after_child_exit_at_hard_link_boundaries() {
        const STORE_ENV: &str = "CUSTOS_CAS_PUBLISH_CRASH_STORE";
        const PAYLOAD: &[u8] = b"content survives CAS publication process interruption";

        if let Ok(store_path) = std::env::var(STORE_ENV) {
            let store = FsArtifactStore::new(store_path.into());
            let _ = store.put(PAYLOAD, Some("text/plain".into())).await;
            panic!("child did not exit at its requested hard-link boundary");
        }

        let root = tempdir().unwrap();
        let hash = digest(PAYLOAD);
        for (stage, should_exist) in [("before_link", false), ("after_link", true)] {
            let store_path = root.path().join(stage);
            let destination = store_path.join(&hash);
            let status = std::process::Command::new(std::env::current_exe().unwrap())
                .arg("cas_publication_recovers_after_child_exit_at_hard_link_boundaries")
                .arg("--nocapture")
                .env(STORE_ENV, &store_path)
                .env("CUSTOS_CAS_PUBLISH_CRASH_STAGE", stage)
                .status()
                .unwrap();

            assert_eq!(status.code(), Some(87), "stage {stage}");
            assert_eq!(destination.exists(), should_exist, "stage {stage}");
            let store = FsArtifactStore::new(store_path);
            if should_exist {
                assert_eq!(store.get(&hash).await.unwrap(), Some(PAYLOAD.to_vec()));
            }
            let replay = store.put(PAYLOAD, Some("text/plain".into())).await.unwrap();
            assert_eq!(replay.hash, hash);
            assert_eq!(store.get(&hash).await.unwrap(), Some(PAYLOAD.to_vec()));
        }
    }

    #[tokio::test]
    async fn test_cas_path_traversal_rejected() {
        let dir = tempdir().unwrap();
        let store = FsArtifactStore::new(dir.path().to_path_buf());

        let traversal_keys = [
            "../../etc/passwd",
            "../secret",
            "/absolute/path/file",
            "64charsbuthasdots..................................................",
        ];

        for key in traversal_keys {
            let res = store.get(key).await;
            assert!(
                res.is_err(),
                "Key '{}' should be rejected as invalid/traversal",
                key
            );
        }
    }

    #[tokio::test]
    async fn test_cas_digest_mismatch_detected_and_rejected() {
        let dir = tempdir().unwrap();
        let store = FsArtifactStore::new(dir.path().to_path_buf());

        let payload = b"original content";
        let art_ref = store.put(payload, None).await.unwrap();

        // Corrupt file on disk
        let file_path = dir.path().join(&art_ref.hash);
        tokio::fs::write(&file_path, b"corrupted tampered content")
            .await
            .unwrap();

        // Reading must fail with digest mismatch, never serving wrong bytes
        let read_res = store.get(&art_ref.hash).await;
        assert!(read_res.is_err());
        assert!(
            matches!(read_res.unwrap_err(), DomainError::Validation(ref msg) if msg.contains("CAS digest mismatch"))
        );
    }

    #[tokio::test]
    async fn test_enforce_quota_evicts_oldest_blobs_and_cleans_stale_tmp() {
        let dir = tempdir().unwrap();
        let store = FsArtifactStore::new(dir.path().to_path_buf());

        let old_ref = store.put(&[b'a'; 100], None).await.unwrap();
        let mid_ref = store.put(&[b'b'; 100], None).await.unwrap();
        let new_ref = store.put(&[b'c'; 100], None).await.unwrap();

        let stale_tmp = dir.path().join("orphan.tmp.123");
        let fresh_tmp = dir.path().join("inflight.tmp.456");
        std::fs::write(&stale_tmp, [b't'; 50]).unwrap();
        std::fs::write(&fresh_tmp, [b'f'; 40]).unwrap();

        let now = std::time::SystemTime::now();
        std::fs::File::options()
            .write(true)
            .open(dir.path().join(&old_ref.hash))
            .unwrap()
            .set_modified(now - std::time::Duration::from_secs(300))
            .unwrap();
        std::fs::File::options()
            .write(true)
            .open(dir.path().join(&mid_ref.hash))
            .unwrap()
            .set_modified(now - std::time::Duration::from_secs(200))
            .unwrap();
        std::fs::File::options()
            .write(true)
            .open(dir.path().join(&new_ref.hash))
            .unwrap()
            .set_modified(now - std::time::Duration::from_secs(100))
            .unwrap();
        std::fs::File::options()
            .write(true)
            .open(&stale_tmp)
            .unwrap()
            .set_modified(now - std::time::Duration::from_secs(7200))
            .unwrap();

        // 300 bytes of CAS blobs -> cap at 150 bytes (evicts old_ref + mid_ref = 200B) + stale_tmp (50B) = 250B
        let reclaimed = store.enforce_quota_bytes(150).unwrap();
        assert_eq!(reclaimed, 250);
        assert!(!stale_tmp.exists());
        assert!(fresh_tmp.exists());
        assert!(!store.exists(&old_ref.hash).await.unwrap());
        assert!(!store.exists(&mid_ref.hash).await.unwrap());
        assert!(store.exists(&new_ref.hash).await.unwrap());
    }
}
