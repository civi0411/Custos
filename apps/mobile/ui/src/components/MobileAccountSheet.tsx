import React, { useCallback, useEffect, useState } from 'react';
import type { MobileGitHubOverview, ProviderUsageEntry } from '@mobile-core/index';
import { useMobileCore } from '../providers/MobileCoreProvider';
import {
  ChevronRightIcon,
  CloseIcon,
  GitHubIcon,
  MonitorIcon,
  MoonIcon,
  RefreshIcon,
  SunIcon,
  UserIcon,
} from './MobileIcons';

type AccountTab = 'account' | 'preferences' | 'usage';

/**
 * Dedicated Account, Setup & Settings Hub separated cleanly from operational triage (Ops).
 * Consolidates GitHub Profile, Connected Computers/Pairing, Mobile Preferences, Usage/Quotas, and Host Storage.
 */
export const MobileAccountSheet: React.FC<{
  open: boolean;
  initialTab?: AccountTab;
  onClose: () => void;
  onOpenPairing: () => void;
}> = ({ open, initialTab = 'account', onClose, onOpenPairing }) => {
  const {
    core,
    activeHost,
    hosts,
    connectionState,
    theme,
    toggleTheme,
    reconnect,
    showToast,
    workbenchStates,
    isWorkbenchEnabled,
  } = useMobileCore();
  const [tab, setTab] = useState<AccountTab>(initialTab);
  const [github, setGithub] = useState<MobileGitHubOverview | null>(null);
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [storage, setStorage] = useState<Record<string, unknown> | null>(null);
  const [quota, setQuota] = useState<Record<string, unknown> | null>(null);
  const [health, setHealth] = useState<{ appVersion?: string; hostPlatform?: string } | null>(null);
  const [usage, setUsage] = useState<ProviderUsageEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [activating, setActivating] = useState(false);
  const [pruning, setPruning] = useState(false);

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [initialTab, open]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [gh, s, st, q, h, opsSnap] = await Promise.all([
        core.setupSettings.getGitHubOverview().catch(() => null),
        core.setupSettings.getSettings().catch(() => ({} as Record<string, string>)),
        core.setupSettings.getStorageStats().catch(() => null),
        core.setupSettings.getStorageQuota().catch(() => null),
        core.setupSettings.getHealth().catch(() => null),
        core.ops.loadOpsAndDomains().catch(() => null),
      ]);
      setGithub(gh);
      setSettings(s);
      setStorage(st);
      setQuota(q);
      setHealth(h);
      setUsage(opsSnap?.providerUsage ?? []);
    } finally {
      setLoading(false);
    }
  }, [core.ops, core.setupSettings]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  if (!open) return null;

  const activeAccount = github?.accounts?.find((a) => a.active) || github?.accounts?.[0];
  const defaultWb = settings['general.default_workbench'] || 'last';
  const approvalPolicy = settings['security.approval_policy'] || 'balanced';
  const confirmDestructive = settings['general.confirm_destructive'] !== 'false';

  const dbBytes = Number(
    storage?.db_bytes ?? storage?.database_bytes ?? storage?.db_size_bytes ?? 0,
  );
  const dbMb = dbBytes > 0 ? `${(dbBytes / (1024 * 1024)).toFixed(1)} MB` : 'Local SQLite';
  const casQuotaMb = typeof quota?.cas_quota_mb === 'number' ? `${quota.cas_quota_mb} MB` : null;
  const sessionCount = typeof storage?.sessions === 'number' ? Number(storage.sessions) : null;
  const taskCount = typeof storage?.tasks === 'number' ? Number(storage.tasks) : null;

  const statusColor =
    connectionState === 'connected'
      ? 'var(--task-active)'
      : connectionState === 'connecting'
        ? 'var(--task-blocked)'
        : 'var(--task-failed)';
  const statusLabel =
    connectionState === 'connected'
      ? 'Connected'
      : connectionState === 'connecting'
        ? 'Reconnecting'
        : 'Offline';

  const updateSetting = async (key: string, value: string, toastMsg?: string) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
    try {
      const next = await core.setupSettings.saveSettings({ [key]: value });
      setSettings(next);
      if (toastMsg) showToast(toastMsg);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Failed to save setting');
    }
  };

  const handleActivateGitHub = async () => {
    setActivating(true);
    try {
      const res = await core.setupSettings.activateGitHubDefaults(activeAccount?.host || 'github.com');
      const total = res.bound_workspaces.length + res.already_bound_count;
      showToast(`Linked @${res.account.user} across ${total} workspaces`);
      await load();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Activation failed');
    } finally {
      setActivating(false);
    }
  };

  const handlePruneStorage = async () => {
    setPruning(true);
    try {
      await core.setupSettings.pruneStorage();
      await load();
      showToast('Reclaimed & vacuumed SQLite cache');
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Storage prune failed');
    } finally {
      setPruning(false);
    }
  };

  return (
    <div
      className="mob-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Account and Settings"
      onClick={onClose}
    >
      <div
        className="mob-sheet"
        style={{ height: '90dvh', maxHeight: '90dvh', display: 'flex', flexDirection: 'column', gap: 14 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mob-grabber" />

        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            {github?.viewer?.avatar_url ? (
              <img
                src={github.viewer.avatar_url}
                alt={github.viewer.login}
                style={{ width: 38, height: 38, borderRadius: 999, border: '1px solid var(--border-default)', flexShrink: 0 }}
              />
            ) : (
              <div
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 999,
                  background: 'var(--surface-2)',
                  border: '1px solid var(--border-default)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <UserIcon size={18} color="var(--accent)" />
              </div>
            )}
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 16.5, fontWeight: 750, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {github?.viewer?.name || github?.viewer?.login || 'Account & Settings'}
              </div>
              <div style={{ fontSize: 12, color: 'var(--fg-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {github?.viewer?.login
                  ? `@${github.viewer.login} · ${activeHost?.name || 'Local Host'}`
                  : activeHost?.name || 'Host & Mobile Preferences'}
              </div>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close account hub"
            onClick={onClose}
            className="mob-icon-btn"
          >
            <CloseIcon size={18} />
          </button>
        </div>

        {/* Clean 3-Way Segmented Switcher */}
        <div className="mob-segmented" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
          {(
            [
              { id: 'account', label: 'Account' },
              { id: 'preferences', label: 'Settings' },
              { id: 'usage', label: 'Usage' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              className="mob-seg-btn"
              data-active={tab === item.id}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 16, paddingBottom: 8 }}>
          {tab === 'account' && (
            <>
              {/* 1. Connected Computer & Pairing */}
              <section style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                <div className="mob-section-head">
                  <span className="mob-section-label">Connected Computer</span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11.5, fontWeight: 600, color: statusColor }}>
                    <span style={{ width: 7, height: 7, borderRadius: 999, background: statusColor }} />
                    {statusLabel}
                  </span>
                </div>
                <div className="mob-group">
                  <div className="mob-row-static">
                    <MonitorIcon size={18} color="var(--accent)" />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 14, fontWeight: 650 }}>
                        {activeHost?.name || 'Local Computer'}
                      </div>
                      <div className="mob-mono" style={{ fontSize: 11.5, color: 'var(--fg-muted)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {activeHost?.endpoint || 'http://127.0.0.1:3000'}
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label="Reconnect computer"
                      onClick={() => void reconnect()}
                      className="mob-btn"
                      style={{ minHeight: 36, padding: '0 10px', fontSize: 12 }}
                    >
                      <RefreshIcon size={13} />
                      <span>Test</span>
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenPairing();
                    }}
                    className="mob-row"
                    style={{ justifyContent: 'space-between' }}
                  >
                    <span style={{ fontSize: 13.5, fontWeight: 600 }}>
                      Switch or Pair Computer ({hosts.length})
                    </span>
                    <ChevronRightIcon size={16} color="var(--fg-muted)" />
                  </button>
                </div>
              </section>

              {/* 2. GitHub Account & Remote Auth */}
              <section style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                <div className="mob-section-head">
                  <span className="mob-section-label">GitHub Account</span>
                  <button
                    type="button"
                    onClick={() => void load()}
                    style={{ border: 0, background: 'transparent', color: 'var(--accent)', fontSize: 12, fontWeight: 600, cursor: 'pointer', minHeight: 30 }}
                  >
                    {loading ? 'Checking…' : 'Refresh'}
                  </button>
                </div>
                <div className="mob-group">
                  {github?.authenticated && github.viewer ? (
                    <>
                      <div className="mob-row-static">
                        <GitHubIcon size={18} color="var(--fg-editor)" />
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: 14, fontWeight: 650 }}>
                            {github.viewer.name || github.viewer.login}
                          </div>
                          <div className="mob-mono" style={{ fontSize: 11.5, color: 'var(--fg-muted)', marginTop: 2 }}>
                            @{github.viewer.login} · {(activeAccount?.git_protocol || 'https').toUpperCase()}
                          </div>
                        </div>
                        <span className="mob-chip" style={{ color: 'var(--task-active)', background: 'var(--accent-soft)' }}>
                          Connected
                        </span>
                      </div>
                      {github.rate_limit?.core && (
                        <div className="mob-row-static" style={{ justifyContent: 'space-between', minHeight: 42 }}>
                          <span style={{ fontSize: 13, color: 'var(--fg-muted)' }}>GitHub API Quota</span>
                          <span className="mob-mono" style={{ fontSize: 12.5, fontWeight: 600 }}>
                            {github.rate_limit.core.remaining.toLocaleString()} / {github.rate_limit.core.limit.toLocaleString()}
                          </span>
                        </div>
                      )}
                      <div className="mob-row-static" style={{ padding: '10px 13px' }}>
                        <button
                          type="button"
                          disabled={activating}
                          onClick={() => void handleActivateGitHub()}
                          className="mob-btn mob-btn-primary"
                          style={{ width: '100%', minHeight: 42 }}
                        >
                          {activating ? 'Linking Workspaces…' : 'Link GitHub to All Host Workspaces'}
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="mob-row-static" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 6 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5, fontWeight: 650 }}>
                        <GitHubIcon size={17} color="var(--fg-muted)" />
                        <span>{loading ? 'Checking GitHub CLI…' : 'GitHub Not Connected'}</span>
                      </div>
                      <div style={{ fontSize: 12.5, color: 'var(--fg-muted)', lineHeight: 1.5 }}>
                        Sign in via GitHub CLI on your desktop host (`gh auth login`) to clone repos, open PRs, and inspect CI checks from mobile.
                      </div>
                    </div>
                  )}
                </div>
              </section>
            </>
          )}

          {tab === 'preferences' && (
            <>
              {/* Appearance */}
              <section style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                <span className="mob-section-label" style={{ paddingLeft: 4 }}>Appearance</span>
                <div className="mob-group">
                  <div className="mob-row-static" style={{ justifyContent: 'space-between' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      {theme === 'dark' ? <MoonIcon size={17} color="var(--accent)" /> : <SunIcon size={17} color="var(--wb-quant)" />}
                      <div>
                        <div style={{ fontSize: 14, fontWeight: 650 }}>Theme</div>
                        <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>
                          {theme === 'dark' ? 'Warm Obsidian (Dark)' : 'Warm Paper (Light)'}
                        </div>
                      </div>
                    </div>
                    <button type="button" onClick={toggleTheme} className="mob-btn" style={{ minHeight: 38 }}>
                      {theme === 'dark' ? 'Use Light' : 'Use Dark'}
                    </button>
                  </div>
                </div>
              </section>

              {/* Agent & Safety Policies */}
              <section style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                <span className="mob-section-label" style={{ paddingLeft: 4 }}>Workflow &amp; Safety</span>
                <div className="mob-group">
                  <div className="mob-row-static" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 9 }}>
                    <div>
                      <div style={{ fontSize: 14, fontWeight: 650 }}>Default Workbench</div>
                      <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>Synced with your desktop profile</div>
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {(
                        [
                          { id: 'last', label: 'Last Used', wb: null },
                          { id: 'assistant', label: 'Copilot', wb: 'copilot' as const },
                          { id: 'engineering', label: 'Coding', wb: 'coding' as const },
                          { id: 'research', label: 'Research', wb: 'research' as const },
                          { id: 'quant', label: 'Quant', wb: 'quant' as const },
                        ] as const
                      ).map((opt) => {
                        const enabled = !opt.wb || isWorkbenchEnabled(opt.wb);
                        const state = opt.wb ? workbenchStates[opt.wb] : 'builtin';
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              if (!enabled) {
                                showToast(
                                  `${opt.label} is ${state === 'disabled' ? 'turned off' : 'not installed'} on host — enable or download it on Custos Desktop`,
                                );
                                return;
                              }
                              void updateSetting('general.default_workbench', opt.id, `Default: ${opt.label}`);
                            }}
                            className="mob-pill"
                            style={{
                              borderColor: defaultWb === opt.id ? 'var(--accent)' : undefined,
                              color: defaultWb === opt.id ? 'var(--accent)' : undefined,
                              background: defaultWb === opt.id ? 'var(--accent-soft)' : undefined,
                              opacity: enabled ? 1 : 0.52,
                            }}
                          >
                            {opt.label}
                            {!enabled && (
                              <span style={{ fontSize: 10, opacity: 0.8 }}>
                                {state === 'disabled' ? ' · Off' : ' · Not installed'}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="mob-row-static" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 9 }}>
                    <div>
                      <div style={{ fontSize: 14, fontWeight: 650 }}>Tool Approval Policy</div>
                      <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>When agents pause for confirmation</div>
                    </div>
                    <div className="mob-segmented" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
                      {(
                        [
                          { id: 'balanced', label: 'Balanced' },
                          { id: 'strict', label: 'Strict' },
                          { id: 'workspace-write', label: 'Write Auto' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          className="mob-seg-btn"
                          data-active={approvalPolicy === opt.id}
                          onClick={() => void updateSetting('security.approval_policy', opt.id, `Policy: ${opt.label}`)}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="mob-row" style={{ justifyContent: 'space-between' }}>
                    <div>
                      <div style={{ fontSize: 14, fontWeight: 650 }}>Confirm Destructive Actions</div>
                      <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>Ask before discarding Git changes or deleting items</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={confirmDestructive}
                      onChange={(e) => void updateSetting('general.confirm_destructive', String(e.target.checked))}
                      style={{ width: 20, height: 20, accentColor: 'var(--accent)', flexShrink: 0 }}
                    />
                  </label>
                </div>
              </section>

              {/* Host Storage & Diagnostics */}
              <section style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                <span className="mob-section-label" style={{ paddingLeft: 4 }}>Host Storage &amp; Info</span>
                <div className="mob-group">
                  <div className="mob-row-static" style={{ justifyContent: 'space-between', minHeight: 42 }}>
                    <span style={{ fontSize: 13, color: 'var(--fg-muted)' }}>Profile Database</span>
                    <span className="mob-mono" style={{ fontSize: 12.5 }}>{dbMb}</span>
                  </div>
                  {casQuotaMb && (
                    <div className="mob-row-static" style={{ justifyContent: 'space-between', minHeight: 42 }}>
                      <span style={{ fontSize: 13, color: 'var(--fg-muted)' }}>CAS Artifact Quota</span>
                      <span className="mob-mono" style={{ fontSize: 12.5 }}>{casQuotaMb}</span>
                    </div>
                  )}
                  {(sessionCount !== null || taskCount !== null) && (
                    <div className="mob-row-static" style={{ justifyContent: 'space-between', minHeight: 42 }}>
                      <span style={{ fontSize: 13, color: 'var(--fg-muted)' }}>Stored Records</span>
                      <span className="mob-mono" style={{ fontSize: 12.5 }}>
                        {[
                          sessionCount !== null ? `${sessionCount} sessions` : '',
                          taskCount !== null ? `${taskCount} tasks` : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </div>
                  )}
                  <div className="mob-row-static" style={{ justifyContent: 'space-between', minHeight: 42 }}>
                    <span style={{ fontSize: 13, color: 'var(--fg-muted)' }}>Host Build</span>
                    <span className="mob-mono" style={{ fontSize: 12.5 }}>
                      {health?.appVersion || '0.1.0'} · {health?.hostPlatform || 'local'}
                    </span>
                  </div>
                  <div className="mob-row-static" style={{ padding: '10px 13px' }}>
                    <button
                      type="button"
                      disabled={pruning}
                      onClick={() => void handlePruneStorage()}
                      className="mob-btn"
                      style={{ width: '100%', minHeight: 42 }}
                    >
                      {pruning ? 'Pruning Cache…' : 'Reclaim & Prune Host Cache'}
                    </button>
                  </div>
                </div>
              </section>
            </>
          )}

          {tab === 'usage' && (
            <section style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
              <span className="mob-section-label" style={{ paddingLeft: 4 }}>AI Providers &amp; Quotas</span>
              {usage.length === 0 ? (
                <div className="mob-group">
                  <div className="mob-row-static" style={{ justifyContent: 'center', color: 'var(--fg-muted)', fontSize: 13, padding: 24 }}>
                    No provider usage recorded yet.
                  </div>
                </div>
              ) : (
                <div className="mob-group">
                  {usage.map((u, idx) => {
                    const pct =
                      typeof u.quotaPercent === 'number'
                        ? Math.min(100, Math.max(0, u.quotaPercent))
                        : null;
                    const barColor =
                      pct === null
                        ? 'var(--accent)'
                        : pct >= 80
                          ? 'var(--task-failed)'
                          : pct >= 60
                            ? 'var(--task-blocked)'
                            : 'var(--task-done)';
                    return (
                      <div
                        key={`${u.provider}-${idx}`}
                        className="mob-row-static"
                        style={{ flexDirection: 'column', alignItems: 'stretch', gap: 7 }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontSize: 14, fontWeight: 650 }}>{u.provider}</span>
                          {pct !== null ? (
                            <span className="mob-mono" style={{ fontSize: 12, fontWeight: 700, color: barColor }}>
                              {Math.round(pct)}% used
                            </span>
                          ) : (
                            <span className="mob-mono" style={{ fontSize: 12, color: 'var(--fg-muted)' }}>
                              ${u.costUsd.toFixed(2)}
                            </span>
                          )}
                        </div>
                        {pct !== null ? (
                          <div style={{ height: 7, borderRadius: 999, background: 'var(--surface-2)', overflow: 'hidden' }}>
                            <div style={{ width: `${pct}%`, height: '100%', background: barColor }} />
                          </div>
                        ) : (
                          <div className="mob-mono" style={{ fontSize: 11.5, color: 'var(--fg-muted)' }}>
                            In: {u.tokensIn.toLocaleString()} · Out: {u.tokensOut.toLocaleString()} tokens
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
