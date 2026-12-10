import React from 'react';
import { Bot, Plus, Trash2 } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { CopilotOwlIcon } from '@/components/workbenches/WorkbenchMascotIcon';
import { CollapsibleSection } from '@/components/common/CollapsibleSection';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';
import type { Task } from '@/types/domain';

export interface CopilotGroupedTasks {
  needsApproval: Task[];
  inProgress: Task[];
  standbyCompleted: Task[];
}

export interface CopilotTaskHubProps {
  tasks: Task[];
  selectedTaskId?: string | null;
  onSelectTask?: (id: string) => void;
  onRequestCreateTask?: () => void;
  onNewChat?: () => void;
  onCancelTask?: (id: string) => void;
  onDeleteTask?: (id: string) => void;
  filterActiveOnly: boolean;
  filterQuery?: string;
  onClearFilters?: () => void;
  formatRelativeTime: (iso?: string) => string;
}

export const CopilotTaskHub: React.FC<CopilotTaskHubProps> = ({
  tasks,
  selectedTaskId,
  onSelectTask,
  onRequestCreateTask,
  onNewChat,
  onCancelTask,
  onDeleteTask,
  filterActiveOnly,
  filterQuery = '',
  onClearFilters,
  formatRelativeTime,
}) => {
  const groupedTasks: CopilotGroupedTasks = React.useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    const filtered = q
      ? tasks.filter(
          (t) =>
            (t.title || '').toLowerCase().includes(q) ||
            (t.contract?.description || '').toLowerCase().includes(q)
        )
      : tasks;
    const needsApproval = filtered.filter(
      (t) =>
        t.status === 'Blocked' ||
        String(t.status).toLowerCase() === 'blocked' ||
        t.metadata?.approval_required === 'true'
    );
    const inProgress = filtered.filter(
      (t) =>
        (t.status === 'running' || t.status === 'Active' || String(t.status).toLowerCase() === 'running') &&
        !needsApproval.some((na) => na.id === t.id)
    );
    const standbyCompleted = filtered.filter(
      (t) =>
        !needsApproval.some((na) => na.id === t.id) &&
        !inProgress.some((ip) => ip.id === t.id)
    );
    return { needsApproval, inProgress, standbyCompleted };
  }, [tasks, filterQuery]);

  const runDeleteTask = async (taskId: string) => {
    if (onDeleteTask) {
      onDeleteTask(taskId);
      return;
    }
    await daemonClient.deleteTask(taskId);
    window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
  };

  const openTaskMenu = (e: React.MouseEvent, task: Task) => {
    e.preventDefault();
    e.stopPropagation();
    contextMenuService.open(
      e.clientX,
      e.clientY,
      [
        { id: 'open', label: 'Open Task', execute: () => onSelectTask?.(task.id) },
        ...(onCancelTask
          ? [
              {
                id: 'cancel',
                label: 'Cancel / Archive Task',
                separatorBefore: true,
                execute: () => onCancelTask(task.id),
              },
            ]
          : []),
        {
          id: 'delete',
          label: 'Delete Task',
          danger: true,
          separatorBefore: !onCancelTask,
          execute: () => void runDeleteTask(task.id),
        },
      ],
      task,
      e.currentTarget as HTMLElement,
    );
  };

  if (tasks.length === 0) {
    return (
      <div className="p-4 text-center space-y-3 rounded-2xl border border-border-subtle/80 bg-surface-1/70 my-1">
        <div className="mx-auto flex items-center justify-center">
          <CopilotOwlIcon className="size-12 drop-shadow-xs" />
        </div>
        <div className="space-y-1">
          <div className="text-fg-editor font-semibold text-xs">Ready for your next mission</div>
          <div className="text-fg-subtle text-[11px] leading-relaxed">
            Start a conversation or create a supervised Copilot task.
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-1.5">
          {onNewChat && (
            <button
              type="button"
              onClick={onNewChat}
              className="px-3 py-1.5 bg-workbench-accent text-on-accent text-xs rounded-lg transition font-medium cursor-pointer hover:opacity-90 flex items-center gap-1.5"
            >
              <Bot className="size-3.5" />
              <span>New Chat</span>
            </button>
          )}
          {onRequestCreateTask && (
            <button
              type="button"
              onClick={onRequestCreateTask}
              className="px-2.5 py-1.5 bg-surface-2 hover:bg-surface-3 text-fg-editor border border-border-subtle text-xs rounded-lg transition font-medium cursor-pointer flex items-center gap-1"
            >
              <Plus className="size-3.5" />
              <span>New Task</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  const totalVisible =
    groupedTasks.needsApproval.length +
    groupedTasks.inProgress.length +
    (filterActiveOnly ? 0 : groupedTasks.standbyCompleted.length);

  if (totalVisible === 0) {
    return (
      <div className="p-3 text-center space-y-2 rounded-xl border border-border-subtle/70 bg-surface-1/60 text-[11px] text-fg-muted">
        <div>No tasks match the current filter.</div>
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

  return (
    <div className="space-y-2.5">
      {/* Needs Review Section */}
      {groupedTasks.needsApproval.length > 0 && (
        <CollapsibleSection
          title="Needs Review"
          count={groupedTasks.needsApproval.length}
          storageKey="custos.copilot.needs-review"
          bodyClassName="space-y-1.5"
        >
          {groupedTasks.needsApproval.map((task) => {
            const isSelected = selectedTaskId === task.id;
            return (
              <div
                key={task.id}
                role="button"
                tabIndex={0}
                data-sidebar-active={isSelected ? 'true' : undefined}
                onClick={() => onSelectTask?.(task.id)}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return;
                  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelectTask?.(task.id); }
                }}
                onContextMenu={(e) => openTaskMenu(e, task)}
                className={`p-2.5 rounded-xl border transition cursor-pointer space-y-1.5 ${
                  isSelected
                    ? 'bg-task-blocked/15 border-task-blocked/50 border-l-2 border-l-task-blocked text-task-blocked'
                    : 'bg-task-blocked/5 hover:bg-task-blocked/10 border-task-blocked/25 text-fg-editor'
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-[10px]">
                  <span className="font-mono px-1.5 py-0.5 rounded-md bg-task-blocked/20 text-task-blocked font-semibold uppercase tracking-wider text-[9px]">
                    {task.contract?.pack_id === 'engineering'
                      ? 'Coding'
                      : task.contract?.pack_id === 'assistant'
                        ? 'Copilot'
                        : task.contract?.pack_id || 'Review'}
                  </span>
                  <span className="text-task-blocked font-mono text-[9px]">Action Needed</span>
                </div>
                <div className="text-xs font-medium line-clamp-2">{task.title || 'Untitled task'}</div>
                <div className="flex items-center justify-between text-[10px] text-fg-subtle pt-1 border-t border-border-subtle/70 font-mono">
                  <span>{formatRelativeTime(task.updated_at || task.created_at)}</span>
                  <span className="text-task-blocked font-sans font-medium hover:underline">Review ➔</span>
                </div>
              </div>
            );
          })}
        </CollapsibleSection>
      )}

      {/* In Progress Section */}
      {groupedTasks.inProgress.length > 0 && (
        <CollapsibleSection
          title="In Progress"
          count={groupedTasks.inProgress.length}
          storageKey="custos.copilot.in-progress"
          bodyClassName="space-y-1.5"
        >
          {groupedTasks.inProgress.map((task) => {
            const isSelected = selectedTaskId === task.id;
            return (
              <div
                key={task.id}
                role="button"
                tabIndex={0}
                data-sidebar-active={isSelected ? 'true' : undefined}
                onClick={() => onSelectTask?.(task.id)}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return;
                  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelectTask?.(task.id); }
                }}
                onContextMenu={(e) => openTaskMenu(e, task)}
                className={`p-2.5 rounded-xl border transition cursor-pointer space-y-1.5 ${
                  isSelected
                    ? 'bg-surface-2 border-border-default border-l-2 border-l-workbench-accent text-fg-editor'
                    : 'bg-surface-1/70 hover:bg-surface-2/80 border-border-subtle/80 text-fg-editor'
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-[10px]">
                  <span className="font-mono px-1.5 py-0.5 rounded-md bg-surface-2 text-fg-muted text-[9px] capitalize">
                    {task.contract?.pack_id === 'engineering'
                      ? 'Coding'
                      : task.contract?.pack_id === 'assistant'
                        ? 'Copilot'
                        : task.contract?.pack_id || 'Task'}
                  </span>
                  <span className="flex items-center gap-1 text-task-active text-[10px] font-mono">
                    <span className="size-1.5 rounded-full bg-task-active animate-pulse" />
                    {String(task.status).toLowerCase()}
                  </span>
                </div>
                <div className="text-xs font-medium line-clamp-2 text-fg-editor">{task.title || 'Untitled task'}</div>
                <div className="flex items-center justify-end text-[10px] text-fg-subtle pt-0.5 font-mono">
                  <span>{formatRelativeTime(task.updated_at || task.created_at)}</span>
                </div>
              </div>
            );
          })}
        </CollapsibleSection>
      )}

      {/* Completed & Standby Section */}
      {groupedTasks.standbyCompleted.length > 0 && !filterActiveOnly && (
        <CollapsibleSection
          title="Completed & Standby"
          count={groupedTasks.standbyCompleted.length}
          defaultOpen={false}
          storageKey="custos.copilot.completed"
          bodyClassName="space-y-1"
        >
          {groupedTasks.standbyCompleted.map((task) => {
            const isSelected = selectedTaskId === task.id;
            const isDone =
              String(task.status).toLowerCase() === 'done' ||
              String(task.status).toLowerCase() === 'succeeded' ||
              String(task.status).toLowerCase() === 'completed';
            return (
              <div
                key={task.id}
                role="button"
                tabIndex={0}
                onClick={() => onSelectTask?.(task.id)}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return;
                  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelectTask?.(task.id); }
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  contextMenuService.open(e.clientX, e.clientY, [
                    { id: 'open-task', label: 'Open Task', execute: () => onSelectTask?.(task.id) },
                    {
                      id: 'delete-task',
                      label: 'Delete Task',
                      danger: true,
                      separatorBefore: true,
                      execute: () => void runDeleteTask(task.id),
                    },
                  ], task, e.currentTarget);
                }}
                className={`group px-2.5 py-1.5 rounded-xl border transition cursor-pointer flex items-center justify-between text-xs ${
                  isSelected
                    ? 'bg-surface-2 border-border-subtle border-l-2 border-l-workbench-accent text-fg-editor'
                    : 'hover:bg-surface-2/50 border-transparent text-fg-muted'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0 mr-2">
                  <span
                    className={`size-1.5 rounded-full shrink-0 ${isDone ? 'bg-task-active' : 'bg-task-failed/60'}`}
                  />
                  <span className="truncate">{task.title || 'Untitled task'}</span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <span className="text-[10px] text-fg-subtle font-mono group-hover:hidden group-focus-within:hidden">
                    {formatRelativeTime(task.updated_at || task.created_at)}
                  </span>
                  <button
                    type="button"
                    title="Delete task"
                    aria-label={`Delete task ${task.title || task.id}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      void runDeleteTask(task.id);
                    }}
                    className="opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:pointer-events-auto focus-visible:opacity-100 focus-visible:pointer-events-auto rounded p-1 text-fg-subtle hover:bg-surface-3 hover:text-task-failed cursor-pointer"
                  >
                    <Trash2 className="size-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </CollapsibleSection>
      )}
    </div>
  );
};
