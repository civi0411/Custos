import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { BarChart3, Check, Coffee, Cpu, Plug } from 'lucide-react';
import { useAppContext } from '@/context/AppContext';
import { daemonClient } from '@/api/daemon_client';
import { githubClient } from '@/api/github_client';
import { ProviderBrandIcon } from '@/components/common/AgentIcons';
import { AgentWorkingSpinner } from '@/components/common/AgentWorkingSpinner';
import { GaugeMaxIcon, IconStack, UsageMiniBar } from '@/components/common/ChromeIcons';
import { useDownSidebar } from './DownSidebar';
import { UsagePopover, type GitHubRateSummary } from './UsagePopover';
import { ResourceUsagePopover } from './ResourceUsagePopover';
import { FloatingDownloadPill } from './FloatingDownloadPill';
import type { ProviderQuotaSnapshot, UsageRecord } from '@/types/provider_types';
import { formatCompactMemoryMb, normalizeHostCpuPercent, type SystemMetricsSnapshot } from '@/api/system_metrics';

interface SessionMetrics {
  total_tokens: number | null;
  estimated_cost_usd: number | null;
  active_runs: number;
}

type StatusBarItemId = 'usage' | 'tokens' | 'awake' | 'ports' | 'resources';

const ITEMS_STORAGE_KEY = 'custos.statusbar.items.v1';
const DISPLAY_MODE_KEY = 'custos.usage.display';
const DEFAULT_ITEMS: StatusBarItemId[] = ['usage', 'tokens', 'ports', 'resources'];

function readSavedItems(): StatusBarItemId[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(ITEMS_STORAGE_KEY) || '');
    if (Array.isArray(parsed)) return parsed as StatusBarItemId[];
  } catch {}
  return DEFAULT_ITEMS;
}

function formatShortTokens(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`;
  return tokens >= 1_000 ? `${(tokens / 1_000).toFixed(1)}k` : String(tokens);
}

function inferProviderKey(accountId: string): string {
  const lower = accountId.toLowerCase();
  if (lower.includes('local') || lower.includes('ollama') || lower.includes('lmstudio') || lower.includes('gguf') || lower.includes('native:')) return 'local';
  if (lower.includes('antigravity')) return 'antigravity';
  if (lower.includes('copilot') || lower.includes('github')) return 'copilot';
  if (lower.includes('claude') || lower.includes('anthropic')) return 'anthropic';
  if (lower.includes('openai') || lower.includes('codex')) return 'openai';
  if (lower.includes('gemini') || lower.includes('google')) return 'gemini';
  if (lower.includes('deepseek')) return 'deepseek';
  if (lower.includes('kimi') || lower.includes('moonshot')) return 'kimi';
  return lower.includes('minimax') ? 'minimax' : 'openai';
}

export const AppStatusBar: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { target: downTarget, toggle: toggleDownSidebar } = useDownSidebar();
  const { activeSession, activeSessionId, connectedAccounts, selectedModel } = useAppContext();
  const isLocalSelected = Boolean(selectedModel && /^(native:|ollama\/|local[/:]|lmstudio\/)/.test(selectedModel));
  const isStudioRoute = location.pathname === '/' || location.pathname.startsWith('/studio');

  const [systemMetrics, setSystemMetrics] = useState<SystemMetricsSnapshot | null>(null);
  const [sessionMetrics, setSessionMetrics] = useState<SessionMetrics | null>(null);
  const [quotas, setQuotas] = useState<ProviderQuotaSnapshot[]>([]);
  const [usageRecords, setUsageRecords] = useState<UsageRecord[]>([]);
  const [llmConfigured, setLlmConfigured] = useState<boolean | null>(null);
  const [githubQuota, setGithubQuota] = useState<GitHubRateSummary | null>(null);
  const [quotaFetchedAt, setQuotaFetchedAt] = useState<string | null>(null);
  const [sessionMetricsError, setSessionMetricsError] = useState<string | null>(null);
  const [isUsageOpen, setIsUsageOpen] = useState(false);
  const [isResourceOpen, setIsResourceOpen] = useState(false);
  const [quotaLoadState, setQuotaLoadState] = useState<'loading' | 'available' | 'unavailable'>('loading');
  const [quotaError, setQuotaError] = useState<string | null>(null);
  const [visibleItems, setVisibleItems] = useState<StatusBarItemId[]>(readSavedItems);
  const [contextMenuPos, setContextMenuPos] = useState<{ x: number; y: number } | null>(null);
  const [displayMode, setDisplayMode] = useState<'remaining' | 'used'>(() => {
    try {
      return window.localStorage.getItem(DISPLAY_MODE_KEY) === 'used' ? 'used' : 'remaining';
    } catch {
      return 'remaining';
    }
  });

  const usageTriggerRef = useRef<HTMLButtonElement>(null);
  const resourceTriggerRef = useRef<HTMLButtonElement>(null);
  const quotaRequestInFlight = useRef(false);
  const sessionScope = activeSessionId || activeSession?.id || null;
  const sessionScopeRef = useRef(sessionScope);
  sessionScopeRef.current = sessionScope;

  useEffect(() => {
    const onMode = (e: Event) => {
      const detail = (e as CustomEvent<'remaining' | 'used'>).detail;
      if (detail === 'remaining' || detail === 'used') setDisplayMode(detail);
    };
    window.addEventListener('custos:usage-display-mode', onMode);
    return () => window.removeEventListener('custos:usage-display-mode', onMode);
  }, []);

  useEffect(() => {
    if (!contextMenuPos) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenuPos(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [contextMenuPos]);

  const toggleBarItem = (id: StatusBarItemId) => {
    setVisibleItems((prev) => {
      const next = prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id];
      try {
        window.localStorage.setItem(ITEMS_STORAGE_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const refreshLlmConfigured = useCallback(async () => {
    if (typeof document !== 'undefined' && document.hidden) return;
    try {
      const llmRes = await daemonClient.checkLlmStatus();
      setLlmConfigured(Boolean(llmRes?.configured));
    } catch {
      // Preserve last configured status on transient IPC blip
    }
  }, []);

  const fetchStatus = useCallback(async () => {
    if (typeof document !== 'undefined' && document.hidden) return;
    try {
      const [sysRes, sessRes] = await Promise.allSettled([
        daemonClient.getSystemMetrics(),
        sessionScope ? daemonClient.getSessionMetrics(sessionScope) : Promise.resolve(null),
      ]);
      setSystemMetrics(sysRes.status === 'fulfilled' ? sysRes.value : null);
      if (sessionScope === sessionScopeRef.current) {
        setSessionMetrics(sessRes.status === 'fulfilled' ? sessRes.value : null);
        setSessionMetricsError(
          sessionScope && sessRes.status === 'rejected' ? 'Session usage is unavailable.' : null
        );
      }
    } catch {
      setSystemMetrics(null);
    }
  }, [sessionScope]);

  const fetchCachedProviderUsage = useCallback(async () => {
    if ((typeof document !== 'undefined' && document.hidden) || quotaRequestInFlight.current) return;
    try {
      const report = await daemonClient.getProviderUsage(false, false);
      if (Array.isArray(report.quotas) && report.quotas.length > 0) {
        setQuotas(report.quotas);
      }
      setUsageRecords(Array.isArray(report.records) ? report.records : []);
      if (report.fetched_at) setQuotaFetchedAt(report.fetched_at);
      setQuotaLoadState('available');
    } catch {
      setQuotaLoadState((prev) => (prev === 'loading' ? 'available' : prev));
    }
  }, []);

  const fetchProviderQuotas = useCallback(async () => {
    if ((typeof document !== 'undefined' && document.hidden) || quotaRequestInFlight.current) return;
    quotaRequestInFlight.current = true;
    setQuotaLoadState('loading');
    setQuotaError(null);
    try {
      const [report, ghOv] = await Promise.all([
        daemonClient.getProviderUsage(true, true),
        githubClient.getOverview().catch(() => null),
      ]);
      setQuotas(Array.isArray(report.quotas) ? report.quotas : []);
      setUsageRecords(Array.isArray(report.records) ? report.records : []);
      setQuotaFetchedAt(report.fetched_at || null);
      if (ghOv?.authenticated && ghOv.viewer?.login && ghOv.rate_limit?.core) {
        setGithubQuota({
          login: ghOv.viewer.login,
          remaining: ghOv.rate_limit.core.remaining,
          limit: ghOv.rate_limit.core.limit,
        });
      }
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
    void fetchStatus();
    const interval = setInterval(() => {
      if (!document.hidden) void fetchStatus();
    }, 30_000);
    return () => clearInterval(interval);
  }, [fetchStatus]);

  useEffect(() => {
    void refreshLlmConfigured();
  }, [refreshLlmConfigured, connectedAccounts.length]);

  useEffect(() => {
    void fetchCachedProviderUsage();
  }, [fetchCachedProviderUsage, connectedAccounts.length]);

  useEffect(() => {
    let usageDebounceTimer: number | null = null;
    const unsub = daemonClient.subscribeGlobalEvents((ev) => {
      if (ev.type === 'grant_updated') {
        void refreshLlmConfigured();
      } else if (ev.type === 'run_updated' && !document.hidden) {
        if (usageDebounceTimer === null) {
          usageDebounceTimer = window.setTimeout(() => {
            usageDebounceTimer = null;
            void fetchCachedProviderUsage();
          }, 5_000);
        }
      }
    });
    return () => {
      if (usageDebounceTimer !== null) window.clearTimeout(usageDebounceTimer);
      unsub();
    };
  }, [fetchCachedProviderUsage, refreshLlmConfigured]);

  const { activeWindowChips, configuredProviders, anyExhausted } = useMemo(() => {
    const chips: Array<{ key: string; provider: string; usedPct: number }> = [];
    const seenProviders = new Set<string>();
    let exhausted = false;

    for (const q of quotas) {
      const detail = `${q.message || ''} ${q.error || ''}`.toLowerCase();
      if (detail.includes('no stored provider credential')) continue;
      const provider = inferProviderKey(q.account_id);
      seenProviders.add(provider);

      if (q.status === 'available' && q.windows.length > 0) {
        const limited = q.windows.filter((w) => !w.is_unlimited);
        const tightest = limited.reduce<number | null>(
          (max, w) => (max === null || w.used_percent > max ? w.used_percent : max),
          null
        );
        if (tightest !== null) {
          if (tightest >= 99.5) exhausted = true;
          chips.push({ key: q.account_id, provider, usedPct: Math.round(tightest) });
        }
      }
    }
    const noCredIds = new Set(
      quotas
        .filter((q) => `${q.message || ''} ${q.error || ''}`.toLowerCase().includes('no stored provider credential'))
        .map((q) => q.account_id)
    );
    for (const acc of connectedAccounts) {
      if (noCredIds.has(acc.id)) continue;
      seenProviders.add(inferProviderKey(acc.providerId || acc.id));
    }
    return {
      activeWindowChips: chips,
      configuredProviders: Array.from(seenProviders),
      anyExhausted: exhausted,
    };
  }, [quotas, connectedAccounts]);

  const resources = systemMetrics?.resources;
  const hostCpuPct = normalizeHostCpuPercent(resources?.cpu_percent, resources?.logical_cores);
  const memoryMb = resources?.memory_resident_mb ?? null;
  const totalSysMemMb = resources?.system_total_memory_mb ?? null;
  const memPressureRatio = memoryMb !== null && totalSysMemMb ? memoryMb / totalSysMemMb : 0;
  const gpuDevices = resources?.gpus.devices ?? [];
  const primaryGpu = resources?.gpus.status === 'available' && gpuDevices.length > 0 ? gpuDevices[0] : null;
  const gpuUtil = primaryGpu?.device_utilization_percent ?? null;

  const activeRuns = systemMetrics?.active_runs ?? 0;
  const totalTokens = sessionMetrics?.total_tokens ?? null;
  const costUsd = sessionMetrics?.estimated_cost_usd ?? null;
  const caffeinateMode = systemMetrics?.caffeinate?.mode ?? 'off';
  const isCaffeinated = Boolean(systemMetrics?.caffeinate?.active);
  const portCount = systemMetrics?.listening_ports?.length ?? 0;

  const cpuIconTone =
    memoryMb === null
      ? 'text-fg-subtle'
      : memPressureRatio >= 0.8
        ? 'text-task-failed'
        : memPressureRatio >= 0.6
          ? 'text-task-blocked'
          : 'text-task-active';

  const cycleKeepAwake = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const next = caffeinateMode === 'off' ? 'agent' : caffeinateMode === 'agent' ? 'always' : 'off';
    try {
      await daemonClient.setCaffeinate(next);
      void fetchStatus();
    } catch {}
  };

  return (
    <footer
      className="h-6 min-h-[24px] w-full shrink-0 flex items-center justify-between gap-4 px-3 overflow-clip [overflow-clip-margin:3px] whitespace-nowrap border-t border-border-subtle/70 bg-statusbar-bg text-statusbar-fg text-[11px] font-mono select-none z-40 relative"
      aria-label="Application Status Bar"
      onContextMenu={(event) => {
        if ((event.target as HTMLElement | null)?.closest('[role="dialog"]')) return;
        event.preventDefault();
        setIsUsageOpen(false);
        setIsResourceOpen(false);
        setContextMenuPos({
          x: Math.min(event.clientX, window.innerWidth - 210),
          y: Math.max(12, event.clientY - 190),
        });
      }}
    >
      {/* ── LEFT: Orca-style Usage Chips / Provider Stack, Active Runs & Tokens ── */}
      <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
        {visibleItems.includes('usage') && (
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              ref={usageTriggerRef}
              onMouseDown={(e) => e.preventDefault()}
              onClick={(event) => {
                event.stopPropagation();
                const nextOpen = !isUsageOpen;
                setIsUsageOpen(nextOpen);
                if (nextOpen) void fetchProviderQuotas();
                setIsResourceOpen(false);
              }}
              className="flex h-6 items-center gap-2 rounded px-1.5 text-fg-muted transition hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
              title="Inspect AI usage, model quotas & connected accounts (Right-click bar to customize)"
              aria-label="View provider usage, quotas, and session costs"
              aria-haspopup="dialog"
              aria-expanded={isUsageOpen}
            >
              {llmConfigured === false ? (
                <>
                  <BarChart3 className="size-3 text-fg-subtle" />
                  <span className="text-[10.5px] font-medium text-fg-muted">Connect AI</span>
                </>
              ) : activeWindowChips.length > 0 ? (
                <>
                  {anyExhausted && <GaugeMaxIcon className="size-3 text-task-blocked shrink-0" />}
                  {activeWindowChips.slice(0, 2).map((chip) => {
                    const shownPct = displayMode === 'remaining' ? Math.max(0, 100 - chip.usedPct) : chip.usedPct;
                    return (
                      <span key={chip.key} className="inline-flex items-center gap-1.5 tabular-nums">
                        <ProviderBrandIcon provider={chip.provider} size={11} className="shrink-0" />
                        <UsageMiniBar usedPercent={chip.usedPct} displayMode={displayMode} tone="plain" className="h-[4.5px] w-7" />
                        <span className="text-[10.5px] text-fg-editor">
                          {shownPct}
                          <span className="text-[10px] text-fg-subtle">%</span>
                        </span>
                      </span>
                    );
                  })}
                  {activeWindowChips.length > 2 && (
                    <span className="rounded-full border border-border-subtle px-1 text-[9.5px] text-fg-muted">
                      +{activeWindowChips.length - 2}
                    </span>
                  )}
                </>
              ) : configuredProviders.length > 0 ? (
                <>
                  <IconStack
                    max={3}
                    items={configuredProviders.map((prov) => (
                      <ProviderBrandIcon key={prov} provider={prov} size={10} />
                    ))}
                  />
                  <span className="text-[10.5px] font-medium text-fg-editor">Usage</span>
                </>
              ) : (
                <>
                  <span className="size-1.5 rounded-full bg-task-active" />
                  <span className="text-[10.5px] font-medium text-fg-editor">Usage</span>
                </>
              )}
            </button>

            <UsagePopover
              isOpen={isUsageOpen}
              onClose={() => setIsUsageOpen(false)}
              restoreFocus={() => usageTriggerRef.current?.focus()}
              onRefresh={fetchProviderQuotas}
              quotas={quotas}
              records={usageRecords}
              llmConfigured={llmConfigured}
              githubQuota={githubQuota}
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
        )}

        {activeRuns > 0 && (
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (downTarget || isStudioRoute) toggleDownSidebar();
              else navigate('/dashboard?scope=all&bucket=running');
            }}
            className="flex items-center gap-1.5 rounded px-1.5 py-0.5 text-fg-editor bg-surface-1 hover:bg-surface-2 transition cursor-pointer"
            title="Toggle live Run Logs (⌘/Ctrl+J)"
          >
            <AgentWorkingSpinner className="size-2.5" />
            <span className="text-[10.5px] tabular-nums">{activeRuns} running</span>
          </button>
        )}

        {visibleItems.includes('tokens') && totalTokens !== null && totalTokens > 0 && (
          <div className="hidden sm:flex items-center gap-1.5 text-[10.5px] text-fg-muted tabular-nums">
            <span className="text-border-default">·</span>
            <span>{formatShortTokens(totalTokens)} tok</span>
            {costUsd !== null && costUsd > 0 ? (
              <span className="text-fg-subtle">(${costUsd.toFixed(3)})</span>
            ) : isLocalSelected ? (
              <span className="text-task-active/90">($0.00 · Local)</span>
            ) : null}
          </div>
        )}
        <FloatingDownloadPill />
      </div>

      {/* ── RIGHT: Keep-Awake, Local Ports & CPU · RAM · GPU Footprint ── */}
      <div
        onWheel={(e) => {
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            e.currentTarget.scrollLeft += e.deltaY;
          }
        }}
        className="flex shrink-0 items-center gap-2 overflow-x-auto no-scrollbar"
      >
        {(isCaffeinated || caffeinateMode !== 'off' || visibleItems.includes('awake')) && (
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={cycleKeepAwake}
            className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-[10.5px] text-fg-muted hover:bg-surface-2 hover:text-fg-editor transition cursor-pointer"
            title={`Keep Computer Awake: ${caffeinateMode === 'always' ? 'Always' : caffeinateMode === 'agent' ? 'While Running' : 'Off'} (Click to cycle)`}
            aria-label="Cycle Keep Computer Awake mode"
          >
            <Coffee className={`size-3 shrink-0 ${isCaffeinated ? 'text-task-blocked' : 'text-fg-subtle'}`} />
            <span className="font-sans font-medium text-fg-editor">
              {caffeinateMode === 'always' ? 'On' : caffeinateMode === 'agent' ? 'Auto' : 'Off'}
            </span>
            <span
              aria-hidden="true"
              className={`size-1.5 rounded-full ${isCaffeinated ? 'bg-task-blocked' : 'bg-fg-subtle/40'}`}
            />
          </button>
        )}

        {visibleItems.includes('ports') && portCount > 0 && (
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              e.stopPropagation();
              setIsResourceOpen((prev) => !prev);
              setIsUsageOpen(false);
            }}
            className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-[10.5px] text-fg-muted hover:bg-surface-2 hover:text-fg-editor transition cursor-pointer tabular-nums"
            title={`${portCount} local ports listening (${(systemMetrics?.listening_ports || []).map((p) => `:${p.port}`).join(', ')})`}
            aria-label={`Listening ports: ${portCount}`}
          >
            <Plug className="size-3 text-fg-subtle shrink-0" />
            <span>{portCount}</span>
          </button>
        )}

        {visibleItems.includes('resources') && (
          <div className="relative">
            <button
              type="button"
              ref={resourceTriggerRef}
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                e.stopPropagation();
                setIsResourceOpen(!isResourceOpen);
                setIsUsageOpen(false);
              }}
              className="flex h-6 items-center gap-1.5 px-1.5 rounded hover:bg-surface-2 transition cursor-pointer text-fg-muted hover:text-fg-editor"
              title="Custos CPU & RAM footprint + device GPU status. Click for hardware & sleep controls."
              aria-label="Inspect Custos CPU and RAM plus GPU telemetry"
              aria-haspopup="dialog"
              aria-expanded={isResourceOpen}
            >
              <Cpu className={`size-3 shrink-0 ${cpuIconTone}`} />
              <span className="text-[10.5px] tabular-nums">
                <span className="text-fg-subtle">CPU </span>
                <span className="text-fg-editor">
                  {hostCpuPct === null ? '—' : `${Math.round(hostCpuPct)}%`}
                </span>
                <span className="text-border-default mx-1.5">·</span>
                <span className="text-fg-subtle">RAM </span>
                <span className="text-fg-editor">{formatCompactMemoryMb(memoryMb)}</span>
                {primaryGpu && (
                  <>
                    <span className="text-border-default mx-1.5">·</span>
                    <span className="text-fg-subtle">GPU </span>
                    <span className="text-fg-editor">
                      {gpuUtil !== null
                        ? `${Math.round(gpuUtil)}%`
                        : primaryGpu.device_memory_used_mb !== null
                          ? formatCompactMemoryMb(primaryGpu.device_memory_used_mb)
                          : 'On'}
                    </span>
                  </>
                )}
              </span>
            </button>
          </div>
        )}

        <ResourceUsagePopover
          isOpen={isResourceOpen}
          onClose={() => setIsResourceOpen(false)}
          restoreFocus={() => resourceTriggerRef.current?.focus()}
          onRefresh={fetchStatus}
          resources={resources ?? null}
          listeningPorts={systemMetrics?.listening_ports}
          caffeinateActive={isCaffeinated}
          caffeinateMode={systemMetrics?.caffeinate?.mode}
          onPreviewPort={(port) => {
            if (!isStudioRoute) navigate('/studio');
            window.dispatchEvent(
              new CustomEvent('custos:open-resource-tab', {
                detail: { id: 'browser', title: `localhost:${port}`, url: `http://localhost:${port}` },
              })
            );
          }}
          position="top"
          align="right"
        />
      </div>

      {/* ── Right-Click Customize Menu (Orca StatusBarVisibilityMenu pattern) ── */}
      {contextMenuPos &&
        createPortal(
          <>
            <div className="fixed inset-0 z-[95]" onClick={() => setContextMenuPos(null)} />
            <div
              role="menu"
              aria-label="Customize Status Bar"
              style={{ left: contextMenuPos.x, top: contextMenuPos.y }}
              onClick={(e) => e.stopPropagation()}
              className="fixed z-[105] w-48 rounded-xl border border-border-subtle bg-surface-1 p-1.5 text-[11px] font-sans text-fg-editor shadow-2xl select-none"
            >
              <div className="px-2 py-1 text-[10px] font-medium text-fg-subtle">Status Bar Items</div>
              {([
                { id: 'usage', label: 'AI Usage & Quotas' },
                { id: 'tokens', label: 'Session Tokens' },
                { id: 'awake', label: 'Keep Awake (Coffee)' },
                { id: 'ports', label: 'Listening Ports' },
                { id: 'resources', label: 'CPU · RAM · GPU' },
              ] as const).map((item) => {
                const checked = visibleItems.includes(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={checked}
                    onClick={() => toggleBarItem(item.id)}
                    className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left hover:bg-surface-2 transition cursor-pointer"
                  >
                    <span>{item.label}</span>
                    {checked && <Check className="size-3.5 text-task-active shrink-0" />}
                  </button>
                );
              })}
            </div>
          </>,
          document.body
        )}
    </footer>
  );
};
