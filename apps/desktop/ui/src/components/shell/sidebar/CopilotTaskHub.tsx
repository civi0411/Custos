import React from 'react';
import { Bot, Plus, CheckSquare } from 'lucide-react';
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
  filterActiveOnly: boolean;
  filterQuery?: string;
  formatRelativeTime: (iso?: string) => string;
}

export const CopilotTaskHub: React.FC<CopilotTaskHubProps> = ({
  tasks,
  selectedTaskId,
  onSelectTask,
  onRequestCreateTask,
  filterActiveOnly,
  filterQuery = '',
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

  if (tasks.length === 0) {
    return (
      <div className="p-4 text-center space-y-3 border border-dashed border-border-subtle rounded-xl my-4">
        <Bot className="size-7 text-fg-subtle mx-auto" />
        <div className="space-y-1">
          <div className="text-fg-editor font-medium text-xs">No active tasks or operations</div>
          <div className="text-fg-subtle text-[11px] leading-relaxed">
            Create an autonomous task or copilot mission to supervise.
          </div>
        </div>
        {onRequestCreateTask && (
          <button
            type="button"
            onClick={onRequestCreateTask}
            className="px-3 py-1.5 bg-surface-2 hover:bg-surface-3 text-fg-editor border border-border-subtle text-xs rounded-lg transition font-medium cursor-pointer flex items-center gap-1.5 mx-auto"
          >
            <Plus className="size-3.5" />
            <span>New Task</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Needs Review Section */}
      {groupedTasks.needsApproval.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 px-1 text-[11px] font-semibold text-task-blocked">
            <span className="size-2 rounded-full bg-task-blocked animate-pulse" />
            <span>Needs Review ({groupedTasks.needsApproval.length})</span>
          </div>
          <div className="space-y-1.5">
            {groupedTasks.needsApproval.map((task) => {
              const isSelected = selectedTaskId === task.id;
              return (
                <div
                  key={task.id}
                  onClick={() => onSelectTask?.(task.id)}
                  className={`p-2.5 rounded-xl border transition cursor-pointer space-y-1.5 ${
                    isSelected
                      ? 'bg-task-blocked/15 border-task-blocked/50 text-task-blocked shadow-xs'
                      : 'bg-task-blocked/5 hover:bg-task-blocked/10 border-task-blocked/25 text-fg-editor'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 text-[10px]">
                    <span className="font-mono px-1.5 py-0.5 rounded bg-task-blocked/20 text-task-blocked font-semibold uppercase tracking-wider text-[9px]">
                      {task.contract?.pack_id || 'approval'}
                    </span>
                    <span className="text-task-blocked font-mono text-[9px]">Action Needed</span>
                  </div>
                  <div className="text-xs font-medium line-clamp-2">{task.title || task.id}</div>
                  <div className="flex items-center justify-between text-[10px] text-fg-subtle pt-1 border-t border-border-subtle font-mono">
                    <span>{task.id.slice(0, 8)}</span>
                    <span className="text-task-blocked font-sans font-medium hover:underline">Review ➔</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* In Progress Section */}
      {groupedTasks.inProgress.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 px-1 text-[11px] font-semibold text-task-active">
            <span className="size-2 rounded-full bg-task-active animate-pulse" />
            <span>In Progress ({groupedTasks.inProgress.length})</span>
          </div>
          <div className="space-y-1.5">
            {groupedTasks.inProgress.map((task) => {
              const isSelected = selectedTaskId === task.id;
              return (
                <div
                  key={task.id}
                  onClick={() => onSelectTask?.(task.id)}
                  className={`p-2.5 rounded-xl border transition cursor-pointer space-y-1.5 ${
                    isSelected
                      ? 'bg-surface-3 border-task-active/40 text-fg-editor shadow-xs'
                      : 'bg-surface-1 hover:bg-surface-2 border-border-subtle text-fg-editor'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 text-[10px]">
                    <span className="font-mono px-1.5 py-0.5 rounded bg-surface-2 text-fg-muted text-[9px]">
                      {task.contract?.pack_id || 'task'}
                    </span>
                    <span className="flex items-center gap-1 text-task-active text-[10px] font-mono">
                      <span className="size-1.5 rounded-full bg-task-active animate-pulse" />
                      {String(task.status).toLowerCase()}
                    </span>
                  </div>
                  <div className="text-xs font-medium line-clamp-2 text-fg-editor">{task.title || task.id}</div>
                  <div className="flex items-center justify-between text-[10px] text-fg-subtle pt-0.5 font-mono">
                    <span>{task.id.slice(0, 8)}</span>
                    <span>{formatRelativeTime(task.updated_at || task.created_at)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Completed & Standby Section */}
      {groupedTasks.standbyCompleted.length > 0 && !filterActiveOnly && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 px-1 text-[11px] font-semibold text-fg-muted">
            <CheckSquare className="size-3 text-fg-subtle" />
            <span>Completed & Standby ({groupedTasks.standbyCompleted.length})</span>
          </div>
          <div className="space-y-1">
            {groupedTasks.standbyCompleted.map((task) => {
              const isSelected = selectedTaskId === task.id;
              const isDone =
                String(task.status).toLowerCase() === 'done' ||
                String(task.status).toLowerCase() === 'succeeded';
              return (
                <div
                  key={task.id}
                  onClick={() => onSelectTask?.(task.id)}
                  className={`px-2.5 py-1.5 rounded-lg border transition cursor-pointer flex items-center justify-between text-xs ${
                    isSelected
                      ? 'bg-surface-2 border-border-subtle text-fg-editor'
                      : 'hover:bg-surface-2/40 border-transparent text-fg-muted'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0 mr-2">
                    <span
                      className={`size-1.5 rounded-full shrink-0 ${isDone ? 'bg-task-active' : 'bg-task-failed/60'}`}
                    />
                    <span className="truncate">{task.title || task.id}</span>
                  </div>
                  <span className="text-[10px] text-fg-subtle font-mono shrink-0">
                    {formatRelativeTime(task.updated_at || task.created_at)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
