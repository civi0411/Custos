import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Trash2 } from 'lucide-react';
import { useAppContext } from '@/context/AppContext';
import {
  LEFT_SIDEBAR_DEFAULT,
  LEFT_SIDEBAR_MAX,
  LEFT_SIDEBAR_MIN,
  useResizableWidth,
} from '@/hooks/useSpatialLayout';
import { daemonClient } from '@/api/daemon_client';
import { CollapsibleSection } from '@/components/common/CollapsibleSection';
import { normPath, formatRelativeTime, type WorkspaceSidebarProps } from './sidebar/types';
import { CopilotTaskHub } from './sidebar/CopilotTaskHub';
import { EngineeringWorkspaceTree } from './sidebar/EngineeringWorkspaceTree';
import { RecentActivityFlyout } from './sidebar/RecentActivityFlyout';
import { SidebarHeaderBar } from './sidebar/SidebarHeaderBar';
import { SidebarFooterBar } from './sidebar/SidebarFooterBar';
import { WorkspaceLifecycleModal } from './sidebar/WorkspaceLifecycleModal';
import { useProjectGroups } from './sidebar/useProjectGroups';
import { useSidebarLifecycle } from './sidebar/useSidebarLifecycle';
import { buildWorkbenchSidebarConfig, hasActiveRecentActivity } from './sidebar/workbenchConfig';

const ResearchStudyExplorer = React.lazy(() =>
  import('./sidebar/ResearchStudyExplorer').then((m) => ({ default: m.ResearchStudyExplorer }))
);
const QuantStrategyExplorer = React.lazy(() =>
  import('./sidebar/QuantStrategyExplorer').then((m) => ({ default: m.QuantStrategyExplorer }))
);

const workbenchSidebarLoading = (
  <div role="status" className="px-3 py-3 text-[11px] text-fg-muted">
    Loading workbench tools…
  </div>
);

export * from './sidebar/types';

export const WorkspaceSidebar: React.FC<WorkspaceSidebarProps> = ({
  currentProject,
  sessions: _sessions = [],
  allSessions = [],
  activeSessionId,
  onSelectSession,
  tasks: propTasks,
  selectedTaskId,
  onSelectTask,
  onDeleteSession,
  onRequestCreateTask,
  onNewSession,
  onShowToast,
  isSidebarCollapsed,
  workspaces: propWorkspaces,
  activeWorkspaceId: propActiveWorkspaceId,
  onSelectWorkspace: propOnSelectWorkspace,
  refreshWorkspaces: propRefreshWorkspaces,
  activeWorkbench = 'engineering',
  onOpenTab,
}) => {
  const {
    handleOpenFolderDirect,
    workspaces: ctxWorkspaces,
    activeWorkspaceId: ctxActiveWorkspaceId,
    setActiveWorkspaceId: ctxSetActiveWorkspaceId,
    refreshWorkspaces: ctxRefreshWorkspaces,
    activeDetection,
    tasks: ctxTasks,
    refreshTasks,
    cancelTask,
    isRecentActivityOpen: isRecentOpen,
    setIsRecentActivityOpen: setIsRecentOpen,
  } = useAppContext();

  const workspaces = propWorkspaces ?? ctxWorkspaces;
  const activeWorkspaceId = propActiveWorkspaceId ?? ctxActiveWorkspaceId;
  const onSelectWorkspace = propOnSelectWorkspace ?? ctxSetActiveWorkspaceId;
  const refreshWorkspaces = propRefreshWorkspaces ?? ctxRefreshWorkspaces;
  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId);
  const tasks = propTasks ?? ctxTasks ?? [];
  const activeSession = allSessions.find((session) => session.id === activeSessionId);

  const [filterQuery, setFilterQuery] = useState('');
  const [filterActiveOnly, setFilterActiveOnly] = useState(false);

  const [expandedProjects, setExpandedProjects] = useState<Record<string, boolean>>(() => {
    try { return JSON.parse(localStorage.getItem('custos.sidebar.expanded-projects') || '{"proj_agenthub":true}'); }
    catch { return { proj_agenthub: true }; }
  });
  const [expandedWorkspaces, setExpandedWorkspaces] = useState<Record<string, boolean>>(() => {
    try { return JSON.parse(localStorage.getItem('custos.sidebar.expanded-repos') || '{}'); }
    catch { return {}; }
  });
  useEffect(() => {
    try { localStorage.setItem('custos.sidebar.expanded-projects', JSON.stringify(expandedProjects)); } catch {}
  }, [expandedProjects]);
  useEffect(() => {
    try { localStorage.setItem('custos.sidebar.expanded-repos', JSON.stringify(expandedWorkspaces)); } catch {}
  }, [expandedWorkspaces]);

  const [creatingWorktreeFor, setCreatingWorktreeFor] = useState<string | null>(null);
  const [worktreeBranchInput, setWorktreeBranchInput] = useState('');
  const [isSubmittingWorktree, setIsSubmittingWorktree] = useState(false);

  const effectiveDetection = activeDetection;
  const currentProjectPath =
    effectiveDetection?.root_path || effectiveDetection?.path || activeWorkspace?.path || '';

  useEffect(() => {
    if (workspaces.length === 0) void refreshWorkspaces();
  }, [workspaces.length, refreshWorkspaces]);

  const handleSelectWorkspaceItem = async (wsId: string, wsPath: string) => {
    lifecycle.wakeWorktree(wsId);
    let ws = workspaces.find((w) => normPath(w.path) === normPath(wsPath))
      || workspaces.find((w) => w.id === wsId);
    if (!ws) {
      const detectedBranch =
        activeDetection?.worktrees?.find((wt: any) => normPath(wt.path) === normPath(wsPath))?.branch ||
        activeDetection?.branch ||
        'main';
      try {
        ws = await daemonClient.createWorkspace({
          name: wsPath.split('/').filter(Boolean).pop() || 'worktree',
          path: wsPath,
          kind: { type: 'git', repo_path: wsPath, branch: detectedBranch },
          metadata: { project_id: currentProject },
        });
        await refreshWorkspaces();
      } catch (err: any) {
        onShowToast?.(`Could not open workspace: ${err?.message || err}`);
        return;
      }
    }
    onSelectWorkspace(ws?.id || wsId);
  };

  const lifecycle = useSidebarLifecycle({
    workspaces,
    activeWorkspaceId,
    onSelectWorkspace,
    refreshWorkspaces,
    onSelectWorkspaceItem: handleSelectWorkspaceItem,
    onShowToast,
  });

  const getAgentActivity = useCallback((wsId: string, wsPath: string) => {
    const matched = allSessions.filter((s) => s.workspaceId === wsId || s.workspaceId === wsPath);
    if (matched.length === 0) return null;
    const latest = matched[0];
    const isRunning =
      latest.taskStatus === 'running' ||
      latest.messages?.some((m) => m.runStatus === 'running' || m.runStatus === 'queued');
    const isBlocked =
      latest.taskStatus === 'blocked' || latest.messages?.some((m) => m.runStatus === 'blocked');
    return {
      status: isRunning ? ('running' as const) : isBlocked ? ('blocked' as const) : ('completed' as const),
      title: latest.title || latest.preview || 'Agent task',
      model: latest.model || undefined,
      timeAgo: latest.time || undefined,
    };
  }, [allSessions]);

  const rawProjectGroups = useProjectGroups({
    currentProject,
    effectiveDetection,
    currentProjectPath,
    workspaces,
    activeWorkspaceId,
    activeWorkspace,
    allSessions,
    filterQuery,
    filterActiveOnly,
    getAgentActivity,
  });

  const projectGroups = useMemo(() => {
    if (Object.keys(lifecycle.hiddenRepos).length === 0) return rawProjectGroups;
    return rawProjectGroups
      .map((group) => ({
        ...group,
        workspaces: group.workspaces.filter((ws) => !lifecycle.hiddenRepos[normPath(ws.path) || ws.id]),
      }))
      .filter((group) => group.workspaces.length > 0);
  }, [rawProjectGroups, lifecycle.hiddenRepos]);

  const workbenchConfig = useMemo(
    () =>
      buildWorkbenchSidebarConfig({
        activeWorkbench,
        researchPath: lifecycle.researchPath,
        researchCount: lifecycle.researchStudies.length,
        tasks,
        projectGroups,
      }),
    [activeWorkbench, projectGroups, tasks, lifecycle.researchPath, lifecycle.researchStudies.length]
  );

  const hasActiveRecent = useMemo(
    () => hasActiveRecentActivity(allSessions, tasks),
    [allSessions, tasks]
  );

  const handleAddWorktree = async (wsId: string, branchName: string) => {
    const branch = branchName.trim();
    if (!branch) return;
    const parentWs = workspaces.find((w) => w.id === wsId);
    const basePath = (parentWs?.path || currentProjectPath).replace(/\/+$/, '');
    const branchSlug = branch.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'worktree';
    const worktreePath = `${basePath}.worktrees/${branchSlug}`;
    setIsSubmittingWorktree(true);
    try {
      const created = await daemonClient.createWorkspace({
        name: branch,
        path: worktreePath,
        kind: { type: 'git', repo_path: basePath, branch },
        metadata: { parent_repo: basePath, branch, pack: 'engineering', project_id: currentProject },
      });
      await refreshWorkspaces();
      setCreatingWorktreeFor(null);
      setWorktreeBranchInput('');
      if (created?.path) {
        await handleSelectWorkspaceItem(created.id, created.path);
        onShowToast?.(`Created worktree on branch "${branch}".`);
      }
    } catch (err: any) {
      onShowToast?.(`Failed to create worktree: ${err?.message || err}`);
    } finally {
      setIsSubmittingWorktree(false);
    }
  };

  const handleAddRepoToProject = async () => {
    try {
      const chosen = await daemonClient.pickFolder();
      if (!chosen) return;
      const det = await daemonClient.detectWorkspace(chosen);
      const repoName = det?.name || chosen.split('/').filter(Boolean).pop() || 'Repository';
      const created = await daemonClient.createWorkspace({
        name: repoName,
        path: chosen,
        kind: { type: 'git', repo_path: chosen, branch: 'main' },
        metadata: { project_id: currentProject },
      });
      await refreshWorkspaces();
      if (created?.id) {
        onSelectWorkspace(created.id);
        setExpandedWorkspaces((prev) => ({ ...prev, [created.id]: true }));
        onShowToast?.(`Added and activated repository "${repoName}".`);
      }
    } catch (err: any) {
      onShowToast?.(`Failed to add repository: ${err?.message || err}`);
    }
  };

  const handlePrimaryHeaderAction = () => {
    if (activeWorkbench === 'copilot') onRequestCreateTask?.();
    else if (activeWorkbench === 'research') void lifecycle.handleOpenStudyFolder();
    else if (activeWorkbench === 'quant') onOpenTab?.('alpha');
    else void handleOpenFolderDirect();
  };

  const handleRefreshRegistry = () => {
    if (activeWorkbench === 'copilot') void refreshTasks();
    else if (activeWorkbench === 'research') {
      void refreshWorkspaces();
      if (lifecycle.researchPath) {
        void daemonClient.detectWorkspace(lifecycle.researchPath).then(lifecycle.setResearchDetection).catch(() => {});
      }
    } else if (activeWorkbench === 'quant') {
      void refreshWorkspaces();
      void daemonClient.listQuantStrategies().catch(() => {});
    } else void refreshWorkspaces();
    onShowToast?.('Refreshed sidebar registry.');
  };

  const clearFilters = () => {
    setFilterQuery('');
    setFilterActiveOnly(false);
  };

  const bodyRef = useRef<HTMLDivElement>(null);
  const asideRef = useRef<HTMLElement>(null);
  const { width: sidebarWidth, startResize, resetWidth } = useResizableWidth(
    'custos.left-sidebar-width',
    LEFT_SIDEBAR_DEFAULT,
    LEFT_SIDEBAR_MIN,
    LEFT_SIDEBAR_MAX,
  );

  const handleRevealCurrent = () => {
    const activeEl = bodyRef.current?.querySelector('[data-sidebar-active="true"]');
    if (activeEl && 'scrollIntoView' in activeEl) {
      (activeEl as HTMLElement).scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  if (isSidebarCollapsed) return null;

  return (
    <aside
      ref={asideRef}
      style={{ width: `${sidebarWidth}px` }}
      className="flex flex-col h-full bg-canvas-subtle border-r border-border-subtle select-none shrink-0 overflow-hidden text-xs font-sans relative"
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize Left Sidebar"
        className="absolute inset-y-0 right-0 z-40 w-1 cursor-col-resize hover:bg-workbench-accent/70"
        title="Resize Left Sidebar (double-click to reset)"
        onDoubleClick={resetWidth}
        onPointerDown={(e) => startResize(e, asideRef.current)}
      />

      <SidebarHeaderBar
        activeWorkbench={activeWorkbench}
        config={workbenchConfig}
        filterQuery={filterQuery}
        setFilterQuery={setFilterQuery}
        filterActiveOnly={filterActiveOnly}
        setFilterActiveOnly={setFilterActiveOnly}
        isRecentOpen={isRecentOpen}
        setIsRecentOpen={setIsRecentOpen}
        hasActiveRecent={hasActiveRecent}
        hasProjects={projectGroups.length > 0}
        hiddenCount={lifecycle.hiddenEntries.length}
        onPrimaryAction={handlePrimaryHeaderAction}
        onToggleCollapseAll={() => {
          const allIds = projectGroups.flatMap((g) => g.workspaces.map((w) => w.id));
          const anyOpen = allIds.some((id) => expandedWorkspaces[id] ?? true);
          const nextWs: Record<string, boolean> = {};
          for (const id of allIds) nextWs[id] = !anyOpen;
          setExpandedWorkspaces(nextWs);
        }}
        onRefresh={handleRefreshRegistry}
        onShowAllHidden={() => lifecycle.setHiddenRepos({})}
      />

      <div ref={bodyRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar p-2 space-y-2">
        {activeWorkbench === 'copilot' ? (
          <div className="space-y-3">
            <CopilotTaskHub
              tasks={tasks}
              selectedTaskId={selectedTaskId}
              onSelectTask={onSelectTask}
              onRequestCreateTask={onRequestCreateTask}
              onNewChat={onNewSession}
              onCancelTask={(id) => {
                void cancelTask(id).then(() => onShowToast?.('Archived task.'));
              }}
              filterActiveOnly={filterActiveOnly}
              filterQuery={filterQuery}
              onClearFilters={clearFilters}
              formatRelativeTime={formatRelativeTime}
            />
            <CollapsibleSection
              title="Recent Chats"
              count={allSessions.length}
              storageKey="custos.copilot.recent-chats"
              actions={
                onNewSession ? (
                  <button
                    type="button"
                    onClick={onNewSession}
                    className="text-[10px] text-fg-muted hover:text-fg-editor cursor-pointer"
                  >
                    + New
                  </button>
                ) : undefined
              }
              bodyClassName="space-y-0.5"
            >
              {allSessions.length === 0 ? (
                <div className="px-2 py-2 text-[11px] text-fg-subtle">No recent chats yet.</div>
              ) : (
                allSessions
                  .filter((s) => !filterQuery.trim() || (s.title || '').toLowerCase().includes(filterQuery.trim().toLowerCase()))
                  .slice(0, 8)
                  .map((s) => (
                    <div
                      key={s.id}
                      data-sidebar-active={s.id === activeSessionId ? 'true' : undefined}
                      onClick={() => onSelectSession?.(s.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectSession?.(s.id);
                        }
                      }}
                      className={`group w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-left text-[11px] transition cursor-pointer ${
                        s.id === activeSessionId
                          ? 'bg-surface-2 text-fg-editor font-medium border-l-2 border-l-workbench-accent'
                          : 'text-fg-muted hover:bg-surface-2/60 hover:text-fg-editor'
                      }`}
                    >
                      <span className="truncate flex-1">{s.title || `Chat ${s.id.slice(0, 6)}`}</span>
                      <div className="flex items-center gap-1 shrink-0">
                        <span className="font-mono text-[9.5px] text-fg-subtle">{s.messages?.length || 0}</span>
                        {onDeleteSession && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void onDeleteSession(s.id);
                            }}
                            title="Delete chat"
                            aria-label={`Delete ${s.title || 'chat'}`}
                            className="p-0.5 rounded text-fg-subtle opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-task-failed hover:bg-surface-3 transition cursor-pointer"
                          >
                            <Trash2 className="size-2.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))
              )}
            </CollapsibleSection>
          </div>
        ) : activeWorkbench === 'research' ? (
          <React.Suspense fallback={workbenchSidebarLoading}>
            <ResearchStudyExplorer
              studies={lifecycle.researchStudies}
              activeStudyPath={lifecycle.researchPath}
              researchDetection={lifecycle.researchDetection}
              filterQuery={filterQuery}
              onClearFilters={clearFilters}
              handleOpenStudyFolder={lifecycle.handleOpenStudyFolder}
              onSelectStudy={lifecycle.handleSelectStudy}
              onCloseStudy={lifecycle.handleCloseStudy}
            />
          </React.Suspense>
        ) : activeWorkbench === 'quant' ? (
          <React.Suspense fallback={workbenchSidebarLoading}>
            <QuantStrategyExplorer
              selectedTaskId={selectedTaskId}
              activeWorkspaceId={activeWorkspaceId}
              activeSessionId={activeSessionId}
              activeSessionTaskId={activeSession?.taskId}
              filterQuery={filterQuery}
              filterActiveOnly={filterActiveOnly}
              onClearFilters={clearFilters}
              onShowToast={onShowToast}
              onOpenTab={onOpenTab}
            />
          </React.Suspense>
        ) : (
          <EngineeringWorkspaceTree
            projectGroups={projectGroups}
            expandedProjects={expandedProjects}
            setExpandedProjects={setExpandedProjects}
            expandedWorkspaces={expandedWorkspaces}
            setExpandedWorkspaces={setExpandedWorkspaces}
            activeWorkspaceId={activeWorkspaceId}
            activeWorkspace={activeWorkspace}
            creatingWorktreeFor={creatingWorktreeFor}
            setCreatingWorktreeFor={setCreatingWorktreeFor}
            worktreeBranchInput={worktreeBranchInput}
            setWorktreeBranchInput={setWorktreeBranchInput}
            isSubmittingWorktree={isSubmittingWorktree}
            sleepingWorktreeIds={lifecycle.sleepingWorktrees}
            hasActiveFilter={Boolean(filterQuery.trim() || filterActiveOnly)}
            hiddenCount={lifecycle.hiddenEntries.length}
            onClearFilters={clearFilters}
            onShowAllHidden={() => lifecycle.setHiddenRepos({})}
            onHideRepo={(repoKey, repoName) => {
              lifecycle.setHiddenRepos((prev) => ({ ...prev, [repoKey]: repoName }));
              onShowToast?.(`Hidden "${repoName}" from sidebar (restore from Hidden below).`);
            }}
            onRemoveProject={(name, workspaceIds) =>
              lifecycle.setLifecycleTarget({ mode: 'remove-project', name, workspaceIds })
            }
            onToggleSleepWorktree={lifecycle.handleToggleSleepWorktree}
            onRequestDeleteWorktree={(wt) =>
              lifecycle.setLifecycleTarget({
                mode: 'delete-worktree',
                id: wt.id,
                name: wt.name,
                branch: wt.branch,
                path: wt.path,
                isMain: wt.isMain,
              })
            }
            handleOpenFolderDirect={handleOpenFolderDirect}
            handleAddRepoToProject={handleAddRepoToProject}
            handleSelectWorkspaceItem={handleSelectWorkspaceItem}
            handleAddWorktree={handleAddWorktree}
            normPath={normPath}
          />
        )}
      </div>

      <SidebarFooterBar
        hiddenItems={lifecycle.hiddenEntries}
        onShowItem={(key) => {
          lifecycle.setHiddenRepos((prev) => {
            const next = { ...prev };
            delete next[key];
            return next;
          });
        }}
        onShowAll={() => lifecycle.setHiddenRepos({})}
        onRevealCurrent={handleRevealCurrent}
        canRevealCurrent={Boolean(activeWorkspaceId || selectedTaskId || lifecycle.researchPath || activeSessionId)}
      />

      <RecentActivityFlyout
        isOpen={isRecentOpen}
        onClose={() => setIsRecentOpen(false)}
        allSessions={allSessions}
        tasks={tasks}
        formatRelativeTime={formatRelativeTime}
        activeSessionId={activeSessionId}
        onSelectSession={onSelectSession}
        onSelectTask={onSelectTask}
        onDeleteSession={onDeleteSession}
      />

      <WorkspaceLifecycleModal
        target={lifecycle.lifecycleTarget}
        onClose={() => lifecycle.setLifecycleTarget(null)}
        onConfirmRemoveProject={lifecycle.handleConfirmRemoveProject}
        onConfirmDeleteWorktree={lifecycle.handleConfirmDeleteWorktree}
      />
    </aside>
  );
};
