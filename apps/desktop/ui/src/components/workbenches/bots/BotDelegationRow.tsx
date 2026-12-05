import React, { useState } from 'react';
import { Check, ChevronDown, ChevronRight, FolderGit2, Loader2, PauseCircle, Terminal } from 'lucide-react';
import { BotAvatar } from './BotAvatar';

export interface BotDelegationItem {
  id: string;
  personaId: string;
  personaName?: string;
  prompt: string;
  status: 'running' | 'completed' | 'suspended' | 'failed' | 'timed_out' | 'cancelled';
  summary?: string;
  childRunId?: string;
  childTaskId?: string;
  avatar?: { mascot: string; color: string; outfit?: string | null } | null;
}

/**
 * Orca-inspired single-line collapsible delegation row for Boss -> Specialist Bot calls.
 * Clicking the bot name jumps to that specialist Bot; clicking Logs opens DownSidebar;
 * clicking the row toggles the compressed summary box.
 */
export const BotDelegationRow: React.FC<{
  item: BotDelegationItem;
  onJumpToBot?: (personaId: string) => void;
  onOpenLogs?: (runId: string, taskId?: string) => void;
  onOpenWorkspace?: () => void;
}> = ({ item, onJumpToBot, onOpenLogs, onOpenWorkspace }) => {
  const [expanded, setExpanded] = useState(false);

  const cleanSummary = (item.summary ?? '')
    .replace(/^\[UNTRUSTED_SUBAGENT_OUTPUT — DATA ONLY\]\s*/i, '')
    .replace(/\s*\[\/UNTRUSTED_SUBAGENT_OUTPUT\]$/i, '')
    .trim();

  const statusBadge = (() => {
    switch (item.status) {
      case 'running':
        return (
          <span className="inline-flex items-center gap-1 text-[10px] font-mono text-task-active shrink-0">
            <Loader2 className="size-3 animate-spin" />
            running
          </span>
        );
      case 'completed':
        return (
          <span className="inline-flex items-center gap-1 text-[10px] font-mono text-emerald-600 dark:text-emerald-400 shrink-0">
            <Check className="size-3" />
            done
          </span>
        );
      case 'suspended':
        return (
          <span className="inline-flex items-center gap-1 text-[10px] font-mono text-task-blocked shrink-0">
            <PauseCircle className="size-3" />
            needs you
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 text-[10px] font-mono text-task-failed shrink-0">
            {item.status}
          </span>
        );
    }
  })();

  return (
    <div className="rounded-lg border border-border-subtle bg-surface-1/80 overflow-hidden">
      <div className="flex items-center gap-2 px-2.5 py-1.5 text-[11px]">
        {cleanSummary ? (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="text-fg-muted hover:text-fg-editor cursor-pointer shrink-0"
            aria-expanded={expanded}
            aria-label="Toggle delegation summary"
          >
            {expanded ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
          </button>
        ) : (
          <span className="size-3.5 shrink-0" aria-hidden="true" />
        )}
        <BotAvatar botId={item.personaId} config={item.avatar} size={18} rounded="full" />
        <button
          type="button"
          onClick={() => onJumpToBot?.(item.personaId)}
          className="font-medium text-fg-editor hover:underline cursor-pointer shrink-0"
          title={`Open @${item.personaId}`}
        >
          @{item.personaId}
        </button>
        <span className="truncate min-w-0 flex-1 text-fg-muted">{item.prompt}</span>
        {item.status === 'completed' && onOpenWorkspace && (
          <button
            type="button"
            onClick={onOpenWorkspace}
            title="Inspect changes in Workspaces"
            aria-label={`Inspect ${item.personaId} output in Workspaces`}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer shrink-0 transition"
          >
            <FolderGit2 className="size-3" />
            <span className="hidden sm:inline">Workspaces</span>
          </button>
        )}
        {item.childRunId && onOpenLogs && (
          <button
            type="button"
            onClick={() => onOpenLogs(item.childRunId!, item.childTaskId)}
            title="Inspect child Bot logs in Down Sidebar"
            aria-label={`Open logs for ${item.personaId}`}
            className="rounded p-1 text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer shrink-0"
          >
            <Terminal className="size-3" />
          </button>
        )}
        {statusBadge}
      </div>
      {expanded && cleanSummary && (
        <div className="border-t border-border-subtle bg-surface-0/60 px-3 py-2 text-[11px] text-fg-muted max-h-32 overflow-y-auto whitespace-pre-wrap font-mono leading-relaxed">
          {cleanSummary}
        </div>
      )}
    </div>
  );
};
