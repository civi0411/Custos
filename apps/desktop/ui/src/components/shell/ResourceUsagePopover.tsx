import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { SPRING_POP } from '@/lib/motion';
import {
  Activity,
  AppWindow,
  Coffee,
  Cpu,
  ExternalLink,
  HardDrive,
  Plug,
  PowerOff,
  RotateCw,
  Server,
  Terminal,
} from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import type { LoadedModelInstance } from '@/types/domain';
import {
  formatCompactMemoryMb,
  normalizeHostCpuPercent,
  type SystemResourceMetrics,
} from '@/api/system_metrics';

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
  metricsStale?: boolean;
  listeningPorts?: ListeningPortInfo[];
  caffeinateActive?: boolean;
  caffeinateMode?: 'off' | 'agent' | 'always';
  onPreviewPort?: (port: number) => void;
  position?: 'top' | 'bottom';
  align?: 'left' | 'right' | 'center';
}

export const ResourceUsagePopover: React.FC<ResourceUsagePopoverProps> = ({
  isOpen,
  onClose,
  restoreFocus,
  onRefresh,
  resources,
  metricsStale = false,
  listeningPorts = [],
  caffeinateActive = false,
  caffeinateMode = 'off',
  onPreviewPort,
  position = 'top',
  align = 'right',
}) => {
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [currentAwakeMode, setCurrentAwakeMode] = useState<'off' | 'agent' | 'always'>(caffeinateMode);
  const [isSwitchingAwake, setIsSwitchingAwake] = useState(false);
  const [loadedModels, setLoadedModels] = useState<LoadedModelInstance[]>([]);
  const [loadedModelsError, setLoadedModelsError] = useState<string | null>(null);
  const [resourceActionError, setResourceActionError] = useState<string | null>(null);
  const [awakeActionError, setAwakeActionError] = useState<string | null>(null);
  const [ejectingPath, setEjectingPath] = useState<string | null>(null);
  React.useEffect(() => setCurrentAwakeMode(caffeinateMode), [caffeinateMode]);

  React.useEffect(() => {
    if (!isOpen) return;
    let current = true;
    setLoadedModelsError(null);
    daemonClient.listLoadedInstances()
      .then((r) => { if (current) setLoadedModels(r.instances || []); })
      .catch((reason) => {
        if (current) setLoadedModelsError(reason instanceof Error ? reason.message : String(reason));
      });
    return () => { current = false; };
  }, [isOpen]);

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

  const groupedProcesses = useMemo(() => {
    const raw = resources?.processes ?? [];
    const cores = resources?.logical_cores ?? 1;
    const map = new Map<
      string,
      { kind: string; label: string; count: number; memoryMb: number; cpuHostPct: number }
    >();
    for (const p of raw) {
      const key = p.kind || p.id || 'worker';
      const label =
        key === 'daemon'
          ? 'Background Engine'
          : key === 'app'
            ? 'Desktop Window'
            : key === 'terminal'
              ? 'Terminal Shells'
              : 'Task Workers';
      const cur = map.get(key) ?? { kind: key, label, count: 0, memoryMb: 0, cpuHostPct: 0 };
      cur.count += 1;
      cur.memoryMb += p.memory_mb ?? 0;
      cur.cpuHostPct += normalizeHostCpuPercent(p.cpu_percent, cores) ?? 0;
      map.set(key, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.memoryMb - a.memoryMb);
  }, [resources]);

  if (!isOpen) return null;

  const handleRefresh = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsRefreshing(true);
    setResourceActionError(null);
    try {
      await onRefresh?.();
    } catch (reason) {
      setResourceActionError(`Could not refresh resource metrics: ${reason instanceof Error ? reason.message : String(reason)}`);
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleAwakeChange = async (mode: 'off' | 'agent' | 'always') => {
    setAwakeActionError(null);
    setIsSwitchingAwake(true);
    try {
      const result = await daemonClient.setCaffeinate(mode);
      setCurrentAwakeMode(result.mode);
    } catch (reason) {
      setCurrentAwakeMode(caffeinateMode);
      setAwakeActionError(`Could not change sleep setting: ${reason instanceof Error ? reason.message : String(reason)}`);
      return;
    } finally {
      setIsSwitchingAwake(false);
    }
    try {
      await onRefresh?.();
      setResourceActionError(null);
    } catch (reason) {
      setResourceActionError(`Sleep setting changed, but resource metrics did not refresh: ${reason instanceof Error ? reason.message : String(reason)}`);
    }
  };

  const cores = resources?.logical_cores ?? 1;
  const hostCpuPct = normalizeHostCpuPercent(resources?.cpu_percent, cores);
  const memoryResidentMb = resources?.memory_resident_mb ?? null;
  const systemTotalMemoryMb = resources?.system_total_memory_mb ?? null;
  const totalRamLabel = systemTotalMemoryMb ? formatCompactMemoryMb(systemTotalMemoryMb) : null;
  const memoryPctNum =
    memoryResidentMb !== null && systemTotalMemoryMb && systemTotalMemoryMb > 0
      ? Math.min(100, (memoryResidentMb / systemTotalMemoryMb) * 100)
      : null;

  const gpu = resources?.gpus;
  const primaryGpu = gpu?.status === 'available' && gpu.devices.length > 0 ? gpu.devices[0] : null;
  const gpuUtil = primaryGpu?.device_utilization_percent ?? null;

  const positionClasses =
    position === 'bottom'
      ? 'fixed bottom-10 right-4'
      : align === 'right'
        ? 'fixed bottom-8 right-4'
        : 'fixed bottom-8 left-12';

  const awakeStatus = caffeinateActive
    ? 'Preventing sleep'
    : currentAwakeMode === 'agent'
      ? 'Active during tasks'
      : 'Normal OS sleep';

  return createPortal(
    <>
      <div
        className="fixed inset-0 z-[90] bg-transparent"
        onClick={() => {
          onClose();
          if (restoreFocus) window.requestAnimationFrame(restoreFocus);
        }}
      />

      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 6 }}
        animate={{ opacity: 1, scale: 1, y: 0, transition: SPRING_POP }}
        className={`${positionClasses} max-h-[calc(100vh-4rem)] w-[min(392px,calc(100vw-2rem))] overflow-y-auto bg-surface-1 border border-border-subtle rounded-2xl shadow-2xl z-[100] p-4 text-fg-editor select-none`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Custos compute resource monitor"
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-border-subtle">
          <div className="flex items-center gap-2.5">
            <div className="size-7 rounded-lg bg-task-active/10 border border-task-active/20 flex items-center justify-center shrink-0 text-task-active">
              <Activity className="size-3.5" />
            </div>
            <div>
              <h2 className="text-[13.5px] font-semibold text-fg-editor tracking-tight leading-tight">
                System &amp; Hardware Footprint
              </h2>
              <p className="text-[10.5px] text-fg-subtle mt-0.5">
                Custos CPU &amp; RAM usage vs. device GPU capacity
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isRefreshing}
            onClick={handleRefresh}
            className="p-1.5 rounded-lg text-fg-muted hover:text-fg-editor hover:bg-surface-2 transition cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-workbench-accent"
            title="Refresh resource metrics"
            aria-label="Refresh resource metrics"
          >
            <RotateCw className={`size-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {metricsStale && (
          <div role="status" className="mt-2 rounded-lg border border-task-blocked/30 bg-task-blocked/10 px-2.5 py-2 text-[10.5px] text-task-blocked">
            {resources
              ? 'Resource refresh failed. Showing the last successful sample.'
              : 'Resource telemetry is unavailable. Refresh to try again.'}
          </div>
        )}
        {resourceActionError && (
          <div role="alert" className="mt-2 rounded-lg border border-task-blocked/30 bg-task-blocked/10 px-2.5 py-2 text-[10.5px] text-task-blocked">
            {resourceActionError}
          </div>
        )}
        {loadedModelsError && (
          <div role="alert" className="mt-2 rounded-lg border border-task-blocked/30 bg-task-blocked/10 px-2.5 py-2 text-[10.5px] text-task-blocked">
            Local model status unavailable: {loadedModelsError}
          </div>
        )}

        {/* 3 Crisp Overview Cards */}
        <div className="grid grid-cols-3 gap-2 my-3">
          {/* CPU */}
          <div className="p-2.5 rounded-xl bg-surface-2/70 border border-border-subtle">
            <div className="flex items-center gap-1 text-[10px] font-medium text-fg-muted">
              <Cpu className="size-3 text-task-done" />
              <span>CPU · Custos</span>
            </div>
            <div className="mt-1 font-mono text-[15px] font-semibold text-fg-editor tabular-nums">
              {hostCpuPct === null ? '—' : `${hostCpuPct < 10 ? hostCpuPct.toFixed(1) : Math.round(hostCpuPct)}%`}
            </div>
            <div className="mt-1.5 h-1 w-full rounded-full bg-canvas overflow-hidden">
              <div
                className="h-full rounded-full bg-task-done transition-all"
                style={{ width: `${Math.max(2, hostCpuPct ?? 0)}%` }}
              />
            </div>
            <p className="mt-1 text-[9.5px] text-fg-subtle truncate">{cores} logical cores</p>
          </div>

          {/* RAM */}
          <div className="p-2.5 rounded-xl bg-surface-2/70 border border-border-subtle">
            <div className="flex items-center gap-1 text-[10px] font-medium text-fg-muted">
              <HardDrive className="size-3 text-task-active" />
              <span>RAM · Custos</span>
            </div>
            <div className="mt-1 font-mono text-[15px] font-semibold text-fg-editor tabular-nums">
              {formatCompactMemoryMb(memoryResidentMb)}
            </div>
            <div className="mt-1.5 h-1 w-full rounded-full bg-canvas overflow-hidden">
              <div
                className="h-full rounded-full bg-task-active transition-all"
                style={{ width: `${Math.max(2, memoryPctNum ?? 0)}%` }}
              />
            </div>
            <p className="mt-1 text-[9.5px] text-fg-subtle truncate">
              {memoryPctNum !== null && totalRamLabel
                ? `${memoryPctNum.toFixed(1)}% of ${totalRamLabel}`
                : 'App resident RAM'}
            </p>
          </div>

          {/* GPU */}
          <div className="p-2.5 rounded-xl bg-surface-2/70 border border-border-subtle">
            <div className="flex items-center gap-1 text-[10px] font-medium text-fg-muted">
              <Cpu className="size-3 text-research" />
              <span>GPU · Device</span>
            </div>
            <div className="mt-1 font-mono text-[15px] font-semibold text-fg-editor tabular-nums">
              {gpuUtil !== null
                ? `${Math.round(gpuUtil)}%`
                : primaryGpu
                  ? 'Ready'
                  : 'CPU'}
            </div>
            <div className="mt-1.5 h-1 w-full rounded-full bg-canvas overflow-hidden">
              <div
                className="h-full rounded-full bg-research transition-all"
                style={{ width: `${Math.max(2, gpuUtil ?? (primaryGpu ? 12 : 0))}%` }}
              />
            </div>
            <p className="mt-1 text-[9.5px] text-fg-subtle truncate">
              {primaryGpu ? 'All system apps' : 'CPU inference'}
            </p>
          </div>
        </div>

        {/* GPU Hardware Detail */}
        <section className="rounded-xl border border-border-subtle bg-surface-2/50 p-3 space-y-2" aria-label="GPU telemetry">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-fg-editor truncate">
              {primaryGpu ? primaryGpu.name : 'Graphics & Local AI Acceleration'}
            </span>
            <span className="shrink-0 rounded bg-canvas px-1.5 py-0.5 font-mono text-[9.5px] text-fg-subtle">
              {gpu?.source || 'CPU Mode'}
            </span>
          </div>

          {gpu?.status === 'available' && gpu.devices.length > 0 ? (
            <div className="space-y-1.5">
              {gpu.devices.map((device) => {
                const usedMb = device.device_memory_used_mb;
                const totalMb = device.device_memory_total_mb;
                const memPct =
                  usedMb !== null && totalMb && totalMb > 0
                    ? Math.min(100, Math.round((usedMb / totalMb) * 100))
                    : null;
                const memKindLabel =
                  device.device_memory_kind === 'shared'
                    ? 'Unified memory'
                    : device.device_memory_kind === 'dedicated'
                      ? 'VRAM'
                      : 'Memory';
                return (
                  <div key={device.device_uuid} className="space-y-1 text-[10.5px]">
                    <div className="flex items-center justify-between text-fg-muted">
                      <span>
                        {memKindLabel}:{' '}
                        <strong className="font-mono font-medium text-fg-editor">
                          {usedMb === null ? '—' : formatCompactMemoryMb(usedMb)}
                          {totalMb ? ` / ${formatCompactMemoryMb(totalMb)}` : ''}
                        </strong>
                      </span>
                      {device.custos_compute_memory_used_mb !== null && (
                        <span className="font-mono text-fg-subtle">
                          Custos: {formatCompactMemoryMb(device.custos_compute_memory_used_mb)}
                        </span>
                      )}
                    </div>
                    {memPct !== null && (
                      <div className="h-1.5 w-full rounded-full bg-canvas overflow-hidden">
                        <div
                          className="h-full rounded-full bg-research/80"
                          style={{ width: `${Math.max(3, memPct)}%` }}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
              <p className="text-[10px] text-fg-subtle leading-relaxed">
                {gpu.message || 'GPU load includes all active desktop applications.'}
              </p>
            </div>
          ) : (
            <p className="text-[11px] text-fg-muted leading-relaxed">
              No dedicated GPU telemetry detected. Cloud AI providers work at full speed; local GGUF models will run on your {cores}-core CPU.
            </p>
          )}
          {loadedModels.length > 0 && (
            <div className="pt-2 border-t border-border-subtle/70 space-y-1.5">
              <div className="text-[10px] font-medium text-fg-muted">Loaded Local VRAM Models</div>
              {loadedModels.map((inst) => (
                <div key={inst.instance_id} className="flex items-center justify-between gap-2 text-[10.5px] font-mono">
                  <span className="truncate text-fg-editor" title={inst.model_path}>
                    {inst.model_name}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-fg-subtle">
                      {inst.memory_used_bytes > 0
                        ? formatCompactMemoryMb(inst.memory_used_bytes / (1024 * 1024))
                        : `${Math.round(inst.context_limit / 1000)}k ctx`}
                    </span>
                    <button
                      type="button"
                      disabled={ejectingPath === inst.model_path}
                      onClick={() => {
                        setEjectingPath(inst.model_path);
                        daemonClient
                          .unloadLocalModel(inst.model_path)
                          .then(() => daemonClient.listLoadedInstances())
                          .then((r) => { setLoadedModels(r.instances || []); setLoadedModelsError(null); })
                          .catch((reason) => setLoadedModelsError(reason instanceof Error ? reason.message : String(reason)))
                          .finally(() => setEjectingPath(null));
                      }}
                      className="inline-flex items-center gap-1 rounded border border-border-default bg-canvas px-1.5 py-0.5 text-[9.5px] text-fg-muted hover:text-task-failed hover:border-task-failed/40 disabled:opacity-40 cursor-pointer"
                      title="Eject model from VRAM"
                    >
                      <PowerOff className="size-2.5" />
                      Eject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Keep Machine Awake */}
        <div className="p-2.5 rounded-xl bg-surface-2/40 border border-border-subtle my-2.5">
          <div className="flex items-center justify-between text-[11px] text-fg-muted mb-1.5">
            <span className="flex items-center gap-1.5 font-medium text-fg-editor">
              <Coffee className={`size-3.5 ${caffeinateActive ? 'text-task-blocked' : 'text-fg-subtle'}`} />
              Keep Computer Awake
            </span>
            <span className="text-[10px] text-fg-subtle">{awakeStatus}</span>
          </div>
          {awakeActionError && <p role="alert" className="mt-1 text-[10px] text-task-blocked">{awakeActionError}</p>}
          <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-surface-2 border border-border-subtle text-[10.5px]">
            {(
              [
                { id: 'off', label: 'Off' },
                { id: 'agent', label: 'While Running' },
                { id: 'always', label: 'Always' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={isSwitchingAwake}
                aria-pressed={currentAwakeMode === opt.id}
                onClick={() => void handleAwakeChange(opt.id)}
                className={`py-1 rounded-md transition text-center cursor-pointer ${
                  currentAwakeMode === opt.id
                    ? 'bg-canvas text-fg-editor font-semibold shadow-xs'
                    : 'text-fg-subtle hover:text-fg-muted'
                } disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-workbench-accent`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Aggregated Custos Components */}
        {groupedProcesses.length > 0 && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10.5px] font-medium text-fg-muted px-1">
              <span>Custos Components</span>
              <span>RAM · CPU</span>
            </div>
            {groupedProcesses.map((grp) => {
              const Icon =
                grp.kind === 'daemon'
                  ? Server
                  : grp.kind === 'app'
                    ? AppWindow
                    : grp.kind === 'terminal'
                      ? Terminal
                      : Cpu;
              return (
                <div
                  key={grp.kind}
                  className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-surface-2/50 border border-border-subtle text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Icon className="size-3.5 shrink-0 text-fg-muted" />
                    <span className="truncate text-[11.5px] text-fg-editor">
                      {grp.label}
                      {grp.count > 1 ? ` (${grp.count})` : ''}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-fg-muted tabular-nums shrink-0">
                    {formatCompactMemoryMb(grp.memoryMb)} · {grp.cpuHostPct.toFixed(1)}%
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {/* Optional Listening Ports Disclosure */}
        {listeningPorts.length > 0 && (
          <details className="mt-2.5 pt-2 border-t border-border-subtle text-[10.5px] text-fg-subtle">
            <summary className="flex items-center justify-between cursor-pointer hover:text-fg-muted">
              <span className="inline-flex items-center gap-1.5">
                <Plug className="size-3 text-task-done" />
                Local ports ({listeningPorts.length})
              </span>
              <span className="font-mono text-[10px]">
                {listeningPorts.map((p) => `:${p.port}`).slice(0, 3).join(' ')}
              </span>
            </summary>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {listeningPorts.map((p) => (
                onPreviewPort ? (
                  <button
                    key={p.port}
                    type="button"
                    onClick={() => {
                      onPreviewPort(p.port);
                      onClose();
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-surface-2 border border-border-subtle font-mono text-[10px] text-fg-editor hover:bg-surface-3 cursor-pointer"
                    title={`Open localhost:${p.port} in Custos Browser`}
                  >
                    <span>:{p.port}</span>
                    {p.public && <span className="text-task-blocked">(LAN)</span>}
                    <ExternalLink className="size-2.5 text-fg-subtle" />
                  </button>
                ) : (
                  <a
                    key={p.port}
                    href={`http://localhost:${p.port}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-surface-2 border border-border-subtle font-mono text-[10px] text-fg-editor hover:bg-surface-3"
                  >
                    <span>:{p.port}</span>
                    {p.public && <span className="text-task-blocked">(LAN)</span>}
                    <ExternalLink className="size-2.5 text-fg-subtle" />
                  </a>
                )
              ))}
            </div>
          </details>
        )}
      </motion.div>
    </>,
    document.body
  );
};
