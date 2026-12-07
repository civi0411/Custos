/** Status attached to optional measurements in the v1.system.metrics response. */
export type TelemetryStatus = 'available' | 'unsupported' | 'unavailable' | 'error';

export interface SystemProcessMetric {
  id: string;
  name: string;
  command: string;
  kind: string;
  pid: number;
  memory_mb: number | null;
  cpu_percent: number | null;
}

export interface GpuDeviceMetric {
  device_index: string;
  device_uuid: string;
  name: string;
  /** Whole-device utilization, not Custos-only utilization. */
  device_utilization_percent: number | null;
  device_memory_kind: 'dedicated' | 'shared' | 'unknown';
  device_memory_used_mb: number | null;
  device_memory_total_mb: number | null;
  /** VRAM attributed to Custos compute processes reported by the provider. */
  custos_compute_memory_used_mb: number | null;
}

export interface GpuTelemetry {
  status: TelemetryStatus;
  source: string | null;
  message: string | null;
  devices: GpuDeviceMetric[];
}

/** Versioned resource measurements returned by v1.system.metrics. */
export interface SystemResourceMetrics {
  schema_version: 1;
  collected_at_unix_ms: number;
  /** CPU/RAM cover the process tree identified as Custos, not the whole host. */
  scope: 'custos_process_tree';
  logical_cores: number;
  cpu_percent: number | null;
  cpu_status: TelemetryStatus;
  memory_resident_mb: number | null;
  memory_status: TelemetryStatus;
  system_total_memory_mb: number | null;
  process_source: string | null;
  processes: SystemProcessMetric[];
  gpus: GpuTelemetry;
}

/** Normalize multi-core process CPU (0..100*cores) into 0..100% of total machine capacity. */
export function normalizeHostCpuPercent(
  rawCpuPercent: number | null | undefined,
  logicalCores?: number | null
): number | null {
  if (rawCpuPercent === null || rawCpuPercent === undefined || !Number.isFinite(rawCpuPercent)) {
    return null;
  }
  const cores = Math.max(
    1,
    logicalCores && Number.isFinite(logicalCores)
      ? logicalCores
      : typeof navigator !== 'undefined' && navigator.hardwareConcurrency
        ? navigator.hardwareConcurrency
        : 1
  );
  return Math.min(100, Math.max(0, rawCpuPercent / cores));
}

export function formatCompactMemoryMb(mb: number | null | undefined): string {
  if (mb === null || mb === undefined || !Number.isFinite(mb)) return '—';
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  return `${Math.round(mb)} MB`;
}

export interface SystemMetricsSnapshot {
  resources: SystemResourceMetrics;
  active_runs: number;
  active_ports: number[];
  listening_ports: Array<{
    port: number;
    pid?: number;
    command: string;
    public: boolean;
  }>;
  caffeinate: {
    mode: 'off' | 'agent' | 'always';
    active: boolean;
  };
}

/** Bridge the previous daemon payload to the current resource envelope. */
export function normalizeSystemMetrics(value: unknown): SystemMetricsSnapshot {
  const payload = asRecord(value);
  const legacyProcesses = Array.isArray(payload.process_groups) ? payload.process_groups : [];
  const resources = asRecord(payload.resources);

  const processRows = Array.isArray(resources.processes)
    ? resources.processes
    : legacyProcesses;
  const processes: SystemProcessMetric[] = processRows.flatMap((item) => {
    const process = asRecord(item);
    if (typeof process.pid !== 'number' || typeof process.name !== 'string') return [];
    return [{
      id: typeof process.id === 'string' ? process.id : `process-${process.pid}`,
      name: process.name,
      command: typeof process.command === 'string' ? process.command : '',
      kind: typeof process.kind === 'string' ? process.kind : 'process',
      pid: process.pid,
      memory_mb: finiteNumber(process.memory_mb),
      cpu_percent: finiteNumber(process.cpu_percent),
    }];
  });

  const memoryResidentMb = finiteNumber(resources.memory_resident_mb)
    ?? finiteNumber(payload.memory_resident_mb);
  const cpuPercent = finiteNumber(resources.cpu_percent)
    ?? (processes.length > 0 && processes.every((process) => process.cpu_percent !== null)
      ? processes.reduce((total, process) => total + (process.cpu_percent ?? 0), 0)
      : null);
  const gpuPayload = asRecord(resources.gpus);
  const gpuDevices: GpuDeviceMetric[] = Array.isArray(gpuPayload.devices)
    ? gpuPayload.devices.map((item) => {
        const device = asRecord(item);
        return {
          device_index: String(device.device_index ?? ''),
          device_uuid: String(device.device_uuid ?? device.device_index ?? device.name ?? ''),
          name: typeof device.name === 'string' ? device.name : 'GPU device',
          device_utilization_percent: finiteNumber(device.device_utilization_percent),
          device_memory_kind: device.device_memory_kind === 'dedicated' || device.device_memory_kind === 'shared'
            ? device.device_memory_kind
            : 'unknown',
          device_memory_used_mb: finiteNumber(device.device_memory_used_mb),
          device_memory_total_mb: finiteNumber(device.device_memory_total_mb),
          custos_compute_memory_used_mb: finiteNumber(device.custos_compute_memory_used_mb),
        };
      })
    : [];
  const gpuStatus = isTelemetryStatus(gpuPayload.status)
    ? gpuPayload.status
    : 'unavailable';

  return {
    resources: {
      schema_version: 1,
      collected_at_unix_ms: finiteNumber(resources.collected_at_unix_ms) ?? Date.now(),
      scope: 'custos_process_tree',
      logical_cores: Math.max(
        1,
        Math.round(
          finiteNumber(resources.logical_cores) ??
            (typeof navigator !== 'undefined' && navigator.hardwareConcurrency
              ? navigator.hardwareConcurrency
              : 1)
        )
      ),
      cpu_percent: cpuPercent,
      cpu_status: isTelemetryStatus(resources.cpu_status)
        ? resources.cpu_status
        : cpuPercent === null ? 'unavailable' : 'available',
      memory_resident_mb: memoryResidentMb,
      memory_status: isTelemetryStatus(resources.memory_status)
        ? resources.memory_status
        : memoryResidentMb === null ? 'unavailable' : 'available',
      system_total_memory_mb: finiteNumber(resources.system_total_memory_mb)
        ?? finiteNumber(payload.system_total_memory_mb),
      process_source: typeof resources.process_source === 'string'
        ? resources.process_source
        : processes.length > 0 ? 'legacy-daemon-process-groups' : null,
      processes,
      gpus: {
        status: gpuStatus,
        source: typeof gpuPayload.source === 'string' ? gpuPayload.source : null,
        message: typeof gpuPayload.message === 'string'
          ? gpuPayload.message
          : 'This daemon response does not include GPU telemetry.',
        devices: gpuDevices,
      },
    },
    active_runs: finiteNumber(payload.active_runs) ?? 0,
    active_ports: numberArray(payload.active_ports),
    listening_ports: normalizeListeningPorts(payload.listening_ports),
    caffeinate: normalizeCaffeinate(payload.caffeinate),
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function isTelemetryStatus(value: unknown): value is TelemetryStatus {
  return value === 'available' || value === 'unsupported' || value === 'unavailable' || value === 'error';
}

function numberArray(value: unknown): number[] {
  return Array.isArray(value)
    ? value.filter((item): item is number => typeof item === 'number' && Number.isFinite(item))
    : [];
}

function normalizeListeningPorts(value: unknown): SystemMetricsSnapshot['listening_ports'] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const port = asRecord(item);
    if (typeof port.port !== 'number' || !Number.isFinite(port.port)) return [];
    return [{
      port: port.port,
      pid: finiteNumber(port.pid) ?? undefined,
      command: typeof port.command === 'string' ? port.command : '',
      public: port.public === true,
    }];
  });
}

function normalizeCaffeinate(value: unknown): SystemMetricsSnapshot['caffeinate'] {
  const caffeinate = asRecord(value);
  const mode = caffeinate.mode;
  return {
    mode: mode === 'agent' || mode === 'always' ? mode : 'off',
    active: caffeinate.active === true,
  };
}
