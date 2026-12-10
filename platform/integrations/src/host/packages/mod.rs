//! Host Package Management Adapters (downloading, verification, staging, local disk inventory, and bounded sidecar worker execution).

pub mod installer;
pub mod inventory;

use std::path::Path;
use std::time::Duration;

use custos_protocol::worker::{WorkerObservation, WorkerOperation};
use tokio::io::AsyncWriteExt;

/// Spawns `custos-worker` in an isolated process group (`setpgid(0)` on Unix, `kill_on_drop(true)`),
/// delivers one JSON `WorkerOperation` on stdin, and reaps 100% of worker RSS immediately on exit.
pub async fn run_worker_operation(
    binary: &Path,
    op: &WorkerOperation,
    timeout: Duration,
) -> Result<WorkerObservation, String> {
    let payload = serde_json::to_vec(op).map_err(|e| format!("Serialize worker op: {e}"))?;

    let mut cmd = tokio::process::Command::new(binary);
    cmd.stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null())
        .env_clear()
        .kill_on_drop(true);
    #[cfg(unix)]
    cmd.process_group(0);

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed spawning worker '{}': {e}", binary.display()))?;

    if let Some(mut stdin) = child.stdin.take() {
        stdin
            .write_all(&payload)
            .await
            .map_err(|e| format!("Failed writing worker stdin: {e}"))?;
        let _ = stdin.shutdown().await;
    }

    let output = tokio::time::timeout(timeout, child.wait_with_output())
        .await
        .map_err(|_| format!("Worker '{}' timed out after {:?}", op.component_id, timeout))?
        .map_err(|e| format!("Worker '{}' execution error: {e}", op.component_id))?;

    if !output.status.success() && output.stdout.is_empty() {
        return Err(format!(
            "Worker '{}' exited with status {}",
            op.component_id, output.status
        ));
    }

    serde_json::from_slice::<WorkerObservation>(&output.stdout)
        .map_err(|e| format!("Malformed worker observation JSON: {e}"))
}
