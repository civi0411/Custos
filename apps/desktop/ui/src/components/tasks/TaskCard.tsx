import React from 'react';
import { Task } from '@/types/domain';
import { getPackInfo, getTaskBucket } from './types';
import {
  CircleDot,
  CheckCircle2,
  AlertCircle,
  Clock,
  MessageSquare,
  FolderGit2,
  ListChecks,
} from 'lucide-react';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';

interface TaskCardProps {
  task: Task;
  linkedSessionCount?: number;
  workspaceName?: string;
  onClick: () => void;
  onDelete?: () => void;
}

export const TaskCard: React.FC<TaskCardProps> = ({
  task,
  linkedSessionCount = 0,
  workspaceName,
  onClick,
  onDelete,
}) => {
  const bucket = getTaskBucket(task.status);
  const isCancelled = String(task.status).toLowerCase().startsWith('cancel');
  const packInfo = getPackInfo(task.contract?.pack_id || task.metadata?.pack_id);
  const criteria = task.contract?.criteria || [];
  const totalCriteria = criteria.length;
  const buildMenu = () => [
    { id: 'open-task', label: 'Open Task', execute: onClick },
    {
      id: 'copy-task-id',
      label: 'Copy Task ID',
      separatorBefore: true,
      execute: async () => {
        if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
        await navigator.clipboard.writeText(task.id);
      },
    },
    ...(onDelete
      ? [{ id: 'delete-task', label: 'Delete Task', danger: true, separatorBefore: true, execute: onDelete }]
      : []),
  ];

  return (
    <div
      onClick={onClick}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
          e.preventDefault(); const rect = e.currentTarget.getBoundingClientRect();
          contextMenuService.open(rect.left, rect.bottom, buildMenu(), task, e.currentTarget);
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault(); e.stopPropagation();
        contextMenuService.open(e.clientX, e.clientY, buildMenu(), task, e.currentTarget);
      }}
      className="group relative flex flex-col gap-2.5 rounded-xl border border-border-default bg-surface-1 p-3.5 text-left transition-all duration-150 hover:border-border-emphasis hover:bg-surface-2 hover:shadow-md cursor-pointer select-none"
    >
      {/* Top row: Pack badge & status icon */}
      <div className="flex items-center justify-between gap-2">
        <span
          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-medium tracking-wide uppercase ${packInfo.badgeClass}`}
        >
          {packInfo.label}
        </span>

        <div className="flex items-center gap-1 text-[11px]">
          {bucket === 'running' && (
            <span className="flex items-center gap-1 text-task-done font-medium">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-task-done opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-task-done" />
              </span>
              Active
            </span>
          )}
          {bucket === 'attention' && (
            <span className="flex items-center gap-1 text-task-blocked font-medium">
              <AlertCircle className="size-3 text-task-blocked" />
              Review
            </span>
          )}
          {bucket === 'done' && (
            <span className={`flex items-center gap-1 font-medium ${isCancelled ? 'text-fg-muted' : 'text-task-active'}`}>
              <CheckCircle2 className={`size-3 ${isCancelled ? 'text-fg-muted' : 'text-task-active'}`} />
              {isCancelled ? 'Cancelled' : 'Done'}
            </span>
          )}
          {bucket === 'draft' && (
            <span className="flex items-center gap-1 text-fg-muted">
              <CircleDot className="size-3 text-fg-muted" />
              Draft
            </span>
          )}
        </div>
      </div>

      {/* Task Title */}
      <h3 className="text-xs font-semibold leading-snug text-fg-editor line-clamp-2 group-hover:text-workbench-accent">
        {task.title}
      </h3>

      {/* Description Snippet (skip boilerplate auto-generated conversation labels) */}
      {task.contract?.description &&
        !/^(?:engineering|assistant|coding|copilot|research|quant)\s+conversation\s+task$/i.test(
          task.contract.description.trim(),
        ) && (
        <p className="text-[11px] leading-relaxed text-fg-muted line-clamp-2">
          {task.contract.description}
        </p>
      )}

      {/* Criteria Progress */}
      {totalCriteria > 0 && (
        <div className="flex items-center gap-1.5 pt-1 text-[11px] text-fg-muted">
          <ListChecks className="size-3.5 text-fg-muted shrink-0" />
          <span className="tabular-nums font-mono text-[10px]">
            {totalCriteria} {totalCriteria === 1 ? 'criterion' : 'criteria'}
          </span>
          <div className="ml-auto flex items-center gap-1">
            {criteria.some((c) => c.mandatory) && (
              <span className="text-[9px] px-1 py-0.5 rounded bg-surface-3 text-fg-muted font-mono">
                Mandatory
              </span>
            )}
          </div>
        </div>
      )}

      {/* Card Footer: Linked sessions, Workspace, Timestamp */}
      <div className="flex items-center justify-between gap-2 pt-1 text-[10px] text-fg-muted/80 border-t border-border-muted/40">
        <div className="flex items-center gap-2 truncate">
          {linkedSessionCount > 0 && (
            <span className="inline-flex items-center gap-1 text-fg-muted hover:text-fg-editor">
              <MessageSquare className="size-3 shrink-0" />
              <span>{linkedSessionCount}</span>
            </span>
          )}

          {workspaceName && (
            <span className="inline-flex items-center gap-1 truncate max-w-[120px]" title={workspaceName}>
              <FolderGit2 className="size-3 shrink-0 text-fg-muted" />
              <span className="truncate">{workspaceName}</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <Clock className="size-2.5 opacity-60" />
          <span className="tabular-nums opacity-80">
            {new Date(task.updated_at || task.created_at).toLocaleDateString(undefined, {
              month: 'short',
              day: 'numeric',
            })}
          </span>
        </div>
      </div>
    </div>
  );
};
