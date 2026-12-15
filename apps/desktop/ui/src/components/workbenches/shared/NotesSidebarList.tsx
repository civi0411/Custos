import React from 'react';
import { FileText, Search } from 'lucide-react';
import type { NoteRecord } from '@/types/domain';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';

interface NotesSidebarListProps {
  notes: NoteRecord[];
  filteredNotes: NoteRecord[];
  selectedNoteId: string | null;
  searchQuery: string;
  isLoading: boolean;
  listError: string | null;
  onSearchChange: (q: string) => void;
  onSelectNote: (note: NoteRecord) => void;
  onStartNewNote: () => void;
  onDeleteNote: (note: NoteRecord) => Promise<void>;
}

export const NotesSidebarList: React.FC<NotesSidebarListProps> = ({
  notes,
  filteredNotes,
  selectedNoteId,
  searchQuery,
  isLoading,
  listError,
  onSearchChange,
  onSelectNote,
  onStartNewNote,
  onDeleteNote,
}) => (
  <aside className="wb-master flex flex-col border-r border-[var(--color-border-default)] bg-[var(--color-surface-1)]">
    <div className="border-b border-[var(--color-border-muted)] p-2.5">
      <div className="relative">
        <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--color-fg-muted)]" />
        <input
          type="text"
          aria-label="Search notes"
          placeholder="Search notes..."
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          className="w-full rounded-md border border-[var(--color-border-default)] bg-[var(--color-canvas)] py-1 pl-8 pr-2.5 text-xs text-[var(--color-editor-fg)] placeholder:text-[var(--color-fg-subtle)] focus:border-border-subtle focus:outline-none"
        />
      </div>
    </div>

    <div className="flex-1 overflow-y-auto p-2 space-y-1">
      {isLoading && notes.length === 0 && (
        <p className="p-4 text-center text-xs text-[var(--color-fg-muted)]" role="status">Loading notes…</p>
      )}
      {filteredNotes.length === 0 && !isLoading && !(listError && notes.length === 0) && (
        <div className="py-8 text-center text-xs text-[var(--color-fg-muted)]">
          <FileText className="mx-auto mb-2 h-6 w-6 opacity-40" />
          <p>{notes.length ? 'No notes match this search.' : 'No notes yet.'}</p>
          <button
            type="button"
            onClick={onStartNewNote}
            className="mt-2 text-fg-editor hover:text-fg-editor hover:underline text-[11px]"
          >
            {notes.length ? 'Create a note' : 'Create your first note'}
          </button>
        </div>
      )}

      {filteredNotes.map((note) => {
        const isSelected = selectedNoteId === note.id;
        const dateStr = note.updated_at
          ? new Date(note.updated_at * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
          : '';

        return (
          <button
            key={note.id}
            onClick={() => onSelectNote(note)}
            onContextMenu={(event) => {
              event.preventDefault();
              event.stopPropagation();
              contextMenuService.open(event.clientX, event.clientY, [
                { id: 'open-note', label: 'Open Note', execute: () => onSelectNote(note) },
                {
                  id: 'copy-note-id',
                  label: 'Copy Note ID',
                  separatorBefore: true,
                  execute: async () => {
                    if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
                    await navigator.clipboard.writeText(note.id);
                  },
                },
                {
                  id: 'delete-note',
                  label: 'Delete Note',
                  danger: true,
                  separatorBefore: true,
                  execute: () => onDeleteNote(note),
                },
              ], note, event.currentTarget);
            }}
            onKeyDown={(event) => {
              if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
              event.preventDefault();
              const rect = event.currentTarget.getBoundingClientRect();
              contextMenuService.open(rect.left, rect.bottom, [
                { id: 'open-note', label: 'Open Note', execute: () => onSelectNote(note) },
                {
                  id: 'copy-note-id',
                  label: 'Copy Note ID',
                  separatorBefore: true,
                  execute: async () => {
                    if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
                    await navigator.clipboard.writeText(note.id);
                  },
                },
              ], note, event.currentTarget);
            }}
            className={`w-full rounded-lg p-2.5 text-left transition border ${
              isSelected
                ? 'border-border-subtle bg-surface-2 text-[var(--color-editor-fg)]'
                : 'border-transparent hover:border-[var(--color-border-muted)] hover:bg-[var(--color-surface-2)] text-[var(--color-fg-muted)]'
            }`}
          >
            <div className="flex items-start justify-between gap-1">
              <span className="truncate text-xs font-medium text-[var(--color-editor-fg)]">{note.title}</span>
              <span className="rounded bg-[var(--color-surface-3)] px-1 py-0.5 text-[10px] font-semibold text-[var(--color-fg-muted)]">
                v{note.version}
              </span>
            </div>
            <p className="mt-1 line-clamp-2 text-[10px] text-[var(--color-fg-muted)] leading-relaxed">
              {note.content.replace(/^#+\s+/gm, '')}
            </p>
            <div className="mt-2 flex items-center justify-between text-[10px] text-[var(--color-fg-subtle)]">
              <div className="flex items-center gap-1 truncate">
                {(note.tags || []).slice(0, 2).map((t, i) => (
                  <span key={i} className="rounded bg-[var(--color-surface-2)] px-1 py-0.5 text-[10px] text-[var(--color-fg-muted)]">
                    #{t}
                  </span>
                ))}
              </div>
              <span>{dateStr}</span>
            </div>
          </button>
        );
      })}
    </div>

    <div className="border-t border-[var(--color-border-muted)] px-3 py-2 text-[10px] text-[var(--color-fg-subtle)] flex items-center justify-between">
      <span>Notes: {notes.length}</span>
      <span>Markdown</span>
    </div>
  </aside>
);
