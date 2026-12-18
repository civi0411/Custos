import React from 'react';
import { ExternalLink, Trash2 } from 'lucide-react';
import type { Task } from '@/types/domain';
import { useAppContext } from '@/context/AppContext';
import { confirmDialog } from '@/components/common/ConfirmModal';

export interface DashboardTaskDetailProps {
  task: Task;
  onOpenTask: (taskId: string) => void;
  onDeleted?: () => void;
}

export const DashboardTaskDetail: React.FC<DashboardTaskDetailProps> = ({ task, onOpenTask, onDeleted }) => {
  const { deleteTask } = useAppContext();
  return (
    <div className="space-y-4 overflow-y-auto p-6 text-xs text-fg-editor">
      <div className="flex items-center justify-between gap-3 border-b border-border-subtle pb-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-fg-editor truncate" title={task.id}>{task.title}</h2>
          <p className="mt-0.5 text-fg-muted">{task.contract?.description || 'No description recorded.'}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onOpenTask(task.id)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-2 px-3 py-1.5 text-xs font-medium text-fg-editor hover:bg-surface-3 cursor-pointer"
          >
            <ExternalLink size={13} />
            <span>Open in Studio</span>
          </button>
          <button
            type="button"
            onClick={async () => {
              const confirmed = await confirmDialog({
                title: 'Delete Task',
                message: `Delete task "${task.title || task.id}"? This cannot be undone.`,
                confirmLabel: 'Delete',
                danger: true,
              });
              if (confirmed) void deleteTask(task.id).then(() => onDeleted?.());
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-task-failed/25 bg-task-failed/10 px-2.5 py-1.5 text-xs font-medium text-task-failed hover:bg-task-failed/20 cursor-pointer"
            title="Delete task"
          >
            <Trash2 size={13} />
            <span>Delete</span>
          </button>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-3 rounded-lg border border-border-subtle bg-surface-1 p-3 font-mono text-[11px]">
        <div>
          <dt className="text-fg-subtle">Status</dt>
          <dd className="font-semibold text-task-blocked capitalize">{task.status}</dd>
        </div>
        <div>
          <dt className="text-fg-subtle">Updated</dt>
          <dd className="truncate text-fg-editor">{new Date(task.updated_at || task.created_at).toLocaleString()}</dd>
        </div>
      </dl>

      {task.contract?.criteria && task.contract.criteria.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-semibold text-fg-editor">Acceptance Criteria</h3>
          <div className="space-y-1.5">
            {task.contract.criteria.map((c, i) => (
              <div key={i} className="rounded border border-border-subtle bg-surface-1 p-2.5">
                <div className="font-medium text-fg-editor">{c.name}</div>
                <div className="text-[11px] text-fg-muted">{c.description || 'No details recorded'}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

