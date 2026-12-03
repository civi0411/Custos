import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { HardDrive } from 'lucide-react';
import { useAppContext } from '@/context/AppContext';
import { daemonClient } from '@/api/daemon_client';
import { useDownSidebar } from './DownSidebar';
import { UsagePopover } from './UsagePopover';
import { ResourceUsagePopover } from './ResourceUsagePopover';
import type { ProviderQuotaSnapshot } from '@/types/provider_types';
import type { SystemMetricsSnapshot } from '@/api/system_metrics';

interface SessionMetrics {
  total_tokens: number | null;
  estimated_cost_usd: number | null;
  active_runs: number;
}

export const AppStatusBar: React.FC = () => {
  const navigate = useNavigate();
  const { target: downTarget, toggle: toggleDownSidebar } = useDownSidebar();
  const {
    activeSession,
    activeSessionId,
    connectedAccounts,
  } = useAppContext();


  const [systemMetrics, setSystemMetrics] = useState<SystemMetricsSnapshot | null>(null);
  const [sessionMetrics, setSessionMetrics] = useState<SessionMetrics | null>(null);
  const [quotas, setQuotas] = useState<ProviderQuotaSnapshot[]>([]);
  const [quotaFetchedAt, setQuotaFetchedAt] = useState<string | null>(null);
  const [sessionMetricsError, setSessionMetricsError] = useState<string | null>(null);
  const [isUsageOpen, setIsUsageOpen] = useState(false);
  const [isResourceOpen, setIsResourceOpen] = useState(false);
  const [quotaLoadState, setQuotaLoadState] = useState<'loading' | 'available' | 'unavailable'>('loading');
  const [quotaError, setQuotaError] = useState<string | null>(null);
  const usageTriggerRef = useRef<HTMLButtonElement>(null);
  const resourceTriggerRef = useRef<HTMLButtonElement>(null);
  const quotaRequestInFlight = useRef(false);
  const sessionScope = activeSessionId || activeSession?.id || null;
  const sessionScopeRef = useRef(sessionScope);
  sessionScopeRef.current = sessionScope;

  const fetchStatus = useCallback(async () => {
    if (typeof document !== 'undefined' && document.hidden) return;
    try {
      const [sysRes, sessRes] = await Promise.allSettled([
        daemonClient.getSystemMetrics(),
        sessionScope ? daemonClient.getSessionMetrics(sessionScope) : Promise.resolve(null),
      ]);
      const sys = sysRes.status === 'fulfilled' ? sysRes.value : null;
      const sess = sessRes.status === 'fulfilled' ? sessRes.value : null;
      setSystemMetrics(sys);
      if (sessionScope === sessionScopeRef.current) {
        setSessionMetrics(sess);
        setSessionMetricsError(
          sessionScope && sessRes.status === 'rejected'
            ? (sessRes.reason instanceof Error && sessRes.reason.message ? sessRes.reason.message : 'Session usage is unavailable.')
            : null
        );
      }
      if (sysRes.status === 'rejected') {
        setQuotas([]);
        setQuotaFetchedAt(null);
        setQuotaLoadState('unavailable');
        setQuotaError('Custos daemon is offline.');
      }
    } catch {
      setSystemMetrics(null);
      if (sessionScope === sessionScopeRef.current) {
        setSessionMetrics(null);
        setSessionMetricsError(sessionScope ? 'Custos daemon is offline.' : null);
      }
    }
  }, [activeSessionId, activeSession?.id, sessionScope]);

  const fetchProviderQuotas = useCallback(async () => {
    if ((typeof document !== 'undefined' && document.hidden) || quotaRequestInFlight.current) return;
    quotaRequestInFlight.current = true;
    setQuotaLoadState('loading');
    setQuotaError(null);
    try {
      const report = await daemonClient.getProviderUsage(true);
      setQuotas(Array.isArray(report.quotas) ? report.quotas : []);
      setQuotaFetchedAt(report.fetched_at || null);
      setQuotaLoadState('available');
    } catch (error) {
      setQuotas([]);
      setQuotaFetchedAt(null);
      setQuotaLoadState('unavailable');
      setQuotaError(error instanceof Error && error.message ? error.message : 'Provider quota check failed.');
    } finally {
      quotaRequestInFlight.current = false;
    }
  }, []);

  useEffect(() => {
    setSessionMetrics(null);
    setSessionMetricsError(sessionScope ? 'Loading session usage…' : null);
  }, [sessionScope]);

  useEffect(() => {
    fetchStatus();
    const interval = setInterval(fetchStatus, 10000);
    return () => clearInterval(interval);
  }, [fetchStatus]);

  useEffect(() => {
    void fetchProviderQuotas();
    const interval = setInterval(() => { void fetchProviderQuotas(); }, 60000);
    return () => clearInterval(interval);
  }, [fetchProviderQuotas, connectedAccounts.length]);

  const resources = systemMetrics?.resources;
  const memoryMb = resources?.memory_resident_mb ?? null;
  const cpuPercent = resources?.cpu_percent ?? null;
  const gpuDevices = resources?.gpus.devices ?? [];
  const gpuProcessMemory = resources?.gpus.status === 'available' && gpuDevices.length > 0 &&
    gpuDevices.every((device) => device.custos_compute_memory_used_mb !== null)
    ? gpuDevices.reduce((total, device) => total + (device.custos_compute_memory_used_mb ?? 0), 0)
    : null;
  const gpuDeviceUtilization = resources?.gpus.status === 'available' && gpuDevices.length === 1
    ? gpuDevices[0].device_utilization_percent
    : null;
  const gpuStatusLabel = gpuProcessMemory !== null
    ? `${Math.round(gpuProcessMemory)} MB Custos`
    : gpuDeviceUtilization !== null ? `${Math.round(gpuDeviceUtilization)}% device` : '—';
  const activeRuns = systemMetrics?.active_runs ?? 0;
  const totalTokens = sessionMetrics?.total_tokens ?? null;
  const costUsd = sessionMetrics?.estimated_cost_usd ?? null;
  const isCaffeinated = systemMetrics?.caffeinate?.active;

  return (
    <footer
      className="h-7 w-full shrink-0 flex items-center justify-between gap-3 px-3 bg-statusbar-bg text-statusbar-fg text-[11px] font-mono select-none z-40"
      aria-label="Application Status Bar"
    >
      {/* ── LEFT: Provider and session usage ── */}
      <div className="flex min-w-0 flex-1 items-center gap-3 overflow-hidden">
        <div className="relative shrink-0">
          <button
            type="button"
            ref={usageTriggerRef}
            onClick={(event) => {
              event.stopPropagation();
              const nextOpen = !isUsageOpen;
              setIsUsageOpen(nextOpen);
              if (nextOpen) void fetchProviderQuotas();
              setIsResourceOpen(false);
            }}
            className="flex h-full items-center gap-1.5 rounded px-1.5 text-fg-muted transition hover:bg-surface-2 hover:text-fg-editor"
            title="Provider usage and quotas"
            aria-label="View provider usage and session costs"
            aria-haspopup="dialog"
            aria-expanded={isUsageOpen}
          >
            <span className="text-[10px]">Usage</span>
            <span className="rounded bg-surface-2 px-1 font-mono text-[9px] tabular-nums">
              {quotas.length || connectedAccounts.length}
            </span>
          </button>
          <UsagePopover
            isOpen={isUsageOpen}
            onClose={() => setIsUsageOpen(false)}
            restoreFocus={() => usageTriggerRef.current?.focus()}
            onRefresh={fetchProviderQuotas}
            quotas={quotas}
            loading={quotaLoadState === 'loading'}
            error={quotaError}
            fetchedAt={quotaFetchedAt}
            sessionSelected={sessionScope !== null}
            sessionError={sessionMetricsError}
            totalTokens={totalTokens}
            costUsd={costUsd}
            position="top"
            align="left"
          />
        </div>

        {activeRuns > 0 ? (
          <button
            type="button"
            onClick={() => {
              if (downTarget) toggleDownSidebar();
              else navigate('/dashboard?scope=all&bucket=running');
            }}
            className="flex items-center gap-1.5 rounded px-1.5 py-0.5 text-fg-editor hover:bg-surface-2 transition cursor-pointer"
            title={downTarget ? 'Open active run logs in Down Sidebar' : 'View active runs in Supervision'}
          >
            <span className="size-1.5 rounded-full bg-task-done animate-pulse" />
            <span className="text-[10.5px]">{activeRuns} active run{activeRuns > 1 ? 's' : ''}</span>
          </button>
        ) : null}

        {totalTokens !== null && totalTokens > 0 && (
          <>
            <span className="text-fg-subtle">·</span>
            <div className="hidden md:flex items-center gap-1 text-fg-muted">
              <span className="text-[10.5px]">
                {totalTokens >= 1000 ? `${(totalTokens / 1000).toFixed(1)}k` : totalTokens} tokens
              </span>
              {costUsd !== null && costUsd > 0 && (
                <span className="text-fg-subtle text-[10px]">(${costUsd.toFixed(3)})</span>
              )}
            </div>
          </>
        )}
      </div>

      {/* ── RIGHT: Custos and host resource measurements ── */}
      <div className="flex shrink-0 items-center gap-2">
        {/* Interactive Custos Memory Resident Usage (like Orca / OpenScience) */}
        <div className="relative">
          <button
            type="button"
            ref={resourceTriggerRef}
            onClick={(e) => {
              e.stopPropagation();
              setIsResourceOpen(!isResourceOpen);
              setIsUsageOpen(false);
            }}
            className="flex h-full items-center gap-1.5 px-1.5 rounded-md hover:bg-surface-2 transition cursor-pointer text-fg-muted hover:text-fg-editor"
            title="Custos process CPU and RAM; device GPU load may include other applications. Click for scope and attribution details."
            aria-label="Inspect Custos CPU and RAM plus GPU telemetry"
            aria-haspopup="dialog"
            aria-expanded={isResourceOpen}
          >
            <HardDrive className={`size-3 ${memoryMb === null ? 'text-fg-subtle' : 'text-task-active'}`} />
            <span className="text-[10px] tabular-nums font-mono">
              C {cpuPercent === null ? '—' : `${cpuPercent.toFixed(0)}%`}
              {' · '}M {memoryMb === null ? '—' : `${Math.round(memoryMb)} MB`}
              {' · '}G {gpuStatusLabel}
            </span>
          </button>

          <ResourceUsagePopover
            isOpen={isResourceOpen}
            onClose={() => setIsResourceOpen(false)}
            restoreFocus={() => resourceTriggerRef.current?.focus()}
            onRefresh={fetchStatus}
            resources={resources ?? null}
            listeningPorts={systemMetrics?.listening_ports}
            caffeinateActive={Boolean(isCaffeinated)}
            caffeinateMode={systemMetrics?.caffeinate?.mode}
            position="top"
            align="right"
          />
        </div>

      </div>
    </footer>
  );
};
