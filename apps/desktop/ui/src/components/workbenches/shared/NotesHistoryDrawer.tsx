import React, { useEffect } from 'react';
import { motion } from 'framer-motion';
import { RotateCcw, X } from 'lucide-react';
import type { NoteVersionRecord } from '@/types/domain';
import { TRANSITION_MENU } from '@/lib/motion';

interface NotesHistoryDrawerProps {
  versions: NoteVersionRecord[];
  onClose: () => void;
  onRestoreVersion: (version: NoteVersionRecord) => void;
}

export const NotesHistoryDrawer: React.FC<NotesHistoryDrawerProps> = ({
  versions,
  onClose,
  onRestoreVersion,
}) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
  <motion.div
    initial={{ opacity: 0, x: 16 }}
    animate={{ opacity: 1, x: 0, transition: TRANSITION_MENU }}
    className="w-72 flex-shrink-0 border-l border-[var(--color-border-default)] bg-[var(--color-surface-1)] p-4 overflow-y-auto"
  >
    <div className="flex items-center justify-between pb-3 border-b border-[var(--color-border-muted)]">
      <span className="text-xs font-semibold text-[var(--color-editor-fg)]">Version History</span>
      <button
        type="button"
        onClick={onClose}
        aria-label="Close version history"
        className="text-xs text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)] p-1 rounded hover:bg-[var(--color-surface-2)] cursor-pointer"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>

    <div className="mt-3 space-y-3">
      {versions.length === 0 ? (
        <p className="text-xs text-[var(--color-fg-muted)]">No previous versions recorded.</p>
      ) : (
        versions.map((ver) => (
          <div
            key={ver.id}
            className="rounded-lg border border-[var(--color-border-muted)] bg-[var(--color-surface-2)] p-2.5 text-xs"
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[var(--color-editor-fg)]">v{ver.version}</span>
              <span className="text-[10px] text-[var(--color-fg-muted)]">
                {new Date(ver.created_at * 1000).toLocaleTimeString()}
              </span>
            </div>

            <button
              type="button"
              onClick={() => onRestoreVersion(ver)}
              className="mt-2.5 flex items-center gap-1 rounded bg-[var(--color-surface-3)] px-2 py-1 text-[10px] font-medium text-[var(--color-editor-fg)] hover:opacity-90 transition w-full justify-center cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              Restore Content
            </button>
          </div>
        ))
      )}
    </div>
  </motion.div>
  );
};

