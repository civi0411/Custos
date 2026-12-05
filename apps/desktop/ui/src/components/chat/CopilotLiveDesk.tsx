import React from 'react';
import { Clock, FileCode, FileText, Inbox, Plug, Send, Sparkles } from 'lucide-react';
import type { OrcaTabId } from '@/components/workbenches/OrcaTabbedContainer';
import { useAppContext } from '@/context/AppContext';
import { useGovernance } from '@/context/GovernanceContext';

interface CopilotLiveDeskProps {
  onOpenTab?: (id: OrcaTabId, url?: string, title?: string) => void;
  onFocusComposer?: () => void;
  onPrefillPrompt?: (text: string) => void;
}

/**
 * Calm, single-strip Copilot welcome bar.
 * Keeps strictly Copilot/Assistant tools here; async multi-agent delegation lives in Boss & Bots Room.
 */
export const CopilotLiveDesk: React.FC<CopilotLiveDeskProps> = ({
  onOpenTab,
  onPrefillPrompt,
}) => {
  const { setIsInspectorOpen } = useAppContext();
  const { pendingCount, automations, recentRuns } = useGovernance();

  const activeAutomations = automations.filter((a) => a.status === 'running' || a.status === 'pending').length;

  return (
    <div className="w-full mt-5 space-y-3 select-none">
      {pendingCount > 0 && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-task-blocked/30 bg-task-blocked/10 px-3 py-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Inbox className="size-3.5 text-task-blocked shrink-0" />
            <span className="truncate font-medium text-fg-editor">
              {pendingCount} {pendingCount === 1 ? 'item needs' : 'items need'} your review
            </span>
          </div>
          <button
            type="button"
            onClick={() => setIsInspectorOpen(true)}
            className="shrink-0 rounded-md bg-task-blocked/20 px-2.5 py-1 text-[11px] font-semibold text-task-blocked hover:bg-task-blocked/30 transition cursor-pointer"
          >
            Open Inbox →
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-center gap-1.5">
        <button
          type="button"
          onClick={() => onPrefillPrompt?.('/plan ')}
          className="inline-flex items-center gap-1.5 rounded-full border border-border-subtle bg-surface-1 px-2.5 py-1 text-[11px] text-fg-muted hover:text-fg-editor hover:bg-surface-2 transition cursor-pointer"
        >
          <Sparkles className="size-3 text-workbench-accent" />
          Plan a task
        </button>
        <button
          type="button"
          onClick={() => onOpenTab?.('drafts', 'custos://resource/drafts', 'Drafts')}
          className="inline-flex items-center gap-1.5 rounded-full border border-border-subtle bg-surface-1 px-2.5 py-1 text-[11px] text-fg-muted hover:text-fg-editor hover:bg-surface-2 transition cursor-pointer"
        >
          <FileText className="size-3" />
          Drafts
        </button>
        <button
          type="button"
          onClick={() => onOpenTab?.('outbox', 'custos://resource/outbox', 'Outbox')}
          className="inline-flex items-center gap-1.5 rounded-full border border-border-subtle bg-surface-1 px-2.5 py-1 text-[11px] text-fg-muted hover:text-fg-editor hover:bg-surface-2 transition cursor-pointer"
        >
          <Send className="size-3" />
          Outbox
        </button>
        <button
          type="button"
          onClick={() => onOpenTab?.('automations', 'custos://resource/automations', 'Automations')}
          className="inline-flex items-center gap-1.5 rounded-full border border-border-subtle bg-surface-1 px-2.5 py-1 text-[11px] text-fg-muted hover:text-fg-editor hover:bg-surface-2 transition cursor-pointer"
        >
          <Clock className="size-3" />
          Automations{activeAutomations > 0 ? ` (${activeAutomations})` : ''}
        </button>
        <button
          type="button"
          onClick={() => onOpenTab?.('connections', 'custos://resource/connections', 'Connectors')}
          className="inline-flex items-center gap-1.5 rounded-full border border-border-subtle bg-surface-1 px-2.5 py-1 text-[11px] text-fg-muted hover:text-fg-editor hover:bg-surface-2 transition cursor-pointer"
        >
          <Plug className="size-3" />
          Connectors
        </button>
        <button
          type="button"
          onClick={() => onOpenTab?.('notes', 'custos://resource/notes', 'Notes')}
          className="inline-flex items-center gap-1.5 rounded-full border border-border-subtle bg-surface-1 px-2.5 py-1 text-[11px] text-fg-muted hover:text-fg-editor hover:bg-surface-2 transition cursor-pointer"
        >
          <FileCode className="size-3" />
          Notes
        </button>
      </div>

      {recentRuns.length > 0 && (
        <p className="text-center text-[10.5px] text-fg-subtle">
          Latest run: <span className="font-mono text-fg-muted">{recentRuns[0].status}</span> · {recentRuns.length} recent runs tracked
        </p>
      )}
    </div>
  );
};
