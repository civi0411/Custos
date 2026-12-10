//! Rebuildable Dense Vector Index (`CVI1` & `RVI2` Scalar-Quantized `SQ8`)
//!
//! Separated cleanly from `columnar.rs` so Research semantic retrieval evolves independently
//! with bounded `BinaryHeap` top-k search, O(1) swap-remove, and 4x smaller `SQ8` quantization.

use crate::error::DomainError;
use serde::{Deserialize, Serialize};

const CVI1_MAGIC: &[u8; 4] = b"CVI1";
const RVI2_MAGIC: &[u8; 4] = b"RVI2";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct VectorSearchHit {
    pub id: String,
    pub score: f32,
}

/// Compact L2-normalized dense vector index (`CVI1` / `RVI2` SQ8) for rebuildable semantic search.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DenseVectorIndex {
    pub dimension: usize,
    pub ids: Vec<String>,
    /// Flattened contiguous L2-normalized matrix of length `ids.len() * dimension`.
    pub flat_vectors: Vec<f32>,
}

impl DenseVectorIndex {
    pub fn new(dimension: usize) -> Result<Self, DomainError> {
        if dimension == 0 || dimension > 8_192 {
            return Err(DomainError::Validation(
                "Vector dimension must be in 1..=8192".into(),
            ));
        }
        Ok(Self {
            dimension,
            ids: Vec::new(),
            flat_vectors: Vec::new(),
        })
    }

    pub fn len(&self) -> usize {
        self.ids.len()
    }

    pub fn is_empty(&self) -> bool {
        self.ids.is_empty()
    }

    pub fn upsert(&mut self, id: impl Into<String>, raw_vec: &[f32]) -> Result<(), DomainError> {
        if raw_vec.len() != self.dimension {
            return Err(DomainError::Validation(format!(
                "Vector length {} mismatches index dimension {}",
                raw_vec.len(),
                self.dimension
            )));
        }
        let norm = l2_normalize(raw_vec);
        let id_str = id.into();
        if let Some(pos) = self.ids.iter().position(|existing| existing == &id_str) {
            let start = pos * self.dimension;
            self.flat_vectors[start..start + self.dimension].copy_from_slice(&norm);
        } else {
            self.ids.push(id_str);
            self.flat_vectors.extend_from_slice(&norm);
        }
        Ok(())
    }

    /// Removes a vector entry by ID in O(1) swap-remove after lookup, preventing stale index drift.
    pub fn remove(&mut self, id: &str) -> bool {
        let Some(pos) = self.ids.iter().position(|existing| existing == id) else {
            return false;
        };
        let last = self.ids.len() - 1;
        let dim = self.dimension;
        self.ids.swap_remove(pos);
        if pos != last {
            let dst = pos * dim;
            let src = last * dim;
            for i in 0..dim {
                self.flat_vectors[dst + i] = self.flat_vectors[src + i];
            }
        }
        self.flat_vectors.truncate(last * dim);
        true
    }

    pub fn search_top_k(
        &self,
        query: &[f32],
        top_k: usize,
    ) -> Result<Vec<VectorSearchHit>, DomainError> {
        if query.len() != self.dimension {
            return Err(DomainError::Validation(format!(
                "Query vector length {} mismatches index dimension {}",
                query.len(),
                self.dimension
            )));
        }
        if self.ids.is_empty() || top_k == 0 {
            return Ok(Vec::new());
        }
        let q_norm = l2_normalize(query);
        #[derive(Copy, Clone)]
        struct HeapEntry(f32, usize);
        impl PartialEq for HeapEntry {
            fn eq(&self, other: &Self) -> bool {
                self.0.to_bits() == other.0.to_bits() && self.1 == other.1
            }
        }
        impl Eq for HeapEntry {}
        impl PartialOrd for HeapEntry {
            fn partial_cmp(&self, other: &Self) -> Option<std::cmp::Ordering> {
                Some(self.cmp(other))
            }
        }
        impl Ord for HeapEntry {
            fn cmp(&self, other: &Self) -> std::cmp::Ordering {
                other
                    .0
                    .partial_cmp(&self.0)
                    .unwrap_or(std::cmp::Ordering::Equal)
            }
        }
        let mut heap: std::collections::BinaryHeap<HeapEntry> =
            std::collections::BinaryHeap::with_capacity(top_k.min(self.ids.len()) + 1);
        for idx in 0..self.ids.len() {
            let slice = &self.flat_vectors[idx * self.dimension..(idx + 1) * self.dimension];
            let dot: f32 = slice.iter().zip(q_norm.iter()).map(|(a, b)| a * b).sum();
            if heap.len() < top_k {
                heap.push(HeapEntry(dot, idx));
            } else if let Some(&min_top) = heap.peek() {
                if dot > min_top.0 {
                    heap.pop();
                    heap.push(HeapEntry(dot, idx));
                }
            }
        }
        let mut out: Vec<VectorSearchHit> = heap
            .into_iter()
            .map(|HeapEntry(score, idx)| VectorSearchHit {
                id: self.ids[idx].clone(),
                score,
            })
            .collect();
        out.sort_by(|a, b| {
            b.score
                .partial_cmp(&a.score)
                .unwrap_or(std::cmp::Ordering::Equal)
        });
        Ok(out)
    }

    pub fn encode_cvi1(&self) -> Vec<u8> {
        let mut buf = Vec::with_capacity(32 + self.flat_vectors.len() * 4);
        buf.extend_from_slice(CVI1_MAGIC);
        buf.extend_from_slice(&(self.dimension as u32).to_le_bytes());
        buf.extend_from_slice(&(self.ids.len() as u32).to_le_bytes());
        for id in &self.ids {
            let ib = id.as_bytes();
            buf.extend_from_slice(&(ib.len() as u16).to_le_bytes());
            buf.extend_from_slice(ib);
        }
        for &val in &self.flat_vectors {
            buf.extend_from_slice(&val.to_bits().to_le_bytes());
        }
        buf
    }

    pub fn decode_cvi1(bytes: &[u8]) -> Result<Self, DomainError> {
        if bytes.len() < 12 || &bytes[0..4] != CVI1_MAGIC {
            return Err(DomainError::Validation(
                "Invalid CVI1 vector index header".into(),
            ));
        }
        let dimension = u32::from_le_bytes([bytes[4], bytes[5], bytes[6], bytes[7]]) as usize;
        let count = u32::from_le_bytes([bytes[8], bytes[9], bytes[10], bytes[11]]) as usize;
        if dimension == 0 || dimension > 8_192 || count > 2_000_000 {
            return Err(DomainError::Validation(
                "CVI1 dimensions exceed bounded safety limits".into(),
            ));
        }
        let mut cursor = 12usize;
        let mut ids = Vec::with_capacity(count);
        for _ in 0..count {
            let len = read_u16(bytes, &mut cursor)? as usize;
            let sb = read_slice(bytes, &mut cursor, len)?;
            let id = std::str::from_utf8(sb)
                .map_err(|e| DomainError::Validation(format!("Invalid UTF-8 vector id: {e}")))?;
            ids.push(id.to_string());
        }
        let total_floats = count.saturating_mul(dimension);
        let mut flat_vectors = Vec::with_capacity(total_floats);
        for _ in 0..total_floats {
            let bits = read_u32(bytes, &mut cursor)?;
            flat_vectors.push(f32::from_bits(bits));
        }
        Ok(Self {
            dimension,
            ids,
            flat_vectors,
        })
    }

    /// Encodes `RVI2` scalar-quantized (`SQ8`) vector index (4x smaller than `CVI1`, with model header).
    pub fn encode_rvi2_sq8(&self, model_id: &str) -> Vec<u8> {
        let model_bytes = model_id.as_bytes();
        let mut buf =
            Vec::with_capacity(32 + model_bytes.len() + self.ids.len() * (16 + self.dimension));
        buf.extend_from_slice(RVI2_MAGIC);
        buf.extend_from_slice(&(self.dimension as u32).to_le_bytes());
        buf.extend_from_slice(&(self.ids.len() as u64).to_le_bytes());
        buf.extend_from_slice(&(model_bytes.len().min(u16::MAX as usize) as u16).to_le_bytes());
        buf.extend_from_slice(&model_bytes[..model_bytes.len().min(u16::MAX as usize)]);
        for (i, id) in self.ids.iter().enumerate() {
            let id_b = id.as_bytes();
            buf.extend_from_slice(&(id_b.len().min(u16::MAX as usize) as u16).to_le_bytes());
            buf.extend_from_slice(&id_b[..id_b.len().min(u16::MAX as usize)]);
            let v = &self.flat_vectors[i * self.dimension..(i + 1) * self.dimension];
            let (mut min_v, mut max_v) = (f32::INFINITY, f32::NEG_INFINITY);
            for &x in v {
                if x < min_v {
                    min_v = x;
                }
                if x > max_v {
                    max_v = x;
                }
            }
            let scale = if (max_v - min_v).abs() < 1e-12 {
                1.0
            } else {
                (max_v - min_v) / 254.0
            };
            buf.extend_from_slice(&min_v.to_le_bytes());
            buf.extend_from_slice(&scale.to_le_bytes());
            for &x in v {
                let q = (((x - min_v) / scale).round() - 127.0).clamp(-127.0, 127.0) as i8;
                buf.push(q as u8);
            }
        }
        buf
    }

    /// Decodes an `RVI2` (`SQ8`) quantized vector index, returning `(index, embedder_model_id)`.
    pub fn decode_rvi2_sq8(bytes: &[u8]) -> Result<(Self, String), DomainError> {
        if bytes.len() < 18 || &bytes[..4] != RVI2_MAGIC {
            return Err(DomainError::Validation("Invalid RVI2 header magic".into()));
        }
        let dim = u32::from_le_bytes([bytes[4], bytes[5], bytes[6], bytes[7]]) as usize;
        let count = u64::from_le_bytes(
            bytes[8..16]
                .try_into()
                .map_err(|_| DomainError::Validation("Corrupt RVI2 count".into()))?,
        ) as usize;
        let mlen = u16::from_le_bytes([bytes[16], bytes[17]]) as usize;
        let mut pos = 18;
        if pos + mlen > bytes.len() || dim == 0 || dim > 8_192 || count > 2_000_000 {
            return Err(DomainError::Validation("Invalid RVI2 metadata".into()));
        }
        let model_id = String::from_utf8_lossy(&bytes[pos..pos + mlen]).into_owned();
        pos += mlen;
        let mut ids = Vec::with_capacity(count);
        let mut flat_vectors = Vec::with_capacity(count * dim);
        for _ in 0..count {
            let ilen = read_u16(bytes, &mut pos)? as usize;
            let id_b = read_slice(bytes, &mut pos, ilen)?;
            ids.push(String::from_utf8_lossy(id_b).into_owned());
            let min_v = f32::from_bits(read_u32(bytes, &mut pos)?);
            let scale = f32::from_bits(read_u32(bytes, &mut pos)?);
            let q_slice = read_slice(bytes, &mut pos, dim)?;
            for &raw_q in q_slice {
                let q = raw_q as i8 as f32;
                flat_vectors.push(min_v + (q + 127.0) * scale);
            }
        }
        Ok((
            Self {
                dimension: dim,
                ids,
                flat_vectors,
            },
            model_id,
        ))
    }
}

fn l2_normalize(v: &[f32]) -> Vec<f32> {
    let norm_sq: f32 = v.iter().map(|x| x * x).sum();
    let norm = norm_sq.sqrt();
    if norm > 1e-12 {
        v.iter().map(|x| x / norm).collect()
    } else {
        vec![0.0; v.len()]
    }
}

fn read_slice<'a>(
    bytes: &'a [u8],
    cursor: &mut usize,
    len: usize,
) -> Result<&'a [u8], DomainError> {
    let end = cursor
        .checked_add(len)
        .ok_or_else(|| DomainError::Validation("Binary decode cursor overflow".into()))?;
    if end > bytes.len() {
        return Err(DomainError::Validation(
            "Truncated binary frame payload".into(),
        ));
    }
    let out = &bytes[*cursor..end];
    *cursor = end;
    Ok(out)
}

fn read_u16(bytes: &[u8], cursor: &mut usize) -> Result<u16, DomainError> {
    let s = read_slice(bytes, cursor, 2)?;
    Ok(u16::from_le_bytes([s[0], s[1]]))
}

fn read_u32(bytes: &[u8], cursor: &mut usize) -> Result<u32, DomainError> {
    let s = read_slice(bytes, cursor, 4)?;
    Ok(u32::from_le_bytes([s[0], s[1], s[2], s[3]]))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rvi2_sq8_roundtrips_and_swap_remove_updates_top_k() {
        let mut idx = DenseVectorIndex::new(4).unwrap();
        idx.upsert("doc_a", &[1.0, 0.0, 0.0, 0.0]).unwrap();
        idx.upsert("doc_b", &[0.0, 1.0, 0.0, 0.0]).unwrap();
        idx.upsert("doc_c", &[0.9, 0.1, 0.0, 0.0]).unwrap();

        let encoded = idx.encode_rvi2_sq8("nomic-embed-text");
        let (mut decoded, model) = DenseVectorIndex::decode_rvi2_sq8(&encoded).unwrap();
        assert_eq!(model, "nomic-embed-text");
        assert_eq!(decoded.len(), 3);

        let hits = decoded.search_top_k(&[1.0, 0.0, 0.0, 0.0], 2).unwrap();
        assert_eq!(hits[0].id, "doc_a");
        assert_eq!(hits[1].id, "doc_c");

        assert!(decoded.remove("doc_a"));
        let hits2 = decoded.search_top_k(&[1.0, 0.0, 0.0, 0.0], 2).unwrap();
        assert_eq!(hits2[0].id, "doc_c");
    }

    #[test]
    fn rvi2_and_cvi1_decode_consistency_for_worker_and_daemon() {
        let mut idx = DenseVectorIndex::new(3).expect("init DenseVectorIndex");
        idx.upsert("doc_alpha", &[1.0, 0.0, 0.0])
            .expect("upsert alpha");
        idx.upsert("doc_beta", &[0.0, 1.0, 0.0])
            .expect("upsert beta");

        let rvi2_bytes = idx.encode_rvi2_sq8("nomic-embed-text");
        assert!(rvi2_bytes.starts_with(b"RVI2"));
        let (decoded_rvi2, model_id) =
            DenseVectorIndex::decode_rvi2_sq8(&rvi2_bytes).expect("decode RVI2");
        assert_eq!(model_id, "nomic-embed-text");
        let hits = decoded_rvi2
            .search_top_k(&[0.98, 0.02, 0.0], 1)
            .expect("search RVI2");
        assert_eq!(hits[0].id, "doc_alpha");

        let cvi1_bytes = idx.encode_cvi1();
        assert!(cvi1_bytes.starts_with(b"CVI1"));
        let decoded_cvi1 = DenseVectorIndex::decode_cvi1(&cvi1_bytes).expect("decode CVI1");
        let cvi_hits = decoded_cvi1
            .search_top_k(&[0.02, 0.98, 0.0], 1)
            .expect("search CVI1");
        assert_eq!(cvi_hits[0].id, "doc_beta");
    }
}
