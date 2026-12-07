import React, { useCallback, useEffect, useState } from 'react';
import { useMobileCore } from '../providers/MobileCoreProvider';
import { CloseIcon } from './MobileIcons';

export const MobileSettingsSheet: React.FC<{
  open: boolean;
  onClose: () => void;
  onOpenSetup: () => void;
}> = ({ open, onClose, onOpenSetup }) => {
  const { core, theme, toggleTheme, showToast } = useMobileCore();
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [storage, setStorage] = useState<Record<string, unknown> | null>(null);
  const [quota, setQuota] = useState<Record<string, unknown> | null>(null);
  const [health, setHealth] = useState<{ appVersion?: string; hostPlatform?: string } | null>(null);
  const [pruning, setPruning] = useState(false);

  const load = useCallback(async () => {
    const [s, st, q, h] = await Promise.all([
      core.setupSettings.getSettings().catch(() => ({} as Record<string, string>)),
      core.setupSettings.getStorageStats().catch(() => null),
      core.setupSettings.getStorageQuota().catch(() => null),
      core.setupSettings.getHealth().catch(() => null),
    ]);
    setSettings(s);
    setStorage(st);
    setQuota(q);
    setHealth(h);
  }, [core.setupSettings]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  if (!open) return null;

  const update = async (key: string, value: string, toast?: string) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
    try {
      const next = await core.setupSettings.saveSettings({ [key]: value });
      setSettings(next);
      if (toast) showToast(toast);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Failed to save setting');
    }
  };

  const defaultWb = settings['general.default_workbench'] || 'last';
  const approvalPolicy = settings['security.approval_policy'] || 'balanced';
  const confirmDestructive = settings['general.confirm_destructive'] !== 'false';
  const dbBytes = Number(
    (storage as Record<string, unknown> | null)?.db_bytes ??
      (storage as Record<string, unknown> | null)?.database_bytes ??
      (storage as Record<string, unknown> | null)?.db_size_bytes ??
      0,
  );
  const dbMb = dbBytes > 0 ? `${(dbBytes / (1024 * 1024)).toFixed(1)} MB` : 'Local SQLite';
  const casQuotaMb =
    typeof quota?.cas_quota_mb === 'number' ? `${quota.cas_quota_mb} MB` : null;
  const sessionCount =
    typeof storage?.sessions === 'number' ? Number(storage.sessions) : null;
  const taskCount = typeof storage?.tasks === 'number' ? Number(storage.tasks) : null;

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
    <div className="mob-sheet-backdrop" onClick={onClose}>
      <div
        className="mob-sheet"
        style={{ height: '86dvh', maxHeight: '86dvh', display: 'flex', flexDirection: 'column', gap: 14 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div>
            <div style={{ fontSize: 17, fontWeight: 750 }}>App Settings</div>
            <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>
              Appearance, approvals, and workspace defaults
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSetup();
              }}
              className="mob-pill"
              style={{ fontSize: 11.5 }}
            >
              Setup
            </button>
            <button
              type="button"
              aria-label="Close settings"
              onClick={onClose}
              className="mob-btn"
              style={{ minHeight: 34, width: 34, padding: 0 }}
            >
              <CloseIcon size={16} />
            </button>
          </div>
        </div>

        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* Appearance */}
          <div className="mob-card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 650 }}>Appearance</div>
              <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>
                Currently using {theme === 'dark' ? 'Graphite Dark' : 'Warm Paper Light'}
              </div>
            </div>
            <button type="button" onClick={toggleTheme} className="mob-btn">
              Switch to {theme === 'dark' ? 'Light' : 'Dark'}
            </button>
          </div>

          {/* Default Workbench */}
          <div className="mob-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 650 }}>Default Workbench</div>
              <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>
                Synced with your desktop Custos profile
              </div>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {(
                [
                  { id: 'last', label: 'Last' },
                  { id: 'assistant', label: 'Copilot' },
                  { id: 'engineering', label: 'Coding' },
                  { id: 'research', label: 'Research' },
                  { id: 'quant', label: 'Quant' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => void update('general.default_workbench', opt.id, `Default set to ${opt.label}`)}
                  className="mob-pill"
                  style={{
                    borderColor: defaultWb === opt.id ? 'var(--accent)' : undefined,
                    color: defaultWb === opt.id ? 'var(--accent)' : undefined,
                    fontWeight: defaultWb === opt.id ? 650 : 500,
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Tool Approval Policy */}
          <div className="mob-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 650 }}>Tool Approval Policy</div>
              <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>
                Controls when agents pause for confirmation
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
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
                  onClick={() => void update('security.approval_policy', opt.id, `Policy: ${opt.label}`)}
                  className="mob-btn"
                  style={{
                    fontSize: 12,
                    borderColor: approvalPolicy === opt.id ? 'var(--accent)' : undefined,
                    color: approvalPolicy === opt.id ? 'var(--accent)' : undefined,
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Confirm Destructive */}
          <label className="mob-card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, cursor: 'pointer' }}>
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 650 }}>Confirm Destructive Actions</div>
              <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>
                Ask before discarding Git changes or removing worktrees
              </div>
            </div>
            <input
              type="checkbox"
              checked={confirmDestructive}
              onChange={(e) => void update('general.confirm_destructive', String(e.target.checked))}
              style={{ width: 18, height: 18, accentColor: 'var(--accent)' }}
            />
          </label>

          {/* Storage & About */}
          <div className="mob-card" style={{ display: 'flex', flexDirection: 'column', gap: 7, fontSize: 12.5 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--fg-muted)' }}>Profile Database</span>
              <span className="mob-mono">{dbMb}</span>
            </div>
            {casQuotaMb && (
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--fg-muted)' }}>CAS Artifact Quota</span>
                <span className="mob-mono">{casQuotaMb}</span>
              </div>
            )}
            {(sessionCount !== null || taskCount !== null) && (
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--fg-muted)' }}>Stored Records</span>
                <span className="mob-mono">
                  {[
                    sessionCount !== null ? `${sessionCount} sessions` : '',
                    taskCount !== null ? `${taskCount} tasks` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--fg-muted)' }}>Host Version</span>
              <span className="mob-mono">{health?.appVersion || '0.1.0'}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--fg-muted)' }}>Host Platform</span>
              <span className="mob-mono">{health?.hostPlatform || 'local'}</span>
            </div>
            <button
              type="button"
              disabled={pruning}
              onClick={() => void handlePruneStorage()}
              className="mob-btn"
              style={{ marginTop: 4, width: '100%' }}
            >
              {pruning ? 'Pruning…' : 'Reclaim & Prune Cache'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
