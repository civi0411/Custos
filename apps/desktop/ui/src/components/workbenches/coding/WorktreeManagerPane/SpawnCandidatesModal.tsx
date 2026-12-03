import React from 'react';
import { createPortal } from 'react-dom';
import { Plus, X, Loader2 } from 'lucide-react';
import type { Task } from '@/types/domain';

export interface SpawnCandidatesModalProps {
  isOpen: boolean;
  spawning: boolean;
  tasks: Task[];
  spawnTaskId: string;
  spawnCount: number;
  onClose: () => void;
  onTaskIdChange: (id: string) => void;
  onSpawnCountChange: (count: number) => void;
  onSubmit: (e: React.FormEvent) => void;
}

export const SpawnCandidatesModal: React.FC<SpawnCandidatesModalProps> = ({
  isOpen,
  spawning,
  tasks,
  spawnTaskId,
  spawnCount,
  onClose,
  onTaskIdChange,
  onSpawnCountChange,
  onSubmit,
}) => {
  if (!isOpen) return null;

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-overlay-backdrop backdrop-blur-xs p-4">
      <div className="w-full max-w-md rounded-2xl border border-[var(--color-border-default)] bg-[var(--color-canvas)] p-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--color-border-subtle)] pb-3">
          <div className="flex items-center gap-2">
            <Plus className="h-4 w-4 text-fg-editor" />
            <h3 className="text-sm font-semibold text-[var(--color-editor-fg)]">
              Spawn Parallel Candidates
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-[var(--color-fg-muted)] hover:bg-[var(--color-surface-2)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={onSubmit} className="mt-4 space-y-4 text-xs">
          <div>
            <label className="block text-[11px] font-medium text-[var(--color-fg-muted)] mb-1">
              Existing Task
            </label>
            <select
              required
              value={spawnTaskId}
              onChange={(e) => onTaskIdChange(e.target.value)}
              className="w-full rounded border border-[var(--color-border-subtle)] bg-[var(--color-surface-1)] px-3 py-1.5 text-xs text-[var(--color-editor-fg)] focus:outline-none focus:border-border-subtle"
            >
              <option value="">Select a Task…</option>
              {tasks.map((task) => (
                <option key={task.id} value={task.id}>
                  {task.title} · {task.id}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-[var(--color-fg-muted)] mb-1">
              Number of Candidates (Race)
            </label>
            <div className="flex gap-2">
              {[2, 3, 4].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => onSpawnCountChange(n)}
                  className={`flex-1 rounded border py-1.5 font-medium transition ${
                    spawnCount === n
                      ? 'border-border-subtle bg-surface-2 text-fg-editor'
                      : 'border-[var(--color-border-subtle)] bg-[var(--color-surface-1)] text-[var(--color-fg-muted)] hover:bg-[var(--color-surface-2)]'
                  }`}
                >
                  {n} Candidates
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--color-border-subtle)]">
            <button
              type="button"
              onClick={onClose}
              className="rounded px-3 py-1.5 text-[var(--color-fg-muted)] hover:bg-[var(--color-surface-2)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={spawning || !spawnTaskId || !tasks.some((task) => task.id === spawnTaskId)}
              className="flex items-center gap-1.5 rounded-md bg-workbench-accent hover:opacity-90 px-4 py-1.5 font-semibold text-on-accent disabled:opacity-40 transition shadow-sm"
            >
              {spawning && <Loader2 className="h-3 w-3 animate-spin text-on-accent" />}
              <span>Spawn Worktrees</span>
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
