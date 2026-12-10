import React, { useEffect, useState, useMemo, useRef, useCallback } from 'react';
import {
  FileText, Plus, History, Search, Eye, Edit3, Columns, Send, Check, RefreshCw, AlertCircle, Trash2,
} from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { useAppContext } from '@/context/AppContext';
import type { NoteRecord, NoteVersionRecord } from '@/types/domain';
import { NotesHistoryDrawer } from './NotesHistoryDrawer';
import { NotesEditorSurface } from './NotesEditorSurface';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';
import { PaneHeader } from '@/components/common/PaneHeader';
import { useMasterListVisibility } from '@/hooks/useSpatialLayout';
import { useAgentSurfaceSync } from '@/components/common/HumanAgentGuide';

// Module-level draft cache to prevent data loss on tab close or screen switch
const noteDrafts = new Map<string, { id?: string; title: string; content: string; tagsInput: string }>();

interface NotesWorkbenchPaneProps {
  sessionId?: string;
  initialNoteId?: string;
  onShowToast?: (msg: string) => void;
  onAskAgent?: (draft: string) => void;
}

export const NotesWorkbenchPane: React.FC<NotesWorkbenchPaneProps> = ({
  sessionId,
  initialNoteId,
  onShowToast,
  onAskAgent,
}) => {
  const [notes, setNotes] = useState<NoteRecord[]>([]);
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(initialNoteId || null);
  const appliedInitialNoteRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    appliedInitialNoteRef.current = undefined;
  }, [initialNoteId]);
  useEffect(() => {
    if (!initialNoteId || appliedInitialNoteRef.current === initialNoteId) return;
    const found = notes.find((n) => n.id === initialNoteId);
    if (found) { appliedInitialNoteRef.current = initialNoteId; selectNote(found); }
    else setSelectedNoteId(initialNoteId);
  }, [initialNoteId, notes]);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const { isInspectorOpen } = useAppContext();
  const [viewMode, setViewMode] = useState<'edit' | 'preview' | 'split'>('edit');
  const [searchQuery, setSearchQuery] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [versions, setVersions] = useState<NoteVersionRecord[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isDirty, setIsDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const [justInserted, setJustInserted] = useState(false);
  const { showList, toggleList } = useMasterListVisibility(isInspectorOpen);

  const mounted = useRef(true);
  const saveInFlight = useRef(false);
  const newNoteId = useRef<string | null>(null);
  const listGeneration = useRef(0);
  const newDraftKey = `new:${sessionId || ''}`;
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchNotes = async () => {
    const request = ++listGeneration.current;
    setIsLoading(true);
    setListError(null);
    try {
      const list = await daemonClient.listNotes(sessionId);
      if (!mounted.current || request !== listGeneration.current) return;
      setNotes(list);
      if (!latestStateRef.current.selectedNoteId && !latestStateRef.current.isDirty) {
        if (noteDrafts.has(newDraftKey)) startNewNote();
        else if (list.length > 0) selectNote(list[0]);
      }
    } catch (err: any) {
      if (mounted.current && request === listGeneration.current) setListError(err?.message || String(err));
    } finally {
      if (mounted.current && request === listGeneration.current) setIsLoading(false);
    }
  };

  const latestStateRef = useRef({ title, content, tagsInput, selectedNoteId, isDirty, sessionId });
  useEffect(() => {
    latestStateRef.current = { title, content, tagsInput, selectedNoteId, isDirty, sessionId };
  }, [title, content, tagsInput, selectedNoteId, isDirty, sessionId]);

  useAgentSurfaceSync(() => { if (!latestStateRef.current.isDirty) void fetchNotes(); });
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      listGeneration.current++;
      const state = latestStateRef.current;
      if (state.isDirty) noteDrafts.set(state.selectedNoteId || newDraftKey, { id: newNoteId.current || undefined, title: state.title, content: state.content, tagsInput: state.tagsInput });
    };
  }, []);

  const selectNote = (note: NoteRecord) => {
    const current = latestStateRef.current;
    if (current.isDirty) {
      noteDrafts.set(current.selectedNoteId || newDraftKey, {
        id: newNoteId.current || undefined,
        title: current.title,
        content: current.content,
        tagsInput: current.tagsInput,
      });
    }

    setSelectedNoteId(note.id);
    const draft = noteDrafts.get(note.id);
    if (draft) {
      setTitle(draft.title);
      setContent(draft.content);
      setTagsInput(draft.tagsInput);
      setIsDirty(true);
    } else {
      setTitle(note.title);
      setContent(note.content);
      setTagsInput((note.tags || []).join(', '));
      setIsDirty(false);
    }
    setShowHistory(false);
  };

  const startNewNote = () => {
    const current = latestStateRef.current;
    if (current.isDirty) noteDrafts.set(current.selectedNoteId || newDraftKey, { id: newNoteId.current || undefined, title: current.title, content: current.content, tagsInput: current.tagsInput });
    const draft = noteDrafts.get(newDraftKey);
    newNoteId.current = draft?.id || crypto.randomUUID();
    setSelectedNoteId(null);
    setTitle(draft?.title || 'Untitled Note');
    setContent(draft?.content ?? '# Untitled Note\n\nWrite your thoughts, hypothesis, or task notes here...');
    setTagsInput(draft?.tagsInput || '');
    setIsDirty(true);
    setShowHistory(false);
  };

  const prevSessionIdRef = useRef<string | undefined>(sessionId);
  const handleSessionSwitch = (nextSessionId: string | undefined) => {
    if (prevSessionIdRef.current !== nextSessionId) {
      const cur = latestStateRef.current;
      const prevSid = prevSessionIdRef.current;
      if (cur.isDirty) {
        const draftId = cur.selectedNoteId ? undefined : (newNoteId.current || crypto.randomUUID());
        const draftKey = cur.selectedNoteId || `new:${prevSid || ''}`;
        noteDrafts.set(draftKey, {
          id: draftId,
          title: cur.title,
          content: cur.content,
          tagsInput: cur.tagsInput,
        });
        if (cur.title.trim()) {
          const tags = cur.tagsInput.split(',').map((t) => t.trim()).filter((t) => t.length > 0);
          void daemonClient
            .saveNote({
              id: cur.selectedNoteId || draftId,
              session_id: prevSid,
              title: cur.title.trim(),
              content: cur.content,
              tags,
            })
            .then((saved) => {
              noteDrafts.delete(draftKey);
              if (saved?.id) noteDrafts.delete(saved.id);
            })
            .catch(() => {});
        }
      }
      prevSessionIdRef.current = nextSessionId;
      newNoteId.current = null;
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
      setSelectedNoteId(null);
      setTitle('');
      setContent('');
      setTagsInput('');
      setIsDirty(false);
      setShowHistory(false);
    }
    void fetchNotes();
  };
  useEffect(() => {
    handleSessionSwitch(sessionId);
  }, [sessionId]);

  const selectedNote = useMemo(
    () => notes.find((n) => n.id === selectedNoteId) || null,
    [notes, selectedNoteId]
  );

  const fetchHistory = async () => {
    if (!selectedNoteId) return;
    try {
      const list = await daemonClient.listNoteVersions(selectedNoteId);
      if (!mounted.current || latestStateRef.current.selectedNoteId !== selectedNoteId) return;
      setVersions(list);
      setShowHistory(true);
    } catch (err: any) {
      onShowToast?.(`Failed to load version history: ${err?.message || err}`);
    }
  };

  const executeSave = useCallback(
    async (options?: { silent?: boolean }) => {
      if (saveInFlight.current || !mounted.current || latestStateRef.current.selectedNoteId !== selectedNoteId) return;
      if (!title.trim()) {
        if (!options?.silent) {
          onShowToast?.('Note title cannot be empty.');
        }
        return;
      }
      saveInFlight.current = true;
      setIsSaving(true);
      setError(null);
      try {
        const tags = tagsInput
          .split(',')
          .map((t) => t.trim())
          .filter((t) => t.length > 0);

        const saved = await daemonClient.saveNote({
          id: selectedNoteId || (newNoteId.current ??= crypto.randomUUID()),
          title: title.trim(),
          content,
          session_id: sessionId,
          tags,
        });

        const current = latestStateRef.current;
        const stillSelected = current.selectedNoteId === selectedNoteId;
        const unchanged = stillSelected && current.title === title && current.content === content && current.tagsInput === tagsInput;
        const draftKey = selectedNoteId || newDraftKey;
        const draft = noteDrafts.get(draftKey);
        if (!selectedNoteId) noteDrafts.delete(newDraftKey);
        if (unchanged || (draft && draft.title === title && draft.content === content && draft.tagsInput === tagsInput)) noteDrafts.delete(saved.id);
        else if (stillSelected) noteDrafts.set(saved.id, { title: current.title, content: current.content, tagsInput: current.tagsInput });
        else if (draft) noteDrafts.set(saved.id, draft);
        if (!mounted.current) return;
        if (stillSelected) {
          latestStateRef.current = { ...current, selectedNoteId: saved.id, isDirty: !unchanged };
          setSelectedNoteId(saved.id); setIsDirty(!unchanged); setJustSaved(unchanged);
          setTimeout(() => { if (mounted.current) setJustSaved(false); }, 2000);
        }
        if (!options?.silent) onShowToast?.(`Saved note "${saved.title}" (v${saved.version})`);
        const request = ++listGeneration.current;
        const list = await daemonClient.listNotes(sessionId).catch(reason => {
          if (mounted.current) setError(`Note saved, but the list could not refresh: ${String(reason)}`);
          return null;
        });
        if (list && mounted.current && request === listGeneration.current) setNotes(list);

      } catch (err: any) {
        if (!mounted.current) return;
        if (latestStateRef.current.selectedNoteId === selectedNoteId) setError(err?.message || String(err));
        if (!options?.silent) {
          onShowToast?.(`Save failed: ${err?.message || err}`);
        }
      } finally {
        saveInFlight.current = false;
        if (mounted.current) setIsSaving(false);
      }
    },
    [title, content, tagsInput, selectedNoteId, sessionId, onShowToast]
  );

  // Debounced auto-save effect
  useEffect(() => {
    if (!isDirty || isSaving) return;

    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
    }

    autoSaveTimerRef.current = setTimeout(() => {
      executeSave({ silent: true });
    }, 1500);

    return () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
      }
    };
  }, [isDirty, isSaving, executeSave]);

  useEffect(() => {
    if (!isDirty && !isSaving) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [isDirty, isSaving]);

  const handleInsertToChat = () => {
    if (!content.trim()) {
      onShowToast?.('Note is empty.');
      return;
    }
    const snippet = `Context Note [${title}]:\n\`\`\`markdown\n${content}\n\`\`\``;
    if (onAskAgent) {
      onAskAgent(snippet);
      setJustInserted(true);
      setTimeout(() => setJustInserted(false), 2000);
      onShowToast?.(`Inserted note "${title}" into chat input.`);
    } else {
      navigator.clipboard.writeText(snippet);
      onShowToast?.(`Copied note "${title}" to clipboard.`);
    }
  };

  const filteredNotes = useMemo(() => {
    if (!searchQuery.trim()) return notes;
    const q = searchQuery.toLowerCase();
    return notes.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        n.content.toLowerCase().includes(q) ||
        (n.tags || []).some((t) => t.toLowerCase().includes(q))
    );
  }, [notes, searchQuery]);

  return (
    <div className="flex h-full w-full flex-col bg-canvas text-fg-editor">
      {/* Unified 36px PaneHeader */}
      <PaneHeader
        leading={
          <>
            <FileText className="h-3.5 w-3.5 text-fg-muted shrink-0" />
            <button type="button" onClick={toggleList} aria-label={showList ? 'Hide notes list' : 'Show notes list'} className="rounded border border-border-subtle bg-surface-2 px-1.5 py-0.5 text-[10px] text-fg-muted hover:text-fg-editor cursor-pointer">{showList ? 'Hide List' : 'List'}</button>
            <div className="flex items-center text-[11px]">
              {isSaving ? (
                <span className="flex items-center gap-1.5 text-fg-muted">
                  <RefreshCw className="h-3 w-3 animate-spin text-fg-muted" />
                  Saving…
                </span>
              ) : isDirty ? (
                <span className="flex items-center gap-1.5 font-medium text-fg-editor">
                  <span className="h-1.5 w-1.5 rounded-full bg-task-blocked" />
                  Unsaved
                </span>
              ) : justSaved ? (
                <span className="flex items-center gap-1.5 font-medium text-fg-editor">
                  <Check className="h-3 w-3 text-task-active" />
                  Saved
                </span>
              ) : (
                <span className="flex items-center gap-1.5 text-fg-subtle">
                  <span className="h-1.5 w-1.5 rounded-full bg-task-active" />
                  {selectedNoteId ? 'Saved' : `${notes.length} notes`}
                </span>
              )}
            </div>
          </>
        }
        controls={
          <div className="wb-segmented" role="group" aria-label="Note view mode">
            <button type="button" aria-pressed={viewMode === 'edit'} onClick={() => setViewMode('edit')} title="Edit Mode"><Edit3 className="h-3 w-3" /></button>
            <button type="button" aria-pressed={viewMode === 'split'} onClick={() => setViewMode('split')} title="Split View"><Columns className="h-3 w-3" /></button>
            <button type="button" aria-pressed={viewMode === 'preview'} onClick={() => setViewMode('preview')} title="Preview Mode"><Eye className="h-3 w-3" /></button>
          </div>
        }
        actions={
          <>
            <button type="button" onClick={startNewNote} className="canvas-open-button">
              <Plus className="h-3 w-3" />
              New
            </button>
            <button
              type="button"
              onClick={handleInsertToChat}
              className="flex items-center gap-1 rounded-md bg-workbench-accent hover:opacity-90 px-2.5 py-1 text-[11px] font-medium text-on-accent transition"
              title="Insert this note into prompt input"
            >
              {justInserted ? <Check className="h-3 w-3 stroke-[2.5]" /> : <Send className="h-3 w-3" />}
              <span>{justInserted ? 'Inserted' : 'Insert'}</span>
            </button>
          </>
        }
        overflow={selectedNote ? [
          {
            id: 'history',
            label: `Version history (v${selectedNote.version})`,
            icon: <History className="h-3.5 w-3.5" />,
            onClick: () => void fetchHistory(),
          },
          {
            id: 'delete',
            label: 'Delete note',
            icon: <Trash2 className="h-3.5 w-3.5" />,
            danger: true,
            separatorBefore: true,
            onClick: async () => {
              if (!window.confirm(`Permanently delete note "${selectedNote.title || 'Untitled'}"?`)) return;
              if (autoSaveTimerRef.current) {
                clearTimeout(autoSaveTimerRef.current);
                autoSaveTimerRef.current = null;
              }
              try {
                await daemonClient.deleteNote(selectedNote.id);
                noteDrafts.delete(selectedNote.id);
                const nextNotes = notes.filter((n) => n.id !== selectedNote.id);
                setNotes(nextNotes);
                setSelectedNoteId(null);
                setTitle('');
                setContent('');
                setTagsInput('');
                setIsDirty(false);
                if (nextNotes[0]) selectNote(nextNotes[0]);
                onShowToast?.(`Deleted note "${selectedNote.title}".`);
              } catch (err: any) {
                onShowToast?.(`Delete failed: ${err?.message || err}`);
              }
            },
          },
        ] : undefined}
      />

      {error && (
        <div className="border-b border-task-failed/20 bg-task-failed/10 px-3 py-1.5 text-xs text-task-failed" role="alert">
          <AlertCircle className="inline mr-1 h-3.5 w-3.5" />{error}
        </div>
      )}
      {listError && notes.length === 0 && (
        <div className="border-b border-task-failed/20 bg-task-failed/10 px-3 py-1.5 text-xs text-task-failed" role="alert">
          <AlertCircle className="inline mr-1 h-3.5 w-3.5" />Could not load notes: {listError}
          <button type="button" className="ml-2 underline" onClick={() => void fetchNotes()}>Retry</button>
        </div>
      )}
      {/* Main Container */}
      <div className="wb-split flex flex-1 min-h-0 overflow-hidden">
        {showList && (
        <aside className="wb-master flex flex-col border-r border-[var(--color-border-default)] bg-[var(--color-surface-1)]">
          <div className="border-b border-[var(--color-border-muted)] p-2.5">
            <div className="relative">
              <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--color-fg-muted)]" />
              <input
                type="text"
                aria-label="Search notes"
                placeholder="Search notes..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full rounded-md border border-[var(--color-border-default)] bg-[var(--color-canvas)] py-1 pl-8 pr-2.5 text-xs text-[var(--color-editor-fg)] placeholder:text-[var(--color-fg-subtle)] focus:border-border-subtle focus:outline-none"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {isLoading && notes.length === 0 && <p className="p-4 text-center text-xs text-[var(--color-fg-muted)]" role="status">Loading notes…</p>}
            {filteredNotes.length === 0 && !isLoading && !(listError && notes.length === 0) && (
              <div className="py-8 text-center text-xs text-[var(--color-fg-muted)]">
                <FileText className="mx-auto mb-2 h-6 w-6 opacity-40" />
                <p>{notes.length ? 'No notes match this search.' : 'No notes yet.'}</p>
                <button
                  type="button"
                  onClick={startNewNote}
                  className="mt-2 text-fg-editor hover:text-fg-editor hover:underline text-[11px]"
                >
                  {notes.length ? 'Create a note' : 'Create your first note'}
                </button>
              </div>
            )}

            {filteredNotes.map((note) => {
              const isSelected = selectedNoteId === note.id;
              const dateStr = note.updated_at
                ? new Date(note.updated_at * 1000).toLocaleDateString(undefined, {
                    month: 'short',
                    day: 'numeric',
                  })
                : '';

              return (
                <button
                  key={note.id}
                  onClick={() => selectNote(note)}
                  onContextMenu={event => {
                    event.preventDefault(); event.stopPropagation();
                    contextMenuService.open(event.clientX, event.clientY, [
                      { id: 'open-note', label: 'Open Note', execute: () => selectNote(note) },
                      { id: 'copy-note-id', label: 'Copy Note ID', separatorBefore: true, execute: async () => {
                        if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
                        await navigator.clipboard.writeText(note.id);
                      } },
                      { id: 'delete-note', label: 'Delete Note', danger: true, separatorBefore: true, execute: async () => {
                        if (!window.confirm(`Permanently delete note "${note.title || 'Untitled'}"?`)) return;
                        if (autoSaveTimerRef.current) {
                          clearTimeout(autoSaveTimerRef.current);
                          autoSaveTimerRef.current = null;
                        }
                        await daemonClient.deleteNote(note.id);
                        noteDrafts.delete(note.id);
                        if (selectedNoteId === note.id) {
                          setSelectedNoteId(null);
                          setTitle('');
                          setContent('');
                          setTagsInput('');
                          setIsDirty(false);
                        }
                        await fetchNotes();
                      } },
                    ], note, event.currentTarget);
                  }}
                  onKeyDown={event => {
                    if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
                    event.preventDefault(); const rect = event.currentTarget.getBoundingClientRect();
                    contextMenuService.open(rect.left, rect.bottom, [
                      { id: 'open-note', label: 'Open Note', execute: () => selectNote(note) },
                      { id: 'copy-note-id', label: 'Copy Note ID', separatorBefore: true, execute: async () => {
                        if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
                        await navigator.clipboard.writeText(note.id);
                      } },
                    ], note, event.currentTarget);
                  }}
                  className={`w-full rounded-lg p-2.5 text-left transition border ${
                    isSelected
                      ? 'border-border-subtle bg-surface-2 text-[var(--color-editor-fg)]'
                      : 'border-transparent hover:border-[var(--color-border-muted)] hover:bg-[var(--color-surface-2)] text-[var(--color-fg-muted)]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-1">
                    <span className="truncate text-xs font-medium text-[var(--color-editor-fg)]">
                      {note.title}
                    </span>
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
                        <span
                          key={i}
                          className="rounded bg-[var(--color-surface-2)] px-1 py-0.5 text-[10px] text-[var(--color-fg-muted)]"
                        >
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
        )}

        <NotesEditorSurface
          title={title}
          tagsInput={tagsInput}
          content={content}
          viewMode={viewMode}
          isDirty={isDirty}
          isSaving={isSaving}
          onTitleChange={(value) => { setTitle(value); setIsDirty(true); }}
          onTagsChange={(value) => { setTagsInput(value); setIsDirty(true); }}
          onContentChange={(value) => { setContent(value); setIsDirty(true); }}
          onSave={() => { void executeSave(); }}
        />

        {/* Right Drawer: Version History */}
        {showHistory && (
          <NotesHistoryDrawer
            versions={versions}
            onClose={() => setShowHistory(false)}
            onRestoreVersion={(ver) => {
              setContent(ver.content);
              setIsDirty(true);
              onShowToast?.(`Loaded content from v${ver.version}.`);
            }}
          />
        )}
      </div>
    </div>
  );
};
