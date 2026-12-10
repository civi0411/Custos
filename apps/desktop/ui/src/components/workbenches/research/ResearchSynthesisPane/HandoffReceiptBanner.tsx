import React from 'react';
import { CheckCircle2, Code2, Check, Copy, ExternalLink } from 'lucide-react';
import type { HandoffToCodingResult } from '@/types/domain';

export interface HandoffReceiptBannerProps {
  lastHandoffResult: HandoffToCodingResult | null;
  copiedId: string | null;
  onCopyText: (text: string, idKey: string) => void;
  onNavigateToTask?: (taskId: string, result: HandoffToCodingResult) => void;
}

export const HandoffReceiptBanner: React.FC<HandoffReceiptBannerProps> = ({
  lastHandoffResult,
  copiedId,
  onCopyText,
  onNavigateToTask,
}) => {
  if (!lastHandoffResult) return null;

  return (
    <div className="m-4 p-4 rounded-xl border border-border-subtle bg-surface-2 text-fg-editor space-y-2">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 font-semibold text-xs text-fg-editor">
          <CheckCircle2 size={16} className="text-fg-muted" />
          Coding Handoff Dispatched Successfully
        </div>
        <span className="font-mono text-[10px] bg-surface-2 px-2 py-0.5 rounded text-fg-editor border border-border-subtle">
          Handoff ID: {lastHandoffResult.handoff_id}
        </span>
      </div>
      <p className="text-[11px] text-fg-muted">
        Created {lastHandoffResult.task_ids.length} task(s) on branch{' '}
        <code className="font-mono px-1 py-0.5 rounded bg-surface-2">
          {lastHandoffResult.target_branch || 'default'}
        </code>.
      </p>
      <div className="flex flex-wrap gap-1.5 pt-1">
        {lastHandoffResult.task_ids.map((tid) => (
          <span
            key={tid}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[var(--color-surface-1)] border border-border-subtle text-xs font-mono text-[var(--color-editor-fg)]"
          >
            <Code2 size={12} className="text-fg-muted" />
            <span>{tid}</span>
            <button
              type="button"
              onClick={() => onCopyText(tid, tid)}
              className="inline-flex size-6 items-center justify-center rounded text-[var(--color-fg-muted)] hover:text-fg-editor hover:bg-surface-2 transition"
              aria-label={`Copy Task ID ${tid}`}
              title="Copy Task ID"
            >
              {copiedId === tid ? <Check size={11} className="text-fg-editor" /> : <Copy size={11} />}
            </button>
            {onNavigateToTask && (
              <button
                type="button"
                onClick={() => onNavigateToTask(tid, lastHandoffResult)}
                className="inline-flex size-6 items-center justify-center rounded text-fg-muted hover:text-fg-editor hover:bg-surface-2 transition"
                aria-label={`View Task ${tid} in Coding Workbench`}
                title="View Task in Coding Workbench"
              >
                <ExternalLink size={11} />
              </button>
            )}
          </span>
        ))}
      </div>
    </div>
  );
};
