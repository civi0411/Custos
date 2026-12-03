//! Host OS process, memory, and listening-port telemetry adapter (`ps`, `sysctl`, `lsof`).

use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashMap, HashSet};
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProcessGroupMetric {
    pub id: String,
    pub name: String,
    pub command: String,
    pub kind: String,
    pub pid: u32,
    pub memory_mb: f64,
    pub cpu_percent: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TelemetryStatus {
    Available,
    Unsupported,
    Unavailable,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GpuMemoryKind {
    Dedicated,
    Shared,
    Unknown,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GpuDeviceMetric {
    pub device_index: String,
    pub device_uuid: String,
    pub name: String,
    /// Utilization of the whole device, not just Custos processes.
    pub device_utilization_percent: Option<f64>,
    pub device_memory_kind: GpuMemoryKind,
    pub device_memory_used_mb: Option<u64>,
    pub device_memory_total_mb: Option<u64>,
    /// Memory attributed to Custos compute processes reported by the provider.
    pub custos_compute_memory_used_mb: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GpuTelemetry {
    pub status: TelemetryStatus,
    pub source: Option<String>,
    pub message: Option<String>,
    pub devices: Vec<GpuDeviceMetric>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ResourceMetrics {
    pub schema_version: u8,
    pub collected_at_unix_ms: u64,
    /// CPU and memory values cover the Custos process tree, not the whole host.
    pub scope: String,
    pub cpu_percent: Option<f64>,
    pub cpu_status: TelemetryStatus,
    pub memory_resident_mb: Option<f64>,
    pub memory_status: TelemetryStatus,
    pub system_total_memory_mb: Option<u64>,
    pub process_source: Option<String>,
    pub processes: Vec<ProcessGroupMetric>,
    pub gpus: GpuTelemetry,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ListeningPortMetric {
    pub port: u16,
    pub pid: u32,
    pub command: String,
    pub public: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SystemTelemetrySnapshot {
    pub resources: ResourceMetrics,
    pub active_ports: Vec<u16>,
    pub listening_ports: Vec<ListeningPortMetric>,
}

struct RawProcessEntry {
    pid: u32,
    ppid: u32,
    rss_kb: f64,
    cpu: Option<f64>,
    comm: String,
}

/// Collects host CPU/RAM process metrics and listening TCP ports scoped to the Custos process tree.
pub fn collect_system_telemetry() -> SystemTelemetrySnapshot {
    let mut process_groups: Vec<ProcessGroupMetric> = Vec::new();
    let mut own_pids = HashSet::new();
    let mut all_processes: Vec<RawProcessEntry> = Vec::new();

    if let Some(out) = Command::new("ps")
        .args(["-A", "-o", "pid=,ppid=,rss=,%cpu=,comm="])
        .output()
        .ok()
        .filter(|output| output.status.success())
        .and_then(|out| String::from_utf8(out.stdout).ok())
    {
        for line in out.lines() {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            let parts: Vec<&str> = trimmed.split_whitespace().collect();
            if parts.len() >= 5 {
                if let (Ok(pid), Ok(ppid), Ok(rss)) = (
                    parts[0].parse::<u32>(),
                    parts[1].parse::<u32>(),
                    parts[2].parse::<f64>(),
                ) {
                    let cpu = parts[3]
                        .parse::<f64>()
                        .ok()
                        .filter(|value| value.is_finite() && *value >= 0.0);
                    if !rss.is_finite() || rss < 0.0 {
                        continue;
                    }
                    let comm = parts[4..].join(" ");
                    all_processes.push(RawProcessEntry {
                        pid,
                        ppid,
                        rss_kb: rss,
                        cpu,
                        comm,
                    });
                }
            }
        }
    }

    let daemon_pid = std::process::id();
    let mut root_pids = HashSet::new();
    root_pids.insert(daemon_pid);

    for p in &all_processes {
        if p.comm.to_lowercase().contains("custos") {
            root_pids.insert(p.pid);
        }
    }

    let mut children_map: HashMap<u32, Vec<u32>> = HashMap::new();
    for p in &all_processes {
        children_map.entry(p.ppid).or_default().push(p.pid);
    }

    let mut frontier: Vec<u32> = root_pids.iter().copied().collect();
    while let Some(pid) = frontier.pop() {
        if own_pids.insert(pid) {
            if let Some(kids) = children_map.get(&pid) {
                for &kid in kids {
                    if !own_pids.contains(&kid) {
                        frontier.push(kid);
                    }
                }
            }
        }
    }

    let mut total_kb: f64 = 0.0;
    for p in &all_processes {
        if own_pids.contains(&p.pid) {
            total_kb += p.rss_kb;
            let mb = ((p.rss_kb / 1024.0) * 10.0).round() / 10.0;
            let lower = p.comm.to_lowercase();
            let (id, name, kind) = if lower.contains("custos-daemon") {
                ("daemon", "Custos Daemon (Core Engine)", "daemon")
            } else if lower.contains("custos-app-desktop") {
                ("desktop", "Custos Desktop (GUI Studio)", "app")
            } else if lower.contains("zsh") || lower.contains("bash") || lower.contains("fish") {
                ("terminal", "Interactive Terminal Shell", "terminal")
            } else {
                ("worker", "Custos Worker Process", "worker")
            };

            process_groups.push(ProcessGroupMetric {
                id: id.to_string(),
                name: name.to_string(),
                command: p.comm.clone(),
                kind: kind.to_string(),
                pid: p.pid,
                memory_mb: mb,
                cpu_percent: p.cpu,
            });
        }
    }

    let memory_resident_mb = if total_kb == 0.0 {
        let pid = std::process::id();
        let rss_kb = Command::new("ps")
            .args(["-o", "rss=", "-p", &pid.to_string()])
            .output()
            .ok()
            .filter(|output| output.status.success())
            .and_then(|out| String::from_utf8(out.stdout).ok())
            .and_then(|s| s.trim().parse::<f64>().ok())
            .filter(|rss| rss.is_finite() && *rss > 0.0);
        rss_kb.map(|rss| {
            let mb = ((rss / 1024.0) * 10.0).round() / 10.0;
            process_groups.push(ProcessGroupMetric {
                id: "daemon".to_string(),
                name: "Custos Daemon (Core Engine)".to_string(),
                command: "custos-daemon".to_string(),
                kind: "daemon".to_string(),
                pid,
                memory_mb: mb,
                cpu_percent: None,
            });
            mb
        })
    } else {
        Some(((total_kb / 1024.0) * 10.0).round() / 10.0)
    };

    let cpu_percent = if process_groups.is_empty() {
        None
    } else {
        process_groups.iter().try_fold(0.0, |total, process| {
            process.cpu_percent.map(|cpu| total + cpu)
        })
    };
    let cpu_status = if cpu_percent.is_some() {
        TelemetryStatus::Available
    } else {
        TelemetryStatus::Unavailable
    };
    let memory_status = if memory_resident_mb.is_some() {
        TelemetryStatus::Available
    } else {
        TelemetryStatus::Unavailable
    };

    process_groups.sort_by(|a, b| {
        b.memory_mb
            .partial_cmp(&a.memory_mb)
            .unwrap_or(std::cmp::Ordering::Equal)
    });

    let system_total_memory_mb: Option<u64> = {
        #[cfg(target_os = "macos")]
        {
            Command::new("sysctl")
                .args(["-n", "hw.memsize"])
                .output()
                .ok()
                .and_then(|out| String::from_utf8(out.stdout).ok())
                .and_then(|s| s.trim().parse::<u64>().ok())
                .map(|bytes| bytes / (1024 * 1024))
        }
        #[cfg(not(target_os = "macos"))]
        {
            None
        }
    };

    let mut listening_ports: Vec<ListeningPortMetric> = Vec::new();
    let mut active_ports_set: BTreeSet<u16> = BTreeSet::new();

    if let Some(out) = Command::new("lsof")
        .args(["-nP", "-iTCP", "-sTCP:LISTEN", "-F", "pcn"])
        .output()
        .ok()
        .and_then(|out| String::from_utf8(out.stdout).ok())
    {
        let mut current_pid = 0u32;
        let mut current_cmd = String::new();

        for line in out.lines() {
            if line.len() >= 2 {
                let tag = &line[..1];
                let rest = &line[1..];
                match tag {
                    "p" => current_pid = rest.parse().unwrap_or(0),
                    "c" => current_cmd = rest.to_string(),
                    "n" if own_pids.contains(&current_pid) => {
                        if let Some((host, port_str)) = rest.rsplit_once(':') {
                            if let Ok(port) = port_str.parse::<u16>() {
                                let is_public = !(host.starts_with("127.")
                                    || host == "[::1]"
                                    || host == "localhost");
                                if active_ports_set.insert(port) {
                                    listening_ports.push(ListeningPortMetric {
                                        port,
                                        pid: current_pid,
                                        command: current_cmd.clone(),
                                        public: is_public,
                                    });
                                }
                            }
                        }
                    }
                    _ => {}
                }
            }
        }
    }

    let gpus = collect_gpu_telemetry(&own_pids);
    let collected_at_unix_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis().min(u64::MAX as u128) as u64)
        .unwrap_or_default();

    SystemTelemetrySnapshot {
        resources: ResourceMetrics {
            schema_version: 1,
            collected_at_unix_ms,
            scope: "custos_process_tree".to_string(),
            cpu_percent,
            cpu_status,
            memory_resident_mb,
            memory_status,
            system_total_memory_mb,
            process_source: if process_groups.is_empty() {
                None
            } else {
                Some("ps".to_string())
            },
            processes: process_groups,
            gpus,
        },
        active_ports: active_ports_set.into_iter().collect(),
        listening_ports,
    }
}

fn collect_gpu_telemetry(own_pids: &HashSet<u32>) -> GpuTelemetry {
    #[cfg(target_os = "macos")]
    if let Some(telemetry) = collect_apple_gpu_telemetry() {
        return telemetry;
    }

    let output = match Command::new("nvidia-smi")
        .args([
            "--query-gpu=index,uuid,name,utilization.gpu,memory.used,memory.total",
            "--format=csv,noheader,nounits",
        ])
        .output()
    {
        Ok(output) if output.status.success() => output,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return GpuTelemetry {
                status: TelemetryStatus::Unsupported,
                source: None,
                message: Some("No supported GPU telemetry provider is installed.".to_string()),
                devices: Vec::new(),
            };
        }
        Ok(output) => {
            return GpuTelemetry {
                status: TelemetryStatus::Error,
                source: Some("nvidia-smi".to_string()),
                message: Some(String::from_utf8_lossy(&output.stderr).trim().to_string()),
                devices: Vec::new(),
            };
        }
        Err(error) => {
            return GpuTelemetry {
                status: TelemetryStatus::Error,
                source: Some("nvidia-smi".to_string()),
                message: Some(error.to_string()),
                devices: Vec::new(),
            };
        }
    };

    let stdout = String::from_utf8_lossy(&output.stdout);
    let rows: Vec<_> = stdout
        .lines()
        .filter(|line| !line.trim().is_empty())
        .collect();
    if rows.is_empty() {
        return GpuTelemetry {
            status: TelemetryStatus::Unavailable,
            source: Some("nvidia-smi".to_string()),
            message: Some("No NVIDIA GPU device was reported.".to_string()),
            devices: Vec::new(),
        };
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
        return GpuTelemetry {
            status: TelemetryStatus::Error,
            source: Some("nvidia-smi".to_string()),
            message: Some("GPU data was returned in an unrecognized format.".to_string()),
            devices,
        };
    }

    GpuTelemetry {
        status: TelemetryStatus::Available,
        source: Some("nvidia-smi".to_string()),
        message: if process_memory.is_none() {
            Some(
                "Device metrics are available; Custos process VRAM attribution is unavailable."
                    .to_string(),
            )
        } else {
            None
        },
        devices,
    }
}

#[cfg(target_os = "macos")]
fn collect_apple_gpu_telemetry() -> Option<GpuTelemetry> {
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
    let name = Command::new("sysctl")
        .args(["-n", "machdep.cpu.brand_string"])
        .output()
        .ok()
        .filter(|output| output.status.success())
        .and_then(|output| String::from_utf8(output.stdout).ok())
        .map(|name| name.trim().to_string())
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| "Apple GPU".to_string());
    let devices = parse_apple_gpu_statistics(&stdout, &name);
    Some(if devices.is_empty() {
        GpuTelemetry {
            status: TelemetryStatus::Unavailable,
            source: Some("ioreg".to_string()),
            message: Some(
                "Apple GPU statistics were not reported by this macOS version.".to_string(),
            ),
            devices,
        }
    } else {
        GpuTelemetry {
            status: TelemetryStatus::Available,
            source: Some("IORegistry (Apple GPU)".to_string()),
            message: Some("GPU load and shared memory are system-wide. Custos per-process GPU time requires elevated powermetrics access on supported hardware.".to_string()),
            devices,
        }
    })
}

#[cfg(target_os = "macos")]
fn parse_apple_gpu_statistics(output: &str, device_name: &str) -> Vec<GpuDeviceMetric> {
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
                device_memory_total_mb: None,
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
        let devices = parse_apple_gpu_statistics(output, "Apple M2 Pro");
        assert_eq!(devices.len(), 1);
        assert_eq!(devices[0].device_utilization_percent, Some(84.0));
        assert_eq!(devices[0].device_memory_used_mb, Some(4096));
        assert!(devices[0].custos_compute_memory_used_mb.is_none());
    }
}
