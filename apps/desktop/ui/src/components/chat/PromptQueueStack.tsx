import React from 'react';
import { CornerDownRight, Pencil, X } from 'lucide-react';

export interface QueuedPromptItem {
  id: string;
  text: string;
}

export interface PromptQueueStackProps {
  items: QueuedPromptItem[];
  canSteer?: boolean;
  onEdit: (id: string) => void;
  onDrop: (id: string) => void;
  onSteerNow?: (id: string) => void;
}

export const PromptQueueStack: React.FC<PromptQueueStackProps> = ({
  items,
  canSteer = false,
  onEdit,
  onDrop,
  onSteerNow,
}) => {
  if (items.length === 0) return null;

  return (
    <div className="mb-2 space-y-1" aria-label="Queued follow-up prompts">
      <div className="px-1 text-[10px] font-mono uppercase tracking-wider text-fg-subtle">
        Queued Next ({items.length})
      </div>
      {items.map((item, idx) => (
        <div
          key={item.id}
          className="flex items-center justify-between gap-2 rounded-xl border border-border-default bg-surface-1/90 px-2.5 py-1.5 text-xs shadow-2xs"
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span className="shrink-0 rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[9.5px] text-fg-muted">
              #{idx + 1}
            </span>
            <span className="truncate text-fg-editor">{item.text}</span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {canSteer && onSteerNow && (
              <button
                type="button"
                onClick={() => onSteerNow(item.id)}
                className="inline-flex items-center gap-1 rounded border border-task-blocked/35 bg-task-blocked/10 px-1.5 py-0.5 text-[10px] font-medium text-task-blocked hover:bg-task-blocked/20 cursor-pointer"
                title="Steer running turn with this prompt"
              >
                <CornerDownRight size={10} />
                Steer
              </button>
            )}
            <button
              type="button"
              onClick={() => onEdit(item.id)}
              className="p-1 rounded text-fg-subtle hover:text-fg-editor hover:bg-surface-2 cursor-pointer"
              title="Move back to composer"
              aria-label="Edit queued prompt"
            >
              <Pencil size={11} />
            </button>
            <button
              type="button"
              onClick={() => onDrop(item.id)}
              className="p-1 rounded text-fg-subtle hover:text-task-failed hover:bg-task-failed/10 cursor-pointer"
              title="Drop queued prompt"
              aria-label="Drop queued prompt"
            >
              <X size={11} />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
};
