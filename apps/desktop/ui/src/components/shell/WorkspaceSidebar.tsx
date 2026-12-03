import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useAppContext } from '@/context/AppContext';
import {
  FolderPlus,
  Plus,
  RefreshCw,
  Search,
  Clock,
} from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import type { WorkspaceDetectionResult } from '@/types/domain';
import { Tooltip } from '@/components/common';
import {
  normPath,
  formatRelativeTime,
  type WorkspaceSidebarProps,
} from './sidebar/types';
import { CopilotTaskHub } from './sidebar/CopilotTaskHub';
import { EngineeringWorkspaceTree } from './sidebar/EngineeringWorkspaceTree';
import { SidebarBotsSection } from './sidebar/SidebarBotsSection';

const ResearchStudyExplorer = React.lazy(() =>
  import('./sidebar/ResearchStudyExplorer').then((m) => ({ default: m.ResearchStudyExplorer }))
);
const QuantStrategyExplorer = React.lazy(() =>
  import('./sidebar/QuantStrategyExplorer').then((m) => ({ default: m.QuantStrategyExplorer }))
);
import { RecentActivityFlyout } from './sidebar/RecentActivityFlyout';
import { useProjectGroups } from './sidebar/useProjectGroups';
import { buildWorkbenchSidebarConfig, hasActiveRecentActivity } from './sidebar/workbenchConfig';

const workbenchSidebarLoading = (
  <div role="status" className="px-3 py-3 text-[11px] text-fg-muted">
    Loading workbench tools…
  </div>
);

export * from './sidebar/types';

export const WorkspaceSidebar: React.FC<WorkspaceSidebarProps> = ({
  currentProject,
  projectNames: _projectNames,
  onSelectProject: _onSelectProject,
  sessions: _sessions = [],
  allSessions = [],
  activeSessionId,
  onSelectSession,
  tasks: propTasks,
  selectedTaskId,
  onSelectTask,
  onDeleteSession,
  onRequestCreateTask,
  onNewSession: _onNewSession,
  onShowToast,
  isSidebarCollapsed,
  workspaces: propWorkspaces,
  activeWorkspaceId: propActiveWorkspaceId,
  onSelectWorkspace: propOnSelectWorkspace,
  refreshWorkspaces: propRefreshWorkspaces,
  activeWorkbench = 'engineering',
  onOpenTab: _onOpenTab,
  onOpenSettings: _onOpenSettings,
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

  // Search & Filters
  const [filterQuery, setFilterQuery] = useState('');
  const [filterActiveOnly, setFilterActiveOnly] = useState(false);

  // Expand / collapse states
  const [expandedProjects, setExpandedProjects] = useState<Record<string, boolean>>({ proj_agenthub: true });
  const [expandedWorkspaces, setExpandedWorkspaces] = useState<Record<string, boolean>>({});

  // Worktree creation state
  const [creatingWorktreeFor, setCreatingWorktreeFor] = useState<string | null>(null);
  const [worktreeBranchInput, setWorktreeBranchInput] = useState('');
  const [isSubmittingWorktree, setIsSubmittingWorktree] = useState(false);

  // Live workspace detection state (ensures zero mock / zero delay)
  const effectiveDetection = activeDetection;
  const currentProjectPath =
    effectiveDetection?.root_path ||
    effectiveDetection?.path ||
    activeWorkspace?.path ||
    '';


  // Research study detection state
  const [researchPath, setResearchPath] = useState<string | null>(() => {
    try {
      return localStorage.getItem('custos_project_research_path');
    } catch {
      return null;
    }
  });
  const [researchDetection, setResearchDetection] = useState<WorkspaceDetectionResult | null>(null);

  useEffect(() => {
    if (!researchPath) {
      setResearchDetection(null);
      return;
    }
    let isMounted = true;
    daemonClient
      .detectWorkspace(researchPath)
      .then((det) => {
        if (isMounted && det) {
          setResearchDetection(det);
        }
      })
      .catch((err) => {
        console.warn('[WorkspaceSidebar] Research study detection failed:', err);
      });
    return () => {
      isMounted = false;
    };
  }, [researchPath]);

  const handleOpenStudyFolder = async () => {
    try {
      const chosen = await daemonClient.pickFolder();
      if (!chosen) return;
      const det = await daemonClient.detectWorkspace(chosen);
      const studyName = det?.name || chosen.split('/').filter(Boolean).pop() || 'Study';
      localStorage.setItem('custos_project_research_path', chosen);
      localStorage.setItem('custos_project_research_name', studyName);
      setResearchPath(chosen);
      setResearchDetection(det);
      const ws = await daemonClient.createWorkspace({
        name: studyName,
        path: chosen,
        kind: { type: 'folder', path: chosen },
        metadata: { pack: 'research' },
      });
      await refreshWorkspaces();
      if (ws?.id) onSelectWorkspace(ws.id);
      onShowToast?.(`Opened research study: ${studyName}`);
    } catch (err: any) {
      onShowToast?.(`Failed to open study: ${err?.message || err}`);
    }
  };

  const handleOpenFolder = activeWorkbench === 'research' ? handleOpenStudyFolder : handleOpenFolderDirect;

  useEffect(() => {
    if (workspaces.length === 0) {
      void refreshWorkspaces();
    }
  }, [workspaces.length, refreshWorkspaces]);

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

  // Build the complete 3-tier hierarchy: Projects -> Workspaces (repos) -> Worktrees
  const projectGroups = useProjectGroups({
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

  const workbenchConfig = useMemo(
    () =>
      buildWorkbenchSidebarConfig({
        activeWorkbench,
        researchPath,
        tasks,
        projectGroups,
      }),
    [activeWorkbench, projectGroups, tasks, researchPath]
  );

  const hasActiveRecent = useMemo(
    () => hasActiveRecentActivity(allSessions, tasks),
    [allSessions, tasks]
  );

  const handleSelectWorkspaceItem = async (wsId: string, wsPath: string) => {
    // Physical checkout path disambiguates stale or colliding registry IDs.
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
    const resolvedId = ws?.id || wsId;
    onSelectWorkspace(resolvedId);
  };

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

  if (isSidebarCollapsed) return null;

  return (
    <aside className="w-64 flex flex-col h-full bg-surface-1 border-r border-border-subtle select-none shrink-0 overflow-hidden text-xs font-sans relative">
      {/* ── 1. HEADER: ADAPTIVE TO ACTIVE WORKBENCH ── */}
      <div className="p-2.5 pb-2 border-b border-border-subtle shrink-0 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-1 items-center gap-1.5 text-fg-editor font-semibold text-[12px] tracking-wide min-w-0">
            <workbenchConfig.icon className={`size-4 ${workbenchConfig.iconColor} shrink-0`} />
            <span className="min-w-0 flex-1 truncate">{workbenchConfig.title}</span>
          </div>

          <div className="flex items-center gap-0.5 text-fg-muted">
            {activeWorkbench === 'copilot' && onRequestCreateTask && (
              <Tooltip content="Create New Task (⌘N)" position="bottom">
                <button
                  type="button"
                  onClick={onRequestCreateTask}
                  className="p-1 hover:text-fg-editor hover:bg-surface-2 rounded transition cursor-pointer"
                  aria-label="New Task"
                >
                  <Plus className="size-3.5" />
                </button>
              </Tooltip>
            )}
            <Tooltip content="Recent Activity (Chats & Tasks)" position="bottom">
              <button
                type="button"
                onClick={() => setIsRecentOpen(!isRecentOpen)}
                className={`p-1 rounded transition cursor-pointer relative ${
                  isRecentOpen
                    ? 'text-fg-editor bg-surface-2'
                    : 'text-fg-muted hover:text-fg-editor hover:bg-surface-2'
                }`}
                aria-label="Recent activity"
              >
                <Clock className="size-3.5" />
                {hasActiveRecent && (
                  <span className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-task-active animate-pulse" />
                )}
              </button>
            </Tooltip>
            {activeWorkbench !== 'copilot' && (
              <Tooltip
                content={activeWorkbench === 'research' ? 'Open Study Folder (⌘O)' : 'Open Project Folder (⌘O)'}
                position="bottom"
              >
                <button
                  type="button"
                  onClick={handleOpenFolder}
                  className="p-1 hover:text-fg-editor hover:bg-surface-2 rounded transition cursor-pointer"
                  aria-label="Open Folder"
                >
                  <FolderPlus className="size-3.5" />
                </button>
              </Tooltip>
            )}
            <Tooltip
              content={
                activeWorkbench === 'copilot'
                  ? 'Refresh Tasks'
                  : activeWorkbench === 'research'
                    ? 'Refresh Studies & Datasets'
                    : activeWorkbench === 'quant'
                      ? 'Refresh Alpha Signals'
                      : 'Refresh Git Status'
              }
              position="bottom"
            >
              <button
                type="button"
                onClick={() => {
                  if (activeWorkbench === 'copilot') {
                    void refreshTasks();
                  } else if (activeWorkbench === 'research') {
                    void refreshWorkspaces();
                    if (researchPath) {
                      void daemonClient.detectWorkspace(researchPath).then(setResearchDetection).catch(() => {});
                    }
                  } else if (activeWorkbench === 'quant') {
                    void refreshWorkspaces();
                    void daemonClient.listQuantStrategies().catch(() => {});
                  } else {
                    void refreshWorkspaces();
                  }
                  onShowToast?.(
                    activeWorkbench === 'copilot'
                      ? 'Refreshed task registry.'
                      : activeWorkbench === 'research'
                        ? 'Refreshed studies and datasets.'
                        : activeWorkbench === 'quant'
                          ? 'Refreshed alpha signals and risk models.'
                          : 'Refreshed workspace and worktree registry.'
                  );
                }}
                className="p-1 hover:text-fg-editor hover:bg-surface-2 rounded transition cursor-pointer"
                aria-label="Refresh"
              >
                <RefreshCw className="size-3.5" />
              </button>
            </Tooltip>
          </div>
        </div>

        {/* Search Bar & Instant Filter (Engineering & Copilot only where filtering is wired) */}
        {(activeWorkbench === 'engineering' || activeWorkbench === 'copilot') && (
          <>
            <div className="relative flex items-center">
              <Search className="size-3.5 text-fg-subtle absolute left-2 pointer-events-none" />
              <input
                type="text"
                value={filterQuery}
                onChange={(e) => setFilterQuery(e.target.value)}
                placeholder={workbenchConfig.searchPlaceholder}
                className="w-full bg-surface-2/60 hover:bg-surface-2 focus:bg-surface-2 border border-border-subtle focus:border-border-emphasis rounded-md pl-7 pr-7 py-1 text-[11px] text-fg-editor placeholder-fg-subtle outline-none transition font-sans"
              />
              {filterQuery && (
                <button
                  type="button"
                  onClick={() => setFilterQuery('')}
                  className="absolute right-2 text-fg-muted hover:text-fg-editor text-[10px] cursor-pointer"
                  aria-label="Clear filter"
                >
                  ✕
                </button>
              )}
            </div>

            {/* Filter Badges */}
            <div className="flex items-center gap-1 pt-0.5 text-[10.5px]">
              <button
                type="button"
                onClick={() => setFilterActiveOnly(false)}
                className={`px-2 py-0.5 rounded transition cursor-pointer ${
                  !filterActiveOnly
                    ? 'bg-surface-2 text-fg-editor font-medium'
                    : 'text-fg-muted hover:text-fg-editor'
                }`}
              >
                {workbenchConfig.allLabel} ({workbenchConfig.allCount})
              </button>
              <button
                type="button"
                onClick={() => setFilterActiveOnly(true)}
                className={`px-2 py-0.5 rounded transition flex items-center gap-1 cursor-pointer ${
                  filterActiveOnly
                    ? 'bg-surface-2 text-fg-editor font-medium'
                    : 'text-fg-muted hover:text-fg-editor'
                }`}
              >
                <span className="size-1.5 rounded-full bg-task-active" />
                <span>
                  {workbenchConfig.activeLabel} ({workbenchConfig.activeCount})
                </span>
              </button>
            </div>
          </>
        )}
      </div>

      {/* Shared agent destination stays above workbench-specific navigation. */}
      <SidebarBotsSection onOpenTab={_onOpenTab} />

      {/* ── 2. MAIN CONTENT (ADAPTIVE TO ACTIVE WORKBENCH) ── */}
      <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar p-2 space-y-2">
        {activeWorkbench === 'copilot' ? (
          <div className="space-y-4">
            <CopilotTaskHub
              tasks={tasks}
              selectedTaskId={selectedTaskId}
              onSelectTask={onSelectTask}
              onRequestCreateTask={onRequestCreateTask}
              filterActiveOnly={filterActiveOnly}
              filterQuery={filterQuery}
              formatRelativeTime={formatRelativeTime}
            />
            <div className="space-y-1.5 pt-2 border-t border-border-subtle">
              <div className="flex items-center justify-between px-1">
                <span className="text-[10.5px] font-semibold uppercase tracking-wider text-fg-subtle">
                  Recent Chats ({allSessions.length})
                </span>
                {_onNewSession && (
                  <button
                    type="button"
                    onClick={_onNewSession}
                    className="text-[10px] text-fg-muted hover:text-fg-editor cursor-pointer"
                  >
                    + New
                  </button>
                )}
              </div>
              {allSessions.length === 0 ? (
                <div className="px-2 py-2 text-[11px] text-fg-subtle">No recent chats yet.</div>
              ) : (
                <div className="space-y-0.5">
                  {allSessions
                    .filter((s) => !filterQuery.trim() || (s.title || '').toLowerCase().includes(filterQuery.trim().toLowerCase()))
                    .slice(0, 6)
                    .map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => onSelectSession?.(s.id)}
                        className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-left text-[11px] transition cursor-pointer ${
                          s.id === activeSessionId
                            ? 'bg-surface-2 text-fg-editor font-medium'
                            : 'text-fg-muted hover:bg-surface-2/60 hover:text-fg-editor'
                        }`}
                      >
                        <span className="truncate">{s.title || `Chat ${s.id.slice(0, 6)}`}</span>
                        <span className="shrink-0 font-mono text-[9.5px] text-fg-subtle">{s.messages?.length || 0}</span>
                      </button>
                    ))}
                </div>
              )}
            </div>
          </div>
        ) : activeWorkbench === 'research' ? (
          <React.Suspense fallback={workbenchSidebarLoading}>
            <ResearchStudyExplorer
              researchPath={researchPath}
              researchDetection={researchDetection}
              handleOpenStudyFolder={handleOpenStudyFolder}
            />
          </React.Suspense>
        ) : activeWorkbench === 'quant' ? (
          <React.Suspense fallback={workbenchSidebarLoading}>
            <QuantStrategyExplorer
              selectedTaskId={selectedTaskId}
              activeWorkspaceId={activeWorkspaceId}
              activeSessionId={activeSessionId}
              activeSessionTaskId={activeSession?.taskId}
              onShowToast={onShowToast}
              onOpenTab={_onOpenTab}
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
            handleOpenFolderDirect={handleOpenFolderDirect}
            handleAddRepoToProject={handleAddRepoToProject}
            handleSelectWorkspaceItem={handleSelectWorkspaceItem}
            handleAddWorktree={handleAddWorktree}
            normPath={normPath}
          />
        )}
      </div>

      {/* ── RECENT ACTIVITY OVERLAY ── */}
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
    </aside>
  );
};
