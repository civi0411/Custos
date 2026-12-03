import React from 'react';
import { Bot, FileText, Inbox, Send } from 'lucide-react';
import type { OrcaTabId } from '@/components/workbenches/OrcaTabbedContainer';

interface ConversationCopilotWelcomeProps {
  onOpenTab?: (id: OrcaTabId, url?: string, title?: string) => void;
  onFocusComposer?: () => void;
  onPrefillPrompt?: (text: string) => void;
}

export const ConversationCopilotWelcome: React.FC<ConversationCopilotWelcomeProps> = ({
  onOpenTab,
  onFocusComposer,
  onPrefillPrompt,
}) => {
  return (
    <div className="mt-6 w-full space-y-2.5">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <button
          type="button"
          onClick={() => onOpenTab?.('outbox', 'custos://resource/outbox', 'Outbox & Approvals')}
          className="rounded-lg border border-border-subtle bg-surface-1 hover:bg-surface-2 p-2.5 text-left transition cursor-pointer"
        >
          <div className="flex items-center gap-1.5 text-xs font-medium text-fg-editor">
            <Inbox className="size-3.5 text-workbench-accent" />
            <span>Review Inbox</span>
          </div>
          <div className="text-[10.5px] text-fg-subtle mt-0.5">Approvals, hooks &amp; outbox</div>
        </button>
        <button
          type="button"
          onClick={() => {
            onPrefillPrompt?.('@');
            onFocusComposer?.();
          }}
          className="rounded-lg border border-border-subtle bg-surface-1 hover:bg-surface-2 p-2.5 text-left transition cursor-pointer"
        >
          <div className="flex items-center gap-1.5 text-xs font-medium text-fg-editor">
            <Bot className="size-3.5 text-workbench-accent" />
            <span>Ask a Bot</span>
          </div>
          <div className="text-[10.5px] text-fg-subtle mt-0.5">Delegate with @persona</div>
        </button>
        <button
          type="button"
          onClick={() => onOpenTab?.('notes', 'custos://resource/notes', 'Notes')}
          className="rounded-lg border border-border-subtle bg-surface-1 hover:bg-surface-2 p-2.5 text-left transition cursor-pointer"
        >
          <div className="flex items-center gap-1.5 text-xs font-medium text-fg-editor">
            <FileText className="size-3.5 text-workbench-accent" />
            <span>Notes</span>
          </div>
          <div className="text-[10.5px] text-fg-subtle mt-0.5">Personal scratchpad &amp; specs</div>
        </button>
        <button
          type="button"
          onClick={() => onOpenTab?.('drafts', 'custos://resource/drafts', 'Drafts')}
          className="rounded-lg border border-border-subtle bg-surface-1 hover:bg-surface-2 p-2.5 text-left transition cursor-pointer"
        >
          <div className="flex items-center gap-1.5 text-xs font-medium text-fg-editor">
            <Send className="size-3.5 text-workbench-accent" />
            <span>Drafts &amp; Outbox</span>
          </div>
          <div className="text-[10.5px] text-fg-subtle mt-0.5">Compose &amp; govern actions</div>
        </button>
      </div>
    </div>
  );
};
