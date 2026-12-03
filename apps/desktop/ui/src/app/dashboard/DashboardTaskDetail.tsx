import React from 'react';
import { ExternalLink } from 'lucide-react';
import type { Task } from '@/types/domain';

export interface DashboardTaskDetailProps {
  task: Task;
  onOpenTask: (taskId: string) => void;
}

export const DashboardTaskDetail: React.FC<DashboardTaskDetailProps> = ({ task, onOpenTask }) => {
  return (
    <div className="space-y-4 overflow-y-auto p-6 text-xs text-fg-editor">
      <div className="flex items-center justify-between border-b border-border-subtle pb-3">
        <div>
          <h2 className="text-sm font-semibold text-fg-editor">{task.title}</h2>
          <p className="mt-0.5 text-fg-muted">{task.contract?.description || 'No description recorded.'}</p>
        </div>
        <button
          type="button"
          onClick={() => onOpenTask(task.id)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-2 px-3 py-1.5 text-xs font-medium text-fg-editor hover:bg-surface-3"
        >
          <ExternalLink size={13} />
          <span>Open Task in Studio</span>
        </button>
      </div>

      <dl className="grid grid-cols-2 gap-3 rounded-lg border border-border-subtle bg-surface-1 p-3 font-mono text-[11px]">
        <div>
          <dt className="text-fg-subtle">Status</dt>
          <dd className="font-semibold text-task-blocked">{task.status}</dd>
        </div>
        <div>
          <dt className="text-fg-subtle">Task ID</dt>
          <dd className="truncate text-fg-editor">{task.id}</dd>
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

