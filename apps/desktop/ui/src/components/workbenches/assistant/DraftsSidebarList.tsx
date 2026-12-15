import React from 'react';
import { Lock } from 'lucide-react';
import type { AssistantDraft } from '@/types/domain';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';

interface DraftsSidebarListProps {
  drafts: AssistantDraft[];
  selectedDraftId: string | null;
  saving: boolean;
  loading: boolean;
  loadError: string | null;
  onSelectDraft: (id: string) => void;
}

export const DraftsSidebarList: React.FC<DraftsSidebarListProps> = ({
  drafts,
  selectedDraftId,
  saving,
  loading,
  loadError,
  onSelectDraft,
}) => (
  <div className="wb-master w-64 shrink-0 border-r border-[var(--color-border-subtle)] overflow-y-auto p-2 space-y-1.5 bg-[var(--color-surface-1)]/20">
    {drafts.length === 0 && !loading && !loadError && (
      <div className="p-4 text-center text-xs text-[var(--color-fg-subtle)]">
        No drafts recorded.
      </div>
    )}

    {drafts.map((draft) => {
      const isSelected = draft.id === selectedDraftId;
      return (
        <button
          key={draft.id}
          type="button"
          disabled={saving}
          onClick={() => onSelectDraft(draft.id)}
          onContextMenu={(event) => {
            event.preventDefault();
            event.stopPropagation();
            contextMenuService.open(event.clientX, event.clientY, [
              { id: 'open-draft', label: 'Open Draft', execute: () => onSelectDraft(draft.id) },
              {
                id: 'copy-draft-id',
                label: 'Copy Draft ID',
                separatorBefore: true,
                execute: async () => {
                  if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
                  await navigator.clipboard.writeText(draft.id);
                },
              },
            ], draft, event.currentTarget);
          }}
          onKeyDown={(event) => {
            if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
            event.preventDefault();
            const rect = event.currentTarget.getBoundingClientRect();
            contextMenuService.open(rect.left, rect.bottom, [
              { id: 'open-draft', label: 'Open Draft', execute: () => onSelectDraft(draft.id) },
              {
                id: 'copy-draft-id',
                label: 'Copy Draft ID',
                separatorBefore: true,
                execute: async () => {
                  if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
                  await navigator.clipboard.writeText(draft.id);
                },
              },
            ], draft, event.currentTarget);
          }}
          className={`w-full text-left rounded-lg p-2.5 transition text-xs border ${
            isSelected
              ? 'border-task-active/40 bg-[var(--color-surface-2)] shadow-xs'
              : 'border-[var(--color-border-subtle)] bg-[var(--color-surface-1)] hover:border-[var(--color-border-default)]'
          }`}
        >
          <div className="flex items-center justify-between gap-1 mb-1">
            <span className="font-semibold text-xs truncate text-[var(--color-editor-fg)]">{draft.title}</span>
            {draft.payload_lock ? <Lock className="h-3 w-3 text-research shrink-0" /> : null}
          </div>
          <div className="flex items-center justify-between text-[10px] text-[var(--color-fg-subtle)]">
            <span className="uppercase">{draft.kind}</span>
            <span
              className={`rounded px-1.5 py-0.5 font-semibold ${
                draft.status === 'approved'
                  ? 'bg-task-active/10 text-task-active'
                  : 'bg-surface-2 text-[var(--color-fg-muted)]'
              }`}
            >
              {draft.status}
            </span>
          </div>
        </button>
      );
    })}
  </div>
);
