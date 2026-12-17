import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, ChevronRight, Clock, Coins, Cpu, Plug, RotateCw } from 'lucide-react';
import { GaugeMaxIcon, GitHubMarkIcon, UsageMiniBar } from '@/components/common/ChromeIcons';
import {
  AntigravityIcon,
  ClaudeIcon,
  GeminiIcon,
  OpenAIIcon,
  ProviderBrandIcon,
} from '@/components/common/AgentIcons';
import { useAppContext } from '@/context/AppContext';
import type { ConnectedAccount } from '@/types';
import type { ProviderQuotaSnapshot, UsageRecord } from '@/types/provider_types';
import { QuotaDiagnostics, summarizeQuotaStatus } from './QuotaStatus';

import { emitAppEvent } from '@/lib/appEvents';
const CopilotBadgeIcon: React.FC<{ className?: string }> = ({ className }) => (
  <ProviderBrandIcon provider="copilot" className={className} />
);

export interface GitHubRateSummary {
  login: string;
  remaining: number;
  limit: number;
}

export interface UsagePopoverProps {
  isOpen: boolean;
  onClose: () => void;
  restoreFocus?: () => void;
  onRefresh?: () => void | Promise<void>;
  quotas?: ProviderQuotaSnapshot[];
  records?: UsageRecord[];
  llmConfigured?: boolean | null;
  githubQuota?: GitHubRateSummary | null;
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

const DISPLAY_KEY = 'custos.usage.display.v1';

function formatTokensCompact(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(2)}M`;
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(1)}k`;
  return String(tokens);
}

function formatResetDuration(reset: string | number | null | undefined): string | null {
  if (!reset) return null;
  try {
    const resetDate =
      typeof reset === 'number'
        ? new Date(reset < 10_000_000_000 ? reset * 1000 : reset)
        : new Date(reset);
    const diffMs = resetDate.getTime() - Date.now();
    if (!Number.isFinite(diffMs) || diffMs <= 0) return 'Resetting soon';
    const mins = Math.floor(diffMs / 60000);
    const hrs = Math.floor(mins / 60);
    const days = Math.floor(hrs / 24);
    if (days > 0) return `${days}d ${hrs % 24}h left`;
    if (hrs > 0) return `${hrs}h ${mins % 60}m left`;
    return `${mins}m left`;
  } catch {
    return null;
  }
}

function resolveAccountMeta(
  accountId: string,
  connectedAccounts: ConnectedAccount[]
): { providerKey: string; name: string; subtitle: string; icon: React.ElementType } {
  const acc = connectedAccounts.find((a) => a.id === accountId);
  const raw = (acc?.providerId || accountId || '').toLowerCase();
  const cleanEmailOrLabel = acc?.oauthEmail || acc?.accountName || '';

  if (raw.includes('local') || raw.includes('ollama') || raw.includes('lmstudio') || raw.includes('gguf')) {
    return { providerKey: 'local', name: acc?.providerName || 'Local AI', subtitle: cleanEmailOrLabel || 'On-Device Runtime', icon: Cpu };
  }
  if (raw.includes('antigravity')) {
    return {
      providerKey: 'antigravity',
      name: acc?.providerName || 'Antigravity',
      subtitle: cleanEmailOrLabel || 'OAuth Pool',
      icon: AntigravityIcon,
    };
  }
  if (raw.includes('copilot')) {
    return {
      providerKey: 'copilot',
      name: acc?.providerName || 'GitHub Copilot',
      subtitle: cleanEmailOrLabel || 'Copilot Device OAuth',
      icon: CopilotBadgeIcon,
    };
  }
  if (raw.includes('openai') || raw.includes('codex')) {
    return {
      providerKey: 'openai',
      name: acc?.providerName || 'OpenAI',
      subtitle: cleanEmailOrLabel || 'API / Codex',
      icon: OpenAIIcon,
    };
  }
  if (raw.includes('claude') || raw.includes('anthropic')) {
    return {
      providerKey: 'anthropic',
      name: acc?.providerName || 'Anthropic Claude',
      subtitle: cleanEmailOrLabel || 'Claude API / OAuth',
      icon: ClaudeIcon,
    };
  }
  if (raw.includes('gemini') || raw.includes('google')) {
    return {
      providerKey: 'gemini',
      name: acc?.providerName || 'Google Gemini',
      subtitle: cleanEmailOrLabel || 'Gemini API / OAuth',
      icon: GeminiIcon,
    };
  }
  const fallback = accountId.replace(/-[0-9a-f]{8}-[0-9a-f-]{12,}$/i, '').replace(/^p_/, '');
  return {
    providerKey: fallback || 'provider',
    name: acc?.providerName || (fallback ? fallback[0].toUpperCase() + fallback.slice(1) : 'AI Provider'),
    subtitle: cleanEmailOrLabel || 'Connected account',
    icon: OpenAIIcon,
  };
}

export const UsagePopover: React.FC<UsagePopoverProps> = ({
  isOpen,
  onClose,
  restoreFocus,
  onRefresh,
  quotas = [],
  records = [],
  llmConfigured = null,
  githubQuota = null,
  loading = false,
  error = null,
  sessionSelected = false,
  sessionError = null,
  totalTokens = null,
  costUsd = null,
  position = 'top',
  align = 'left',
}) => {
  const { openSetup, openAccount, connectedAccounts, selectedModel } = useAppContext();
  const isLocalSelected = Boolean(selectedModel && /^(native:|ollama\/|local[/:]|lmstudio\/)/.test(selectedModel));
  const [displayMode, setDisplayMode] = useState<'remaining' | 'used'>(() => {
    try {
      return window.localStorage.getItem(DISPLAY_KEY) === 'used' ? 'used' : 'remaining';
    } catch {
      return 'remaining';
    }
  });
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [, setTick] = useState(0);

  useEffect(() => {
    if (!isOpen) return;
    const timer = setInterval(() => {
      if (!document.hidden) setTick((t) => t + 1);
    }, 60000);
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

  const sevenDaySummary = useMemo(() => {
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    let tokens = 0;
    let runs = 0;
    for (const r of records) {
      if (r.model?.startsWith('fake-')) continue;
      const ts = Date.parse(r.recorded_at);
      if (Number.isFinite(ts) && ts >= cutoff) {
        runs += 1;
        tokens += r.total_tokens ?? (r.input_tokens ?? 0) + (r.output_tokens ?? 0);
      }
    }
    return { tokens, runs };
  }, [records]);

  // Filter out unconfigured default DB rows ("No stored provider credential") & deduplicate stale providers
  const { activeQuotas, otherQuotas } = useMemo(() => {
    const active: Array<{
      key: string;
      name: string;
      subtitle: string;
      icon: React.ElementType;
      quota: ProviderQuotaSnapshot;
    }> = [];
    const othersMap = new Map<
      string,
      { providerKey: string; name: string; subtitle: string; icon: React.ElementType; quota: ProviderQuotaSnapshot; needsReconnect: boolean }
    >();

    for (const q of quotas) {
      const detail = `${q.message || ''} ${q.error || ''}`.toLowerCase();
      if (detail.includes('no stored provider credential')) continue;
      const meta = resolveAccountMeta(q.account_id, connectedAccounts);
      if (q.status === 'available' && q.windows.length > 0) {
        active.push({ key: q.account_id, name: meta.name, subtitle: meta.subtitle, icon: meta.icon, quota: q });
      } else if (!othersMap.has(meta.providerKey)) {
        const needsReconnect = /reconnect|credential|auth|unauthori/.test(detail);
        othersMap.set(meta.providerKey, {
          providerKey: meta.providerKey,
          name: meta.name,
          subtitle: meta.subtitle,
          icon: meta.icon,
          quota: q,
          needsReconnect,
        });
      }
    }
    return { activeQuotas: active, otherQuotas: Array.from(othersMap.values()) };
  }, [quotas, connectedAccounts]);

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

  const handleDisplayChange = (next: 'remaining' | 'used') => {
    setDisplayMode(next);
    try {
      window.localStorage.setItem(DISPLAY_KEY, next);
      emitAppEvent('custos:usage-display-mode', next);
    } catch {}
  };

  let hasExhaustedAny = false;
  let hasNearLimitAny = false;
  for (const item of activeQuotas) {
    for (const w of item.quota.windows) {
      if (!w.is_unlimited && w.used_percent >= 100) hasExhaustedAny = true;
      else if (!w.is_unlimited && w.used_percent >= 90) hasNearLimitAny = true;
    }
  }

  const positionClasses =
    position === 'bottom'
      ? 'fixed bottom-10 right-4'
      : align === 'right'
        ? 'fixed bottom-8 right-4'
        : 'fixed bottom-8 left-3';

  const hasAnyConfigured =
    llmConfigured === true || activeQuotas.length > 0 || otherQuotas.length > 0 || connectedAccounts.length > 0;

  return createPortal(
    <>
      <div className="fixed inset-0 z-[90] bg-transparent" onClick={() => { onClose(); if (restoreFocus) window.requestAnimationFrame(restoreFocus); }} />

      <div
        className={`${positionClasses} max-h-[calc(100vh-4rem)] w-[min(396px,calc(100vw-2rem))] overflow-y-auto bg-surface-1 border border-border-subtle rounded-2xl shadow-2xl z-[100] p-4 text-fg-editor select-none`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Usage, Quotas & Connected Accounts"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-border-subtle">
          <div>
            <h2 className="text-[13.5px] font-semibold tracking-tight text-fg-editor">
              Usage &amp; Model Quotas
            </h2>
            <p className="text-[10.5px] text-fg-subtle mt-0.5">
              Token consumption, rate windows &amp; account status
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {activeQuotas.length > 0 && (
              <div className="flex items-center p-0.5 rounded-lg bg-surface-2 border border-border-subtle text-[10px] font-mono">
                <button
                  type="button"
                  onClick={() => handleDisplayChange('remaining')}
                  className={`px-2 py-0.5 rounded transition cursor-pointer ${
                    displayMode === 'remaining'
                      ? 'bg-task-active/20 text-task-active font-semibold'
                      : 'text-fg-subtle hover:text-fg-muted'
                  }`}
                >
                  % Left
                </button>
                <button
                  type="button"
                  onClick={() => handleDisplayChange('used')}
                  className={`px-2 py-0.5 rounded transition cursor-pointer ${
                    displayMode === 'used'
                      ? 'bg-canvas text-fg-editor font-semibold'
                      : 'text-fg-subtle hover:text-fg-muted'
                  }`}
                >
                  % Used
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={handleRefresh}
              className="p-1.5 rounded-lg text-fg-muted hover:text-fg-editor hover:bg-surface-2 transition cursor-pointer"
              title="Refresh usage & quotas"
              aria-label="Refresh usage data"
            >
              <RotateCw className={`size-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {error && (
          <div role="status" className="my-2.5 rounded-lg border border-task-failed/25 bg-task-failed/10 px-2.5 py-2 text-[11px] text-task-failed">
            {error}
          </div>
        )}

        {(hasExhaustedAny || hasNearLimitAny) && (
          <div
            className={`my-2.5 p-2.5 rounded-xl border flex items-start gap-2 text-[11px] ${
              hasExhaustedAny
                ? 'bg-task-failed/15 border-task-failed/30 text-task-failed'
                : 'bg-task-blocked/15 border-task-blocked/30 text-task-blocked'
            }`}
          >
            {hasExhaustedAny ? (
              <GaugeMaxIcon className="size-3.5 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
            )}
            <span>
              {hasExhaustedAny
                ? 'One or more rate windows reached 100%. Switch model or wait for window reset.'
                : 'Approaching rate limit (>90% used in active window).'}
            </span>
          </div>
        )}

        {/* Always-Clear 2-Column Token Summary (Current Chat + 7-Day Activity) */}
        <div className="grid grid-cols-2 gap-2 my-3">
          <div className="rounded-xl border border-border-subtle bg-surface-2/60 p-2.5">
            <div className="flex items-center gap-1 text-[10px] font-medium text-fg-muted">
              <Coins className="size-3 text-task-active" />
              <span>Current Chat</span>
            </div>
            <div className="mt-1 font-mono text-sm font-semibold text-fg-editor tabular-nums">
              {sessionSelected && !sessionError && totalTokens !== null
                ? `${formatTokensCompact(totalTokens)} tok`
                : '0 tok'}
            </div>
            <div className="mt-0.5 font-mono text-[10px] text-fg-subtle">
              {sessionSelected && costUsd !== null && costUsd > 0
                ? `Est. $${costUsd.toFixed(3)}`
                : sessionSelected && isLocalSelected
                  ? '$0.00 · Local (On-Device)'
                  : sessionSelected
                    ? 'Active conversation'
                    : 'No chat open'}
            </div>
          </div>

          <div className="rounded-xl border border-border-subtle bg-surface-2/60 p-2.5">
            <div className="flex items-center gap-1 text-[10px] font-medium text-fg-muted">
              <Clock className="size-3 text-fg-muted" />
              <span>Last 7 Days</span>
            </div>
            <div className="mt-1 font-mono text-sm font-semibold text-fg-editor tabular-nums">
              {formatTokensCompact(sevenDaySummary.tokens)} tok
            </div>
            <div className="mt-0.5 font-mono text-[10px] text-fg-subtle">
              {sevenDaySummary.runs} {sevenDaySummary.runs === 1 ? 'completed run' : 'completed runs'}
            </div>
          </div>
        </div>

        {/* New User First-Launch Onboarding State */}
        {loading && activeQuotas.length === 0 && otherQuotas.length === 0 ? (
          <div className="my-2 rounded-xl border border-border-subtle px-4 py-5 text-center text-xs text-fg-muted" role="status">
            Checking connected AI providers…
          </div>
        ) : !hasAnyConfigured ? (
          <div className="my-2 rounded-xl border border-dashed border-border-default bg-surface-2/40 p-4 text-center space-y-2.5">
            <div className="mx-auto flex size-8 items-center justify-center rounded-full bg-workbench-accent/15 text-workbench-accent">
              <Plug className="size-4" />
            </div>
            <div>
              <p className="text-xs font-semibold text-fg-editor">Connect an AI Provider to Start</p>
              <p className="mt-0.5 text-[11px] text-fg-muted leading-relaxed">
                Add an API key (OpenAI, Anthropic, Gemini), sign in with OAuth/Copilot, or load a local GGUF model.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                openSetup('ai-accounts');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-workbench-accent px-3.5 py-1.5 text-xs font-medium text-on-accent hover:opacity-90 transition cursor-pointer"
            >
              Connect AI Provider →
            </button>
          </div>
        ) : (
          <div className="space-y-2.5 max-h-[260px] overflow-y-auto pr-0.5">
            {/* Live Subscription Rate Windows */}
            {activeQuotas.map(({ key, name, subtitle, icon: Icon, quota }) => {
              const limitedWindows = quota.windows.filter((w) => !w.is_unlimited);
              const resetWindow = limitedWindows.find((w) => w.resets_at);
              const resetStr = resetWindow ? formatResetDuration(resetWindow.resets_at) : null;

              return (
                <div key={key} className="rounded-xl bg-surface-2/50 border border-border-subtle p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="size-6 rounded-md bg-canvas flex items-center justify-center p-1 shrink-0">
                        <Icon className="size-3.5 text-fg-editor" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-fg-editor truncate">{name}</div>
                        <div className="text-[10px] text-fg-subtle truncate">{subtitle}</div>
                      </div>
                    </div>
                    {resetStr && (
                      <span className="shrink-0 flex items-center gap-1 text-[10px] text-fg-subtle font-mono">
                        <Clock className="size-2.5" />
                        {resetStr}
                      </span>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    {quota.windows.map((w, idx) => {
                      const usedPct = Math.min(100, Math.max(0, Math.round(w.used_percent)));
                      const remainingPct = Math.max(0, 100 - usedPct);
                      const title =
                        w.name === '3p-weekly'
                          ? 'Claude & GPT · Weekly'
                          : w.name === '3p-5h'
                            ? 'Claude & GPT · 5h'
                            : w.name === 'gemini-weekly'
                              ? 'Gemini · Weekly'
                              : w.name === 'gemini-5h'
                                ? 'Gemini · 5h'
                                : w.name;
                      return (
                        <div key={idx} className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="text-fg-muted truncate">{title}</span>
                          <div className="flex items-center gap-2 shrink-0">
                            {!w.is_unlimited && (
                              <UsageMiniBar
                                usedPercent={usedPct}
                                displayMode={displayMode}
                                tone="health"
                                className="h-1.5 w-16 bg-canvas"
                              />
                            )}
                            <span className="font-mono text-[10.5px] w-14 text-right tabular-nums text-fg-editor">
                              {w.is_unlimited
                                ? 'Unlimited'
                                : displayMode === 'remaining'
                                  ? `${remainingPct}% left`
                                  : `${usedPct}%`}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            {/* Connected API / OAuth Accounts without live subscription windows */}
            {otherQuotas.length > 0 && (
              <section className="rounded-xl border border-border-subtle bg-surface-2/40 p-2.5 space-y-2">
                <div className="text-[10.5px] font-medium text-fg-muted px-0.5">
                  Connected AI Accounts
                </div>
                {otherQuotas.map(({ providerKey, name, icon: Icon, quota, needsReconnect }) => (
                  <div key={quota.account_id} className="flex items-start justify-between gap-2 text-[11px]">
                    <div className="flex items-start gap-2 min-w-0">
                      <Icon className="mt-0.5 size-3.5 shrink-0 text-fg-muted" />
                      <div className="min-w-0">
                        <div className="font-medium text-fg-editor truncate">{name}</div>
                        <p className="text-[10px] text-fg-subtle">
                          {needsReconnect
                            ? 'Session expired — reconnect to refresh quota.'
                            : summarizeQuotaStatus(quota.status, quota.error || quota.message)}
                        </p>
                        <QuotaDiagnostics quota={quota} />
                      </div>
                    </div>
                    {needsReconnect ? (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          openSetup('ai-accounts');
                        }}
                        className="shrink-0 rounded-md border border-border-default bg-canvas px-2 py-0.5 text-[10px] font-medium text-fg-editor hover:bg-surface-2 cursor-pointer"
                      >
                        Reconnect
                      </button>
                    ) : quota.status === 'not_applicable' || quota.status === 'unsupported' ? (
                      <span className="shrink-0 rounded bg-canvas px-1.5 py-0.5 font-mono text-[9.5px] text-fg-subtle">
                        {providerKey === 'local' ? '$0.00 · Local' : 'Pay-as-you-go'}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          openSetup('ai-accounts');
                        }}
                        className="shrink-0 rounded-md border border-border-subtle bg-canvas px-2 py-0.5 text-[10px] text-fg-muted hover:text-fg-editor hover:bg-surface-2 cursor-pointer"
                      >
                        Manage
                      </button>
                    )}
                  </div>
                ))}
              </section>
            )}
          </div>
        )}

        {/* Linked GitHub API Quota Row (when signed in via gh CLI) */}
        {githubQuota && githubQuota.limit > 0 && (
          <div className="mt-2.5 rounded-xl border border-border-subtle bg-surface-2/40 px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-2 min-w-0">
              <GitHubMarkIcon className="size-3.5 shrink-0 text-fg-editor" />
              <span className="truncate text-fg-muted">
                GitHub API <span className="font-mono text-fg-editor">@{githubQuota.login}</span>
              </span>
            </div>
            <span className="shrink-0 font-mono text-[10.5px] text-fg-editor tabular-nums">
              {githubQuota.remaining.toLocaleString()} / {githubQuota.limit.toLocaleString()} left
            </span>
          </div>
        )}

        {/* Clean Actionable Footer */}
        <div className="pt-2.5 mt-3 border-t border-border-subtle grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
              openSetup('ai-accounts');
            }}
            className="flex items-center justify-between px-2.5 py-1.5 rounded-lg border border-border-subtle bg-canvas hover:bg-surface-2 text-[11px] font-medium text-fg-editor transition cursor-pointer"
          >
            <span>AI Providers</span>
            <ChevronRight className="size-3 text-fg-subtle" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
              openAccount('quotas');
            }}
            className="flex items-center justify-between px-2.5 py-1.5 rounded-lg border border-border-subtle bg-canvas hover:bg-surface-2 text-[11px] font-medium text-fg-editor transition cursor-pointer"
          >
            <span>Full Usage Log</span>
            <ChevronRight className="size-3 text-fg-subtle" />
          </button>
        </div>
      </div>
    </>,
    document.body
  );
};
