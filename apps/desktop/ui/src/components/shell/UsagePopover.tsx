import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { RotateCw, ChevronRight, AlertTriangle, Clock, Coins } from 'lucide-react';
import { OpenAIIcon, AntigravityIcon, ClaudeIcon, GeminiIcon, ProviderBrandIcon } from '@/components/common/AgentIcons';
import { useAppContext } from '@/context/AppContext';
import type { ProviderQuotaSnapshot } from '@/types/provider_types';
import { QuotaDiagnostics, summarizeQuotaStatus } from './QuotaStatus';

const CopilotBadgeIcon: React.FC<{ className?: string }> = ({ className }) => (
  <ProviderBrandIcon provider="copilot" className={className} />
);

export interface UsagePopoverProps {
  isOpen: boolean;
  onClose: () => void;
  restoreFocus?: () => void;
  onRefresh?: () => void | Promise<void>;
  quotas?: ProviderQuotaSnapshot[];
  loading?: boolean;
  error?: string | null;
  fetchedAt?: string | null;
  sessionSelected?: boolean;
  sessionError?: string | null;
  totalTokens?: number | null;
  costUsd?: number | null;
  position?: 'top' | 'bottom';
  align?: 'left' | 'right' | 'center';
}

const MODE_KEY = 'custos.usage.mode.v1';
const DISPLAY_KEY = 'custos.usage.display.v1';

function formatResetDuration(reset: string | number | null | undefined): string | null {
  if (!reset) return null;
  try {
    let resetDate: Date;
    if (typeof reset === 'number') {
      const ms = reset < 10000000000 ? reset * 1000 : reset;
      resetDate = new Date(ms);
    } else {
      resetDate = new Date(reset);
    }
    const diffMs = resetDate.getTime() - Date.now();
    if (diffMs <= 0) return 'Resetting soon';
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMins / 60);
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays > 0) {
      return `${diffDays}d ${diffHours % 24}h left`;
    }
    if (diffHours > 0) {
      return `${diffHours}h ${diffMins % 60}m left`;
    }
    return `${diffMins}m left`;
  } catch {
    return null;
  }
}

export const UsagePopover: React.FC<UsagePopoverProps> = ({
  isOpen,
  onClose,
  restoreFocus,
  onRefresh,
  quotas = [],
  loading = false,
  error = null,
  fetchedAt = null,
  sessionSelected = false,
  sessionError = null,
  totalTokens = 0,
  costUsd = 0,
  position = 'top',
  align = 'right',
}) => {
  const { openAiSetup, openSettings, connectedAccounts } = useAppContext();
  const [viewMode, setViewMode] = useState<'detailed' | 'compact'>(() => {
    try {
      return window.localStorage.getItem(MODE_KEY) === 'compact' ? 'compact' : 'detailed';
    } catch {
      return 'detailed';
    }
  });

  const [displayMode, setDisplayMode] = useState<'remaining' | 'used'>(() => {
    try {
      return window.localStorage.getItem(DISPLAY_KEY) === 'used' ? 'used' : 'remaining';
    } catch {
      return 'remaining';
    }
  });

  const [isRefreshing, setIsRefreshing] = useState(false);
  const [, setTick] = useState(0);

  // Minute countdown tick (Orca useResetCountdownClock)
  useEffect(() => {
    if (!isOpen) return;
    const timer = setInterval(() => setTick((t) => t + 1), 60000);
    return () => clearInterval(timer);
  }, [isOpen]);

  useEffect(() => {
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
    try {
      await onRefresh?.();
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleModeChange = (next: 'detailed' | 'compact') => {
    setViewMode(next);
    try {
      window.localStorage.setItem(MODE_KEY, next);
    } catch {
      // Ignore
    }
  };

  const handleDisplayChange = (next: 'remaining' | 'used') => {
    setDisplayMode(next);
    try {
      window.localStorage.setItem(DISPLAY_KEY, next);
    } catch {
      // Ignore
    }
  };

  const handleOpenQuotas = (e: React.MouseEvent) => {
    e.stopPropagation();
    onClose();
    openSettings('quotas');
  };

  const handleOpenAccounts = (e: React.MouseEvent) => {
    e.stopPropagation();
    onClose();
    openAiSetup('cloud');
  };

  // Filter available provider quotas
  const activeQuotas = quotas.filter((q) => q.status === 'available' && q.windows.length > 0);
  const nonWindowQuotas = quotas.filter((q) => q.status !== 'available' || q.windows.length === 0);

  // Group quotas by provider type
  const providerGroups: {
    key: string;
    name: string;
    tier: string;
    icon: React.ElementType;
    quota: ProviderQuotaSnapshot;
  }[] = [];

  for (const q of activeQuotas) {
    const account = connectedAccounts.find((a) => a.id === q.account_id);
    const id = (account?.providerId || q.account_id).toLowerCase();
    let name = account?.providerName || 'Provider';
    let tier = account?.oauthEmail || account?.accountName || account?.oauthTier || 'API Plan';
    let icon: React.ElementType = OpenAIIcon;

    if (id.includes('antigravity')) {
      name = account?.providerName || 'Antigravity';
      tier = account?.oauthEmail || account?.accountName || account?.oauthTier || 'Multi-Model Pool';
      icon = AntigravityIcon;
    } else if (id.includes('copilot')) {
      name = account?.providerName || 'GitHub Copilot';
      tier = account?.oauthEmail || account?.accountName || account?.oauthTier || 'Copilot';
      icon = CopilotBadgeIcon;
    } else if (id.includes('openai') || id.includes('codex')) {
      name = account?.providerName || 'OpenAI';
      tier = account?.oauthEmail || account?.accountName || account?.oauthTier || 'Tier Account';
      icon = OpenAIIcon;
    } else if (id.includes('claude') || id.includes('anthropic')) {
      name = account?.providerName || 'Anthropic Claude';
      tier = account?.oauthEmail || account?.accountName || account?.oauthTier || 'Build / Max Plan';
      icon = ClaudeIcon;
    } else if (id.includes('gemini') || id.includes('google')) {
      name = account?.providerName || 'Google Gemini';
      tier = account?.oauthEmail || account?.accountName || account?.oauthTier || 'Vertex / Studio';
      icon = GeminiIcon;
    }

    providerGroups.push({ key: q.account_id, name, tier, icon, quota: q });
  }

  // Check overall exhaustion
  let hasExhaustedAny = false;
  let hasNearLimitAny = false;
  for (const q of activeQuotas) {
    for (const w of q.windows) {
      if (w.used_percent >= 100) hasExhaustedAny = true;
      else if (w.used_percent >= 90) hasNearLimitAny = true;
    }
  }

  const positionClasses =
    position === 'bottom'
      ? 'fixed bottom-10 right-4'
      : align === 'right'
        ? 'fixed bottom-8 right-6'
        : 'fixed bottom-8 left-12';
  const quotaUpdatedAt = fetchedAt && Number.isFinite(new Date(fetchedAt).getTime())
    ? new Date(fetchedAt).toLocaleTimeString()
    : null;

  return createPortal(
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-[90] bg-transparent"
        onClick={onClose}
      />

      {/* Floating Usage Card */}
      <div
        className={`${positionClasses} max-h-[calc(100vh-4rem)] w-[min(420px,calc(100vw-2rem))] overflow-y-auto bg-surface-1 border border-border-subtle rounded-2xl shadow-2xl z-[100] p-4 text-fg-editor select-none animate-in fade-in zoom-in-95 duration-150`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Provider Quotas & Rate Limits"
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-border-subtle">
          <div>
            <h2 className="text-[14px] font-semibold tracking-tight text-fg-editor flex items-center gap-1.5">
              <span>Rate Limits & Vendor Quotas</span>
            </h2>
            <p className="text-[10.5px] text-fg-subtle">Provider-reported limits · compatibility endpoints may change{quotaUpdatedAt ? ' · updated ' + quotaUpdatedAt : ''} · catalog-estimated session cost</p>
          </div>
          <div className="flex items-center gap-1.5">
            {/* Display Mode Toggle: % Left vs % Used (Orca / OpenScience) */}
            <div className="flex items-center p-0.5 rounded-lg bg-surface-2 border border-border-subtle text-[10px] font-mono">
              <button
                type="button"
                onClick={() => handleDisplayChange('remaining')}
                className={`px-2 py-0.5 rounded transition cursor-pointer ${
                  displayMode === 'remaining'
                    ? 'bg-task-active/20 text-task-active dark:text-task-active font-semibold shadow-xs'
                    : 'text-fg-subtle hover:text-fg-muted'
                }`}
                title="Show remaining allowance percentage"
              >
                % Left
              </button>
              <button
                type="button"
                onClick={() => handleDisplayChange('used')}
                className={`px-2 py-0.5 rounded transition cursor-pointer ${
                  displayMode === 'used'
                    ? 'bg-surface-2 text-fg-editor font-semibold shadow-xs'
                    : 'text-fg-subtle hover:text-fg-muted'
                }`}
                title="Show consumed quota percentage"
              >
                % Used
              </button>
            </div>

            <button
              type="button"
              onClick={handleRefresh}
              className="p-1.5 rounded-lg text-fg-muted hover:text-fg-editor hover:bg-surface-2 transition cursor-pointer"
              title="Refresh quota & limits"
              aria-label="Refresh usage data"
            >
              <RotateCw className={`size-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {error && (
          <div role="status" className="my-2 rounded-lg border border-task-failed/25 bg-task-failed/10 px-2.5 py-2 text-[11px] text-task-failed dark:text-task-failed">
            {error}
          </div>
        )}

        {/* Status Alert Banner if Quota is Depleted or Near Limit */}
        {hasExhaustedAny ? (
          <div className="my-2.5 p-2 rounded-xl bg-task-failed/15 border border-task-failed/30 flex items-start gap-2 text-task-failed dark:text-task-failed text-[11px]">
            <AlertTriangle className="size-3.5 shrink-0 text-task-failed dark:text-task-failed mt-0.5" />
            <div>
              <span className="font-semibold text-task-failed dark:text-task-failed">Quota Depleted: </span>
              <span>1 or more vendor rate windows have reached 100%. Throttling or model fallbacks may apply.</span>
            </div>
          </div>
        ) : hasNearLimitAny ? (
          <div className="my-2.5 p-2 rounded-xl bg-task-blocked/15 border border-task-blocked/30 flex items-start gap-2 text-task-blocked dark:text-task-blocked text-[11px]">
            <AlertTriangle className="size-3.5 shrink-0 text-task-blocked dark:text-task-blocked mt-0.5" />
            <div>
              <span className="font-semibold">Approaching Limit: </span>
              <span>Active window has exceeded 90% consumption.</span>
            </div>
          </div>
        ) : null}

        {/* Session Spend & Token Summary (OpenScience / Orca SpendMetrics) */}
        {sessionSelected && !sessionError && (totalTokens !== null || costUsd !== null) && (
          <div className="my-2 p-2 rounded-xl bg-surface-2/40 border border-border-subtle flex items-center justify-between text-[11px]">
            <span className="flex items-center gap-1.5 text-fg-muted">
              <Coins className="size-3.5 text-task-blocked dark:text-task-blocked/80" />
              <span>Session usage</span>
            </span>
            <div className="flex items-center gap-2 font-mono">
              {totalTokens !== null ? <span className="text-fg-editor">
                {totalTokens >= 1000 ? `${(totalTokens / 1000).toFixed(1)}k` : totalTokens} tokens
              </span> : <span className="text-fg-subtle">tokens unavailable</span>}
              {costUsd !== null && (
                <span className="text-task-active dark:text-task-active font-medium">
                  est. ${costUsd.toFixed(3)}
                </span>
              )}
              {totalTokens !== null && costUsd === null && (
                <span className="text-fg-subtle" title="A model price or complete token count is unavailable">cost unavailable</span>
              )}
            </div>
          </div>
        )}
        {sessionSelected && sessionError && (
          <p role="status" className="my-2 rounded-lg bg-surface-2/40 px-2.5 py-2 text-[11px] text-fg-subtle">{sessionError}</p>
        )}
        {sessionSelected && !sessionError && totalTokens === null && costUsd === null && (
          <p role="status" className="my-2 rounded-lg bg-surface-2/40 px-2.5 py-2 text-[11px] text-fg-subtle">Token usage and cost are unavailable for this session.</p>
        )}
        {!sessionSelected && (
          <p className="my-2 rounded-lg bg-surface-2/40 px-2.5 py-2 text-[11px] text-fg-subtle">
            Select a session to see its token usage. Provider quotas remain account-wide.
          </p>
        )}

        {/* View Mode Switch: Detailed Windows vs Compact Roster */}
        <div className="flex items-center p-0.5 rounded-xl bg-surface-2 border border-border-subtle my-2.5">
          <button
            type="button"
            onClick={() => handleModeChange('detailed')}
            className={`flex-1 py-1 text-xs font-medium rounded-lg transition cursor-pointer text-center ${
              viewMode === 'detailed'
                ? 'bg-surface-0 text-fg-editor shadow-xs border border-border-subtle'
                : 'text-fg-subtle hover:text-fg-muted border border-transparent'
            }`}
          >
            Detailed Windows
          </button>
          <button
            type="button"
            onClick={() => handleModeChange('compact')}
            className={`flex-1 py-1 text-xs font-medium rounded-lg transition cursor-pointer text-center ${
              viewMode === 'compact'
                ? 'bg-surface-0 text-fg-editor shadow-xs border border-border-subtle'
                : 'text-fg-subtle hover:text-fg-muted border border-transparent'
            }`}
          >
            Compact Roster
          </button>
        </div>

        {/* Dynamic Provider Cards from live quotas */}
        {loading ? (
          <div className="my-2 rounded-xl border border-border-subtle px-4 py-6 text-center text-xs text-fg-muted" role="status">Loading provider usage…</div>
        ) : providerGroups.length > 0 ? (
          <div className="space-y-2.5 max-h-[320px] overflow-y-auto scrollbar-none pr-0.5">
            {providerGroups.map(({ key, name, tier, icon: Icon, quota }) => {
              const limitedWindows = quota.windows.filter((w) => !w.is_unlimited);
              const resetWindow = limitedWindows.find((w) => w.resets_at);
              const resetStr = resetWindow ? formatResetDuration(resetWindow.resets_at) : null;

              // Check max used across all windows
              const maxUsed = Math.max(0, ...limitedWindows.map((w) => w.used_percent || 0));
              const isExhausted = maxUsed >= 100;
              const isCritical = maxUsed >= 90 && maxUsed < 100;
              const isWarning = maxUsed >= 75 && maxUsed < 90;

              return (
                <div key={key} className="rounded-xl bg-surface-2/40 border border-border-subtle p-3">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <div className="size-6 rounded-md bg-surface-2 flex items-center justify-center p-1 shrink-0">
                        <Icon className="size-3.5 text-fg-editor" />
                      </div>
                      <div>
                        <div className="text-xs font-semibold text-fg-editor leading-tight">{name}</div>
                        <div className="max-w-[220px] truncate text-[9.5px] text-fg-subtle" title={quota.account_id}>{tier} · {quota.account_id}</div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {isExhausted ? (
                        <span className="inline-flex items-center gap-1 text-[9.5px] font-semibold text-task-failed dark:text-task-failed bg-task-failed/15 border border-task-failed/30 px-1.5 py-0.5 rounded">
                          <AlertTriangle className="size-2.5 shrink-0" />
                          Depleted
                        </span>
                      ) : isCritical ? (
                        <span className="inline-flex items-center gap-1 text-[9.5px] font-semibold text-task-failed dark:text-task-failed bg-task-failed/10 border border-task-failed/20 px-1.5 py-0.5 rounded">
                          Near Limit
                        </span>
                      ) : isWarning ? (
                        <span className="text-[9.5px] font-medium text-task-blocked dark:text-task-blocked bg-task-blocked/10 border border-task-blocked/20 px-1.5 py-0.5 rounded">
                          Warning
                        </span>
                      ) : (
                        <span className="text-[9.5px] font-medium text-task-active dark:text-task-active bg-task-active/10 border border-task-active/20 px-1.5 py-0.5 rounded">
                          Available
                        </span>
                      )}

                      {resetStr && (
                        <span className="flex items-center gap-1 text-[10px] text-fg-subtle font-mono pl-1">
                          <Clock className="size-2.5 text-fg-subtle" />
                          {resetStr}
                        </span>
                      )}
                    </div>
                  </div>

                  {viewMode === 'detailed' ? (
                    <div className="space-y-2 pt-1 text-[11.5px]">
                      {quota.windows.map((w, idx) => {
                        const usedPct = Math.min(100, Math.max(0, Math.round(w.used_percent)));
                        const remainingPct = Math.max(0, 100 - usedPct);

                        const isWinExhausted = !w.is_unlimited && usedPct >= 100;
                        const isWinHigh = usedPct >= 90;
                        const isWinMed = usedPct >= 70 && usedPct < 90;

                        // Human-friendly title
                        let title = w.name;
                        if (w.name === '3p-weekly') title = 'Claude & GPT · Weekly';
                        else if (w.name === '3p-5h') title = 'Claude & GPT · 5h Session';
                        else if (w.name === 'gemini-weekly') title = 'Gemini · Weekly';
                        else if (w.name === 'gemini-5h') title = 'Gemini · 5h Session';
                        else if (w.name === 'Session') title = '5-Hour Window';
                        else if (w.name === 'Weekly') title = 'Weekly Window';

                        return (
                          <div key={idx} className="flex items-center justify-between gap-2">
                            <span className="text-fg-muted truncate text-[11px]">{title}</span>
                            <div className="flex items-center gap-2 shrink-0">
                              {!w.is_unlimited && <div className="w-16 h-1.5 rounded-full bg-surface-2 overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all duration-300 ${
                                    isWinExhausted || isWinHigh
                                      ? 'bg-task-failed'
                                      : isWinMed
                                        ? 'bg-task-blocked'
                                        : 'bg-task-active'
                                  }`}
                                  style={{ width: `${displayMode === 'remaining' ? remainingPct : usedPct}%` }}
                                />
                              </div>}
                              <span
                                className={`font-mono text-[11px] w-14 text-right tabular-nums ${
                                  isWinExhausted
                                    ? 'text-task-failed dark:text-task-failed font-bold'
                                    : isWinHigh
                                      ? 'text-task-failed dark:text-task-failed font-medium'
                                      : isWinMed
                                        ? 'text-task-blocked dark:text-task-blocked font-medium'
                                        : 'text-fg-editor'
                                }`}
                              >
                                {w.is_unlimited ? 'Unlimited' : displayMode === 'remaining' ? `${remainingPct}% left` : `${usedPct}%`}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2 pt-1 text-[11px]">
                      {quota.windows.slice(0, 2).map((w, idx) => {
                        const usedPct = Math.min(100, Math.max(0, Math.round(w.used_percent)));
                        const remainingPct = Math.max(0, 100 - usedPct);
                        const isWinExhausted = !w.is_unlimited && usedPct >= 100;
                        const isWinHigh = usedPct >= 90;

                        const lowerName = w.name.toLowerCase();
                        let shortName = lowerName.includes('5h') || lowerName === 'session' || lowerName.includes('five_hour')
                          ? '5h Window'
                          : (lowerName.includes('weekly') || lowerName.includes('seven_day') || lowerName.includes('7d'))
                            ? 'Weekly'
                            : w.name;
                        if (lowerName.includes('gemini')) shortName = 'Gemini';
                        if (lowerName.includes('3p')) shortName = 'Claude/GPT';

                        return (
                          <div key={idx} className="flex items-center justify-between px-2 py-1.5 rounded-lg bg-surface-2 border border-border-subtle">
                            <span className="text-fg-muted truncate pr-1">{shortName}</span>
                            <span
                              className={`font-mono text-[11px] tabular-nums ${
                                isWinExhausted
                                  ? 'text-task-failed dark:text-task-failed font-bold'
                                  : isWinHigh
                                    ? 'text-task-failed dark:text-task-failed font-medium'
                                    : 'text-fg-editor'
                              }`}
                            >
                              {w.is_unlimited ? 'Unlimited' : displayMode === 'remaining' ? `${remainingPct}% left` : `${usedPct}%`}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
            {nonWindowQuotas.length > 0 && (
              <section className="rounded-xl border border-border-subtle bg-surface-2/60 p-3">
                <h3 className="mb-2 text-[11px] font-medium text-fg-muted">Other connected accounts</h3>
                <div className="space-y-2">
                  {nonWindowQuotas.map((quota) => {
                    const acc = connectedAccounts.find((a) => a.id === quota.account_id);
                    const label = acc?.oauthEmail || acc?.accountName || acc?.providerName || quota.account_id;
                    return (
                    <div key={quota.account_id} className="flex items-start justify-between gap-3 text-[10.5px]">
                      <div className="min-w-0">
                        <p className="truncate text-fg-subtle" title={quota.account_id}>{label}</p>
                        <p className="mt-0.5 text-fg-subtle">{summarizeQuotaStatus(quota.status, quota.error || quota.message)}</p>
                        <QuotaDiagnostics quota={quota} />
                      </div>
                    </div>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        ) : quotas.length > 0 ? (
          <div className="my-2 space-y-1.5 rounded-xl border border-border-subtle p-3">
            <p className="text-xs text-fg-muted">No live quota windows available</p>
            {quotas.map((quota) => {
              const acc = connectedAccounts.find((a) => a.id === quota.account_id);
              const label = acc?.oauthEmail || acc?.accountName || acc?.providerName || quota.account_id;
              return (
              <div key={quota.account_id} className="flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
                <span className="truncate text-fg-subtle" title={quota.account_id}>{label}</span>
                <span className="basis-full text-left text-fg-subtle">{summarizeQuotaStatus(quota.status, quota.error || quota.message)}</span>
                <QuotaDiagnostics quota={quota} />
              </div>
              );
            })}
          </div>
        ) : (
          <div className="py-6 px-4 text-center rounded-xl bg-surface-2/60 border border-border-subtle my-2">
            <p className="text-xs text-fg-muted mb-1">No vendor quotas reported</p>
            <p className="text-[11px] text-fg-subtle">
              Connect a Claude, OpenAI, Antigravity or Gemini provider in Settings to track live rate limits.
            </p>
          </div>
        )}

        {/* Footer links */}
        <div className="pt-3 mt-3 border-t border-border-subtle space-y-1">
          <button
            type="button"
            onClick={handleOpenQuotas}
            className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-surface-2/60 text-xs text-fg-editor hover:text-fg-editor transition cursor-pointer"
          >
            <span>Quota analytics & cost limits</span>
            <ChevronRight className="size-3.5 text-fg-subtle" />
          </button>
          <button
            type="button"
            onClick={handleOpenAccounts}
            className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-surface-2/60 text-xs text-fg-editor hover:text-fg-editor transition cursor-pointer"
          >
            <span>Manage connected provider keys</span>
            <ChevronRight className="size-3.5 text-fg-subtle" />
          </button>
        </div>
      </div>
    </>,
    document.body
  );
};
