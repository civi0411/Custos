import React, { useState } from 'react';
import { ArrowUpRight, Check, Copy, FolderGit2, GitBranch, Terminal } from 'lucide-react';

export interface BotTurnActionBarProps {
  content: string;
  runId?: string | null;
  taskId?: string | null;
  isBoss: boolean;
  onInspectRun?: (runId: string, taskId?: string) => void;
  onAskWhy?: () => void;
  onOpenWorkspace?: () => void;
  onEscalateToBoss?: (summary: string) => void;
}

export const BotTurnActionBar: React.FC<BotTurnActionBarProps> = ({
  content,
  runId,
  taskId,
  isBoss,
  onInspectRun,
  onAskWhy,
  onOpenWorkspace,
  onEscalateToBoss,
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      /* clipboard denied */
    }
  };

  return (
    <div className="mt-1.5 flex items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
      <button
        type="button"
        onClick={() => void handleCopy()}
        title="Copy markdown"
        aria-label="Copy message"
        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
      >
        {copied ? <Check className="size-3 text-emerald-500" /> : <Copy className="size-3" />}
        <span>{copied ? 'Copied' : 'Copy'}</span>
      </button>
      {runId && onInspectRun && (
        <button
          type="button"
          onClick={() => onInspectRun(runId, taskId ?? undefined)}
          title="Inspect run waterfall and logs"
          aria-label="Inspect run logs"
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
        >
          <Terminal className="size-3" />
          <span>Inspect Run</span>
        </button>
      )}
      {onAskWhy && content.trim().length > 0 && (
        <button
          type="button"
          onClick={onAskWhy}
          title="Open isolated Ask Why subthread on this turn"
          aria-label="Ask why on this turn"
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
        >
          <GitBranch className="size-3" />
          <span>Ask Why</span>
        </button>
      )}
      {onOpenWorkspace && (
        <button
          type="button"
          onClick={onOpenWorkspace}
          title="Open active workspace in Studio"
          aria-label="Open in Studio"
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
        >
          <FolderGit2 className="size-3" />
          <span>Studio</span>
        </button>
      )}
      {!isBoss && onEscalateToBoss && content.trim().length > 0 && (
        <button
          type="button"
          onClick={() => onEscalateToBoss(content.slice(0, 800))}
          title="Send summary to Boss for cross-workbench follow-up"
          aria-label="Escalate to Boss"
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
        >
          <ArrowUpRight className="size-3" />
          <span>Ask @boss</span>
        </button>
      )}
    </div>
  );
};
