//! Cross-OS host process, memory, CPU core count, and listening-port telemetry.

use super::gpu_metrics::collect_gpu_telemetry_with_options;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashMap, HashSet};
use std::process::Command;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const SNAPSHOT_CACHE_TTL: Duration = Duration::from_secs(8);
const PORTS_CACHE_TTL: Duration = Duration::from_secs(60);

type PortsCacheEntry = (Instant, Vec<u16>, Vec<ListeningPortMetric>);

static SYSTEM_TOTAL_MEMORY_MB: OnceLock<Option<u64>> = OnceLock::new();
static SNAPSHOT_CACHE: Mutex<Option<(Instant, SystemTelemetrySnapshot)>> = Mutex::new(None);
static PORTS_CACHE: Mutex<Option<PortsCacheEntry>> = Mutex::new(None);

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
    pub device_utilization_percent: Option<f64>,
    pub device_memory_kind: GpuMemoryKind,
    pub device_memory_used_mb: Option<u64>,
    pub device_memory_total_mb: Option<u64>,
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
    pub scope: String,
    pub logical_cores: u32,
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

fn detect_system_total_memory_mb() -> Option<u64> {
    *SYSTEM_TOTAL_MEMORY_MB.get_or_init(|| {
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
        #[cfg(target_os = "linux")]
        {
            if let Ok(meminfo) = std::fs::read_to_string("/proc/meminfo") {
                for line in meminfo.lines() {
                    if let Some(rest) = line.strip_prefix("MemTotal:") {
                        let kb_str = rest.trim().split_whitespace().next().unwrap_or("");
                        if let Ok(kb) = kb_str.parse::<u64>() {
                            return Some(kb / 1024);
                        }
                    }
                }
            }
            None
        }
        #[cfg(target_os = "windows")]
        {
            Command::new("powershell")
                .args([
                    "-NoProfile",
                    "-NonInteractive",
                    "-Command",
                    "(Get-CimInstance Win32_OperatingSystem).TotalVisibleMemorySize",
                ])
                .output()
                .ok()
                .and_then(|o| String::from_utf8(o.stdout).ok())
                .and_then(|s| s.trim().parse::<u64>().ok())
                .map(|kb| kb / 1024)
        }
        #[cfg(not(any(target_os = "macos", target_os = "linux", target_os = "windows")))]
        {
            None
        }
    })
}

#[cfg(target_os = "windows")]
fn collect_windows_processes(own_pids: &mut HashSet<u32>) -> Vec<ProcessGroupMetric> {
    let daemon_pid = std::process::id();
    own_pids.insert(daemon_pid);
    let mut groups = Vec::new();
    if let Some(out) = Command::new("tasklist")
        .args(["/FO", "CSV", "/NH"])
        .output()
        .ok()
        .filter(|o| o.status.success())
        .and_then(|o| String::from_utf8(o.stdout).ok())
    {
        for line in out.lines() {
            let cols: Vec<&str> = line.split("\",\"").map(|s| s.trim_matches('"')).collect();
            if cols.len() < 5 {
                continue;
            }
            let exe = cols[0];
            let Ok(pid) = cols[1].parse::<u32>() else {
                continue;
            };
            let lower = exe.to_ascii_lowercase();
            if pid != daemon_pid && !lower.contains("custos") {
                continue;
            }
            own_pids.insert(pid);
            let mem_digits: String = cols[4].chars().filter(|c| c.is_ascii_digit()).collect();
            let rss_kb = mem_digits.parse::<f64>().unwrap_or(0.0);
            let mb = ((rss_kb / 1024.0) * 10.0).round() / 10.0;
            let (id, name, kind) = if lower.contains("daemon") {
                ("daemon", "Background Engine", "daemon")
            } else {
                ("desktop", "Custos Desktop", "app")
            };
            groups.push(ProcessGroupMetric {
                id: id.to_string(),
                name: name.to_string(),
                command: exe.to_string(),
                kind: kind.to_string(),
                pid,
                memory_mb: mb,
                cpu_percent: Some(0.0),
            });
        }
    }
    groups
}

/// Collects host CPU/RAM process metrics and listening TCP ports scoped to the Custos process tree.
pub fn collect_system_telemetry() -> SystemTelemetrySnapshot {
    collect_system_telemetry_with_options(false)
}

/// Collects host telemetry with an 8s snapshot TTL cache and 60s port/GPU TTL caches unless `force_ports` is true.
pub fn collect_system_telemetry_with_options(force_ports: bool) -> SystemTelemetrySnapshot {
    if !force_ports {
        let guard = match SNAPSHOT_CACHE.lock() {
            Ok(g) => g,
            Err(p) => p.into_inner(),
        };
        if let Some((cached_at, ref snap)) = *guard {
            if cached_at.elapsed() < SNAPSHOT_CACHE_TTL {
                return snap.clone();
            }
        }
    }

    let logical_cores = std::thread::available_parallelism()
        .map(|n| n.get() as u32)
        .unwrap_or(1)
        .max(1);
    let mut process_groups: Vec<ProcessGroupMetric> = Vec::new();
    let mut own_pids = HashSet::new();

    #[cfg(target_os = "windows")]
    {
        process_groups = collect_windows_processes(&mut own_pids);
    }

    #[cfg(not(target_os = "windows"))]
    {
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
                        if comm == "ps" || comm.ends_with("/ps") {
                            continue;
                        }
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
            let lower = p.comm.to_lowercase();
            if lower.contains("custos-app-desktop") || lower.ends_with("custos-daemon") {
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

        for p in &all_processes {
            if own_pids.contains(&p.pid) {
                let mb = ((p.rss_kb / 1024.0) * 10.0).round() / 10.0;
                let lower = p.comm.to_lowercase();
                let (id, name, kind) = if lower.contains("custos-daemon") {
                    ("daemon", "Background Engine", "daemon")
                } else if lower.contains("custos-app-desktop") {
                    ("desktop", "Custos Desktop", "app")
                } else if lower.contains("zsh") || lower.contains("bash") || lower.contains("fish")
                {
                    ("terminal", "Terminal Shell", "terminal")
                } else {
                    ("worker", "Task Worker", "worker")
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
    }

    let total_mb: f64 = process_groups.iter().map(|g| g.memory_mb).sum();
    let memory_resident_mb = if total_mb > 0.0 {
        Some((total_mb * 10.0).round() / 10.0)
    } else {
        None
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

    let system_total_memory_mb = detect_system_total_memory_mb();
    let (active_ports, listening_ports) = collect_listening_ports_cached(&own_pids, force_ports);

    let gpus = collect_gpu_telemetry_with_options(&own_pids, system_total_memory_mb, force_ports);
    let collected_at_unix_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis().min(u64::MAX as u128) as u64)
        .unwrap_or_default();

    let snapshot = SystemTelemetrySnapshot {
        resources: ResourceMetrics {
            schema_version: 1,
            collected_at_unix_ms,
            scope: "custos_process_tree".to_string(),
            logical_cores,
            cpu_percent,
            cpu_status,
            memory_resident_mb,
            memory_status,
            system_total_memory_mb,
            process_source: if process_groups.is_empty() {
                None
            } else if cfg!(target_os = "windows") {
                Some("tasklist".to_string())
            } else {
                Some("ps".to_string())
            },
            processes: process_groups,
            gpus,
        },
        active_ports,
        listening_ports,
    };

    let mut guard = match SNAPSHOT_CACHE.lock() {
        Ok(g) => g,
        Err(p) => p.into_inner(),
    };
    *guard = Some((Instant::now(), snapshot.clone()));
    snapshot
}

fn collect_listening_ports_cached(
    own_pids: &HashSet<u32>,
    force_ports: bool,
) -> (Vec<u16>, Vec<ListeningPortMetric>) {
    if !force_ports {
        let guard = match PORTS_CACHE.lock() {
            Ok(g) => g,
            Err(p) => p.into_inner(),
        };
        if let Some((cached_at, ref active, ref listening)) = *guard {
            if cached_at.elapsed() < PORTS_CACHE_TTL {
                return (active.clone(), listening.clone());
            }
        }
    }

    let mut listening_ports: Vec<ListeningPortMetric> = Vec::new();
    let mut active_ports_set: BTreeSet<u16> = BTreeSet::new();
    let _ = own_pids;

    #[cfg(not(target_os = "windows"))]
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

    let active_ports: Vec<u16> = active_ports_set.into_iter().collect();
    let mut guard = match PORTS_CACHE.lock() {
        Ok(g) => g,
        Err(p) => p.into_inner(),
    };
    *guard = Some((
        Instant::now(),
        active_ports.clone(),
        listening_ports.clone(),
    ));
    (active_ports, listening_ports)
}
