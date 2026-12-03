import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  RotateCw,
  Server,
  AppWindow,
  Terminal,
  Plug,
  HardDrive,
  Cpu,
  Coffee,
  Activity,
  ExternalLink,
} from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import type { SystemResourceMetrics } from '@/api/system_metrics';

export interface ListeningPortInfo {
  port: number;
  pid?: number;
  command?: string;
  public?: boolean;
}

export interface ResourceUsagePopoverProps {
  isOpen: boolean;
  onClose: () => void;
  restoreFocus?: () => void;
  onRefresh?: () => void | Promise<void>;
  resources: SystemResourceMetrics | null;
  listeningPorts?: ListeningPortInfo[];
  caffeinateActive?: boolean;
  caffeinateMode?: 'off' | 'agent' | 'always';
  position?: 'top' | 'bottom';
  align?: 'left' | 'right' | 'center';
}

function formatBytesMb(mb: number): string {
  if (mb < 1024) return `${Math.round(mb)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

export const ResourceUsagePopover: React.FC<ResourceUsagePopoverProps> = ({
  isOpen,
  onClose,
  restoreFocus,
  onRefresh,
  resources,
  listeningPorts = [],
  caffeinateActive = false,
  caffeinateMode = 'off',
  position = 'top',
  align = 'right',
}) => {
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [currentAwakeMode, setCurrentAwakeMode] = useState<'off' | 'agent' | 'always'>(caffeinateMode);
  const [isSwitchingAwake, setIsSwitchingAwake] = useState(false);
  React.useEffect(() => setCurrentAwakeMode(caffeinateMode), [caffeinateMode]);
  React.useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
      requestAnimationFrame(() => restoreFocus?.());
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, onClose, restoreFocus]);

  if (!isOpen) return null;

  const handleRefresh = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsRefreshing(true);
    try { await onRefresh?.(); } finally { setIsRefreshing(false); }
  };

  const handleAwakeChange = async (mode: 'off' | 'agent' | 'always') => {
    try {
      setIsSwitchingAwake(true);
      const result = await daemonClient.setCaffeinate(mode);
      setCurrentAwakeMode(result.mode);
      await onRefresh?.();
    } catch {
      setCurrentAwakeMode(caffeinateMode);
    } finally {
      setIsSwitchingAwake(false);
    }
  };

  const memoryResidentMb = resources?.memory_resident_mb ?? null;
  const systemTotalMemoryMb = resources?.system_total_memory_mb ?? null;
  const processGroups = resources?.processes ?? [];
  const cpuPercent = resources?.cpu_percent ?? null;
  const gpu = resources?.gpus;
  const primaryGpu = gpu?.status === 'available' && gpu.devices.length === 1 ? gpu.devices[0] : null;
  const totalRamLabel = systemTotalMemoryMb ? formatBytesMb(systemTotalMemoryMb) : null;
  const memoryPct = memoryResidentMb !== null && systemTotalMemoryMb && systemTotalMemoryMb > 0
    ? ((memoryResidentMb / systemTotalMemoryMb) * 100).toFixed(1)
    : null;
  const resolvedPorts = listeningPorts;

  const positionClasses =
    position === 'bottom'
      ? 'fixed bottom-10 right-4'
      : align === 'right'
        ? 'fixed bottom-8 right-6'
        : 'fixed bottom-8 left-12';

  const observedAt = resources?.collected_at_unix_ms
    ? new Date(resources.collected_at_unix_ms).toLocaleTimeString()
    : null;
  const awakeStatus = caffeinateActive
    ? 'Active (-i -s)'
    : currentAwakeMode === 'agent'
      ? 'Waiting for agent'
      : currentAwakeMode === 'off'
        ? 'Off'
        : 'Not active';

  return createPortal(
    <>
      {/* Transparent outside-click layer: this is a popover, not a dimming modal. */}
      <div
        className="fixed inset-0 z-[90] bg-transparent"
        onClick={onClose}
      />

      {/* Floating Resource Usage Card */}
      <div
        className={`${positionClasses} max-h-[calc(100vh-4rem)] w-[370px] sm:w-[420px] overflow-y-auto bg-surface-1 border border-border-subtle rounded-2xl shadow-2xl z-[100] p-4 text-fg-editor select-none animate-in fade-in zoom-in-95 duration-150`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Custos compute resource monitor"
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-border-subtle">
          <div className="flex items-center gap-2">
            <div className="size-7 rounded-lg bg-task-active/10 border border-task-active/20 flex items-center justify-center p-1.5 shrink-0 text-task-active">
              <Activity className="size-4" />
            </div>
            <div>
              <h2 className="text-[14px] font-semibold text-fg-editor tracking-tight">Compute & Resources</h2>
              <p className="text-[10.5px] text-fg-subtle">
                Custos CPU/RAM · GPU device{observedAt ? ` · sampled ${observedAt}` : ' · waiting for first sample'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleRefresh}
            className="p-1.5 rounded-lg text-fg-muted hover:text-fg-editor hover:bg-surface-2 transition cursor-pointer"
            title="Refresh resource metrics"
            aria-label="Refresh resource metrics"
          >
            <RotateCw className={`size-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* Overview Stats */}
        <div className="grid grid-cols-3 gap-2 my-3">
          {/* Custos CPU */}
          <div className="p-2.5 rounded-xl bg-surface-2 border border-border-subtle">
            <div className="flex items-center text-[10px] text-fg-muted mb-1">
              <span className="flex items-center gap-1">
                <Cpu className="size-3 text-task-done" />
                CPU · Custos
              </span>
            </div>
            <div className="flex items-baseline gap-1">
              <span className="font-mono text-base font-semibold text-fg-editor">
                {cpuPercent === null ? 'Not reported' : `${cpuPercent.toFixed(1)}%`}
              </span>
            </div>
            <p className="mt-1 text-[9px] leading-3 text-fg-subtle">OS average over up to 1 min · may exceed 100%</p>
          </div>

          {/* Custos resident memory */}
          <div className="p-2.5 rounded-xl bg-surface-2 border border-border-subtle">
            <div className="flex items-center text-[10px] text-fg-muted mb-1">
              <span className="flex items-center gap-1">
                <HardDrive className="size-3 text-task-active" />
                RAM · Custos
              </span>
            </div>
            <div className="flex items-baseline gap-1">
              <span className="font-mono text-base font-semibold text-fg-editor">
                {memoryResidentMb === null ? 'Not reported' : formatBytesMb(memoryResidentMb)}
              </span>
            </div>
            <p className="mt-1 text-[9px] leading-3 text-fg-subtle">{memoryPct !== null ? `Approx. ${memoryPct}% of ${totalRamLabel} host RAM` : 'Resident process memory'}</p>
          </div>

          <div className="p-2.5 rounded-xl bg-surface-2 border border-border-subtle">
            <div className="flex items-center text-[10px] text-fg-muted mb-1">
              <span className="flex items-center gap-1">
                <Cpu className="size-3 text-research" />
                GPU · Device
              </span>
            </div>
            <div className="flex items-baseline gap-1">
              <span className="font-mono text-base font-semibold text-fg-editor">
                {primaryGpu?.device_utilization_percent == null ? '—' : `${primaryGpu.device_utilization_percent.toFixed(0)}%`}
              </span>
            </div>
            <p className="mt-1 text-[9px] leading-3 text-fg-subtle">Whole device · all apps</p>
          </div>
        </div>

        <section className="rounded-xl border border-border-subtle bg-surface-2 p-3" aria-label="GPU telemetry">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-[11px] font-medium text-fg-muted"><Cpu className="size-3 text-research" />GPU devices</h3>
            <span className="font-mono text-[10px] text-fg-subtle">{gpu?.source || 'No provider'}</span>
          </div>
          {gpu?.status === 'available' && gpu.devices.length > 0 ? (
          <div className="space-y-2">
              {gpu.devices.map((device) => (
                <div key={device.device_uuid} className="rounded-lg border border-border-subtle bg-surface-1 px-2.5 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-medium text-fg-editor">{device.name}</span>
                    <span className="shrink-0 font-mono text-[10px] text-fg-muted">
                      Whole device {device.device_utilization_percent === null ? '—' : `${device.device_utilization_percent.toFixed(0)}%`}
                    </span>
                  </div>
                  <div className="mt-1 grid grid-cols-2 gap-2 text-[10px] text-fg-subtle">
                    <span>{device.device_memory_kind === 'shared' ? 'Shared GPU memory' : device.device_memory_kind === 'dedicated' ? 'GPU VRAM' : 'GPU memory'} {device.device_memory_used_mb === null ? '—' : formatBytesMb(device.device_memory_used_mb)}{device.device_memory_total_mb === null ? '' : ` / ${formatBytesMb(device.device_memory_total_mb)}`}</span>
                    <span className="text-right">Custos GPU memory {device.custos_compute_memory_used_mb === null ? 'not attributed' : formatBytesMb(device.custos_compute_memory_used_mb)}</span>
                  </div>
                </div>
              ))}
              <p className="text-[10px] text-fg-subtle">{gpu.message || 'Device load includes all applications. Custos memory is attributed only where the provider reports process ownership.'}</p>
            </div>
          ) : (
            <p className="text-xs text-fg-subtle">
              {gpu?.message || (gpu?.status === 'unsupported' ? 'GPU telemetry is not supported by an installed host provider.' : 'GPU telemetry has not been reported.')}
            </p>
          )}
        </section>

        {/* Machine Awake (Caffeinate) Mode Switcher (Orca pattern) */}
        <div className="p-2.5 rounded-xl bg-surface-2/40 border border-border-subtle my-2.5">
          <div className="flex items-center justify-between text-[11px] text-fg-muted mb-2">
            <span className="flex items-center gap-1.5 font-medium">
              <Coffee className={`size-3.5 ${caffeinateActive ? 'text-task-blocked' : 'text-fg-subtle'}`} />
              Keep Machine Awake
            </span>
            <span className="text-[10px] text-fg-subtle">
              {awakeStatus}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-surface-2 border border-border-subtle text-[10.5px]">
            <button
              type="button"
              disabled={isSwitchingAwake}
              onClick={() => handleAwakeChange('off')}
              className={`py-1 rounded transition text-center cursor-pointer ${
                currentAwakeMode === 'off'
                  ? 'bg-surface-2 text-fg-editor font-semibold shadow-xs'
                  : 'text-fg-subtle hover:text-fg-muted'
              }`}
            >
              Off
            </button>
            <button
              type="button"
              disabled={isSwitchingAwake}
              onClick={() => handleAwakeChange('agent')}
              className={`py-1 rounded transition text-center cursor-pointer ${
                currentAwakeMode === 'agent'
                  ? 'bg-task-blocked/20 text-task-blocked font-semibold shadow-xs'
                  : 'text-fg-subtle hover:text-fg-muted'
              }`}
              title="Prevent sleep only while agent is executing"
            >
              Auto (Agent)
            </button>
            <button
              type="button"
              disabled={isSwitchingAwake}
              onClick={() => handleAwakeChange('always')}
              className={`py-1 rounded transition text-center cursor-pointer ${
                currentAwakeMode === 'always'
                  ? 'bg-task-blocked/25 text-task-blocked font-semibold shadow-xs'
                  : 'text-fg-subtle hover:text-fg-muted'
              }`}
              title="Keep machine awake always while Custos is running"
            >
              Always
            </button>
          </div>
        </div>

        {/* Process Breakdown List (Heaviest first, matching Orca/OpenScience tree_of) */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-medium text-fg-muted px-1 pt-1">
            <span>Process Tree (Heaviest First)</span>
              <span>RSS / CPU</span>
          </div>

          <div className="space-y-1.5 max-h-[160px] overflow-y-auto pr-0.5 scrollbar-none">
            {processGroups.length > 0 ? (
              processGroups.map((proc) => {
                const isDaemon = proc.kind === 'daemon';
                const isApp = proc.kind === 'app';
                const isTerminal = proc.kind === 'terminal';
                const Icon = isDaemon ? Server : isApp ? AppWindow : isTerminal ? Terminal : Cpu;

                return (
                  <div
                    key={`${proc.id}-${proc.pid}`}
                    className="flex items-center justify-between p-2 rounded-xl bg-surface-2 border border-border-subtle hover:bg-surface-2 transition"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="size-6 rounded-md bg-surface-2 flex items-center justify-center p-1 shrink-0 text-fg-muted">
                        <Icon className="size-3.5" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[12px] font-medium text-fg-editor truncate max-w-[180px]">
                          {proc.name}
                        </div>
                        <div className="text-[10px] font-mono text-fg-subtle flex items-center gap-1.5">
                          <span>PID {proc.pid}</span>
                          {proc.command && (
                            <span className="truncate max-w-[120px] text-fg-subtle">· {proc.command.split('/').pop()}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="font-mono text-[12px] font-medium text-fg-editor tabular-nums">
                        {proc.memory_mb === null ? 'Not reported' : `${proc.memory_mb} MB`}
                      </div>
                      <div className="font-mono text-[10px] text-fg-subtle tabular-nums">
                        {proc.cpu_percent === null ? 'Not reported' : `${proc.cpu_percent.toFixed(1)}% CPU`}
                      </div>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="p-3 rounded-xl bg-surface-2 text-center text-xs text-fg-subtle font-mono">
                No process snapshot was returned.
              </div>
            )}
          </div>
        </div>

        {/* Listening Ports (Orca/OpenScience PortsSegment) */}
        {resolvedPorts.length > 0 && (
          <div className="mt-3 pt-2.5 border-t border-border-subtle">
            <div className="flex items-center justify-between text-[11px] mb-1.5">
              <span className="flex items-center gap-1.5 text-fg-muted">
                <Plug className="size-3 text-task-done" />
                Custos Listening Ports
              </span>
              <span className="text-[10px] text-fg-subtle font-mono">
                {resolvedPorts.length} active
              </span>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {resolvedPorts.map((p) => (
                <a
                  key={p.port}
                  href={`http://localhost:${p.port}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-surface-2/60 hover:bg-surface-2 border border-border-subtle hover:border-border-subtle font-mono text-[10.5px] text-fg-editor hover:text-fg-editor transition cursor-pointer"
                  title={`Open http://localhost:${p.port} (${p.command || 'service'}) in browser`}
                >
                  <span>:{p.port}</span>
                  <span className="text-[9px] text-fg-subtle">{p.command?.split('/').pop() || 'local'}</span>
                  {p.public && (
                    <span className="text-[8.5px] bg-task-blocked/20 text-task-blocked px-1 rounded">public</span>
                  )}
                  <ExternalLink className="size-2.5 text-fg-subtle" />
                </a>
              ))}
            </div>
          </div>
        )}

        {/* Footer Note */}
        <p className="mt-3 pt-2 border-t border-border-subtle text-[10px] text-fg-subtle text-center font-mono">
          Scoped to processes identified as Custos and their child processes. CPU may exceed 100% across cores.
        </p>
      </div>
    </>,
    document.body
  );
};
