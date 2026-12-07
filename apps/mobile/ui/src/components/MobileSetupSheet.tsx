import React, { useCallback, useEffect, useState } from 'react';
import type { MobileGitHubOverview, MobileGitHubRepo } from '@mobile-core/index';
import { useMobileCore } from '../providers/MobileCoreProvider';
import { CloseIcon, GitBranchIcon } from './MobileIcons';

export const MobileSetupSheet: React.FC<{
  open: boolean;
  onClose: () => void;
  onOpenSettings: () => void;
}> = ({ open, onClose, onOpenSettings }) => {
  const { core, activeHost, showToast } = useMobileCore();
  const [overview, setOverview] = useState<MobileGitHubOverview | null>(null);
  const [repos, setRepos] = useState<MobileGitHubRepo[]>([]);
  const [loading, setLoading] = useState(true);
  const [activating, setActivating] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const ov = await core.setupSettings.getGitHubOverview();
      setOverview(ov);
      if (ov.authenticated) {
        const list = await core.setupSettings.listGitHubRepos(12).catch(() => []);
        setRepos(list);
      } else {
        setRepos([]);
      }
    } catch {
      setOverview(null);
    } finally {
      setLoading(false);
    }
  }, [core.setupSettings]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  if (!open) return null;

  const activeAccount = overview?.accounts?.find((a) => a.active) || overview?.accounts?.[0];

  const handleActivate = async () => {
    setActivating(true);
    try {
      const res = await core.setupSettings.activateGitHubDefaults(activeAccount?.host || 'github.com');
      const total = res.bound_workspaces.length + res.already_bound_count;
      showToast(`Activated @${res.account.user} across ${total} workspaces`);
      await load();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Activation failed');
    } finally {
      setActivating(false);
    }
  };

  return (
    <div className="mob-sheet-backdrop" onClick={onClose}>
      <div
        className="mob-sheet"
        style={{ height: '88dvh', maxHeight: '88dvh', display: 'flex', flexDirection: 'column', gap: 14 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div>
            <div style={{ fontSize: 17, fontWeight: 750 }}>Setup &amp; Connections</div>
            <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>
              GitHub account, host pairing, and repository links
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSettings();
              }}
              className="mob-pill"
              style={{ fontSize: 11.5 }}
            >
              Settings
            </button>
            <button
              type="button"
              aria-label="Close setup"
              onClick={onClose}
              className="mob-btn"
              style={{ minHeight: 34, width: 34, padding: 0 }}
            >
              <CloseIcon size={16} />
            </button>
          </div>
        </div>

        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* Host Connection Summary */}
          <div className="mob-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 11, fontWeight: 650, color: 'var(--fg-muted)', textTransform: 'uppercase' }}>
                Connected Host
              </div>
              <div style={{ fontSize: 14, fontWeight: 650, marginTop: 2 }}>
                {activeHost?.name || 'Local Host'}
              </div>
              <div className="mob-mono" style={{ fontSize: 11, color: 'var(--fg-muted)', marginTop: 2 }}>
                {activeHost?.endpoint || 'http://127.0.0.1:3000'}
              </div>
            </div>
            <span
              className="mob-pill"
              style={{ color: 'var(--task-active)', borderColor: 'color-mix(in srgb, var(--task-active) 40%, transparent)' }}
            >
              Paired
            </span>
          </div>

          {/* GitHub Account Card */}
          <div className="mob-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13.5, fontWeight: 700 }}>
                <GitBranchIcon size={15} color="var(--accent)" />
                <span>GitHub Account</span>
              </div>
              <button
                type="button"
                onClick={() => void load()}
                className="mob-pill"
                style={{ fontSize: 11 }}
              >
                {loading ? 'Checking…' : 'Refresh'}
              </button>
            </div>

            {overview?.authenticated && overview.viewer ? (
              <>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  {overview.viewer.avatar_url && (
                    <img
                      src={overview.viewer.avatar_url}
                      alt={overview.viewer.login}
                      style={{ width: 40, height: 40, borderRadius: 999, border: '1px solid var(--border-default)' }}
                    />
                  )}
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 14, fontWeight: 700 }}>
                      {overview.viewer.name || overview.viewer.login}
                    </div>
                    <div className="mob-mono" style={{ fontSize: 12, color: 'var(--fg-muted)' }}>
                      @{overview.viewer.login} · {(activeAccount?.git_protocol || 'https').toUpperCase()}
                    </div>
                  </div>
                  <span className="mob-pill" style={{ color: 'var(--task-active)', fontSize: 11 }}>
                    Connected
                  </span>
                </div>

                {activeAccount?.scopes && activeAccount.scopes.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {activeAccount.scopes.map((s) => (
                      <span key={s} className="mob-mono" style={{ fontSize: 10.5, padding: '3px 7px', borderRadius: 6, background: 'var(--surface-0)', border: '1px solid var(--border-subtle)', color: 'var(--fg-muted)' }}>
                        {s}
                      </span>
                    ))}
                  </div>
                )}

                {overview.rate_limit?.core && (
                  <div style={{ fontSize: 11.5, color: 'var(--fg-muted)' }}>
                    API quota:{' '}
                    <span className="mob-mono" style={{ color: 'var(--fg-editor)', fontWeight: 600 }}>
                      {overview.rate_limit.core.remaining.toLocaleString()} / {overview.rate_limit.core.limit.toLocaleString()}
                    </span>
                  </div>
                )}

                <button
                  type="button"
                  disabled={activating}
                  onClick={() => void handleActivate()}
                  className="mob-btn mob-btn-primary"
                  style={{ width: '100%' }}
                >
                  {activating ? 'Activating…' : 'Activate All GitHub Links'}
                </button>
              </>
            ) : (
              <div style={{ fontSize: 12.5, color: 'var(--fg-muted)', lineHeight: 1.5 }}>
                {loading
                  ? 'Checking host GitHub CLI connection…'
                  : 'Sign in with GitHub CLI on your desktop host (Setup → GitHub) to activate PRs, Issues, and remote sync.'}
              </div>
            )}
          </div>

          {/* GitHub Repositories List */}
          {repos.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontSize: 11, fontWeight: 650, color: 'var(--fg-muted)', textTransform: 'uppercase', paddingLeft: 2 }}>
                Your GitHub Repositories ({repos.length})
              </div>
              {repos.map((repo) => (
                <a
                  key={repo.nameWithOwner}
                  href={repo.url}
                  target="_blank"
                  rel="noreferrer"
                  className="mob-card"
                  style={{ textDecoration: 'none', color: 'inherit', display: 'flex', flexDirection: 'column', gap: 4 }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span className="mob-mono" style={{ fontSize: 12.5, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {repo.nameWithOwner}
                    </span>
                    <span className="mob-pill" style={{ fontSize: 10.5 }}>
                      {repo.isPrivate ? 'Private' : 'Public'}
                    </span>
                  </div>
                  {repo.description && (
                    <div style={{ fontSize: 12, color: 'var(--fg-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {repo.description}
                    </div>
                  )}
                </a>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
