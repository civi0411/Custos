import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  groupWorkspacesByRepo,
  parseGitHubTarget,
  type HostWorkspaceLiveStats,
  type MobileGitHubOverview,
  type MobileGitHubRepo,
  type MobileSessionSummary,
  type MobileTask,
  type MobileWorkbenchId,
  type MobileWorkspace,
} from '@mobile-core/index';
import { useMobileCore } from '../providers/MobileCoreProvider';
import { BottomSearchBar } from '../components/BottomSearchBar';
import {
  ChevronRightIcon,
  DownloadIcon,
  GitBranchIcon,
  GitHubIcon,
  PinIcon,
  TerminalIcon,
} from '../components/MobileIcons';
import { HostTasksPanel, NewTaskSheet } from './HostTasksPanel';

type HostSubTab = 'host' | 'github' | 'tasks';

export const WorkspacesScreen: React.FC<{
  isActive?: boolean;
  onOpenWorkspace: (ws: MobileWorkspace, wb?: MobileWorkbenchId, seedPrompt?: string) => void;
  onStartTaskSession: (session: MobileSessionSummary) => void;
  onOpenLauncher: (mode?: 'host' | 'github' | 'quick') => void;
  onOpenAccount: () => void;
}> = ({ isActive = true, onOpenWorkspace, onStartTaskSession, onOpenLauncher, onOpenAccount }) => {
  const { core, liveTick, showToast } = useMobileCore();
  const [subTab, setSubTab] = useState<HostSubTab>('host');
  const [taskMode, setTaskMode] = useState<'list' | 'board'>('list');
  const [loading, setLoading] = useState(true);
  const [workspaces, setWorkspaces] = useState<MobileWorkspace[]>([]);
  const [liveStats, setLiveStats] = useState<Record<string, HostWorkspaceLiveStats>>({});
  const [tasks, setTasks] = useState<MobileTask[]>([]);
  const [query, setQuery] = useState('');

  // GitHub first-class state
  const [ghOverview, setGhOverview] = useState<MobileGitHubOverview | null>(null);
  const [ghRepos, setGhRepos] = useState<MobileGitHubRepo[]>([]);
  const [loadingGh, setLoadingGh] = useState(false);
  const [cloningSlug, setCloningSlug] = useState<string | null>(null);
  const [newTaskOpen, setNewTaskOpen] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [ws, tk, terms, sess] = await Promise.all([
        core.work.listWorkspaces().catch(() => []),
        core.work.listTasks().catch(() => []),
        core.ops.listTerminals().catch(() => []),
        core.sessions.listSessions().catch(() => []),
      ]);
      setWorkspaces(ws);
      setTasks(tk);

      const statsMap: Record<string, HostWorkspaceLiveStats> = {};
      for (const w of ws) {
        statsMap[w.id] = {
          workspaceId: w.id,
          liveTerminalCount: 0,
          activeSessionCount: 0,
          needsYouSessionCount: 0,
          dirtyCount: w.dirtyFileCount ?? 0,
        };
      }
      for (const t of terms) {
        if (t.alive && t.workspaceId && statsMap[t.workspaceId]) {
          statsMap[t.workspaceId].liveTerminalCount += 1;
        }
      }
      for (const s of sess) {
        if (s.workspaceId && statsMap[s.workspaceId]) {
          if (s.urgency === 'working') statsMap[s.workspaceId].activeSessionCount += 1;
          if (s.urgency === 'needs_you') statsMap[s.workspaceId].needsYouSessionCount += 1;
        }
      }
      setLiveStats(statsMap);
    } finally {
      setLoading(false);
    }
  }, [core.ops, core.sessions, core.work]);

  const loadGitHub = useCallback(async () => {
    setLoadingGh(true);
    try {
      const ov = await core.setupSettings.getGitHubOverview().catch(() => null);
      setGhOverview(ov);
      if (ov?.authenticated) {
        const list = await core.setupSettings.listGitHubRepos(25).catch(() => []);
        setGhRepos(list);
      } else {
        setGhRepos([]);
      }
    } finally {
      setLoadingGh(false);
    }
  }, [core.setupSettings]);

  useEffect(() => {
    if (!isActive || (typeof document !== 'undefined' && document.hidden)) return;
    void loadAll();
  }, [isActive, loadAll, liveTick]);

  useEffect(() => {
    if (isActive && subTab === 'github' && ghOverview === null) {
      void loadGitHub();
    }
  }, [ghOverview, isActive, loadGitHub, subTab]);

  const q = query.trim().toLowerCase();
  const filteredWs = useMemo(
    () =>
      q
        ? workspaces.filter(
            (w) =>
              w.name.toLowerCase().includes(q) ||
              w.projectName.toLowerCase().includes(q) ||
              w.branch.toLowerCase().includes(q) ||
              (w.githubRepo || '').toLowerCase().includes(q),
          )
        : workspaces,
    [q, workspaces],
  );
  const repoGroups = useMemo(() => groupWorkspacesByRepo(filteredWs), [filteredWs]);
  const filteredTasks = q ? tasks.filter((t) => t.title.toLowerCase().includes(q)) : tasks;
  const parsedGhQuery = parseGitHubTarget(query);
  const filteredGhRepos =
    q && !parsedGhQuery
      ? ghRepos.filter(
          (r) =>
            r.nameWithOwner.toLowerCase().includes(q) ||
            (r.description || '').toLowerCase().includes(q),
        )
      : ghRepos;

  const findHostWsForSlug = (slug: string): MobileWorkspace | undefined => {
    const clean = slug.toLowerCase();
    const repoOnly = clean.split('/').pop() || clean;
    return workspaces.find(
      (w) =>
        w.githubRepo?.toLowerCase() === clean ||
        w.projectName.toLowerCase() === repoOnly ||
        w.name.toLowerCase() === repoOnly,
    );
  };

  const handleCloneRepo = async (slug: string, seedPrompt?: string) => {
    setCloningSlug(slug);
    try {
      const res = await core.setupSettings.cloneGitHubRepo(slug);
      showToast(`Cloned ${res.repo} to host`);
      await loadAll();
      if (res.workspace) {
        onOpenWorkspace(res.workspace, 'coding', seedPrompt);
      }
    } catch (e) {
      showToast(e instanceof Error ? e.message : `Failed to clone ${slug}`);
    } finally {
      setCloningSlug(null);
    }
  };

  const launchSessionForTask = async (task: MobileTask) => {
    try {
      const sid = await core.sessions.createSession(task.workbench, task.id);
      onStartTaskSession({
        id: sid,
        title: task.title,
        workbench: task.workbench,
        workspaceId: task.workspaceId,
        taskId: task.id,
        urgency: 'working',
        preview: 'Bound to task',
      });
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div className="mob-content mob-content-float" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* 3-Way Segmented: [Open on Host | GitHub | Tasks] */}
        <div className="mob-segmented" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
          {(
            [
              { id: 'host', label: workspaces.length > 0 ? `Open (${workspaces.length})` : 'Open' },
              { id: 'github', label: 'GitHub' },
              { id: 'tasks', label: tasks.length > 0 ? `Tasks (${tasks.length})` : 'Tasks' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              className="mob-seg-btn"
              data-active={subTab === t.id}
              onClick={() => setSubTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        {subTab === 'tasks' && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 2px' }}>
            <span className="mob-section-label">{filteredTasks.length} tasks</span>
            <div className="mob-segmented" style={{ gridTemplateColumns: '1fr 1fr', width: 118 }}>
              <button type="button" className="mob-seg-btn" style={{ minHeight: 28, fontSize: 11.5 }} data-active={taskMode === 'list'} onClick={() => setTaskMode('list')}>
                List
              </button>
              <button type="button" className="mob-seg-btn" style={{ minHeight: 28, fontSize: 11.5 }} data-active={taskMode === 'board'} onClick={() => setTaskMode('board')}>
                Board
              </button>
            </div>
          </div>
        )}

        {subTab === 'host' && (
          loading ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="mob-skeleton" style={{ height: 110 }} />
              <div className="mob-skeleton" style={{ height: 96 }} />
            </div>
          ) : repoGroups.length === 0 ? (
            <div className="mob-group">
              <div className="mob-row-static" style={{ flexDirection: 'column', alignItems: 'center', textAlign: 'center', padding: 26, gap: 10 }}>
                <div style={{ fontSize: 14.5, fontWeight: 650 }}>
                  {q ? 'No matching workspaces' : 'No workspaces open on this host'}
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--fg-muted)' }}>
                  Open a project on desktop or clone any repository from GitHub directly.
                </div>
                <button type="button" onClick={() => setSubTab('github')} className="mob-btn mob-btn-primary">
                  <GitHubIcon size={15} />
                  <span>Open from GitHub</span>
                </button>
              </div>
            </div>
          ) : (
            (() => {
              const multiGroups = repoGroups.filter((g) => g.workspaces.length > 1);
              const singleWorkspaces = repoGroups
                .filter((g) => g.workspaces.length === 1)
                .flatMap((g) => g.workspaces);
              const renderWorkspaceRow = (ws: MobileWorkspace) => {
                const st = liveStats[ws.id];
                const dirty = st?.dirtyCount ?? ws.dirtyFileCount ?? 0;
                const activeCount = (st?.activeSessionCount ?? 0) + (st?.needsYouSessionCount ?? 0);
                const dotColor =
                  (st?.needsYouSessionCount ?? 0) > 0
                    ? 'var(--task-blocked)'
                    : activeCount > 0
                      ? 'var(--accent)'
                      : dirty > 0
                        ? 'var(--task-blocked)'
                        : 'var(--task-done)';
                return (
                  <div key={ws.id} className="mob-row-static" style={{ padding: '4px 6px 4px 12px', gap: 4 }}>
                    <button
                      type="button"
                      onClick={() => onOpenWorkspace(ws, 'coding')}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        minHeight: 50,
                        textAlign: 'left',
                        border: 0,
                        background: 'transparent',
                        padding: '6px 0',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 11,
                      }}
                    >
                      <span className="mob-tile-sm">
                        <GitBranchIcon size={15} color={activeCount > 0 ? 'var(--accent)' : 'var(--fg-subtle)'} />
                        <span
                          className={activeCount > 0 ? 'mob-status-ring mob-dot-pulse' : 'mob-status-ring'}
                          style={{ width: 9, height: 9, background: dotColor }}
                        />
                      </span>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: 15, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {ws.name}
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 2, fontSize: 12.5, color: 'var(--fg-muted)' }}>
                          <span className="mob-mono" style={{ fontSize: 12 }}>{ws.branch}</span>
                          {dirty > 0 && (
                            <span style={{ color: 'var(--task-blocked)', fontSize: 11.5, fontWeight: 550 }}>
                              · {dirty} changed
                            </span>
                          )}
                          {(st?.liveTerminalCount ?? 0) > 0 && (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                              · <TerminalIcon size={11} />
                              <span className="mob-mono">{st?.liveTerminalCount}</span>
                            </span>
                          )}
                          {activeCount > 0 && (
                            <span style={{ color: 'var(--accent)', fontWeight: 600 }}>
                              · {activeCount} live
                            </span>
                          )}
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      aria-label={ws.isPinned ? `Unpin ${ws.name}` : `Pin ${ws.name}`}
                      onClick={() => {
                        core.work.togglePinWorkspace(ws.id);
                        void loadAll();
                      }}
                      className="mob-icon-btn"
                      style={{ width: 34, height: 34, color: ws.isPinned ? 'var(--wb-quant)' : 'var(--fg-muted)' }}
                    >
                      <PinIcon size={14} />
                    </button>
                    <ChevronRightIcon size={15} color="var(--fg-muted)" />
                  </div>
                );
              };

              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                  {multiGroups.map((group) => (
                    <section key={group.repoKey} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div className="mob-section-head">
                        <span className="mob-section-label">
                          {group.repoLabel} ({group.workspaces.length})
                        </span>
                        {group.githubRepo && (
                          <span className="mob-mono" style={{ fontSize: 11, color: 'var(--fg-muted)' }}>
                            {group.githubRepo}
                          </span>
                        )}
                      </div>
                      <div className="mob-group">{group.workspaces.map(renderWorkspaceRow)}</div>
                    </section>
                  ))}

                  {singleWorkspaces.length > 0 && (
                    <section style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div className="mob-section-head">
                        <span className="mob-section-label">
                          Open Repositories ({singleWorkspaces.length})
                        </span>
                      </div>
                      <div className="mob-group">{singleWorkspaces.map(renderWorkspaceRow)}</div>
                    </section>
                  )}
                </div>
              );
            })()
          )
        )}

        {subTab === 'github' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {parsedGhQuery && (
              <div className="mob-group" style={{ borderColor: 'var(--accent)' }}>
                <div className="mob-row-static" style={{ justifyContent: 'space-between' }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="mob-mono" style={{ fontSize: 13.5, fontWeight: 700 }}>
                      {parsedGhQuery.slug}
                      {parsedGhQuery.number ? ` #${parsedGhQuery.number}` : ''}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--fg-muted)' }}>
                      Detected GitHub {parsedGhQuery.kind.toUpperCase()}
                    </div>
                  </div>
                  {(() => {
                    const local = findHostWsForSlug(parsedGhQuery.slug);
                    const seed =
                      parsedGhQuery.kind === 'pr' && parsedGhQuery.number
                        ? `Review PR #${parsedGhQuery.number} in ${parsedGhQuery.slug}`
                        : parsedGhQuery.kind === 'issue' && parsedGhQuery.number
                          ? `Investigate Issue #${parsedGhQuery.number} in ${parsedGhQuery.slug}`
                          : undefined;
                    return local ? (
                      <button type="button" onClick={() => onOpenWorkspace(local, 'coding', seed)} className="mob-btn mob-btn-primary" style={{ minHeight: 36, fontSize: 12 }}>
                        Open
                      </button>
                    ) : (
                      <button type="button" disabled={cloningSlug !== null} onClick={() => void handleCloneRepo(parsedGhQuery.slug, seed)} className="mob-btn mob-btn-primary" style={{ minHeight: 36, fontSize: 12 }}>
                        <DownloadIcon size={14} />
                        <span>{cloningSlug === parsedGhQuery.slug ? 'Cloning…' : 'Clone & Open'}</span>
                      </button>
                    );
                  })()}
                </div>
              </div>
            )}

            {loadingGh && ghRepos.length === 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div className="mob-skeleton" style={{ height: 60 }} />
                <div className="mob-skeleton" style={{ height: 60 }} />
              </div>
            ) : !ghOverview?.authenticated ? (
              <div className="mob-group">
                <div className="mob-row-static" style={{ flexDirection: 'column', alignItems: 'center', textAlign: 'center', padding: 24, gap: 10 }}>
                  <GitHubIcon size={24} color="var(--fg-muted)" />
                  <div style={{ fontSize: 14.5, fontWeight: 650 }}>Connect GitHub in Account</div>
                  <div style={{ fontSize: 12.5, color: 'var(--fg-muted)', lineHeight: 1.45 }}>
                    Sign in with GitHub CLI on your desktop host to browse repositories and clone them straight into Custos workspaces.
                  </div>
                  <button type="button" onClick={onOpenAccount} className="mob-btn mob-btn-primary">
                    Open Account Hub
                  </button>
                </div>
              </div>
            ) : (
              <section style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                <div className="mob-section-head">
                  <span className="mob-section-label">
                    @{ghOverview.viewer?.login} · Repositories ({filteredGhRepos.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => void loadGitHub()}
                    style={{ border: 0, background: 'transparent', color: 'var(--accent)', fontSize: 12, fontWeight: 600, cursor: 'pointer', minHeight: 30 }}
                  >
                    Refresh
                  </button>
                </div>
                <div className="mob-group">
                  {filteredGhRepos.map((repo) => {
                    const local = findHostWsForSlug(repo.nameWithOwner);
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
                        {local ? (
                          <button type="button" onClick={() => onOpenWorkspace(local, 'coding')} className="mob-btn" style={{ minHeight: 36, fontSize: 12, color: 'var(--accent)', borderColor: 'var(--accent)', flexShrink: 0 }}>
                            Open
                          </button>
                        ) : (
                          <button type="button" disabled={cloningSlug !== null} onClick={() => void handleCloneRepo(repo.nameWithOwner)} className="mob-btn mob-btn-primary" style={{ minHeight: 36, fontSize: 12, flexShrink: 0 }}>
                            {isCloning ? 'Cloning…' : 'Clone'}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        )}

        {subTab === 'tasks' && (
          <HostTasksPanel
            tasks={filteredTasks}
            taskMode={taskMode}
            onStartTask={(t) => void launchSessionForTask(t)}
            onCompleteTask={async (t) => {
              try {
                await core.work.completeTask(t.id, t.status);
                showToast('Completed');
                await loadAll();
              } catch (err) {
                showToast(err instanceof Error ? err.message : String(err));
              }
            }}
            onDeleteTask={async (t) => {
              try {
                await core.work.deleteTask(t.id);
                showToast('Task deleted');
                await loadAll();
              } catch (err) {
                showToast(err instanceof Error ? err.message : String(err));
              }
            }}
          />
        )}
      </div>

      <BottomSearchBar
        value={query}
        onChange={setQuery}
        placeholder={
          subTab === 'host'
            ? 'Filter open repos & branches…'
            : subTab === 'github'
              ? 'Paste GitHub URL or search repos…'
              : 'Search tasks…'
        }
        primaryLabel={subTab === 'tasks' ? 'Task' : 'Open'}
        onPressPrimary={
          subTab === 'tasks'
            ? () => setNewTaskOpen(true)
            : () => onOpenLauncher(subTab === 'github' ? 'github' : 'host')
        }
      />

      {newTaskOpen && (
        <NewTaskSheet
          onClose={() => setNewTaskOpen(false)}
          onCreate={async (title, wb) => {
            try {
              await core.work.createTask({ title, workbench: wb, workspaceId: workspaces[0]?.id });
              setNewTaskOpen(false);
              showToast('Task created');
              await loadAll();
            } catch (err) {
              showToast(err instanceof Error ? err.message : String(err));
            }
          }}
        />
      )}
    </div>
  );
};
