import React from 'react';
import { useNavigate } from 'react-router-dom';
import { buildBossRoomRoute } from '@/architecture/bossNavigation';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';
import { CodingOwlIcon } from '@/components/workbenches/WorkbenchMascotIcon';
import {
  FolderPlus,
  GitFork,
  FolderGit2,
  GitBranch,
  MoreHorizontal,
  Moon,
  Plus,
  ChevronDown,
  ChevronRight,
  Shield,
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
  onRemoveProject?: (name: string, workspaceIds: string[]) => void;
  onToggleSleepWorktree?: (wt: WorktreeItem) => void;
  onRequestDeleteWorktree?: (wt: WorktreeItem) => void;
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
    if (hasActiveFilter) {
      return (
        <div className="p-3 text-center space-y-2 rounded-xl border border-border-subtle/70 bg-surface-1/60 text-[11px] text-fg-muted my-1">
          <div>No workspaces match the current filter.</div>
          {onClearFilters && (
            <button
              type="button"
              onClick={onClearFilters}
              className="text-workbench-accent hover:underline font-medium cursor-pointer"
            >
              Clear filters
            </button>
          )}
        </div>
      );
    }
    if (hiddenCount > 0) {
      return (
        <div className="p-4 text-center space-y-2.5 rounded-2xl border border-border-subtle/80 bg-surface-1/70 my-1">
          <div className="text-xs font-medium text-fg-editor">All projects are hidden</div>
          <div className="text-[11px] text-fg-subtle">
            Restore a project from Hidden below or open a new folder.
          </div>
          <div className="flex items-center justify-center gap-2">
            {onShowAllHidden && (
              <button
                type="button"
                onClick={onShowAllHidden}
                className="px-3 py-1.5 bg-workbench-accent text-on-accent text-xs rounded-lg font-medium hover:opacity-90 transition cursor-pointer"
              >
                Show Hidden ({hiddenCount})
              </button>
            )}
          </div>
        </div>
      );
    }
    return (
      <div className="p-4 text-center space-y-3 rounded-2xl border border-border-subtle/80 bg-surface-1/70 my-1">
        <div className="mx-auto flex items-center justify-center">
          <CodingOwlIcon className="size-12 drop-shadow-xs" />
        </div>
        <div className="space-y-1">
          <div className="text-fg-editor font-semibold text-xs">No projects open yet</div>
          <div className="text-fg-subtle text-[11px] leading-relaxed">
            Open a Git repository or folder to manage worktrees and agent runs.
          </div>
        </div>
        <button
          type="button"
          onClick={handleOpenFolderDirect}
          className="px-3 py-1.5 bg-workbench-accent text-on-accent text-xs rounded-lg transition font-medium cursor-pointer hover:opacity-90 inline-flex items-center gap-1.5"
        >
          <FolderPlus className="size-3.5" />
          <span>Open Project Folder (⌘O)</span>
        </button>
      </div>
    );
  }

  return (
    <>
      {projectGroups.map((group) => {
        const isRootRepository = group.workspaces.length === 1 &&
          Boolean(normPath(group.path)) &&
          normPath(group.path) === normPath(group.workspaces[0].path);
        const isGroupExpanded = isRootRepository || (expandedProjects[group.id] ?? true);

        return (
          <div key={group.id} className="space-y-1">
            {/* ── Level 1: Project Group Header (chevron-left aligned) ── */}
            {!isRootRepository && (
              <div
                className="flex items-center justify-between px-2 py-1.5 rounded-md select-none cursor-pointer group/proj hover:bg-surface-2 transition"
                onClick={() =>
                  setExpandedProjects((prev) => ({
                    ...prev,
                    [group.id]: !isGroupExpanded,
                  }))
                }
              >
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  <span className="text-fg-subtle group-hover/proj:text-fg-editor transition shrink-0">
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
                </div>

                <div className="flex items-center gap-0.5 shrink-0 opacity-0 group-hover/proj:opacity-100 focus-within:opacity-100 transition">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleAddRepoToProject();
                    }}
                    className="p-1 rounded hover:bg-surface-3 text-fg-subtle hover:text-fg-editor transition cursor-pointer"
                    title="Add repository to project"
                    aria-label="Add repository to project"
                  >
                    <Plus className="size-3" />
                  </button>
                </div>
              </div>
            )}

            {/* ── Level 2 & 3: Workspaces & Worktrees ── */}
            {isGroupExpanded && (
              <div className={isRootRepository ? 'space-y-2' : 'space-y-2 border-l border-border-subtle ml-2.5 pl-2'}>
                {group.workspaces.map((ws) => {
                  const isWsExpanded = expandedWorkspaces[ws.id] ?? true;
                  const isCreating = creatingWorktreeFor === ws.id;
                  const isRepoActive =
                    activeWorkspace?.path
                      ? normPath(ws.path) === normPath(activeWorkspace.path) ||
                        ws.worktrees.some((wt) => normPath(wt.path) === normPath(activeWorkspace.path))
                      : ws.id === activeWorkspaceId || ws.worktrees.some((wt) => wt.id === activeWorkspaceId);

                  return (
                    <div key={`${ws.id}:${normPath(ws.path)}`} className="space-y-1">
                      {/* Workspace / Repository Header */}
                      <div
                        className={`flex items-center justify-between px-2 py-1.5 select-none cursor-pointer group/repo rounded-lg transition ${
                          isRepoActive
                            ? 'bg-surface-3 text-fg-editor'
                            : 'hover:bg-surface-2 text-fg-editor'
                        }`}
                        onClick={() => {
                          if (!isWsExpanded) {
                            setExpandedWorkspaces((prev) => ({
                              ...prev,
                              [ws.id]: true,
                            }));
                          }
                          const target =
                            ws.worktrees.find((wt) => wt.id === activeWorkspaceId) ||
                            ws.worktrees.find((wt) => wt.isMain) ||
                            ws.worktrees[0];
                          if (target) {
                            void handleSelectWorkspaceItem(target.id, target.path);
                          } else {
                            void handleSelectWorkspaceItem(ws.id, ws.path);
                          }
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
                              className="text-fg-subtle hover:text-fg-editor transition p-0.5 rounded cursor-pointer shrink-0"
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

                          <FolderGit2 className={`size-3.5 shrink-0 ${isRepoActive ? 'text-fg-editor' : 'text-fg-muted'}`} />

                          <span className={`truncate text-[12px] ${isRepoActive ? 'text-fg-editor font-semibold' : 'text-fg-editor font-medium'}`}>
                            {ws.name}
                          </span>

                          {ws.worktrees.length > 1 && (
                            <span className="font-mono text-[9px] text-fg-subtle">
                              ({ws.worktrees.length})
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-0.5 opacity-0 group-hover/repo:opacity-100 focus-within:opacity-100 transition shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setCreatingWorktreeFor(ws.id);
                              setExpandedWorkspaces((prev) => ({ ...prev, [ws.id]: true }));
                            }}
                            className="p-1 rounded text-fg-subtle hover:text-fg-editor hover:bg-surface-2 transition cursor-pointer"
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
                              const repoKey = normPath(ws.path) || ws.id;
                              const repoWsIds = Array.from(new Set([ws.id, ...ws.worktrees.map((wt) => wt.id)]));
                              contextMenuService.open(
                                rect.left,
                                rect.bottom + 4,
                                [
                                  {
                                    id: 'new-wt',
                                    label: 'New Worktree…',
                                    execute: () => {
                                      setCreatingWorktreeFor(ws.id);
                                      setExpandedWorkspaces((prev) => ({ ...prev, [ws.id]: true }));
                                    },
                                  },
                                  ...(isRootRepository
                                    ? [{ id: 'add-repo', label: 'Add Repository to Project…', execute: () => void handleAddRepoToProject() }]
                                    : []),
                                  ...(onHideRepo
                                    ? [{ id: 'hide-repo', label: 'Hide from Sidebar', separatorBefore: true, execute: () => onHideRepo(repoKey, ws.name) }]
                                    : []),
                                  ...(onRemoveProject
                                    ? [{ id: 'remove-project', label: 'Remove Project from Custos…', execute: () => onRemoveProject(ws.name, repoWsIds) }]
                                    : []),
                                ],
                                ws,
                                e.currentTarget,
                              );
                            }}
                            className="p-1 rounded text-fg-subtle hover:text-fg-editor hover:bg-surface-2 transition cursor-pointer"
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
                                tabIndex={isWtActive ? 0 : -1}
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
                                        navigate(buildBossRoomRoute({ personaId: 'boss', workspaceId: wt.id }));
                                      },
                                    },
                                    {
                                      id: 'assign-to-bot',
                                      label: 'Assign Worktree to Bot…',
                                      execute: () => {
                                        navigate(buildBossRoomRoute({ workspaceId: wt.id }));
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
                                      ? [
                                          {
                                            id: 'delete-wt-disabled',
                                            label: 'Delete Worktree (Primary — use Remove Project)',
                                            separatorBefore: true,
                                            isEnabled: () => false,
                                            execute: () => {},
                                          },
                                          ...(onRemoveProject
                                            ? [{
                                                id: 'remove-project-wt',
                                                label: 'Remove Project from Custos…',
                                                execute: () => onRemoveProject(ws.name, repoWsIds),
                                              }]
                                            : []),
                                        ]
                                      : onRequestDeleteWorktree
                                        ? [{
                                            id: 'delete-wt',
                                            label: 'Delete Worktree…',
                                            separatorBefore: true,
                                            execute: () => onRequestDeleteWorktree(wt),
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
                                      <span className="size-1.5 rounded-full bg-task-active animate-pulse shrink-0" />
                                    ) : wt.isBlocked ? (
                                      <Shield className="size-2.5 text-task-blocked shrink-0" />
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
                                          onRequestDeleteWorktree(wt);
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

                                {/* Agent Activity Line (Real Data from Session) */}
                                {wt.agentActivity && (
                                  <div className="flex items-center gap-1 pl-3 mt-0.5 text-[10px] text-fg-subtle truncate font-sans">
                                    <span className="truncate max-w-[140px]">
                                      {wt.agentActivity.title}
                                    </span>
                                    {wt.agentActivity.model && (
                                      <span className="font-mono truncate max-w-[65px]">
                                        · {wt.agentActivity.model}
                                      </span>
                                    )}
                                  </div>
                                )}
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
