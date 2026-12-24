//! Per-Workbench Immutable Dataset & Rebuildable Index Store
//!
//! Enforces Layer-2 Storage Guarantees:
//! - Uninstalled workbenches create 0 directories and 0 files on disk.
//! - Datasets write to temporary staging, seal a cryptographic SHA-256 digest (`urr://<wb>/dataset/<id>#<sha256>`),
//!   and publish payload/metadata with no-overwrite hard links into `<data_root>/workbenches/<wb>/datasets/`.
//! - Every read verifies the SHA-256 digest before returning bytes, catching corruption or tampering immediately.
//! - Derived indexes live in `<data_root>/workbenches/<wb>/indexes/` and can be wiped & rebuilt without data loss.

use std::fs;
use std::path::{Path, PathBuf};

use async_trait::async_trait;
use custos_contracts::artifact::UniversalResourceRef;
use custos_contracts::pipeline::{
    BiTemporalWindow, ColumnarFrame, DataModality, DatasetFormat, DatasetHandle, DatasetProvenance,
    DenseVectorIndex, InferredColumn, PipelineStage, WorkbenchDataPort,
};
use custos_contracts::{digest, DomainError};

#[derive(Debug, Clone)]
pub struct WorkbenchDatasetStore {
    workbench_id: String,
    modality: DataModality,
    base_dir: PathBuf,
    quota_bytes: Option<u64>,
}

impl WorkbenchDatasetStore {
    pub fn new(
        data_root: impl AsRef<Path>,
        workbench_id: impl Into<String>,
        modality: DataModality,
    ) -> Result<Self, DomainError> {
        let wb_id = sanitize_segment(&workbench_id.into())?;
        let base_dir = data_root.as_ref().join("workbenches").join(&wb_id);
        Ok(Self {
            workbench_id: wb_id,
            modality,
            base_dir,
            quota_bytes: None,
        })
    }

    /// Enforces a byte ceiling from [`custos_contracts::pipeline::WorkbenchStorageManifest::default_quota_bytes`].
    pub fn with_quota_bytes(mut self, quota_bytes: u64) -> Self {
        if quota_bytes > 0 {
            self.quota_bytes = Some(quota_bytes);
        }
        self
    }

    pub fn pod_dir(&self) -> &Path {
        &self.base_dir
    }

    pub fn datasets_dir(&self) -> PathBuf {
        self.base_dir.join("datasets")
    }

    pub fn indexes_dir(&self) -> PathBuf {
        self.base_dir.join("indexes")
    }

    pub fn dataset_file_path(
        &self,
        dataset_id_or_urr: &str,
    ) -> Result<Option<PathBuf>, DomainError> {
        let target_id = if dataset_id_or_urr.starts_with("urr://") {
            let parsed = UniversalResourceRef::parse(dataset_id_or_urr)?;
            if parsed.component != self.workbench_id {
                return Ok(None);
            }
            parsed.id
        } else {
            dataset_id_or_urr.to_string()
        };
        let clean_id = sanitize_segment(&target_id)?;
        let path = self.datasets_dir().join(format!("{clean_id}.dat"));
        Ok(path.is_file().then_some(path))
    }

    pub fn vector_index_file_path(&self, index_id: &str) -> Result<Option<PathBuf>, DomainError> {
        let clean_id = sanitize_segment(index_id)?;
        let path = self.indexes_dir().join(format!("{clean_id}.cvi"));
        Ok(path.is_file().then_some(path))
    }

    fn total_workbench_bytes(&self) -> u64 {
        let mut total = measure_dir_bytes(&self.base_dir);
        if let Some(parent) = self.base_dir.parent() {
            let db_file = parent.join(format!("wb_{}.sqlite", self.workbench_id));
            for suffix in ["", "-wal", "-shm"] {
                let p = if suffix.is_empty() {
                    db_file.clone()
                } else {
                    PathBuf::from(format!("{}{suffix}", db_file.display()))
                };
                if let Ok(meta) = std::fs::metadata(p) {
                    total = total.saturating_add(meta.len());
                }
            }
        }
        total
    }

    fn enforce_write_quota(&self, incoming_bytes: u64) -> Result<(), DomainError> {
        let Some(limit) = self.quota_bytes else {
            return Ok(());
        };
        let mut current = self.total_workbench_bytes();
        if current.saturating_add(incoming_bytes) > limit {
            // Reclaim rebuildable derived indexes first before rejecting a durable dataset write.
            let _ = self.clear_rebuildable_indexes();
            current = self.total_workbench_bytes();
        }
        if current.saturating_add(incoming_bytes) > limit {
            return Err(DomainError::Validation(format!(
                "workbench_storage_quota_exceeded: '{}' needs {} bytes ({} + {}) exceeding quota {} bytes",
                self.workbench_id,
                current.saturating_add(incoming_bytes),
                current,
                incoming_bytes,
                limit
            )));
        }
        Ok(())
    }

    /// Publishes an immutable dataset payload and sidecar descriptor without replacing prior files,
    /// returning a sealed [`DatasetHandle`] (`urr://<wb>/dataset/<id>#<sha256>`).
    #[allow(clippy::too_many_arguments)]
    pub fn write_immutable_dataset(
        &self,
        dataset_id: &str,
        stage: PipelineStage,
        format: DatasetFormat,
        columns: Vec<InferredColumn>,
        temporal_window: Option<BiTemporalWindow>,
        row_count: u64,
        payload_bytes: &[u8],
    ) -> Result<DatasetHandle, DomainError> {
        self.write_immutable_dataset_with_provenance(
            dataset_id,
            stage,
            format,
            columns,
            temporal_window,
            row_count,
            payload_bytes,
            None,
        )
    }

    #[allow(clippy::too_many_arguments)]
    pub fn write_immutable_dataset_with_provenance(
        &self,
        dataset_id: &str,
        stage: PipelineStage,
        format: DatasetFormat,
        columns: Vec<InferredColumn>,
        temporal_window: Option<BiTemporalWindow>,
        row_count: u64,
        payload_bytes: &[u8],
        provenance: Option<DatasetProvenance>,
    ) -> Result<DatasetHandle, DomainError> {
        let clean_id = sanitize_segment(dataset_id)?;
        if let Some(provenance) = provenance.as_ref() {
            provenance.validate()?;
        }
        let sha256 = digest(payload_bytes);
        let urr = UniversalResourceRef::new(&self.workbench_id, "dataset", &clean_id, &sha256);
        let mut handle = DatasetHandle::new(
            urr,
            self.modality,
            stage,
            format,
            columns,
            temporal_window,
            row_count,
            payload_bytes.len() as u64,
        )?;
        handle.provenance = provenance;

        let ds_dir = self.datasets_dir();
        fs::create_dir_all(&ds_dir).map_err(|e| {
            DomainError::Validation(format!(
                "Failed creating dataset dir '{}': {e}",
                ds_dir.display()
            ))
        })?;

        let data_final = ds_dir.join(format!("{clean_id}.dat"));
        let meta_final = ds_dir.join(format!("{clean_id}.meta.json"));

        // Dataset IDs name immutable versions. A repeated exact publication is
        // idempotent, while reusing an ID for different bytes or metadata must
        // never replace the prior version.
        if meta_final.is_file() {
            let existing = self.read_dataset_sidecar(&clean_id)?.ok_or_else(|| {
                DomainError::Conflict("Dataset metadata disappeared during publication".into())
            })?;
            if existing == handle {
                return Ok(existing);
            }
            return Err(DomainError::Conflict(format!(
                "Dataset ID '{clean_id}' is already bound to a different immutable version"
            )));
        }

        if data_final.exists() {
            let existing_bytes = fs::read(&data_final).map_err(|error| {
                DomainError::Validation(format!(
                    "Failed reading staged dataset '{clean_id}': {error}"
                ))
            })?;
            if digest(&existing_bytes) != sha256 {
                return Err(DomainError::Conflict(format!(
                    "Dataset ID '{clean_id}' has an incomplete or conflicting payload"
                )));
            }
        } else {
            self.enforce_write_quota(payload_bytes.len() as u64)?;
            let data_tmp =
                ds_dir.join(format!(".{clean_id}.{}.tmp", uuid::Uuid::new_v4().simple()));
            if let Err(error) = fs::write(&data_tmp, payload_bytes) {
                let _ = fs::remove_file(&data_tmp);
                return Err(DomainError::Validation(format!(
                    "Failed writing staged dataset '{clean_id}': {error}"
                )));
            }
            match fs::hard_link(&data_tmp, &data_final) {
                Ok(()) => {}
                Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {
                    let existing_bytes = fs::read(&data_final).map_err(|read_error| {
                        DomainError::Validation(format!(
                            "Failed reading concurrent dataset '{clean_id}': {read_error}"
                        ))
                    })?;
                    if digest(&existing_bytes) != sha256 {
                        let _ = fs::remove_file(&data_tmp);
                        return Err(DomainError::Conflict(format!(
                            "Dataset ID '{clean_id}' was concurrently published with different bytes"
                        )));
                    }
                }
                Err(error) => {
                    let _ = fs::remove_file(&data_tmp);
                    return Err(DomainError::Validation(format!(
                        "Failed promoting dataset '{clean_id}' without overwriting an existing version: {error}"
                    )));
                }
            }
            let _ = fs::remove_file(&data_tmp);
        }

        let meta_bytes = serde_json::to_vec_pretty(&handle).map_err(|e| {
            DomainError::Validation(format!("Failed serializing DatasetHandle: {e}"))
        })?;
        let meta_tmp = ds_dir.join(format!(
            ".{clean_id}.{}.meta.tmp",
            uuid::Uuid::new_v4().simple()
        ));
        if let Err(error) = fs::write(&meta_tmp, meta_bytes) {
            let _ = fs::remove_file(&meta_tmp);
            return Err(DomainError::Validation(format!(
                "Failed writing dataset metadata '{clean_id}': {error}"
            )));
        }
        match fs::hard_link(&meta_tmp, &meta_final) {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {
                let _ = fs::remove_file(&meta_tmp);
                let existing = self.read_dataset_sidecar(&clean_id)?.ok_or_else(|| {
                    DomainError::Conflict("Concurrent dataset metadata disappeared".into())
                })?;
                if existing == handle {
                    return Ok(existing);
                }
                return Err(DomainError::Conflict(format!(
                    "Dataset ID '{clean_id}' was concurrently published with different metadata"
                )));
            }
            Err(error) => {
                let _ = fs::remove_file(&meta_tmp);
                return Err(DomainError::Validation(format!(
                    "Failed promoting dataset metadata '{clean_id}' without overwriting an existing version: {error}"
                )));
            }
        }
        let _ = fs::remove_file(&meta_tmp);

        Ok(handle)
    }

    /// Reads raw dataset bytes and mechanically verifies that the SHA-256 digest matches `handle.urr.sha256`.
    pub fn read_verified_bytes(&self, handle: &DatasetHandle) -> Result<Vec<u8>, DomainError> {
        if handle.urr.component != self.workbench_id {
            return Err(DomainError::Validation(format!(
                "DatasetHandle component '{}' does not match store '{}'",
                handle.urr.component, self.workbench_id
            )));
        }
        let clean_id = sanitize_segment(&handle.urr.id)?;
        let data_path = self.datasets_dir().join(format!("{clean_id}.dat"));
        let bytes = fs::read(&data_path).map_err(|e| {
            DomainError::Validation(format!(
                "Dataset '{}' missing or unreadable: {e}",
                data_path.display()
            ))
        })?;
        let actual_sha = digest(&bytes);
        if actual_sha != handle.urr.sha256 {
            return Err(DomainError::Validation(format!(
                "integrity_mismatch: dataset '{}' SHA-256 expected {}, got {}",
                clean_id, handle.urr.sha256, actual_sha
            )));
        }
        Ok(bytes)
    }

    fn read_dataset_sidecar(&self, clean_id: &str) -> Result<Option<DatasetHandle>, DomainError> {
        let meta_path = self.datasets_dir().join(format!("{clean_id}.meta.json"));
        if !meta_path.is_file() {
            return Ok(None);
        }
        let raw = fs::read(&meta_path)
            .map_err(|e| DomainError::Validation(format!("Failed reading dataset meta: {e}")))?;
        let handle: DatasetHandle = serde_json::from_slice(&raw)
            .map_err(|e| DomainError::Validation(format!("Malformed dataset meta: {e}")))?;
        let _ = self.read_verified_bytes(&handle)?;
        Ok(Some(handle))
    }

    /// Encodes a [`ColumnarFrame`] into `CCF1` binary column blocks, seals its SHA-256 `DatasetHandle`,
    /// and atomically persists it into `<data_root>/workbenches/<wb>/datasets/`.
    pub fn write_columnar_frame(
        &self,
        dataset_id: &str,
        stage: PipelineStage,
        temporal_window: Option<BiTemporalWindow>,
        frame: &ColumnarFrame,
    ) -> Result<DatasetHandle, DomainError> {
        let encoded = frame.encode_ccf1();
        self.write_immutable_dataset(
            dataset_id,
            stage,
            DatasetFormat::NativeColumnarCcf1,
            frame.inferred_schema(),
            temporal_window,
            frame.row_count as u64,
            &encoded,
        )
    }

    /// Verifies SHA-256 integrity of `handle` on disk and decodes its contiguous [`ColumnarFrame`].
    pub fn read_columnar_frame(
        &self,
        handle: &DatasetHandle,
    ) -> Result<ColumnarFrame, DomainError> {
        if handle.format != DatasetFormat::NativeColumnarCcf1 {
            return Err(DomainError::Validation(format!(
                "Dataset '{}' has format {:?}, expected NativeColumnarCcf1",
                handle.urr.id, handle.format
            )));
        }
        let verified_bytes = self.read_verified_bytes(handle)?;
        ColumnarFrame::decode_ccf1(&verified_bytes)
    }

    /// Persists a rebuildable `CVI1` dense vector index under `<data_root>/workbenches/<wb>/indexes/<index_id>.cvi`.
    pub fn write_rebuildable_vector_index(
        &self,
        index_id: &str,
        index: &DenseVectorIndex,
    ) -> Result<PathBuf, DomainError> {
        let clean_id = sanitize_segment(index_id)?;
        let idx_dir = self.indexes_dir();
        fs::create_dir_all(&idx_dir).map_err(|e| {
            DomainError::Validation(format!(
                "Failed creating indexes dir '{}': {e}",
                idx_dir.display()
            ))
        })?;
        let tmp_path = idx_dir.join(format!(".{clean_id}.{}.tmp", uuid::Uuid::new_v4().simple()));
        let final_path = idx_dir.join(format!("{clean_id}.cvi"));
        fs::write(&tmp_path, index.encode_cvi1()).map_err(|e| {
            DomainError::Validation(format!("Failed writing vector index '{clean_id}': {e}"))
        })?;
        fs::rename(&tmp_path, &final_path).map_err(|e| {
            let _ = fs::remove_file(&tmp_path);
            DomainError::Validation(format!("Failed promoting vector index '{clean_id}': {e}"))
        })?;
        Ok(final_path)
    }

    /// Persists an `RVI2` (`SQ8` scalar-quantized, 4x smaller) vector index with embedder model header.
    pub fn write_rebuildable_rvi2_index(
        &self,
        index_id: &str,
        model_id: &str,
        index: &DenseVectorIndex,
    ) -> Result<PathBuf, DomainError> {
        let clean_id = sanitize_segment(index_id)?;
        let idx_dir = self.indexes_dir();
        fs::create_dir_all(&idx_dir).map_err(|e| {
            DomainError::Validation(format!(
                "Failed creating indexes dir '{}': {e}",
                idx_dir.display()
            ))
        })?;
        let tmp_path = idx_dir.join(format!(".{clean_id}.{}.tmp", uuid::Uuid::new_v4().simple()));
        let final_path = idx_dir.join(format!("{clean_id}.cvi"));
        fs::write(&tmp_path, index.encode_rvi2_sq8(model_id)).map_err(|e| {
            DomainError::Validation(format!(
                "Failed writing RVI2 vector index '{clean_id}': {e}"
            ))
        })?;
        fs::rename(&tmp_path, &final_path).map_err(|e| {
            let _ = fs::remove_file(&tmp_path);
            DomainError::Validation(format!(
                "Failed promoting RVI2 vector index '{clean_id}': {e}"
            ))
        })?;
        Ok(final_path)
    }

    /// Loads a rebuildable `RVI2` (`SQ8`) or `CVI1` vector index if present (`Ok(None)` when absent or after index wipe).
    pub fn read_rebuildable_vector_index(
        &self,
        index_id: &str,
    ) -> Result<Option<DenseVectorIndex>, DomainError> {
        let clean_id = sanitize_segment(index_id)?;
        let path = self.indexes_dir().join(format!("{clean_id}.cvi"));
        if !path.is_file() {
            return Ok(None);
        }
        let bytes = fs::read(&path)
            .map_err(|e| DomainError::Validation(format!("Failed reading vector index: {e}")))?;
        if bytes.starts_with(b"RVI2") {
            return DenseVectorIndex::decode_rvi2_sq8(&bytes).map(|(idx, _model)| Some(idx));
        }
        DenseVectorIndex::decode_cvi1(&bytes).map(Some)
    }

    /// Deletes rebuildable derived indexes (`indexes/`) without touching `wb_<id>.sqlite` or `datasets/`.
    pub fn clear_rebuildable_indexes(&self) -> Result<u64, DomainError> {
        remove_dir_reclaiming_bytes(&self.indexes_dir())
    }

    /// Purges all datasets and derived indexes under `<data_root>/workbenches/<wb>/`.
    pub fn purge_all_files(&self) -> Result<u64, DomainError> {
        let a = remove_dir_reclaiming_bytes(&self.datasets_dir())?;
        let b = remove_dir_reclaiming_bytes(&self.indexes_dir())?;
        let _ = fs::remove_dir(&self.base_dir);
        Ok(a.saturating_add(b))
    }
}

#[async_trait]
impl WorkbenchDataPort for WorkbenchDatasetStore {
    async fn list_datasets(&self) -> Result<Vec<DatasetHandle>, DomainError> {
        let ds_dir = self.datasets_dir();
        if !ds_dir.is_dir() {
            return Ok(Vec::new());
        }
        let mut handles = Vec::new();
        let entries = fs::read_dir(&ds_dir)
            .map_err(|e| DomainError::Validation(format!("Failed reading datasets dir: {e}")))?;
        for entry in entries.flatten() {
            let path = entry.path();
            if path
                .file_name()
                .and_then(|n| n.to_str())
                .map(|n| n.ends_with(".meta.json"))
                .unwrap_or(false)
            {
                if let Ok(raw) = fs::read(&path) {
                    if let Ok(handle) = serde_json::from_slice::<DatasetHandle>(&raw) {
                        handles.push(handle);
                    }
                }
            }
        }
        handles.sort_by(|a, b| a.urr.id.cmp(&b.urr.id));
        Ok(handles)
    }

    async fn inspect_dataset(
        &self,
        dataset_id_or_urr: &str,
    ) -> Result<Option<DatasetHandle>, DomainError> {
        let target_id = if dataset_id_or_urr.starts_with("urr://") {
            let parsed = UniversalResourceRef::parse(dataset_id_or_urr)?;
            if parsed.component != self.workbench_id {
                return Ok(None);
            }
            parsed.id
        } else {
            dataset_id_or_urr.to_string()
        };
        let clean_id = sanitize_segment(&target_id)?;
        self.read_dataset_sidecar(&clean_id)
    }
}

fn sanitize_segment(raw: &str) -> Result<String, DomainError> {
    let s = raw.trim();
    if s.is_empty()
        || s == "."
        || s == ".."
        || !s
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        return Err(DomainError::Validation(format!(
            "Invalid workbench storage identifier '{raw}'"
        )));
    }
    Ok(s.to_string())
}

pub(crate) fn remove_dir_reclaiming_bytes(dir: &Path) -> Result<u64, DomainError> {
    if !dir.exists() {
        return Ok(0);
    }
    let bytes = measure_dir_bytes(dir);
    fs::remove_dir_all(dir).map_err(|e| {
        DomainError::Validation(format!(
            "Failed removing directory '{}': {e}",
            dir.display()
        ))
    })?;
    Ok(bytes)
}

pub(crate) fn measure_dir_bytes(dir: &Path) -> u64 {
    let mut total = 0u64;
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_file() {
                if let Ok(m) = p.metadata() {
                    total = total.saturating_add(m.len());
                }
            } else if p.is_dir() {
                total = total.saturating_add(measure_dir_bytes(&p));
            }
        }
    }
    total
}

#[cfg(test)]
#[path = "dataset_store_tests.rs"]
mod tests;
