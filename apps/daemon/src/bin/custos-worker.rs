//! Custos optional worker binary — receives one operation via stdin, returns bounded output via stdout.
//! Zero access to Host SQLite, zero access to Vault. Bounded standard I/O execution.

#[path = "custos_worker_mod/keeper.rs"]
mod worker_keeper;

use custos_protocol::worker::{WorkerObservation, WorkerOperation};
use std::io::{self, Read, Write};
use std::time::Instant;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = std::env::args().collect();
    if args.get(1).map(String::as_str) == Some("--protocol-version") {
        println!("{}", custos_protocol::keeper::KEEPER_PROTOCOL);
        return Ok(());
    }
    if args.get(1).map(String::as_str) == Some("keep") {
        let dir = args.get(2).ok_or("Usage: custos-worker keep <keep_dir>")?;
        return worker_keeper::run_keeper(std::path::Path::new(dir));
    }
    if args.get(1).map(String::as_str) == Some("execute-recipe") {
        let dir = resolve_execute_recipe_dir(&args[2..])?;
        return worker_keeper::run_execute_recipe(&dir);
    }
    let start = Instant::now();
    const MAX_WORKER_STDIN_BYTES: u64 = 16 * 1024 * 1024;
    let mut stdin_buf = Vec::new();
    io::stdin()
        .take(MAX_WORKER_STDIN_BYTES + 1)
        .read_to_end(&mut stdin_buf)?;
    if stdin_buf.len() as u64 > MAX_WORKER_STDIN_BYTES {
        let obs = WorkerObservation::failure(
            "payload_too_large",
            "Worker stdin exceeded 16 MiB limit",
            0,
        );
        let out = serde_json::to_vec(&obs)?;
        io::stdout().write_all(&out)?;
        return Ok(());
    }

    if stdin_buf.is_empty() {
        let obs = WorkerObservation::failure("empty", "No operation received on stdin", 0);
        let out = serde_json::to_vec(&obs)?;
        io::stdout().write_all(&out)?;
        return Ok(());
    }

    let op: WorkerOperation = match serde_json::from_slice(&stdin_buf) {
        Ok(op) => op,
        Err(e) => {
            let obs = WorkerObservation::failure("malformed", format!("JSON parse error: {e}"), 0);
            let out = serde_json::to_vec(&obs)?;
            io::stdout().write_all(&out)?;
            return Ok(());
        }
    };

    // Execute requested domain operation without DB/vault access
    let obs = match op.operation_kind.as_str() {
        "ping" | "healthcheck" => {
            let wall_ms = start.elapsed().as_millis() as u64;
            WorkerObservation::success(
                &op.operation_id,
                serde_json::json!({
                    "status": "healthy",
                    "component_id": op.component_id,
                    "version": op.version,
                }),
                wall_ms,
                0,
            )
        }
        "echo" => {
            let wall_ms = start.elapsed().as_millis() as u64;
            WorkerObservation::success(&op.operation_id, op.payload.clone(), wall_ms, 0)
        }
        "quant.columnar_backtest_scan" => {
            use base64::Engine as _;
            let close_col = op
                .payload
                .get("close_column")
                .and_then(|v| v.as_str())
                .unwrap_or("close");
            let signal_col = op
                .payload
                .get("signal_column")
                .and_then(|v| v.as_str())
                .unwrap_or("signal");
            let periods_per_year = op
                .payload
                .get("periods_per_year")
                .and_then(|v| v.as_f64())
                .unwrap_or(252.0);
            let frame_res = if let Some(path) = op.payload.get("ccf1_path").and_then(|v| v.as_str())
            {
                std::fs::read(path)
                    .map_err(|e| format!("Failed reading CCF1 file '{path}': {e}"))
                    .and_then(|bytes| {
                        custos_contracts::pipeline::ColumnarFrame::decode_ccf1(&bytes)
                            .map_err(|e| e.to_string())
                    })
            } else if let Some(b64) = op.payload.get("ccf1_base64").and_then(|v| v.as_str()) {
                base64::engine::general_purpose::STANDARD
                    .decode(b64)
                    .map_err(|e| format!("Invalid base64 CCF1 payload: {e}"))
                    .and_then(|bytes| {
                        custos_contracts::pipeline::ColumnarFrame::decode_ccf1(&bytes)
                            .map_err(|e| e.to_string())
                    })
            } else {
                serde_json::from_value::<custos_contracts::pipeline::ColumnarFrame>(
                    op.payload.get("frame").cloned().unwrap_or_default(),
                )
                .map_err(|e| format!("Missing 'ccf1_path', 'ccf1_base64', or 'frame': {e}"))
            };
            let wall_ms = start.elapsed().as_millis() as u64;
            match frame_res.and_then(|f| {
                f.vectorized_backtest_and_ic(close_col, signal_col, periods_per_year)
                    .map_err(|e| e.to_string())
            }) {
                Ok(summary) => WorkerObservation::success(
                    &op.operation_id,
                    serde_json::to_value(summary).unwrap_or_default(),
                    start.elapsed().as_millis() as u64,
                    0,
                ),
                Err(err) => WorkerObservation::failure(&op.operation_id, err, wall_ms),
            }
        }
        "research.vector_topk_search" => {
            use base64::Engine as _;
            let top_k = op
                .payload
                .get("top_k")
                .and_then(|v| v.as_u64())
                .unwrap_or(5) as usize;
            let query: Vec<f32> = op
                .payload
                .get("query")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|x| x.as_f64().map(|f| f as f32))
                        .collect()
                })
                .unwrap_or_default();
            let decode_bytes =
                |bytes: &[u8]| -> Result<custos_contracts::pipeline::DenseVectorIndex, String> {
                    if bytes.starts_with(b"RVI2") {
                        custos_contracts::pipeline::DenseVectorIndex::decode_rvi2_sq8(bytes)
                            .map(|(idx, _)| idx)
                            .map_err(|e| e.to_string())
                    } else {
                        custos_contracts::pipeline::DenseVectorIndex::decode_cvi1(bytes)
                            .map_err(|e| e.to_string())
                    }
                };
            let idx_res = if let Some(path) = op.payload.get("cvi1_path").and_then(|v| v.as_str()) {
                std::fs::read(path)
                    .map_err(|e| format!("Failed reading CVI1/RVI2 file '{path}': {e}"))
                    .and_then(|bytes| decode_bytes(&bytes))
            } else if let Some(b64) = op.payload.get("cvi1_base64").and_then(|v| v.as_str()) {
                base64::engine::general_purpose::STANDARD
                    .decode(b64)
                    .map_err(|e| format!("Invalid base64 CVI1/RVI2 payload: {e}"))
                    .and_then(|bytes| decode_bytes(&bytes))
            } else {
                serde_json::from_value::<custos_contracts::pipeline::DenseVectorIndex>(
                    op.payload.get("index").cloned().unwrap_or_default(),
                )
                .map_err(|e| format!("Missing 'cvi1_path', 'cvi1_base64', or 'index': {e}"))
            };
            let wall_ms = start.elapsed().as_millis() as u64;
            match idx_res.and_then(|idx| idx.search_top_k(&query, top_k).map_err(|e| e.to_string()))
            {
                Ok(hits) => WorkerObservation::success(
                    &op.operation_id,
                    serde_json::json!({ "hits": hits }),
                    start.elapsed().as_millis() as u64,
                    0,
                ),
                Err(err) => WorkerObservation::failure(&op.operation_id, err, wall_ms),
            }
        }
        other => {
            let wall_ms = start.elapsed().as_millis() as u64;
            WorkerObservation::failure(
                &op.operation_id,
                format!("Unsupported worker operation kind: {other}"),
                wall_ms,
            )
        }
    };

    let out = serde_json::to_vec(&obs)?;
    io::stdout().write_all(&out)?;
    io::stdout().flush()?;
    Ok(())
}

fn is_safe_worker_id(raw: &str) -> bool {
    !raw.is_empty()
        && raw.len() <= 128
        && raw
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn resolve_execute_recipe_dir(args: &[String]) -> Result<std::path::PathBuf, String> {
    if args.is_empty() {
        return Err(
            "Usage: custos-worker execute-recipe <run_dir> | --attempt-id <id> [--recipe-id <id>]"
                .into(),
        );
    }
    if !args[0].starts_with('-') {
        return Ok(std::path::PathBuf::from(&args[0]));
    }
    let mut attempt_id: Option<&str> = None;
    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "--run-dir" => {
                let dir = args
                    .get(i + 1)
                    .ok_or_else(|| "Missing value for --run-dir".to_string())?;
                return Ok(std::path::PathBuf::from(dir));
            }
            "--attempt-id" => {
                let id = args
                    .get(i + 1)
                    .ok_or_else(|| "Missing value for --attempt-id".to_string())?;
                if !is_safe_worker_id(id) {
                    return Err(format!("Unsafe --attempt-id value: '{id}'"));
                }
                attempt_id = Some(id.as_str());
                i += 2;
            }
            "--recipe-id" => {
                let rid = args
                    .get(i + 1)
                    .ok_or_else(|| "Missing value for --recipe-id".to_string())?;
                if !is_safe_worker_id(rid) {
                    return Err(format!("Unsafe --recipe-id value: '{rid}'"));
                }
                i += 2;
            }
            other => {
                return Err(format!(
                    "Unknown execute-recipe flag '{other}' (expected <run_dir>, --run-dir, --attempt-id, --recipe-id)"
                ));
            }
        }
    }
    let id = attempt_id.ok_or_else(|| "Missing --attempt-id or <run_dir>".to_string())?;
    Ok(std::path::PathBuf::from("/tmp/custos/runs").join(id))
}

#[cfg(test)]
mod worker_cli_tests {
    use super::*;

    #[test]
    fn resolve_execute_recipe_dir_supports_positional_and_flags() {
        assert_eq!(
            resolve_execute_recipe_dir(&["/tmp/custom/r1".into()]).unwrap(),
            std::path::PathBuf::from("/tmp/custom/r1")
        );
        assert_eq!(
            resolve_execute_recipe_dir(&[
                "--attempt-id".into(),
                "att_123-abc".into(),
                "--recipe-id".into(),
                "rec_99".into(),
            ])
            .unwrap(),
            std::path::PathBuf::from("/tmp/custos/runs/att_123-abc")
        );
        assert!(resolve_execute_recipe_dir(&[
            "--attempt-id".into(),
            "../evil;rm -rf /".into(),
        ])
        .is_err());
    }
}
