import React from 'react';
import { useNavigate } from 'react-router-dom';
import { buildBossRoomRoute } from '@/architecture/bossNavigation';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';
import { AgentWorkingSpinner } from '@/components/common/AgentWorkingSpinner';
import { AgentQuestionIcon } from '@/components/common/AgentQuestionIcon';
import { EngineeringTreeEmptyState } from './EngineeringTreeEmptyState';
import {
  GitFork,
  FolderGit2,
  GitBranch,
  MoreHorizontal,
  Moon,
  Plus,
  ChevronDown,
  ChevronRight,
  Trash2,
} from 'lucide-react';
import type { ExecutionWorkspace } from '@/types/domain';
import type { ProjectGroupItem, WorktreeItem } from './types';

export interface EngineeringWorkspaceTreeProps {
  projectGroups: ProjectGroupItem[];
  expandedProjects: Record<string, boolean>;
  setExpandedProjects: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  expandedWorkspaces: Record<string, boolean>;
  setExpandedWorkspaces: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  activeWorkspaceId?: string;
  activeWorkspace?: ExecutionWorkspace | null;
  creatingWorktreeFor: string | null;
  setCreatingWorktreeFor: (id: string | null) => void;
  worktreeBranchInput: string;
  setWorktreeBranchInput: (v: string) => void;
  isSubmittingWorktree: boolean;
  sleepingWorktreeIds?: Set<string>;
  hasActiveFilter?: boolean;
  hiddenCount?: number;
  onClearFilters?: () => void;
  onShowAllHidden?: () => void;
  onHideRepo?: (repoKey: string, repoName: string) => void;
  onRemoveProject?: (name: string, workspaceIds: string[], paths?: string[]) => void;
  onToggleSleepWorktree?: (wt: WorktreeItem) => void;
  onRequestDeleteWorktree?: (wt: WorktreeItem, repoPath?: string) => void;
  handleOpenFolderDirect: () => void | Promise<void>;
  handleAddRepoToProject: () => void | Promise<void>;
  handleSelectWorkspaceItem: (wsId: string, wsPath: string) => void | Promise<void>;
  handleAddWorktree: (wsId: string, branch: string) => void | Promise<void>;
  normPath: (p?: string) => string;
}

export const EngineeringWorkspaceTree: React.FC<EngineeringWorkspaceTreeProps> = ({
  projectGroups,
  expandedProjects,
  setExpandedProjects,
  expandedWorkspaces,
  setExpandedWorkspaces,
  activeWorkspaceId,
  activeWorkspace,
  creatingWorktreeFor,
  setCreatingWorktreeFor,
  worktreeBranchInput,
  setWorktreeBranchInput,
  isSubmittingWorktree,
  sleepingWorktreeIds,
  hasActiveFilter = false,
  hiddenCount = 0,
  onClearFilters,
  onShowAllHidden,
  onHideRepo,
  onRemoveProject,
  onToggleSleepWorktree,
  onRequestDeleteWorktree,
  handleOpenFolderDirect,
  handleAddRepoToProject,
  handleSelectWorkspaceItem,
  handleAddWorktree,
  normPath,
}) => {
  const navigate = useNavigate();
  React.useEffect(() => {
    contextMenuService.closeAll();
  }, [activeWorkspaceId]);

  if (projectGroups.length === 0) {
    return (
      <EngineeringTreeEmptyState
        hasActiveFilter={hasActiveFilter}
        hiddenCount={hiddenCount}
        onClearFilters={onClearFilters}
        onShowAllHidden={onShowAllHidden}
        onOpenFolder={handleOpenFolderDirect}
      />
    );
  }

  return (
    <>
      {projectGroups.map((group) => {
        const isRootRepository = group.workspaces.length === 1 &&
          Boolean(normPath(group.path)) &&
          normPath(group.path) === normPath(group.workspaces[0].path);
        const isGroupExpanded = isRootRepository || (expandedProjects[group.id] ?? true);
        const groupWsIds = Array.from(new Set([group.id, ...group.workspaces.flatMap((w) => [w.id, ...w.worktrees.map((wt) => wt.id)])]));
        const groupPaths = Array.from(new Set([group.path, ...group.workspaces.flatMap((w) => [w.path, ...w.worktrees.map((wt) => wt.path)])].filter(Boolean)));
        const openGroupMenu = (x: number, y: number, anchor?: HTMLElement) =>
          contextMenuService.open(x, y, [
            { id: 'switch-proj', label: 'Open / Switch Project Folder…', execute: () => void handleOpenFolderDirect() },
            { id: 'add-repo-grp', label: 'Add Repository to Project…', execute: () => void handleAddRepoToProject() },
            ...(onRemoveProject ? [{ id: 'remove-group', label: `Remove “${group.name}” from Custos…`, separatorBefore: true, execute: () => onRemoveProject(group.name, groupWsIds, groupPaths) }] : []),
          ], group, anchor);

        return (
          <div key={group.id} className="space-y-1">
            {/* ── Level 1: Project Group Header (chevron-left aligned) ── */}
            {!isRootRepository && (
              <div
                className="flex items-center justify-between px-2 py-1.5 rounded-md select-none group/proj hover:bg-surface-2 transition"
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  openGroupMenu(e.clientX, e.clientY, e.currentTarget);
                }}
              >
                <button
                  type="button"
                  aria-expanded={isGroupExpanded}
                  aria-controls={`project-group-${group.id}`}
                  aria-label={isGroupExpanded ? `Collapse project ${group.name}` : `Expand project ${group.name}`}
                  onClick={() => setExpandedProjects((prev) => ({ ...prev, [group.id]: !isGroupExpanded }))}
                  className="flex min-w-0 flex-1 items-center gap-1.5 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-workbench-accent"
                  title={isGroupExpanded ? 'Collapse project' : 'Expand project'}
                >
                  <span className="inline-flex size-5 shrink-0 items-center justify-center rounded text-fg-subtle hover:text-fg-editor">
                    {isGroupExpanded ? (
                      <ChevronDown className="size-3" />
                    ) : (
                      <ChevronRight className="size-3" />
                    )}
                  </span>
                  <GitFork className="size-3.5 text-fg-muted shrink-0" />
                  <span className="font-semibold text-[12px] text-fg-editor truncate">
                    {group.name}
                  </span>
                  {group.isMultiRepo && (
                    <span className="font-mono text-[9.5px] text-fg-subtle tabular-nums shrink-0">
                      {group.workspaces.length}
                    </span>
                  )}
                </button>

                <div className="flex items-center gap-0.5 shrink-0 opacity-0 group-hover/proj:opacity-100 focus-within:opacity-100 transition">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleAddRepoToProject();
                    }}
                    className="p-1 rounded hover:bg-surface-3 text-fg-subtle hover:text-fg-editor transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-workbench-accent"
                    title="Add repository to project"
                    aria-label="Add repository to project"
                  >
                    <Plus className="size-3" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      const r = e.currentTarget.getBoundingClientRect();
                      openGroupMenu(r.left, r.bottom + 4, e.currentTarget);
                    }}
                    className="p-1 rounded hover:bg-surface-3 text-fg-subtle hover:text-fg-editor transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-workbench-accent"
                    title={`Actions for ${group.name}`}
                    aria-label={`Project group actions for ${group.name}`}
                  >
                    <MoreHorizontal className="size-3" />
                  </button>
                </div>
              </div>
            )}

            {/* ── Level 2 & 3: Workspaces & Worktrees ── */}
            {isGroupExpanded && (
              <div id={!isRootRepository ? `project-group-${group.id}` : undefined} className={isRootRepository ? 'space-y-1.5' : 'space-y-1 border-l border-border-subtle ml-2.5 pl-2'}>
                {group.workspaces.map((ws) => {
                  const isCreating = creatingWorktreeFor === ws.id;
                  const isWsExpanded = expandedWorkspaces[ws.id] ?? (ws.worktrees.length > 1 || isCreating);
                  const singleWt = ws.worktrees.length === 1 ? ws.worktrees[0] : null;
                  const repoKey = normPath(ws.path) || ws.id;
                  const repoWsIds = Array.from(new Set([ws.id, ...ws.worktrees.map((wt) => wt.id)]));
                  const repoPaths = Array.from(new Set([ws.path, ...(isRootRepository ? [group.path] : [])].filter(Boolean)));
                  const openRepoMenu = (x: number, y: number, anchor?: HTMLElement) => {
                    contextMenuService.open(
                      x,
                      y,
                      [
                        {
                          id: 'new-wt',
                          label: 'New Worktree…',
                          execute: () => {
                            setCreatingWorktreeFor(ws.id);
                            setExpandedWorkspaces((prev) => ({ ...prev, [ws.id]: true }));
                          },
                        },
                        { id: 'switch-proj', label: 'Open / Switch Project Folder…', execute: () => void handleOpenFolderDirect() },
                        ...(isRootRepository
                          ? [{ id: 'add-repo', label: 'Add Repository to Project…', execute: () => void handleAddRepoToProject() }]
                          : []),
                        ...(ws.path
                          ? [{
                              id: 'copy-repo-path',
                              label: 'Copy Repository Path',
                              separatorBefore: true,
                              execute: async () => { await navigator.clipboard?.writeText(ws.path); },
                            }]
                          : []),
                        ...(onHideRepo
                          ? [{ id: 'hide-repo', label: 'Hide from Sidebar', separatorBefore: !ws.path, execute: () => onHideRepo(repoKey, ws.name) }]
                          : []),
                        ...(onRemoveProject
                          ? [{ id: 'remove-project', label: `Remove “${ws.name}” from Custos…`, separatorBefore: true, execute: () => onRemoveProject(ws.name, repoWsIds, repoPaths) }]
                          : []),
                      ],
                      ws,
                      anchor,
                    );
                  };
                  const isRepoActive =
                    activeWorkspace?.path
                      ? normPath(ws.path) === normPath(activeWorkspace.path) ||
                        ws.worktrees.some((wt) => normPath(wt.path) === normPath(activeWorkspace.path))
                      : ws.id === activeWorkspaceId || ws.worktrees.some((wt) => wt.id === activeWorkspaceId);

                  return (
                    <div key={`${ws.id}:${normPath(ws.path)}`} className="space-y-1">
                      {/* Workspace / Repository Header */}
                      <div
                        className={`flex items-center justify-between px-2 py-1.5 select-none group/repo rounded-lg transition ${
                          isRepoActive
                            ? 'bg-surface-3 text-fg-editor'
                            : 'hover:bg-surface-2 text-fg-editor'
                        }`}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          openRepoMenu(e.clientX, e.clientY, e.currentTarget);
                        }}
                      >
                        <div className="flex items-center gap-1.5 min-w-0 flex-1">
                          {ws.worktrees.length > 0 ? (
                            <button
                              type="button"
                              aria-expanded={isWsExpanded}
                              aria-label={isWsExpanded ? `Collapse ${ws.name}` : `Expand ${ws.name}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setExpandedWorkspaces((prev) => ({
                                  ...prev,
                                  [ws.id]: !isWsExpanded,
                                }));
                              }}
                              className="text-fg-subtle hover:text-fg-editor transition p-0.5 rounded cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-workbench-accent"
                              title={isWsExpanded ? 'Collapse worktrees' : 'Expand worktrees'}
                            >
                              {isWsExpanded ? (
                                <ChevronDown className="size-3" />
                              ) : (
                                <ChevronRight className="size-3" />
                              )}
                            </button>
                          ) : (
                            <span className="w-4 shrink-0" />
                          )}

                          <button
                            type="button"
                            aria-label={`Open repository ${ws.name}`}
                            onClick={() => {
                              const target =
                                ws.worktrees.find((wt) => wt.id === activeWorkspaceId) ||
                                ws.worktrees.find((wt) => wt.isMain) ||
                                ws.worktrees[0];
                              if (target) void handleSelectWorkspaceItem(target.id, target.path);
                              else void handleSelectWorkspaceItem(ws.id, ws.path);
                            }}
                            className="flex min-w-0 flex-1 items-center gap-1.5 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-workbench-accent"
                          >
                            <FolderGit2 className={`size-3.5 shrink-0 ${isRepoActive ? 'text-fg-editor' : 'text-fg-muted'}`} />
                            <span className={`truncate text-[12px] ${isRepoActive ? 'text-fg-editor font-semibold' : 'text-fg-editor font-medium'}`}>
                              {ws.name}
                            </span>
                            {!isWsExpanded && singleWt ? (
                              (() => {
                                const showBranch =
                                  Boolean(singleWt.branch) &&
                                  singleWt.branch.toLowerCase() !== ws.name.toLowerCase();
                                if (!showBranch && singleWt.dirtyCount <= 0) return null;
                                return (
                                  <span className="shrink-0 font-mono text-[10px] text-fg-subtle">
                                    {showBranch ? singleWt.branch : ''}
                                    {showBranch && singleWt.dirtyCount > 0 ? ' · ' : ''}
                                    {singleWt.dirtyCount > 0 ? `${singleWt.dirtyCount}*` : ''}
                                  </span>
                                );
                              })()
                            ) : ws.worktrees.length > 1 ? (
                              <span className="font-mono text-[9px] text-fg-subtle">
                                ({ws.worktrees.length})
                              </span>
                            ) : null}
                          </button>
                        </div>

                        <div className="flex items-center gap-0.5 opacity-0 group-hover/repo:opacity-100 focus-within:opacity-100 transition shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setCreatingWorktreeFor(ws.id);
                              setExpandedWorkspaces((prev) => ({ ...prev, [ws.id]: true }));
                            }}
                            className="p-1 rounded text-fg-subtle hover:text-fg-editor hover:bg-surface-2 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-workbench-accent"
                            title={`Create new worktree from ${ws.name}`}
                            aria-label={`New worktree for ${ws.name}`}
                          >
                            <Plus className="size-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const rect = e.currentTarget.getBoundingClientRect();
                              openRepoMenu(rect.left, rect.bottom + 4, e.currentTarget);
                            }}
                            className="p-1 rounded text-fg-subtle hover:text-fg-editor hover:bg-surface-2 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-workbench-accent"
                            title={`Actions for ${ws.name}`}
                            aria-label={`Project actions for ${ws.name}`}
                          >
                            <MoreHorizontal className="size-3" />
                          </button>
                        </div>
                      </div>

                      {/* Worktrees List under Workspace */}
                      {isWsExpanded && (
                        <div className="border-l border-border-subtle ml-3 pl-2 space-y-1">
                          {ws.worktrees.map((wt: WorktreeItem) => {
                            const isWtActive = activeWorkspace?.path
                              ? normPath(wt.path) === normPath(activeWorkspace.path)
                              : wt.id === activeWorkspaceId;
                            const isSleeping = Boolean(sleepingWorktreeIds?.has(wt.id));
                            const branchLabel = wt.branch || wt.name;
                            const repoWsIds = Array.from(new Set([ws.id, ...ws.worktrees.map((item) => item.id)]));

                            return (
                              <div
                                key={`${wt.id}:${normPath(wt.path)}`}
                                role="button"
                                tabIndex={0}
                                aria-pressed={Boolean(isWtActive)}
                                data-sidebar-active={isWtActive ? 'true' : undefined}
                                onClick={() => void handleSelectWorkspaceItem(wt.id, wt.path)}
                                onKeyDown={(e) => {
                                  if (e.target !== e.currentTarget) return;
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    void handleSelectWorkspaceItem(wt.id, wt.path);
                                  } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
                                    e.preventDefault();
                                    const rect = e.currentTarget.getBoundingClientRect();
                                    e.currentTarget.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: rect.left, clientY: rect.bottom }));
                                  }
                                }}
                                onContextMenu={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  contextMenuService.open(e.clientX, e.clientY, [
                                    {
                                      id: 'activate',
                                      label: isSleeping ? 'Wake & Activate Worktree' : 'Activate Worktree',
                                      execute: () => void handleSelectWorkspaceItem(wt.id, wt.path),
                                    },
                                    ...(onToggleSleepWorktree
                                      ? [{
                                          id: 'sleep-wt',
                                          label: isSleeping ? 'Wake Worktree' : 'Sleep Worktree (Close live tabs)',
                                          execute: () => onToggleSleepWorktree(wt),
                                        }]
                                      : []),
                                    {
                                      id: 'hand-to-boss',
                                      label: 'Hand Worktree to Boss…',
                                      separatorBefore: true,
                                      execute: () => {
                                        navigate(
                                          buildBossRoomRoute({
                                            personaId: 'boss',
                                            threadId: 'new',
                                            prompt: `Coordinate engineering review for worktree "${wt.name}" (${wt.branch || wt.path})`,
                                          }),
                                        );
                                      },
                                    },
                                    {
                                      id: 'assign-to-bot',
                                      label: 'Assign Worktree to Bot…',
                                      execute: () => {
                                        navigate(
                                          buildBossRoomRoute({
                                            personaId: 'coding',
                                            threadId: 'new',
                                            prompt: `Inspect and work on worktree "${wt.name}" (${wt.branch || wt.path})`,
                                          }),
                                        );
                                      },
                                    },
                                    {
                                      id: 'copy-path',
                                      label: 'Copy Worktree Path',
                                      separatorBefore: true,
                                      execute: async () => {
                                        if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
                                        await navigator.clipboard.writeText(wt.path);
                                      },
                                    },
                                    {
                                      id: 'copy-branch',
                                      label: 'Copy Branch Name',
                                      isVisible: () => Boolean(wt.branch),
                                      execute: async () => {
                                        if (!wt.branch) return;
                                        if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
                                        await navigator.clipboard.writeText(wt.branch);
                                      },
                                    },
                                    ...(wt.isMain
                                      ? onRemoveProject
                                        ? [{
                                            id: 'remove-project-wt',
                                            label: `Remove “${ws.name}” from Custos…`,
                                            separatorBefore: true,
                                            execute: () => onRemoveProject(ws.name, repoWsIds, repoPaths),
                                          }]
                                        : []
                                      : onRequestDeleteWorktree
                                        ? [{
                                            id: 'delete-wt',
                                            label: 'Delete Worktree…',
                                            separatorBefore: true,
                                            execute: () => onRequestDeleteWorktree(wt, ws.path),
                                          }]
                                        : []),
                                  ], wt, e.currentTarget);
                                }}
                                className={`group/wt relative flex flex-col cursor-pointer transition select-none px-2 py-1.5 ${
                                  isSleeping ? 'opacity-60' : ''
                                } ${
                                  isWtActive
                                    ? 'bg-surface-2 text-fg-editor rounded-r-md border-l-2 border-l-workbench-accent'
                                    : 'hover:bg-surface-2/60 rounded-md border-l-2 border-l-transparent'
                                }`}
                                title={`${wt.name} (${wt.path})`}
                              >
                                {/* Branch Header Row */}
                                <div className="flex items-center justify-between gap-1.5 min-w-0">
                                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                                    {isSleeping ? (
                                      <Moon className="size-2.5 text-fg-subtle shrink-0" />
                                    ) : wt.isRunning ? (
                                      <AgentWorkingSpinner className="size-2.5 shrink-0" />
                                    ) : wt.isBlocked ? (
                                      <AgentQuestionIcon className="size-3 text-task-blocked shrink-0" />
                                    ) : wt.isDirty ? (
                                      <span className="size-1.5 rounded-full bg-task-blocked shrink-0" />
                                    ) : (
                                      <span className="size-1.5 rounded-full bg-task-active/70 shrink-0" />
                                    )}

                                    <span
                                      className={`truncate font-mono text-[11.5px] leading-tight ${
                                        isWtActive ? 'text-fg-editor font-semibold' : 'text-fg-muted'
                                      }`}
                                    >
                                      {branchLabel}
                                    </span>

                                    {!wt.isMain && (
                                      <GitBranch className="size-2.5 text-fg-subtle shrink-0" />
                                    )}
                                  </div>

                                  <div className="flex items-center gap-1 shrink-0">
                                    {wt.dirtyCount > 0 && (
                                      <span className="font-mono text-[9.5px] text-task-blocked/85 font-semibold tabular-nums">
                                        {wt.dirtyCount}*
                                      </span>
                                    )}
                                    {!wt.isMain && onRequestDeleteWorktree && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          onRequestDeleteWorktree(wt, ws.path);
                                        }}
                                        title={`Delete worktree ${branchLabel}`}
                                        aria-label={`Delete worktree ${branchLabel}`}
                                        className="p-0.5 rounded text-fg-subtle opacity-0 group-hover/wt:opacity-100 focus:opacity-100 hover:text-task-failed hover:bg-surface-3 transition cursor-pointer"
                                      >
                                        <Trash2 className="size-2.5" />
                                      </button>
                                    )}
                                  </div>
                                </div>

                              </div>
                            );
                          })}

                          {/* Inline Create Worktree Form */}
                          {isCreating && (
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                void handleAddWorktree(ws.id, worktreeBranchInput);
                              }}
                              className="mt-1 p-2 rounded-lg bg-surface-2/60 border border-border-subtle space-y-1.5 font-sans"
                            >
                              <div className="text-[10px] text-fg-muted font-medium">
                                Create new worktree from {ws.name}:
                              </div>
                              <input
                                type="text"
                                value={worktreeBranchInput}
                                onChange={(e) => setWorktreeBranchInput(e.target.value)}
                                placeholder="new-branch (e.g. feat-auth)"
                                autoFocus
                                disabled={isSubmittingWorktree}
                                className="w-full bg-surface-2 border border-border-subtle rounded px-2 py-1 text-xs text-fg-editor placeholder-fg-subtle outline-none font-mono"
                              />
                              <div className="flex justify-end gap-1.5 text-[10px]">
                                <button
                                  type="button"
                                  disabled={isSubmittingWorktree}
                                  onClick={() => {
                                    setCreatingWorktreeFor(null);
                                    setWorktreeBranchInput('');
                                  }}
                                  className="px-2 py-0.5 text-fg-muted hover:text-fg-editor cursor-pointer"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="submit"
                                  disabled={!worktreeBranchInput.trim() || isSubmittingWorktree}
                                  className="px-2.5 py-0.5 bg-surface-2 hover:bg-surface-3 text-fg-editor rounded font-medium disabled:opacity-50 cursor-pointer"
                                >
                                  {isSubmittingWorktree ? 'Creating...' : 'Create Worktree'}
                                </button>
                              </div>
                            </form>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </>
  );
};
