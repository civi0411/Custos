//! Cross-platform GPU telemetry collection (Apple Silicon IORegistry, NVIDIA nvidia-smi, Windows WMI).

use super::host_metrics::{GpuDeviceMetric, GpuMemoryKind, GpuTelemetry, TelemetryStatus};
use std::collections::{HashMap, HashSet};
use std::process::Command;
use std::sync::Mutex;
#[cfg(target_os = "macos")]
use std::sync::OnceLock;
use std::time::{Duration, Instant};

const GPU_CACHE_TTL: Duration = Duration::from_secs(60);
static GPU_TELEMETRY_CACHE: Mutex<Option<(Instant, GpuTelemetry)>> = Mutex::new(None);
#[cfg(target_os = "macos")]
static APPLE_CPU_BRAND_STRING: OnceLock<String> = OnceLock::new();

pub fn collect_gpu_telemetry(
    own_pids: &HashSet<u32>,
    system_total_memory_mb: Option<u64>,
) -> GpuTelemetry {
    collect_gpu_telemetry_with_options(own_pids, system_total_memory_mb, false)
}

pub fn collect_gpu_telemetry_with_options(
    own_pids: &HashSet<u32>,
    system_total_memory_mb: Option<u64>,
    force_refresh: bool,
) -> GpuTelemetry {
    if !force_refresh {
        let guard = match GPU_TELEMETRY_CACHE.lock() {
            Ok(g) => g,
            Err(p) => p.into_inner(),
        };
        if let Some((cached_at, ref snapshot)) = *guard {
            if cached_at.elapsed() < GPU_CACHE_TTL {
                return snapshot.clone();
            }
        }
    }

    let telemetry = collect_gpu_telemetry_uncached(own_pids, system_total_memory_mb);
    let mut guard = match GPU_TELEMETRY_CACHE.lock() {
        Ok(g) => g,
        Err(p) => p.into_inner(),
    };
    *guard = Some((Instant::now(), telemetry.clone()));
    telemetry
}

fn collect_gpu_telemetry_uncached(
    own_pids: &HashSet<u32>,
    #[cfg_attr(not(target_os = "macos"), allow(unused_variables))] system_total_memory_mb: Option<
        u64,
    >,
) -> GpuTelemetry {
    #[cfg(target_os = "macos")]
    if let Some(telemetry) = collect_apple_gpu_telemetry(system_total_memory_mb) {
        return telemetry;
    }

    if let Some(nvidia) = collect_nvidia_gpu_telemetry(own_pids) {
        return nvidia;
    }

    #[cfg(target_os = "windows")]
    if let Some(win_gpu) = collect_windows_wmi_gpu_telemetry() {
        return win_gpu;
    }

    GpuTelemetry {
        status: TelemetryStatus::Unsupported,
        source: None,
        message: Some("Running on CPU — no dedicated GPU telemetry provider detected.".to_string()),
        devices: Vec::new(),
    }
}

fn collect_nvidia_gpu_telemetry(own_pids: &HashSet<u32>) -> Option<GpuTelemetry> {
    let output = match Command::new("nvidia-smi")
        .args([
            "--query-gpu=index,uuid,name,utilization.gpu,memory.used,memory.total",
            "--format=csv,noheader,nounits",
        ])
        .output()
    {
        Ok(output) if output.status.success() => output,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return None,
        Ok(output) => {
            return Some(GpuTelemetry {
                status: TelemetryStatus::Error,
                source: Some("nvidia-smi".to_string()),
                message: Some(String::from_utf8_lossy(&output.stderr).trim().to_string()),
                devices: Vec::new(),
            });
        }
        Err(error) => {
            return Some(GpuTelemetry {
                status: TelemetryStatus::Error,
                source: Some("nvidia-smi".to_string()),
                message: Some(error.to_string()),
                devices: Vec::new(),
            });
        }
    };

    let stdout = String::from_utf8_lossy(&output.stdout);
    let rows: Vec<_> = stdout
        .lines()
        .filter(|line| !line.trim().is_empty())
        .collect();
    if rows.is_empty() {
        return Some(GpuTelemetry {
            status: TelemetryStatus::Unavailable,
            source: Some("nvidia-smi".to_string()),
            message: Some("No NVIDIA GPU device was reported.".to_string()),
            devices: Vec::new(),
        });
    }

    let process_memory = Command::new("nvidia-smi")
        .args([
            "--query-compute-apps=gpu_uuid,pid,used_gpu_memory",
            "--format=csv,noheader,nounits",
        ])
        .output()
        .ok()
        .filter(|output| output.status.success())
        .and_then(|output| {
            let mut memory_by_gpu: HashMap<String, u64> = HashMap::new();
            let output = String::from_utf8_lossy(&output.stdout);
            if output.trim().is_empty() || output.contains("No running processes found") {
                return Some(memory_by_gpu);
            }
            let mut complete = true;
            for line in output.lines().filter(|line| !line.trim().is_empty()) {
                let cells: Vec<_> = line.splitn(3, ',').map(str::trim).collect();
                if cells.len() != 3 {
                    complete = false;
                    continue;
                }
                let Ok(pid) = cells[1].parse::<u32>() else {
                    complete = false;
                    continue;
                };
                let Ok(memory_mb) = cells[2].parse::<u64>() else {
                    complete = false;
                    continue;
                };
                if own_pids.contains(&pid) {
                    *memory_by_gpu.entry(cells[0].to_string()).or_default() += memory_mb;
                }
            }
            complete.then_some(memory_by_gpu)
        });

    let mut devices = Vec::new();
    for line in rows {
        let cells: Vec<_> = line.splitn(6, ',').map(str::trim).collect();
        if cells.len() != 6 {
            continue;
        }
        devices.push(GpuDeviceMetric {
            device_index: cells[0].to_string(),
            device_uuid: cells[1].to_string(),
            name: cells[2].to_string(),
            device_utilization_percent: cells[3]
                .parse::<f64>()
                .ok()
                .filter(|value| value.is_finite() && (0.0..=100.0).contains(value)),
            device_memory_kind: GpuMemoryKind::Dedicated,
            device_memory_used_mb: cells[4].parse().ok(),
            device_memory_total_mb: cells[5].parse().ok(),
            custos_compute_memory_used_mb: process_memory
                .as_ref()
                .map(|by_gpu| by_gpu.get(cells[1]).copied().unwrap_or(0)),
        });
    }

    if devices.is_empty() {
        return Some(GpuTelemetry {
            status: TelemetryStatus::Error,
            source: Some("nvidia-smi".to_string()),
            message: Some("GPU data was returned in an unrecognized format.".to_string()),
            devices,
        });
    }

    Some(GpuTelemetry {
        status: TelemetryStatus::Available,
        source: Some("NVIDIA".to_string()),
        message: if process_memory.is_none() {
            Some("Device VRAM shown across all apps.".to_string())
        } else {
            None
        },
        devices,
    })
}

#[cfg(target_os = "windows")]
fn collect_windows_wmi_gpu_telemetry() -> Option<GpuTelemetry> {
    let out = Command::new("powershell")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "Get-CimInstance Win32_VideoController | Select-Object -Property Name,AdapterRAM | ConvertTo-Json -Compress",
        ])
        .output()
        .ok()
        .filter(|o| o.status.success())?;
    let val: serde_json::Value = serde_json::from_slice(&out.stdout).ok()?;
    let items: Vec<&serde_json::Value> = match &val {
        serde_json::Value::Array(arr) => arr.iter().collect(),
        obj @ serde_json::Value::Object(_) => vec![obj],
        _ => return None,
    };
    let mut devices = Vec::new();
    for (idx, item) in items.into_iter().enumerate() {
        let Some(name) = item.get("Name").and_then(|v| v.as_str()) else {
            continue;
        };
        let vram_mb = item
            .get("AdapterRAM")
            .and_then(|v| v.as_u64())
            .filter(|b| *b > 0)
            .map(|b| b / (1024 * 1024));
        devices.push(GpuDeviceMetric {
            device_index: idx.to_string(),
            device_uuid: format!("win-gpu-{idx}"),
            name: name.trim().to_string(),
            device_utilization_percent: None,
            device_memory_kind: GpuMemoryKind::Unknown,
            device_memory_used_mb: None,
            device_memory_total_mb: vram_mb,
            custos_compute_memory_used_mb: None,
        });
    }
    if devices.is_empty() {
        return None;
    }
    Some(GpuTelemetry {
        status: TelemetryStatus::Available,
        source: Some("Windows Display Adapter".to_string()),
        message: Some(
            "Detected graphics adapter (install NVIDIA tools for live utilization %).".to_string(),
        ),
        devices,
    })
}

#[cfg(target_os = "macos")]
fn collect_apple_gpu_telemetry(system_total_memory_mb: Option<u64>) -> Option<GpuTelemetry> {
    let output = match Command::new("ioreg")
        .args(["-r", "-c", "IOAccelerator", "-d", "1", "-l", "-w0"])
        .output()
    {
        Ok(output) => output,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return None,
        Err(error) => {
            return Some(GpuTelemetry {
                status: TelemetryStatus::Error,
                source: Some("ioreg".to_string()),
                message: Some(error.to_string()),
                devices: Vec::new(),
            });
        }
    };
    if !output.status.success() {
        return Some(GpuTelemetry {
            status: TelemetryStatus::Error,
            source: Some("ioreg".to_string()),
            message: Some(String::from_utf8_lossy(&output.stderr).trim().to_string()),
            devices: Vec::new(),
        });
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let name = APPLE_CPU_BRAND_STRING.get_or_init(|| {
        Command::new("sysctl")
            .args(["-n", "machdep.cpu.brand_string"])
            .output()
            .ok()
            .filter(|output| output.status.success())
            .and_then(|output| String::from_utf8(output.stdout).ok())
            .map(|name| name.trim().to_string())
            .filter(|name| !name.is_empty())
            .unwrap_or_else(|| "Apple GPU".to_string())
    });
    let devices = parse_apple_gpu_statistics(&stdout, name, system_total_memory_mb);
    Some(if devices.is_empty() {
        GpuTelemetry {
            status: TelemetryStatus::Unavailable,
            source: Some("Apple Metal".to_string()),
            message: Some(
                "Apple GPU statistics were not reported by this macOS version.".to_string(),
            ),
            devices,
        }
    } else {
        GpuTelemetry {
            status: TelemetryStatus::Available,
            source: Some("Apple Metal (Unified)".to_string()),
            message: Some(
                "Unified GPU load & shared memory across macOS applications.".to_string(),
            ),
            devices,
        }
    })
}

#[cfg(target_os = "macos")]
pub fn parse_apple_gpu_statistics(
    output: &str,
    device_name: &str,
    system_total_memory_mb: Option<u64>,
) -> Vec<GpuDeviceMetric> {
    output
        .lines()
        .filter(|line| line.contains("\"PerformanceStatistics\" = {"))
        .filter_map(|line| {
            let utilization = parse_ioreg_number(line, "Device Utilization %")
                .map(|value| value as f64)
                .filter(|value| value.is_finite() && (0.0..=100.0).contains(value));
            let memory_mb =
                parse_ioreg_number(line, "In use system memory").map(|bytes| bytes / (1024 * 1024));
            if utilization.is_none() && memory_mb.is_none() {
                return None;
            }
            Some(GpuDeviceMetric {
                device_index: String::new(),
                device_uuid: String::new(),
                name: device_name.to_string(),
                device_utilization_percent: utilization,
                device_memory_kind: GpuMemoryKind::Shared,
                device_memory_used_mb: memory_mb,
                device_memory_total_mb: system_total_memory_mb,
                custos_compute_memory_used_mb: None,
            })
        })
        .enumerate()
        .map(|(index, mut device)| {
            device.device_index = index.to_string();
            device.device_uuid = format!("apple-gpu-{index}");
            if index > 0 {
                device.name = format!("{} GPU {}", device.name, index + 1);
            }
            device
        })
        .collect()
}

#[cfg(target_os = "macos")]
fn parse_ioreg_number(line: &str, key: &str) -> Option<u64> {
    let marker = format!("\"{key}\"=");
    let value = line.split_once(&marker)?.1;
    let digits: String = value.chars().take_while(char::is_ascii_digit).collect();
    digits.parse().ok()
}

#[cfg(test)]
mod tests {
    #[cfg(target_os = "macos")]
    use super::parse_apple_gpu_statistics;

    #[cfg(target_os = "macos")]
    #[test]
    fn parses_system_wide_apple_gpu_load_and_shared_memory_without_custos_attribution() {
        let output = r#"  "PerformanceStatistics" = {"In use system memory (driver)"=0,"Device Utilization %"=84,"In use system memory"=4294967296}"#;
        let devices = parse_apple_gpu_statistics(output, "Apple M2 Pro", Some(32768));
        assert_eq!(devices.len(), 1);
        assert_eq!(devices[0].device_utilization_percent, Some(84.0));
        assert_eq!(devices[0].device_memory_used_mb, Some(4096));
        assert_eq!(devices[0].device_memory_total_mb, Some(32768));
        assert!(devices[0].custos_compute_memory_used_mb.is_none());
    }
}
