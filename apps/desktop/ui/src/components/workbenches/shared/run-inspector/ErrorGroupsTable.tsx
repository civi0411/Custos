import React from 'react';
import { AlertCircle } from 'lucide-react';
import type { ErrorGroupSummary } from '@/types/workflow_telemetry';

interface ErrorGroupsTableProps {
  groups: ErrorGroupSummary[];
  onSelectGroup?: (signatureHash: string) => void;
}

export const ErrorGroupsTable: React.FC<ErrorGroupsTableProps> = ({ groups, onSelectGroup }) => {
  if (groups.length === 0) {
    return (
      <div className="p-4 text-center text-xs text-fg-muted">
        No recurring error signatures detected across this scope.
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {groups.map((g) => (
        <button
          key={g.signature_hash}
          type="button"
          onClick={() => onSelectGroup?.(g.signature_hash)}
          className="w-full text-left rounded-lg border border-border-subtle bg-surface-2 p-3 hover:bg-surface-3 transition duration-150 space-y-1.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-task-failed">
              <AlertCircle size={13} className="shrink-0 text-task-failed" />
              {g.error_type}
            </span>
            <span className="rounded-full bg-task-failed/15 border border-task-failed/30 px-2 py-0.5 font-mono text-[10px] font-medium text-task-failed">
              {g.count} occurrence{g.count === 1 ? '' : 's'}
            </span>
          </div>
          <p className="line-clamp-2 font-mono text-[10px] leading-relaxed text-fg-muted">
            {g.sample_message}
          </p>
          <div className="flex items-center justify-between text-[9px] text-fg-subtle pt-1 border-t border-border-subtle">
            <span>Sig: {g.signature_hash.slice(0, 8)}…</span>
            <span>{g.affected_runs.length} affected run(s)</span>
          </div>
        </button>
      ))}
    </div>
  );
};

