import React, { useMemo } from 'react';
import { Check, X, Bot } from 'lucide-react';

interface DiffLine {
  kind: 'same' | 'del' | 'add';
  text: string;
}

function computeLineDiff(before: string, after: string): DiffLine[] {
  const a = before.split('\n');
  const b = after.split('\n');
  const m = a.length;
  const n = b.length;
  if (m + n > 300) {
    return [
      ...a.slice(0, 25).map((text) => ({ kind: 'del' as const, text })),
      ...b.slice(0, 25).map((text) => ({ kind: 'add' as const, text })),
    ];
  }
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      out.push({ kind: 'same', text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ kind: 'del', text: a[i] });
      i++;
    } else {
      out.push({ kind: 'add', text: b[j] });
      j++;
    }
  }
  while (i < m) out.push({ kind: 'del', text: a[i++] });
  while (j < n) out.push({ kind: 'add', text: b[j++] });
  return out;
}

export interface RedlineDiffViewProps {
  title: string;
  actor?: string;
  beforeText: string;
  afterText: string;
  acceptLabel?: string;
  rejectLabel?: string;
  onAccept: () => void;
  onReject: () => void;
}

export const RedlineDiffView: React.FC<RedlineDiffViewProps> = ({
  title,
  actor,
  beforeText,
  afterText,
  acceptLabel = 'Accept Edit',
  rejectLabel = 'Reject',
  onAccept,
  onReject,
}) => {
  const aCount = beforeText.split('\n').length;
  const bCount = afterText.split('\n').length;
  const isTruncated = aCount + bCount > 300;
  const lines = useMemo(() => computeLineDiff(beforeText, afterText), [beforeText, afterText]);

  return (
    <div className="rounded-lg border border-workbench-accent/40 bg-surface-1 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-surface-2/60 px-3 py-1.5 text-[11px]">
        <div className="flex items-center gap-1.5 min-w-0">
          <Bot className="size-3.5 shrink-0 text-workbench-accent" />
          <span className="truncate font-medium text-fg-editor">{title}</span>
          {actor && (
            <span className="shrink-0 rounded bg-workbench-accent/15 px-1.5 py-0.5 font-mono text-[10px] text-workbench-accent">
              {actor}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onAccept}
            className="inline-flex items-center gap-1 rounded bg-task-active/15 px-2 py-0.5 text-[10.5px] font-medium text-task-active hover:bg-task-active/25 cursor-pointer"
          >
            <Check className="size-3" /> {acceptLabel}
          </button>
          <button
            type="button"
            onClick={onReject}
            className="inline-flex items-center gap-1 rounded border border-border-subtle bg-surface-1 px-2 py-0.5 text-[10.5px] text-fg-muted hover:text-task-failed cursor-pointer"
          >
            <X className="size-3" /> {rejectLabel}
          </button>
        </div>
      </div>
      {isTruncated && (
        <div className="border-b border-border-subtle bg-surface-2/40 px-3 py-1 text-[10px] text-fg-muted">
          Large diff ({aCount + bCount} lines) truncated to first 25 before/after lines for readability.
        </div>
      )}
      <div className="max-h-48 overflow-auto font-mono text-[10.5px] leading-relaxed">
        {lines.map((line, idx) => (
          <div
            key={idx}
            className={
              line.kind === 'add'
                ? 'bg-task-active/10 text-task-active px-3 py-0.5 whitespace-pre-wrap break-words'
                : line.kind === 'del'
                  ? 'bg-task-failed/10 text-task-failed/90 px-3 py-0.5 whitespace-pre-wrap break-words'
                  : 'text-fg-muted px-3 py-0.5 whitespace-pre-wrap break-words'
            }
          >
            <span className="inline-block w-4 select-none opacity-70">
              {line.kind === 'add' ? '+' : line.kind === 'del' ? '-' : ' '}
            </span>
            {line.text || ' '}
          </div>
        ))}
      </div>
    </div>
  );
};
