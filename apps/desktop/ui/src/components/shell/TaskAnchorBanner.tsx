import React from 'react';
import {
  ExternalLink,
  CheckCircle2,
  XCircle,
  Unlink,
  ArrowUpRight,
} from 'lucide-react';
import type { Session } from '@/types';
import type { Task, ExecutionWorkspace } from '@/types/domain';

export interface TaskAnchorBannerProps {
  session: Session;
  task?: Task | null;
  boundWorkspace?: ExecutionWorkspace | null;
  attentionCount?: number;
  hasMessages: boolean;
  onViewTask: () => void;
  onOpenSplitCanvas?: () => void;
  onPromoteToTask?: () => void;
  onDetachTask?: () => void;
}

export const TaskAnchorBanner: React.FC<TaskAnchorBannerProps> = ({
  session,
  task,
  boundWorkspace: _boundWorkspace,
  attentionCount = 0,
  hasMessages,
  onViewTask,
  onOpenSplitCanvas: _onOpenSplitCanvas,
  onPromoteToTask,
  onDetachTask,
}) => {
  const isAttached = Boolean(session.taskId);

  if (isAttached) {
    const rawStatus = (task?.status || session.taskStatus || 'draft').toLowerCase();
    const isNeedsAttention = attentionCount > 0 || rawStatus === 'blocked';
    const isDone = rawStatus === 'done' || rawStatus === 'succeeded' || rawStatus === 'completed';
    const isCancelled = rawStatus.startsWith('cancel');
    const isFailed = rawStatus === 'failed';
    const isRunning = rawStatus === 'running' || rawStatus === 'active' || rawStatus === 'completing';
    const taskTitle = task?.title || 'Linked Task';

    return (
      <div
        className="flex h-9 items-center justify-between px-3.5 border-b border-border-subtle bg-canvas-subtle text-xs shrink-0 select-none z-10 font-sans"
        role="region"
        aria-label="Bound task anchor banner"
      >
        <div className="flex items-center gap-2 min-w-0 flex-1 mr-2">
          {isNeedsAttention ? (
            <span className="flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium bg-task-blocked/15 text-task-blocked border border-task-blocked/30 shrink-0">
              <span className="size-1.5 rounded-full bg-task-blocked animate-pulse" />
              <span>Needs review{attentionCount > 0 ? ` (${attentionCount})` : ''}</span>
            </span>
          ) : isDone || isCancelled ? (
            <span className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-surface-2/60 text-fg-muted border border-border-subtle shrink-0">
              <CheckCircle2 className="size-3 text-fg-muted" />
              <span>{isCancelled ? 'Cancelled' : 'Completed'}</span>
            </span>
          ) : isFailed ? (
            <span className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-task-failed/15 text-task-failed border border-task-failed/30 shrink-0">
              <XCircle className="size-3 text-task-failed" />
              <span>Failed</span>
            </span>
          ) : isRunning ? (
            <span className="flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium bg-surface-2/60 text-fg-muted border border-border-subtle shrink-0">
              <span className="size-1.5 rounded-full bg-task-active animate-pulse" />
              <span>In progress</span>
            </span>
          ) : (
            <span className="flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium bg-surface-2/60 text-fg-muted border border-border-subtle shrink-0">
              <span className="size-1.5 rounded-full bg-fg-subtle" />
              <span>Draft</span>
            </span>
          )}

          <button
            type="button"
            onClick={onViewTask}
            className="font-medium text-fg-editor truncate text-[12px] hover:text-workbench-accent transition-colors cursor-pointer text-left"
            title={taskTitle}
          >
            {taskTitle}
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onViewTask}
            className="flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] text-fg-muted hover:text-fg-editor hover:bg-surface-2 transition cursor-pointer font-medium"
            title="Open task details"
          >
            <span>Open task</span>
            <ExternalLink className="size-3" />
          </button>

          {onDetachTask && (
            <button
              type="button"
              onClick={onDetachTask}
              aria-label="Unlink from task"
              className="inline-flex size-6 items-center justify-center rounded-full text-fg-subtle hover:text-fg-editor hover:bg-surface-2 transition cursor-pointer"
              title="Unlink from task"
            >
              <Unlink className="size-3" />
            </button>
          )}
        </div>
      </div>
    );
  }

  // Bare conversation: zero banner clutter when empty; subtle "Save as Task" action once conversation starts.
  if (!hasMessages || !onPromoteToTask) return null;

  return (
    <div
      className="flex h-8 items-center justify-end px-3.5 border-b border-border-subtle/60 bg-canvas text-xs shrink-0 select-none font-sans"
      role="region"
      aria-label="Conversation actions"
    >
      <button
        type="button"
        onClick={onPromoteToTask}
        className="flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium text-fg-muted hover:text-fg-editor hover:bg-surface-2 border border-border-subtle transition cursor-pointer"
        title="Track this conversation as a Task with acceptance criteria"
      >
        <ArrowUpRight className="size-3" />
        <span>Save as Task</span>
      </button>
    </div>
  );
};
