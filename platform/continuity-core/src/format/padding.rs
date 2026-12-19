//! Streaming Zstd compression + Bucket Padding (`4 KiB..=16 MiB` pow2, `4 MiB` steps above).

use crate::error::ContinuityError;
use std::io::Read;

pub const MAX_MANIFEST_BYTES: usize = 256 << 20;
const MIN_BUCKET: usize = 4096;
const POW2_CAP: usize = 16 << 20;
const STEP_ABOVE_16M: usize = 4 << 20;

fn target_bucket_size(needed: usize) -> Result<usize, ContinuityError> {
    if needed > MAX_MANIFEST_BYTES {
        return Err(ContinuityError::Format(
            "Payload exceeds 256 MiB cap".into(),
        ));
    }
    if needed <= POW2_CAP {
        let mut b = MIN_BUCKET;
        while b < needed {
            b <<= 1;
        }
        return Ok(b);
    }
    let rem = needed % STEP_ABOVE_16M;
    let rounded = if rem == 0 {
        needed
    } else {
        needed.saturating_add(STEP_ABOVE_16M - rem)
    };
    Ok(rounded.min(MAX_MANIFEST_BYTES))
}

pub fn compress_and_pad(raw_msgpack: &[u8]) -> Result<Vec<u8>, ContinuityError> {
    if raw_msgpack.len() > MAX_MANIFEST_BYTES {
        return Err(ContinuityError::Format(
            "Manifest exceeds 256 MiB cap".into(),
        ));
    }
    let compressed = zstd::stream::encode_all(raw_msgpack, 3)
        .map_err(|e| ContinuityError::Compression(format!("Zstd encode failed: {e}")))?;
    let needed = 4usize
        .checked_add(compressed.len())
        .ok_or_else(|| ContinuityError::Format("Compressed size overflow".into()))?;
    let bucket = target_bucket_size(needed)?;
    let mut out = vec![0u8; bucket];
    let comp_len = u32::try_from(compressed.len())
        .map_err(|_| ContinuityError::Format("Compressed length exceeds u32".into()))?;
    out[0..4].copy_from_slice(&comp_len.to_le_bytes());
    out[4..4 + compressed.len()].copy_from_slice(&compressed);
    Ok(out)
}

pub fn unpad_and_decompress(padded: &[u8]) -> Result<Vec<u8>, ContinuityError> {
    if padded.len() < 4 {
        return Err(ContinuityError::Format("Padded plaintext too short".into()));
    }
    let comp_len = u32::from_le_bytes([padded[0], padded[1], padded[2], padded[3]]) as usize;
    let comp_end = 4usize
        .checked_add(comp_len)
        .ok_or_else(|| ContinuityError::Format("Compressed length overflow".into()))?;
    if comp_end > padded.len() {
        return Err(ContinuityError::Format(
            "Compressed length exceeds padded buffer".into(),
        ));
    }
    if padded[comp_end..].iter().any(|&b| b != 0) {
        return Err(ContinuityError::Format(
            "Non-zero padding byte detected".into(),
        ));
    }
    let decoder = zstd::stream::Decoder::new(&padded[4..comp_end])
        .map_err(|e| ContinuityError::Compression(format!("Zstd decoder init failed: {e}")))?;
    let mut limited = decoder.take((MAX_MANIFEST_BYTES as u64) + 1);
    let mut out = Vec::new();
    limited
        .read_to_end(&mut out)
        .map_err(|e| ContinuityError::Compression(format!("Zstd decode failed: {e}")))?;
    if out.len() > MAX_MANIFEST_BYTES {
        return Err(ContinuityError::Compression(
            "Decompressed manifest exceeds MAX_MANIFEST_BYTES (Zstd bomb rejected)".into(),
        ));
    }
    Ok(out)
}
