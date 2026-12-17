import React, { useEffect, useState, useMemo, useRef, useCallback } from 'react';
import {
  FileText, Plus, History, Eye, Edit3, Columns, Send, Check, RefreshCw, AlertCircle, Trash2,
} from 'lucide-react';
import { NotesSidebarList } from './NotesSidebarList';
import { daemonClient } from '@/api/daemon_client';
import { useAppContext } from '@/context/AppContext';
import type { NoteRecord, NoteVersionRecord } from '@/types/domain';
import { NotesHistoryDrawer } from './NotesHistoryDrawer';
import { NotesEditorSurface } from './NotesEditorSurface';
import { PaneHeader } from '@/components/common/PaneHeader';
import { confirmDialog } from '@/components/common/ConfirmModal';
import { useMasterListVisibility } from '@/hooks/useSpatialLayout';
import { useAgentSurfaceSync } from '@/components/common/HumanAgentGuide';

// Module-level draft cache to prevent data loss on tab close or screen switch
const noteDrafts = new Map<string, { id?: string; title: string; content: string; tagsInput: string }>();

interface NotesWorkbenchPaneProps {
  sessionId?: string;
  initialNoteId?: string;
  onShowToast?: (msg: string) => void;
  onAskAgent?: (draft: string) => void;
  onOpenTab?: (id: 'drafts' | 'notes') => void;
}

export const NotesWorkbenchPane: React.FC<NotesWorkbenchPaneProps> = ({
  sessionId,
  initialNoteId,
  onShowToast,
  onAskAgent,
  onOpenTab,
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
          <div className="flex items-center gap-2">
            {onOpenTab && (
              <div className="wb-segmented" role="group" aria-label="Document surface switch">
                <button type="button" aria-pressed="true" className="px-2">Notes</button>
                <button
                  type="button"
                  aria-pressed="false"
                  onClick={() => {
                    if (isDirty) void executeSave();
                    onOpenTab('drafts');
                  }}
                  className="px-2"
                >
                  Outbound Drafts
                </button>
              </div>
            )}
            <div className="wb-segmented" role="group" aria-label="Note view mode">
              <button type="button" aria-pressed={viewMode === 'edit'} onClick={() => setViewMode('edit')} title="Edit Mode"><Edit3 className="h-3 w-3" /></button>
              <button type="button" aria-pressed={viewMode === 'split'} onClick={() => setViewMode('split')} title="Split View"><Columns className="h-3 w-3" /></button>
              <button type="button" aria-pressed={viewMode === 'preview'} onClick={() => setViewMode('preview')} title="Preview Mode"><Eye className="h-3 w-3" /></button>
            </div>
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
              const ok = await confirmDialog({
                title: 'Delete note',
                message: `Permanently delete note "${selectedNote.title || 'Untitled'}"?`,
                confirmLabel: 'Delete',
                danger: true,
              });
              if (!ok) return;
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
          <NotesSidebarList
            notes={notes}
            filteredNotes={filteredNotes}
            selectedNoteId={selectedNoteId}
            searchQuery={searchQuery}
            isLoading={isLoading}
            listError={listError}
            onSearchChange={setSearchQuery}
            onSelectNote={selectNote}
            onStartNewNote={startNewNote}
            onDeleteNote={async (note) => {
              const ok = await confirmDialog({
                title: 'Delete note',
                message: `Permanently delete note "${note.title || 'Untitled'}"?`,
                confirmLabel: 'Delete',
                danger: true,
              });
              if (!ok) return;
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
            }}
          />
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
