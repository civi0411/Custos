//! Resumable HTTP Range Hugging Face GGUF Downloader & Unsloth Quant Recommender

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, OnceLock};
use tokio::io::AsyncWriteExt;
use tokio::sync::Mutex;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HfModelCandidate {
    pub repo_id: String,
    pub downloads: u64,
    pub likes: u64,
    pub tags: Vec<String>,
    pub recommended_quant: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HfRepoGgufFile {
    pub rfilename: String,
    pub size_bytes: u64,
    pub quant: Option<String>,
    pub is_mmproj: bool,
    pub is_recommended: bool,
    pub download_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DownloadStatus {
    Queued,
    Downloading,
    Completed,
    Failed,
    Cancelled,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelDownloadJob {
    pub download_id: String,
    pub repo_id: String,
    pub file_name: String,
    pub destination_path: String,
    pub bytes_downloaded: u64,
    pub total_bytes: Option<u64>,
    pub status: DownloadStatus,
    pub error: Option<String>,
    pub paired_mmproj: Option<String>,
}

struct DownloadEntry {
    job: ModelDownloadJob,
    cancelled: Arc<AtomicBool>,
}

static DOWNLOAD_REGISTRY: OnceLock<Arc<Mutex<HashMap<String, DownloadEntry>>>> = OnceLock::new();

fn registry() -> Arc<Mutex<HashMap<String, DownloadEntry>>> {
    DOWNLOAD_REGISTRY
        .get_or_init(|| Arc::new(Mutex::new(HashMap::new())))
        .clone()
}

pub fn custos_models_dir() -> Option<PathBuf> {
    let base = if let Some(custom) = std::env::var_os("CUSTOS_HOME").filter(|s| !s.is_empty()) {
        PathBuf::from(custom)
    } else {
        std::env::var_os("HOME")
            .or_else(|| std::env::var_os("USERPROFILE"))
            .map(PathBuf::from)?
            .join(".custos")
    };
    let dir = base.join("models");
    let _ = std::fs::create_dir_all(&dir);
    Some(dir)
}

/// Picks highest-priority GGUF quant string using Unsloth Dynamic GGUF hierarchy.
pub fn recommend_quant_filename(files: &[&str]) -> Option<String> {
    const PRIORITY: &[&str] = &[
        "ud-q4_k_xl",
        "ud-q4_k_m",
        "q4_k_m",
        "q5_k_m",
        "q6_k",
        "q8_0",
        "q4_k_s",
    ];
    for needle in PRIORITY {
        if let Some(hit) = files.iter().find(|name| {
            let l = name.to_ascii_lowercase();
            l.ends_with(".gguf") && !l.contains("mmproj") && l.contains(needle)
        }) {
            return Some((*hit).to_string());
        }
    }
    files
        .iter()
        .find(|name| {
            let l = name.to_ascii_lowercase();
            l.ends_with(".gguf") && !l.contains("mmproj")
        })
        .map(|s| (*s).to_string())
}

pub fn extract_quant_label(file_name: &str) -> Option<String> {
    let upper = file_name.to_ascii_uppercase();
    for pat in [
        "UD-Q4_K_XL",
        "UD-Q4_K_M",
        "UD-Q6_K_XL",
        "UD-Q8_K_XL",
        "Q4_K_M",
        "Q4_K_S",
        "Q5_K_M",
        "Q6_K",
        "Q8_0",
        "IQ4_XS",
        "F16",
    ] {
        if upper.contains(pat) {
            return Some(pat.to_string());
        }
    }
    None
}

fn encode_query_component(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for b in input.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else if b == b' ' {
            out.push('+');
        } else {
            out.push_str(&format!("%{:02X}", b));
        }
    }
    out
}

pub async fn search_hf_gguf_models(
    query: &str,
    limit: usize,
) -> Result<Vec<HfModelCandidate>, String> {
    let client = reqwest::Client::builder()
        .user_agent("Custos-HF-Discovery/1.0")
        .build()
        .map_err(|e| e.to_string())?;
    let q = query.trim();
    let url = format!(
        "https://huggingface.co/api/models?filter=gguf&sort=downloads&direction=-1&limit={}&search={}",
        limit.clamp(1, 30),
        encode_query_component(q)
    );
    let items: Vec<serde_json::Value> = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("HuggingFace search failed: {e}"))?
        .error_for_status()
        .map_err(|e| format!("HuggingFace HTTP error: {e}"))?
        .json()
        .await
        .map_err(|e| format!("Invalid HuggingFace JSON: {e}"))?;

    Ok(items
        .into_iter()
        .filter_map(|item| {
            let repo_id = item.get("id").and_then(|v| v.as_str())?.to_string();
            let downloads = item.get("downloads").and_then(|v| v.as_u64()).unwrap_or(0);
            let likes = item.get("likes").and_then(|v| v.as_u64()).unwrap_or(0);
            let tags: Vec<String> = item
                .get("tags")
                .and_then(|t| t.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|s| s.as_str().map(str::to_string))
                        .take(6)
                        .collect()
                })
                .unwrap_or_default();
            Some(HfModelCandidate {
                repo_id,
                downloads,
                likes,
                tags,
                recommended_quant: Some("UD-Q4_K_XL / Q4_K_M".into()),
            })
        })
        .collect())
}

pub async fn list_hf_repo_gguf_files(repo_id: &str) -> Result<Vec<HfRepoGgufFile>, String> {
    let clean = repo_id.trim();
    if clean.is_empty() || clean.contains("..") {
        return Err("Invalid repository ID".into());
    }
    let client = reqwest::Client::builder()
        .user_agent("Custos-HF-Discovery/1.0")
        .build()
        .map_err(|e| e.to_string())?;
    let url = format!("https://huggingface.co/api/models/{clean}/tree/main?recursive=true");
    let entries: Vec<serde_json::Value> = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("HF repo tree failed: {e}"))?
        .error_for_status()
        .map_err(|e| format!("HF repo tree HTTP error: {e}"))?
        .json()
        .await
        .map_err(|e| format!("Invalid HF tree JSON: {e}"))?;

    let gguf_names: Vec<&str> = entries
        .iter()
        .filter_map(|e| e.get("path").and_then(|p| p.as_str()))
        .filter(|p| p.to_ascii_lowercase().ends_with(".gguf"))
        .collect();
    let rec = recommend_quant_filename(&gguf_names);

    Ok(entries
        .into_iter()
        .filter_map(|e| {
            let path = e.get("path").and_then(|v| v.as_str())?;
            let lower = path.to_ascii_lowercase();
            if !lower.ends_with(".gguf") {
                return None;
            }
            let size_bytes = e
                .get("size")
                .and_then(|s| s.as_u64())
                .or_else(|| e.pointer("/lfs/size").and_then(|s| s.as_u64()))
                .unwrap_or(0);
            Some(HfRepoGgufFile {
                is_recommended: rec.as_deref() == Some(path),
                is_mmproj: lower.contains("mmproj"),
                quant: extract_quant_label(path),
                download_url: format!("https://huggingface.co/{clean}/resolve/main/{path}"),
                rfilename: path.to_string(),
                size_bytes,
            })
        })
        .collect())
}

pub async fn list_downloads() -> Vec<ModelDownloadJob> {
    let reg = registry();
    let guard = reg.lock().await;
    guard.values().map(|e| e.job.clone()).collect()
}

pub async fn cancel_download(download_id: &str) -> bool {
    let reg = registry();
    let mut guard = reg.lock().await;
    if let Some(entry) = guard.get_mut(download_id) {
        entry.cancelled.store(true, Ordering::SeqCst);
        entry.job.status = DownloadStatus::Cancelled;
        true
    } else {
        false
    }
}

/// Starts a background HTTP Range resumable download into `~/.custos/models/<repo>/<file>.incomplete`
/// and atomically renames to `<file>.gguf` on completion (plus optional sibling `mmproj`).
pub async fn start_hf_download(
    repo_id: &str,
    rfilename: &str,
    mmproj_filename: Option<&str>,
) -> Result<ModelDownloadJob, String> {
    let base_dir = custos_models_dir().ok_or("Cannot resolve ~/.custos/models")?;
    let safe_repo = repo_id.replace(['/', '\\'], "__");
    let target_dir = base_dir.join(safe_repo);
    tokio::fs::create_dir_all(&target_dir)
        .await
        .map_err(|e| e.to_string())?;

    let leaf_name = PathBuf::from(rfilename)
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or("Invalid filename")?
        .to_string();
    let dest_path = target_dir.join(&leaf_name);
    let download_id = custos_contracts::new_id("hf");
    let cancelled = Arc::new(AtomicBool::new(false));
    let job = ModelDownloadJob {
        download_id: download_id.clone(),
        repo_id: repo_id.to_string(),
        file_name: leaf_name,
        destination_path: dest_path.to_string_lossy().into_owned(),
        bytes_downloaded: 0,
        total_bytes: None,
        status: DownloadStatus::Queued,
        error: None,
        paired_mmproj: mmproj_filename.map(str::to_string),
    };

    {
        let reg = registry();
        let mut guard = reg.lock().await;
        guard.insert(
            download_id.clone(),
            DownloadEntry {
                job: job.clone(),
                cancelled: cancelled.clone(),
            },
        );
    }

    let repo_owned = repo_id.to_string();
    let file_owned = rfilename.to_string();
    let mmproj_owned = mmproj_filename.map(str::to_string);
    let dl_id = download_id.clone();

    tokio::spawn(async move {
        let res = download_file_resumable(
            &dl_id,
            &repo_owned,
            &file_owned,
            &dest_path,
            cancelled.clone(),
        )
        .await;
        if res.is_ok() {
            if let Some(ref mp) = mmproj_owned {
                if let Some(mleaf) = PathBuf::from(mp).file_name().and_then(|s| s.to_str()) {
                    let mdst = target_dir.join(mleaf);
                    let _ =
                        download_file_resumable(&dl_id, &repo_owned, mp, &mdst, cancelled).await;
                }
            }
        }
        let reg = registry();
        let mut guard = reg.lock().await;
        if let Some(entry) = guard.get_mut(&dl_id) {
            match res {
                Ok(()) if !matches!(entry.job.status, DownloadStatus::Cancelled) => {
                    entry.job.status = DownloadStatus::Completed;
                }
                Err(err) if !matches!(entry.job.status, DownloadStatus::Cancelled) => {
                    entry.job.status = DownloadStatus::Failed;
                    entry.job.error = Some(err);
                }
                _ => {}
            }
        }
    });

    Ok(job)
}

async fn download_file_resumable(
    download_id: &str,
    repo_id: &str,
    rfilename: &str,
    dest_path: &PathBuf,
    cancelled: Arc<AtomicBool>,
) -> Result<(), String> {
    use futures::StreamExt;
    if dest_path.is_file() {
        return Ok(());
    }
    let incomplete_path = PathBuf::from(format!("{}.incomplete", dest_path.display()));
    let existing_len = tokio::fs::metadata(&incomplete_path)
        .await
        .map(|m| m.len())
        .unwrap_or(0);

    let url = format!("https://huggingface.co/{repo_id}/resolve/main/{rfilename}");
    let client = reqwest::Client::builder()
        .user_agent("Custos-HF-Downloader/1.0")
        .build()
        .map_err(|e| e.to_string())?;
    let mut req = client.get(&url);
    if existing_len > 0 {
        req = req.header(reqwest::header::RANGE, format!("bytes={existing_len}-"));
    }
    let resp = req
        .send()
        .await
        .map_err(|e| format!("Download request failed: {e}"))?;
    if !resp.status().is_success() && resp.status().as_u16() != 206 {
        return Err(format!("Download HTTP error {}", resp.status()));
    }
    let resume_offset = if resp.status().as_u16() == 206 {
        existing_len
    } else {
        0
    };
    let content_len = resp.content_length().map(|n| n + resume_offset);

    {
        let reg = registry();
        let mut guard = reg.lock().await;
        if let Some(entry) = guard.get_mut(download_id) {
            entry.job.status = DownloadStatus::Downloading;
            entry.job.bytes_downloaded = resume_offset;
            entry.job.total_bytes = content_len;
        }
    }

    let mut file = if resume_offset > 0 {
        tokio::fs::OpenOptions::new()
            .append(true)
            .create(true)
            .open(&incomplete_path)
            .await
            .map_err(|e| e.to_string())?
    } else {
        tokio::fs::File::create(&incomplete_path)
            .await
            .map_err(|e| e.to_string())?
    };

    let mut stream = resp.bytes_stream();
    let mut downloaded = resume_offset;
    let mut last_tick = std::time::Instant::now();

    while let Some(chunk_res) = stream.next().await {
        if cancelled.load(Ordering::SeqCst) {
            return Err("Cancelled by user".into());
        }
        let chunk = chunk_res.map_err(|e| e.to_string())?;
        file.write_all(&chunk).await.map_err(|e| e.to_string())?;
        downloaded += chunk.len() as u64;
        if last_tick.elapsed().as_millis() >= 250 {
            last_tick = std::time::Instant::now();
            let reg = registry();
            let mut guard = reg.lock().await;
            if let Some(entry) = guard.get_mut(download_id) {
                entry.job.bytes_downloaded = downloaded;
            }
        }
    }
    file.flush().await.map_err(|e| e.to_string())?;
    drop(file);
    tokio::fs::rename(&incomplete_path, dest_path)
        .await
        .map_err(|e| format!("Failed finalizing download: {e}"))?;

    let reg = registry();
    let mut guard = reg.lock().await;
    if let Some(entry) = guard.get_mut(download_id) {
        entry.job.bytes_downloaded = downloaded;
        entry.job.total_bytes.get_or_insert(downloaded);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recommends_unsloth_dynamic_xl_before_standard_q4() {
        let files = [
            "Qwen3-8B-Q8_0.gguf",
            "Qwen3-8B-Q4_K_M.gguf",
            "Qwen3-8B-UD-Q4_K_XL.gguf",
            "mmproj-F16.gguf",
        ];
        assert_eq!(
            recommend_quant_filename(&files).as_deref(),
            Some("Qwen3-8B-UD-Q4_K_XL.gguf")
        );
    }
}
