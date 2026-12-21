import { NativeSelect } from '@/components/common/NativeSelect';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, RefreshCw, Search } from 'lucide-react';
import { useAppContext } from '@/context/AppContext';
import { daemonClient } from '@/api/daemon_client';
import { ProviderBrandIcon } from '@/components/common/AgentIcons';
import { ProviderQuotaSnapshot, ProviderUsageReport, UsageRecord } from '@/types/provider_types';

export function summarizeUsage(records: UsageRecord[]) {
  const sum = (key: 'input_tokens' | 'output_tokens' | 'total_tokens') => {
    const values = records.map(r => r[key]).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    return values.length ? values.reduce((total, value) => total + value, 0) : null;
  };
  return { requests: records.length, input: sum('input_tokens'), output: sum('output_tokens'), total: sum('total_tokens'), unknown: records.filter(r => r.total_tokens == null).length, failed: records.filter(r => r.status.toLowerCase() === 'failed').length, limited: records.filter(r => r.rate_limited).length };
}

const number = (value: number | null) => value == null ? 'Unknown' : value.toLocaleString();
const resetTime = (value: string | number | null) => {
  if (value == null) return 'Not reported';
  const ms = typeof value === 'number' ? (value < 10_000_000_000 ? value * 1000 : value) : value;
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? 'Not reported' : date.toLocaleString();
};

type QuotaWindow = ProviderQuotaSnapshot['windows'][number];
export function quotaGroups(provider: string, windows: QuotaWindow[]) {
  const kind = (window: QuotaWindow) => {
    if (window.window_kind) return window.window_kind;
    const name = window.name.toLowerCase();
    if (['session', 'five_hour'].includes(name) || /5h|five hour/.test(name)) return 'five_hour';
    if (name === 'weekly' || name === 'seven_day' || /weekly|7-day/.test(name)) return 'weekly';
    return 'other';
  };
  const groupOf = (window: QuotaWindow) => window.model_group || (/gemini/i.test(window.name) ? 'gemini' : /3p|claude|gpt/i.test(window.name) ? 'claude_gpt' : undefined);
  const groups = provider === 'antigravity'
    ? [{ id: 'gemini', title: 'Gemini models' }, { id: 'claude_gpt', title: 'Claude and GPT models' }]
    : [{ id: 'account', title: '' }];
  const matched = new Set<QuotaWindow>();
  const result = groups.map(group => {
    const candidates = windows.filter(window => provider !== 'antigravity' || groupOf(window) === group.id);
    const rows = (['five_hour', 'weekly'] as const).map(period => {
      const window = candidates.find(window => kind(window) === period && !/^seven_day_(sonnet|opus)$/.test(window.name));
      if (window) matched.add(window);
      return { label: period === 'five_hour' ? 'Five hour limit' : 'Weekly limit', window };
    });
    return { ...group, rows };
  });
  return { groups: result, additional: windows.filter(window => !matched.has(window)) };
}

function QuotaView({ quota, provider, compact = false }: { quota?: ProviderQuotaSnapshot; provider: string; compact?: boolean }) {
  if (provider === 'local' || quota?.status === 'not_applicable') return <span className="text-fg-subtle">No provider quota (local inference)</span>;
  const windows = quota?.status === 'available' ? quota.windows : quota?.last_good?.windows ?? [];
  const exceptions = ['copilot', 'github', 'ollama'].includes(provider);
  const projection = quotaGroups(provider, windows);
  const renderRow = (label: string, window?: QuotaWindow) => {
    const valid = window && Number.isFinite(window.used_percent) && window.used_percent >= 0 && window.used_percent <= 100;
    const remaining = valid ? 100 - window.used_percent : null;
    const tone = remaining == null
      ? { text: 'text-fg-subtle', bar: 'bg-surface-2' }
      : remaining > 50
        ? { text: 'text-task-active', bar: 'bg-task-active' }
        : remaining >= 20
          ? { text: 'text-task-blocked', bar: 'bg-task-blocked' }
          : { text: 'text-task-failed', bar: 'bg-task-failed' };
    const text = window?.is_unlimited ? 'Unlimited' : remaining == null ? (quota ? 'Not reported' : 'Not fetched') : `${remaining.toFixed(1)}% remaining`;
    return <div key={label} className="space-y-1" title={quota?.error}>
      <div className="flex justify-between gap-3"><span className="text-fg-muted">{label}</span><span className={tone.text}>{text}</span></div>
      {!compact && remaining != null && !window?.is_unlimited && <><div role="progressbar" aria-label={`${label} remaining quota`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={remaining} aria-valuetext={text} className="h-1.5 rounded bg-surface-2 overflow-hidden"><div className={`h-full ${tone.bar}`} style={{ width: `${remaining}%` }} /></div><p className="text-[10px] text-fg-subtle">Reset: {resetTime(window?.resets_at ?? null)}</p></>}
    </div>;
  };
  return <div className={compact ? 'space-y-2' : 'space-y-3'}>
    {exceptions ? (windows.length ? windows.map(window => renderRow(window.name, window)) : <span className="text-fg-subtle">{quota ? 'No provider quota data' : 'Not fetched'}</span>) : <>
      {projection.groups.map(group => <div key={group.id} className="space-y-2">
        {group.title && <p className="font-medium text-fg-editor">{group.title}</p>}
        {group.rows.map(row => renderRow(row.label, row.window))}
      </div>)}
      {projection.additional.length > 0 && <details className="text-fg-muted"><summary className="cursor-pointer text-[10px]">Other reported limits ({projection.additional.length})</summary><div className="mt-2 space-y-2">{projection.additional.map(window => renderRow(window.name, window))}</div></details>}
    </>}
    {!compact && quota && <p className="text-[10px] text-fg-subtle">{quota.status === 'unavailable' ? `Last check failed${quota.last_good ? ` · showing last good sample from ${new Date(quota.last_good.fetched_at).toLocaleString()}` : ''}` : quota.status === 'unsupported' ? 'Last capability check' : quota.source === 'provider_compatibility' ? 'Provider compatibility endpoint' : 'Provider snapshot'} · {new Date(quota.fetched_at).toLocaleString()}</p>}
  </div>;
}

export const UsageMonitor: React.FC = () => {
  const { connectedAccounts, providers } = useAppContext();
  const [report, setReport] = useState<ProviderUsageReport | null>(null);
  const [estimatedCost, setEstimatedCost] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [period, setPeriod] = useState('7');
  const [compact, setCompact] = useState(() => {
    try { return localStorage.getItem('custos_usage_view_mode') === 'compact'; } catch { return false; }
  });
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const changeView = (value: boolean) => {
    setCompact(value);
    try { localStorage.setItem('custos_usage_view_mode', value ? 'compact' : 'expanded'); } catch { }
  };
  const alive = useRef(false);
  const busy = useRef(false);

  const refresh = useCallback(async (quota: boolean, forceRefresh = false) => {
    if (busy.current) return;
    busy.current = true; setLoading(true); setError('');
    try {
      const [local, metrics] = await Promise.all([
        daemonClient.getProviderUsage(false, forceRefresh),
        daemonClient.getSessionMetrics().catch(() => null),
      ]);
      if (!alive.current) return;
      setReport(previous => ({ ...local, quotas: previous?.quotas || [] }));
      if (metrics) setEstimatedCost(metrics.estimated_cost_usd);
      if (quota) {
        const complete = await daemonClient.getProviderUsage(true, forceRefresh);
        if (alive.current) setReport(complete);
      }
    } catch (err) { if (alive.current) setError(err instanceof Error ? err.message : String(err)); }
    finally { busy.current = false; if (alive.current) setLoading(false); }
  }, []);

  useEffect(() => {
    alive.current = true; void refresh(true);
    const unsub = daemonClient.subscribeGlobalEvents((ev) => {
      if ((ev.type === 'run_updated' || ev.type === 'grant_updated' || ev.type === 'lagged') && !document.hidden) {
        void refresh(false, true);
      }
    });
    const timer = window.setInterval(() => { if (!document.hidden) void refresh(false); }, 60_000);
    return () => { alive.current = false; unsub(); window.clearInterval(timer); };
  }, [refresh]);

  const records = useMemo(() => (report?.records || []).filter(r => period === 'all' || Date.parse(r.recorded_at) >= Date.now() - Number(period) * 86400000), [report, period]);
  const summary = summarizeUsage(records);
  const accounts = useMemo(() => {
    const ids = new Set([
      ...connectedAccounts.map(a => a.id),
      ...(report?.quotas
        .filter(q => !`${q.message || ''} ${q.error || ''}`.toLowerCase().includes('no stored provider credential'))
        .map(q => q.account_id) || []),
      ...records.filter(r => !r.model?.startsWith('fake-')).map(r => r.account_id || 'unattributed'),
    ]);
    return [...ids]
      .map(id => {
        const account = connectedAccounts.find(a => a.id === id);
        const saved = providers.find(p => p.id === id);
        const rows = records.filter(r => !r.model?.startsWith('fake-') && (r.account_id || 'unattributed') === id);
        const quota = report?.quotas.find(q => q.account_id === id);
        if ((saved as any)?.status === 'unconfigured' && rows.length === 0) return null;
        const cleanBrand = id.replace(/-[0-9a-f]{8}-[0-9a-f-]{12,}$/i, '').replace(/^p_/, '');
        const brandLabel = cleanBrand ? cleanBrand[0].toUpperCase() + cleanBrand.slice(1) : 'Account';
        const name = account?.oauthEmail || account?.accountName || saved?.name || (id === 'unattributed' ? 'General / API Usage' : brandLabel);
        return { id, name, provider: account?.providerName || saved?.name || brandLabel, iconProvider: account?.providerId || saved?.iconType || cleanBrand || 'openai', rows, quota };
      })
      .filter((a): a is NonNullable<typeof a> => Boolean(a))
      .filter(a => `${a.name} ${a.provider} ${a.rows.map(r => r.model).join(' ')}`.toLowerCase().includes(search.toLowerCase()));
  }, [connectedAccounts, providers, records, report, search]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-fg-editor">Usage &amp; Quotas</h2>
          <p className="mt-1 text-xs text-fg-muted">Token usage and live provider quota windows.</p>
        </div>
        <button
          type="button"
          onClick={() => void refresh(true)}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border-muted bg-surface-1 px-2.5 py-1.5 text-xs text-fg-muted hover:bg-surface-2 hover:text-fg-editor transition cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      {error && <p role="alert" className="rounded-xl border border-task-blocked/35 bg-task-blocked/10 px-3.5 py-2 text-xs text-task-blocked">Could not refresh usage: {error}.</p>}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {[
          ['Requests', summary.requests],
          ['Reported tokens', number(summary.total)],
          ['Est. cost', estimatedCost != null ? `$${estimatedCost.toFixed(2)}` : '—'],
          ['Failed / Limited', `${summary.failed} / ${summary.limited}`],
        ].map(([label, value]) => (
          <div key={String(label)} className="rounded-xl border border-border-muted bg-surface-1 px-3.5 py-3">
            <div className="text-[11px] text-fg-muted">{label}</div>
            <div className="mt-1 text-lg font-semibold font-mono text-fg-editor">{value}</div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-fg-subtle" />
          <input
            aria-label="Filter account usage"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Filter accounts or models…"
            className="w-full rounded-lg border border-border-muted bg-surface-1 pl-8 pr-3 py-1.5 text-xs text-fg-editor placeholder:text-fg-subtle"
          />
        </div>
        <NativeSelect aria-label="Usage period" value={period} onChange={e => setPeriod(e.target.value)} className="bg-surface-1 border border-border-muted rounded-lg px-2.5 py-1.5 text-xs">
          <option value="1">Last 24 hours</option>
          <option value="7">Last 7 days</option>
          <option value="30">Last 30 days</option>
          <option value="all">{report?.history && !report.history.truncated ? 'All recorded' : `Latest ${(report?.history?.limit ?? 2_500).toLocaleString()}`}</option>
        </NativeSelect>
        <div role="group" aria-label="Usage view mode" className="flex rounded-lg border border-border-muted p-0.5 bg-surface-1">
          {(['Expanded', 'Compact'] as const).map(mode => (
            <button
              key={mode}
              type="button"
              aria-pressed={compact === (mode === 'Compact')}
              onClick={() => changeView(mode === 'Compact')}
              className={`rounded-md px-2.5 py-1 text-xs transition cursor-pointer ${compact === (mode === 'Compact') ? 'bg-surface-2 text-fg-editor font-medium' : 'text-fg-muted hover:text-fg-editor'}`}
            >
              {mode}
            </button>
          ))}
        </div>
      </div>

      {report?.history?.truncated && (
        <p role="status" className="text-[11px] text-fg-muted">
          Showing usage derived from the latest {report.history.limit.toLocaleString()} runs ({report.history.source_runs.toLocaleString()} runs exist). Older usage is outside this view.
        </p>
      )}

      {!report && loading && (
        <div role="status" className="rounded-xl border border-dashed border-border-muted bg-surface-1/50 p-6 text-center text-xs text-fg-muted">
          Loading usage &amp; quota snapshots…
        </div>
      )}
      {report && !accounts.length && (
        <div className="rounded-xl border border-dashed border-border-muted bg-surface-1/50 p-6 text-center text-xs text-fg-muted">
          No accounts or recorded usage match this filter.
        </div>
      )}

      {accounts.map(account => {
        const totals = summarizeUsage(account.rows);
        const models = [...new Set(account.rows.map(r => r.model || 'Unknown model'))];
        const isCollapsed = Boolean(collapsed[account.id]);
        const isHistorical = account.id === 'unattributed';
        return (
          <section key={account.id} className="rounded-xl border border-border-muted bg-surface-1 overflow-hidden">
            <div className={`px-4 ${compact ? 'py-2.5' : 'py-3'} ${isCollapsed ? '' : 'border-b border-border-subtle'} flex items-start justify-between gap-3`}>
              <div className="min-w-0">
                <h3 className="flex items-center gap-2 text-xs font-semibold text-fg-editor">
                  <ProviderBrandIcon provider={account.iconProvider} size={15} className="shrink-0" />
                  <span className="min-w-0 break-words">{account.name}</span>
                </h3>
                <p className="mt-0.5 text-[11px] text-fg-muted">
                  {!isHistorical && <>{account.provider} · </>}{totals.requests} requests · {totals.failed} failed · {totals.limited} rate limited
                </p>
                {isCollapsed && !isHistorical && <div className="mt-2 text-xs"><QuotaView quota={account.quota} provider={account.iconProvider} compact /></div>}
              </div>
              <button
                type="button"
                aria-expanded={!isCollapsed}
                aria-label={`${isCollapsed ? 'Expand' : 'Collapse'} ${account.name}`}
                onClick={() => setCollapsed(previous => ({ ...previous, [account.id]: !previous[account.id] }))}
                className="shrink-0 rounded-md border border-border-muted p-1 text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
              >
                {isCollapsed ? <ChevronDown width={14} height={14} aria-hidden="true" /> : <ChevronUp width={14} height={14} aria-hidden="true" />}
              </button>
            </div>
            {!isCollapsed && (
              <>
                {!isHistorical && (
                  <div className={`grid md:grid-cols-2 ${compact ? 'gap-3 px-4 py-2.5' : 'gap-4 p-4'}`}>
                    <div className="text-xs space-y-1.5">
                      <p>Reported tokens: <span className="font-mono">{number(totals.total)}</span></p>
                      {!compact && <p className="text-[11px] text-fg-muted">Input: {number(totals.input)} · Output: {number(totals.output)}</p>}
                    </div>
                    <div className="text-xs">
                      <p className="font-medium mb-1.5">Remaining quota</p>
                      <QuotaView quota={account.quota} provider={account.iconProvider} compact={compact} />
                    </div>
                  </div>
                )}
                {!compact && models.length > 0 && (
                  <div className="overflow-x-auto border-t border-border-subtle">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-surface-2/60 text-fg-subtle">
                        <tr><th className="px-4 py-2">Model</th><th className="px-4 py-2">Requests</th><th className="px-4 py-2">Tokens</th><th className="px-4 py-2">Failures</th></tr>
                      </thead>
                      <tbody>
                        {models.map(model => {
                          const mTotals = summarizeUsage(account.rows.filter(r => (r.model || 'Unknown model') === model));
                          return (
                            <tr key={model} className="border-t border-border-subtle">
                              <td className="px-4 py-2 font-mono">{model}</td>
                              <td className="px-4 py-2">{mTotals.requests}</td>
                              <td className="px-4 py-2">{number(mTotals.total)}</td>
                              <td className="px-4 py-2">{mTotals.failed}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </section>
        );
      })}
    </div>
  );
};
