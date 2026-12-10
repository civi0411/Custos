import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  groupWorkspacesByRepo,
  parseGitHubTarget,
  type MobileGitHubRepo,
  type MobileWorkbenchId,
  type MobileWorkspace,
} from '@mobile-core/index';
import { useMobileCore } from '../providers/MobileCoreProvider';
import { WorkbenchOwlImage } from './MobileBotAvatar';
import {
  ChevronRightIcon,
  CloseIcon,
  DownloadIcon,
  GitBranchIcon,
  GitHubIcon,
  MonitorIcon,
  PlusIcon,
} from './MobileIcons';

type LauncherMode = 'host' | 'github' | 'quick';

const WORKBENCH_META: Array<{ id: MobileWorkbenchId; desc: string }> = [
  { id: 'coding', desc: 'Edit code, run terminals, stage diffs, open PRs' },
  { id: 'copilot', desc: 'Daily planning, drafts, notes, and quick Q&A' },
  { id: 'research', desc: 'Literature review, citations, and experiments' },
  { id: 'quant', desc: 'Strategy review, risk checks, and market notes' },
];

/**
 * Unified Open / New Workspace Launcher:
 * - On Host: pick an existing repo/worktree or branch a new worktree on the paired computer.
 * - From GitHub: paste a GitHub Repo/PR/Issue URL or pick a repo to clone & open directly on the host.
 * - Quick Chat: start a standalone session across any Custos workbench.
 */
export const NewWorkspaceSheet: React.FC<{
  open: boolean;
  initialMode?: LauncherMode;
  workspaces: MobileWorkspace[];
  onClose: () => void;
  onOpenWorkspace: (ws: MobileWorkspace, wb?: MobileWorkbenchId, seedPrompt?: string) => void;
  onLaunchStandalone: (wb: MobileWorkbenchId) => void;
  onWorkspacesChanged: () => void;
}> = ({
  open,
  initialMode = 'host',
  workspaces,
  onClose,
  onOpenWorkspace,
  onLaunchStandalone,
  onWorkspacesChanged,
}) => {
  const { core, activeHost, palette, showToast, workbenchStates, isWorkbenchEnabled } = useMobileCore();
  const [mode, setMode] = useState<LauncherMode>(initialMode);
  const [selectedRepoKey, setSelectedRepoKey] = useState<string>('');
  const [newBranchName, setNewBranchName] = useState('');
  const [creatingBranch, setCreatingBranch] = useState(false);

  const [ghInput, setGhInput] = useState('');
  const [cloneDir, setCloneDir] = useState('');
  const [ghRepos, setGhRepos] = useState<MobileGitHubRepo[]>([]);
  const [loadingGh, setLoadingGh] = useState(false);
  const [cloningSlug, setCloningSlug] = useState<string | null>(null);

  useEffect(() => {
    if (open) setMode(initialMode);
  }, [initialMode, open]);

  const repoGroups = useMemo(() => groupWorkspacesByRepo(workspaces), [workspaces]);

  useEffect(() => {
    if (!selectedRepoKey && repoGroups[0]) {
      setSelectedRepoKey(repoGroups[0].repoKey);
    }
  }, [repoGroups, selectedRepoKey]);

  const loadGitHubRepos = useCallback(
    async (query?: string) => {
      setLoadingGh(true);
      try {
        const list = await core.setupSettings.listGitHubRepos(20, query);
        setGhRepos(list);
      } catch {
        setGhRepos([]);
      } finally {
        setLoadingGh(false);
      }
    },
    [core.setupSettings],
  );

  useEffect(() => {
    if (open && mode === 'github' && ghRepos.length === 0) {
      void loadGitHubRepos();
    }
  }, [ghRepos.length, loadGitHubRepos, mode, open]);

  if (!open) return null;

  const activeGroup = repoGroups.find((g) => g.repoKey === selectedRepoKey) ?? repoGroups[0] ?? null;
  const parsedTarget = parseGitHubTarget(ghInput);

  const findHostWorkspaceForRepo = (slug: string): MobileWorkspace | undefined => {
    const clean = slug.toLowerCase();
    const repoOnly = clean.split('/').pop() || clean;
    return workspaces.find(
      (w) =>
        w.githubRepo?.toLowerCase() === clean ||
        w.projectName.toLowerCase() === repoOnly ||
        w.name.toLowerCase() === repoOnly,
    );
  };

  const handleCloneAndOpen = async (slug: string, seedPrompt?: string) => {
    setCloningSlug(slug);
    try {
      const res = await core.setupSettings.cloneGitHubRepo(slug, cloneDir || undefined);
      onWorkspacesChanged();
      showToast(`Cloned ${res.repo} to host`);
      if (res.workspace) {
        onClose();
        onOpenWorkspace(res.workspace, 'coding', seedPrompt);
      } else {
        const refreshed = await core.work.listWorkspaces().catch(() => []);
        const match =
          refreshed.find((w) => w.path === res.path) ||
          refreshed.find((w) => w.githubRepo?.toLowerCase() === slug.toLowerCase());
        onClose();
        if (match) onOpenWorkspace(match, 'coding', seedPrompt);
      }
    } catch (e) {
      showToast(e instanceof Error ? e.message : `Failed to clone ${slug}`);
    } finally {
      setCloningSlug(null);
    }
  };

  const handleCreateWorktree = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeGroup || !newBranchName.trim()) return;
    const parent = activeGroup.workspaces.find((w) => w.isPrimary) ?? activeGroup.workspaces[0];
    if (!parent) return;
    setCreatingBranch(true);
    try {
      const ws = await core.work.createWorktree({
        parentWorkspace: parent,
        branch: newBranchName.trim(),
        githubRepo: activeGroup.githubRepo,
      });
      setNewBranchName('');
      onWorkspacesChanged();
      showToast(`Created worktree on ${ws.branch}`);
      onClose();
      onOpenWorkspace(ws, 'coding');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to create worktree');
    } finally {
      setCreatingBranch(false);
    }
  };

  const q = ghInput.trim().toLowerCase();
  const filteredRepos = q && !parsedTarget
    ? ghRepos.filter(
        (r) =>
          r.nameWithOwner.toLowerCase().includes(q) ||
          (r.description || '').toLowerCase().includes(q),
      )
    : ghRepos;

  return (
    <div
      className="mob-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Open or start workspace"
      onClick={onClose}
    >
      <div
        className="mob-sheet"
        style={{ height: '88dvh', maxHeight: '88dvh', display: 'flex', flexDirection: 'column', gap: 13 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mob-grabber" />

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div>
            <div style={{ fontSize: 17, fontWeight: 750 }}>Start or Open Work</div>
            <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>
              Running on {activeHost?.name || 'Host Computer'}
            </div>
          </div>
          <button
            type="button"
            aria-label="Close launcher"
            onClick={onClose}
            className="mob-icon-btn"
          >
            <CloseIcon size={18} />
          </button>
        </div>

        <div className="mob-segmented" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
          {(
            [
              { id: 'host', label: 'On Host' },
              { id: 'github', label: 'GitHub' },
              { id: 'quick', label: 'Quick Chat' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              className="mob-seg-btn"
              data-active={mode === item.id}
              onClick={() => setMode(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14, paddingBottom: 8 }}>
          {mode === 'host' && (
            <>
              {repoGroups.length === 0 ? (
                <div className="mob-group">
                  <div className="mob-row-static" style={{ flexDirection: 'column', alignItems: 'center', textAlign: 'center', padding: 24, gap: 10 }}>
                    <MonitorIcon size={24} color="var(--fg-muted)" />
                    <div style={{ fontSize: 14, fontWeight: 650 }}>No repositories open on host</div>
                    <div style={{ fontSize: 12.5, color: 'var(--fg-muted)' }}>
                      Switch to the GitHub tab to clone a repository directly to your computer.
                    </div>
                    <button type="button" onClick={() => setMode('github')} className="mob-btn mob-btn-primary">
                      Browse GitHub Repos
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <section style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                    <span className="mob-section-label" style={{ paddingLeft: 4 }}>
                      1. Choose Repository on Host
                    </span>
                    <div className="mob-scroll-x">
                      {repoGroups.map((g) => {
                        const active = activeGroup?.repoKey === g.repoKey;
                        return (
                          <button
                            key={g.repoKey}
                            type="button"
                            onClick={() => setSelectedRepoKey(g.repoKey)}
                            className="mob-pill"
                            style={{
                              borderColor: active ? 'var(--accent)' : undefined,
                              color: active ? 'var(--accent)' : undefined,
                              background: active ? 'var(--accent-soft)' : undefined,
                            }}
                          >
                            <span>{g.repoLabel}</span>
                            <span className="mob-mono" style={{ fontSize: 11, opacity: 0.75 }}>
                              ({g.workspaces.length})
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </section>

                  {activeGroup && (
                    <>
                      <section style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                        <span className="mob-section-label" style={{ paddingLeft: 4 }}>
                          2. Open Existing Worktree
                        </span>
                        <div className="mob-group">
                          {activeGroup.workspaces.map((ws) => (
                            <button
                              key={ws.id}
                              type="button"
                              onClick={() => {
                                onClose();
                                onOpenWorkspace(ws, 'coding');
                              }}
                              className="mob-row"
                            >
                              <GitBranchIcon size={16} color="var(--accent)" />
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                  <span style={{ fontSize: 14, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {ws.name}
                                  </span>
                                  {ws.isPrimary && <span className="mob-chip mob-mono">primary</span>}
                                </div>
                                <div className="mob-mono" style={{ fontSize: 11.5, color: 'var(--fg-muted)', marginTop: 2 }}>
                                  {ws.branch}
                                </div>
                              </div>
                              <ChevronRightIcon size={16} color="var(--fg-muted)" />
                            </button>
                          ))}
                        </div>
                      </section>

                      <section style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                        <span className="mob-section-label" style={{ paddingLeft: 4 }}>
                          Or Create New Isolated Worktree
                        </span>
                        <form onSubmit={handleCreateWorktree} className="mob-group" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 9 }}>
                          <input
                            type="text"
                            className="mob-input mob-mono"
                            placeholder="New branch name (e.g. feat/mobile-nav)"
                            value={newBranchName}
                            onChange={(e) => setNewBranchName(e.target.value)}
                            autoCapitalize="none"
                            autoCorrect="off"
                          />
                          <button
                            type="submit"
                            disabled={creatingBranch || !newBranchName.trim()}
                            className="mob-btn mob-btn-primary"
                            style={{ minHeight: 42 }}
                          >
                            <PlusIcon size={15} />
                            <span>{creatingBranch ? 'Creating Worktree…' : `Create Worktree in ${activeGroup.repoLabel}`}</span>
                          </button>
                        </form>
                      </section>
                    </>
                  )}
                </>
              )}
            </>
          )}

          {mode === 'github' && (
            <>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <input
                  type="text"
                  className="mob-input mob-mono"
                  placeholder="Paste GitHub URL, owner/repo, or search…"
                  value={ghInput}
                  onChange={(e) => setGhInput(e.target.value)}
                  autoCapitalize="none"
                  autoCorrect="off"
                />
                <input
                  type="text"
                  className="mob-input mob-mono"
                  placeholder="Clone folder on host (optional, default ~/Projects)"
                  value={cloneDir}
                  onChange={(e) => setCloneDir(e.target.value)}
                  autoCapitalize="none"
                  autoCorrect="off"
                  style={{ fontSize: 14 }}
                />
              </div>

              {/* Smart Paste Intent Resolution */}
              {parsedTarget && (
                <div className="mob-group" style={{ borderColor: 'var(--accent)' }}>
                  <div className="mob-row-static" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 9 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <GitHubIcon size={17} color="var(--accent)" />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="mob-mono" style={{ fontSize: 13.5, fontWeight: 700 }}>
                          {parsedTarget.slug}
                          {parsedTarget.number ? ` #${parsedTarget.number}` : ''}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>
                          {parsedTarget.kind === 'pr'
                            ? 'Detected Pull Request link'
                            : parsedTarget.kind === 'issue'
                              ? 'Detected GitHub Issue link'
                              : 'Detected GitHub Repository'}
                        </div>
                      </div>
                    </div>
                    {(() => {
                      const localMatch = findHostWorkspaceForRepo(parsedTarget.slug);
                      const seedPrompt =
                        parsedTarget.kind === 'pr' && parsedTarget.number
                          ? `Review GitHub PR #${parsedTarget.number} in ${parsedTarget.slug}: https://github.com/${parsedTarget.slug}/pull/${parsedTarget.number}`
                          : parsedTarget.kind === 'issue' && parsedTarget.number
                            ? `Investigate GitHub Issue #${parsedTarget.number} in ${parsedTarget.slug}: https://github.com/${parsedTarget.slug}/issues/${parsedTarget.number}`
                            : undefined;
                      if (localMatch) {
                        return (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenWorkspace(localMatch, 'coding', seedPrompt);
                            }}
                            className="mob-btn mob-btn-primary"
                            style={{ minHeight: 42 }}
                          >
                            Open Existing Workspace ({localMatch.branch})
                          </button>
                        );
                      }
                      return (
                        <button
                          type="button"
                          disabled={cloningSlug !== null}
                          onClick={() => void handleCloneAndOpen(parsedTarget.slug, seedPrompt)}
                          className="mob-btn mob-btn-primary"
                          style={{ minHeight: 42 }}
                        >
                          <DownloadIcon size={15} />
                          <span>
                            {cloningSlug === parsedTarget.slug
                              ? 'Cloning to Host…'
                              : `Clone ${parsedTarget.slug} & Open`}
                          </span>
                        </button>
                      );
                    })()}
                  </div>
                </div>
              )}

              {/* GitHub Repository Catalog */}
              <section style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                <div className="mob-section-head">
                  <span className="mob-section-label">Your GitHub Repositories</span>
                  <button
                    type="button"
                    onClick={() => void loadGitHubRepos(ghInput.trim() || undefined)}
                    style={{ border: 0, background: 'transparent', color: 'var(--accent)', fontSize: 12, fontWeight: 600, cursor: 'pointer', minHeight: 30 }}
                  >
                    {loadingGh ? 'Loading…' : 'Refresh'}
                  </button>
                </div>

                {loadingGh && ghRepos.length === 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div className="mob-skeleton" style={{ height: 56 }} />
                    <div className="mob-skeleton" style={{ height: 56 }} />
                  </div>
                ) : filteredRepos.length === 0 ? (
                  <div className="mob-group">
                    <div className="mob-row-static" style={{ color: 'var(--fg-muted)', fontSize: 13, justifyContent: 'center', padding: 20 }}>
                      No GitHub repos loaded. Paste any `owner/repo` URL above or sign in under Account.
                    </div>
                  </div>
                ) : (
                  <div className="mob-group">
                    {filteredRepos.map((repo) => {
                      const localWs = findHostWorkspaceForRepo(repo.nameWithOwner);
                      const isCloning = cloningSlug === repo.nameWithOwner;
                      return (
                        <div key={repo.nameWithOwner} className="mob-row-static" style={{ justifyContent: 'space-between' }}>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span className="mob-mono" style={{ fontSize: 13, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {repo.nameWithOwner}
                              </span>
                              {repo.isPrivate && <span className="mob-chip">Private</span>}
                            </div>
                            {repo.description && (
                              <div style={{ fontSize: 11.5, color: 'var(--fg-muted)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {repo.description}
                              </div>
                            )}
                          </div>
                          {localWs ? (
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onOpenWorkspace(localWs, 'coding');
                              }}
                              className="mob-btn"
                              style={{ minHeight: 36, fontSize: 12, flexShrink: 0, color: 'var(--accent)', borderColor: 'var(--accent)' }}
                            >
                              Open
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={cloningSlug !== null}
                              onClick={() => void handleCloneAndOpen(repo.nameWithOwner)}
                              className="mob-btn mob-btn-primary"
                              style={{ minHeight: 36, fontSize: 12, flexShrink: 0 }}
                            >
                              {isCloning ? 'Cloning…' : 'Clone'}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </>
          )}

          {mode === 'quick' && (
            <section style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
              <span className="mob-section-label" style={{ paddingLeft: 4 }}>
                Start Standalone Workbench Session
              </span>
              <div className="mob-group">
                {WORKBENCH_META.map((item) => {
                  const wb = palette.workbenches[item.id];
                  const enabled = isWorkbenchEnabled(item.id);
                  const state = workbenchStates[item.id];
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        if (!enabled) {
                          showToast(
                            state === 'disabled'
                              ? `${wb.label} is turned off on host. Enable it from ${wb.label} tab or Settings → Storage on Custos Desktop.`
                              : `${wb.label} is not installed on host. Download & enable it on Custos Desktop.`,
                          );
                          return;
                        }
                        onClose();
                        onLaunchStandalone(item.id);
                      }}
                      className="mob-row"
                      style={{ opacity: enabled ? 1 : 0.55 }}
                    >
                      <WorkbenchOwlImage workbench={item.id} size={30} />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span style={{ fontSize: 14.5, fontWeight: 650, color: wb.accent }}>
                            {wb.label}
                          </span>
                          {!enabled && (
                            <span style={{ fontSize: 10.5, color: 'var(--fg-muted)', fontWeight: 500 }}>
                              {state === 'disabled' ? 'Disabled on host' : 'Not installed'}
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginTop: 2 }}>
                          {item.desc}
                        </div>
                      </div>
                      <ChevronRightIcon size={16} color="var(--fg-muted)" />
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
