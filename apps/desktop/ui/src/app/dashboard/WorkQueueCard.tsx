import React from 'react';
import { resolveWorkbenchStrategy } from '@/components/workbenches/shared/run-inspector/workbenchWatchdogStrategy';
import type { WorkItem } from './types';

export interface WorkQueueCardProps {
  item: WorkItem;
  isSelected: boolean;
  currentProject: string;
  workspaceName?: string;
  onSelect: () => void;
}

export const WorkQueueCard: React.FC<WorkQueueCardProps> = ({
  item,
  isSelected,
  currentProject,
  workspaceName,
  onSelect,
}) => {
  const strategy = resolveWorkbenchStrategy(item.lens || item.workbench_id);
  const isCompleted = item.status === 'success' || item.status === 'completed' || item.status === 'succeeded';
  const hasFindings = !isCompleted && Boolean(item.findings && item.findings.length > 0);
  const displayTitle = (item.title || 'Agent run')
    .replace(/^Chat turn:\s*/i, '')
    .replace(/^(Conversation|Session)\s+ses_[a-zA-Z0-9_-]+$/i, 'Conversation turn');
  const proj = item.project || currentProject;
  const scopeLabel = workspaceName && workspaceName.toLowerCase() !== proj.toLowerCase()
    ? `${proj} / ${workspaceName}`
    : proj;
  const timeLabel = item.journal_occurred_at
    ? new Date(item.journal_occurred_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : '';

  return (
    <button
      type="button"
      aria-pressed={isSelected}
      onClick={onSelect}
      title={item.run_id}
      className={`block w-full rounded-lg border p-3 text-left transition ${
        isSelected
          ? 'border-task-done bg-surface-2'
          : 'border-border-subtle bg-surface-1 hover:bg-surface-2'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-xs font-semibold text-fg-editor">{displayTitle}</span>
        <span
          className={`rounded px-1.5 py-0.5 font-mono text-[9px] uppercase font-medium border ${strategy.badgeClass}`}
        >
          {strategy.name}
        </span>
      </div>

      <div className="mt-1 flex items-center gap-2 font-mono text-[10px] text-fg-muted">
        <span
          className={`font-semibold uppercase ${
            item.status === 'running' || item.status === 'active' || item.status === 'pending' || item.status === 'queued'
              ? 'text-task-blocked'
              : isCompleted
              ? 'text-task-active'
              : 'text-task-failed'
          }`}
        >
          {item.status}
        </span>
        <span>·</span>
        <span className="truncate">{item.model || 'Custos'}</span>
        {item.duration_ms ? (
          <>
            <span>·</span>
            <span>{(item.duration_ms / 1000).toFixed(1)}s</span>
          </>
        ) : null}
      </div>

      {/* Lineage & Timestamp */}
      <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-fg-subtle">
        <span className="truncate">{scopeLabel}</span>
        {timeLabel && <span className="shrink-0 font-mono text-[9.5px] text-fg-subtle">{timeLabel}</span>}
      </div>

      {/* Anomaly Watchdog Pills */}
      {hasFindings && (
        <div className="mt-2 flex flex-wrap gap-1">
          {item.findings!.map((f) => (
            <span
              key={f.id}
              className={`rounded px-1.5 py-0.5 font-mono text-[9px] uppercase font-semibold ${
                f.severity === 'critical'
                  ? 'bg-task-failed/20 text-task-failed border border-task-failed/30'
                  : 'bg-task-blocked/20 text-task-blocked border border-task-blocked/30'
              }`}
            >
              {f.kind.replace('_', ' ')}
            </span>
          ))}
        </div>
      )}
    </button>
  );
};

