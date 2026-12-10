import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FileCode,
  FilePlus,
  FolderPlus,
  FolderTree,
  Loader2,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { getErrorMessage } from '@/lib/utils';
import type { DockOpenTabFn } from '../RightSidebarDockPanels';
import { DockCard as Card } from './DockPrimitives';

export type FilesTabMode = 'tree' | 'search';

export type FileCrudAction =
  | { kind: 'new_file'; baseDir: string }
  | { kind: 'new_folder'; baseDir: string }
  | { kind: 'rename'; targetPath: string; isDir: boolean }
  | { kind: 'delete'; targetPath: string; isDir: boolean };

export function parentDirOf(filePath: string): string {
  const idx = filePath.lastIndexOf('/');
  return idx > 0 ? filePath.slice(0, idx) : '';
}

export const CodingFilesToolbar: React.FC<{
  mode: FilesTabMode;
  onModeChange: (mode: FilesTabMode) => void;
  canMutate: boolean;
  onNewFile: () => void;
  onNewFolder: () => void;
}> = ({ mode, onModeChange, canMutate, onNewFile, onNewFolder }) => (
  <div className="flex items-center justify-between gap-1.5">
    <div
      role="group"
      aria-label="Files inspector mode"
      className="inline-flex items-center rounded-md border border-border-subtle bg-surface-1 p-0.5 text-[10.5px]"
    >
      <button
        type="button"
        aria-pressed={mode === 'tree'}
        onClick={() => onModeChange('tree')}
        className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium transition cursor-pointer ${
          mode === 'tree' ? 'bg-surface-3 text-fg-editor shadow-xs' : 'text-fg-muted hover:text-fg-editor'
        }`}
      >
        <FolderTree className="size-3 shrink-0" />
        <span>Tree</span>
      </button>
      <button
        type="button"
        aria-pressed={mode === 'search'}
        onClick={() => onModeChange('search')}
        title="Search workspace content (⌘⇧F / Ctrl+Shift+F)"
        className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium transition cursor-pointer ${
          mode === 'search' ? 'bg-surface-3 text-fg-editor shadow-xs' : 'text-fg-muted hover:text-fg-editor'
        }`}
      >
        <Search className="size-3 shrink-0" />
        <span>Search</span>
      </button>
    </div>

    {canMutate && (
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={onNewFile}
          title="New file in current folder"
          aria-label="New file"
          className="inline-flex items-center gap-1 rounded border border-border-subtle bg-surface-1 px-1.5 py-0.5 text-[10.5px] font-medium text-fg-muted hover:bg-surface-2 hover:text-fg-editor transition cursor-pointer"
        >
          <FilePlus className="size-3 shrink-0" />
          <span>+ File</span>
        </button>
        <button
          type="button"
          onClick={onNewFolder}
          title="New folder in current folder"
          aria-label="New folder"
          className="inline-flex items-center gap-1 rounded border border-border-subtle bg-surface-1 px-1.5 py-0.5 text-[10.5px] font-medium text-fg-muted hover:bg-surface-2 hover:text-fg-editor transition cursor-pointer"
        >
          <FolderPlus className="size-3 shrink-0" />
          <span>+ Folder</span>
        </button>
      </div>
    )}
  </div>
);

export const CodingFileCrudInlinePrompt: React.FC<{
  workspaceId: string;
  action: FileCrudAction;
  onCancel: () => void;
  onCompleted: (opts?: { createdFilePath?: string; renamedToPath?: string; wasDir?: boolean }) => Promise<void> | void;
}> = ({ workspaceId, action, onCancel, onCompleted }) => {
  const initialVal =
    action.kind === 'rename'
      ? action.targetPath
      : action.kind === 'new_file' || action.kind === 'new_folder'
        ? action.baseDir
          ? `${action.baseDir}/`
          : ''
        : '';
  const [value, setValue] = useState(initialVal);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setValue(initialVal);
    setErr(null);
    const id = window.requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      if (action.kind === 'rename') {
        const slash = initialVal.lastIndexOf('/');
        const dot = initialVal.lastIndexOf('.');
        const start = slash >= 0 ? slash + 1 : 0;
        const end = !action.isDir && dot > start ? dot : initialVal.length;
        el.setSelectionRange(start, end);
      } else {
        el.setSelectionRange(initialVal.length, initialVal.length);
      }
    });
    return () => window.cancelAnimationFrame(id);
  }, [action, initialVal]);

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    setErr(null);

    if (action.kind === 'delete') {
      setBusy(true);
      try {
        await daemonClient.deleteWorkspaceFile(workspaceId, action.targetPath);
        window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
        await onCompleted({ wasDir: action.isDir });
      } catch (error) {
        setErr(getErrorMessage(error, 'Failed to delete path'));
        setBusy(false);
      }
      return;
    }

    const trimmed = value.trim().replace(/^\/+/, '').replace(/\/+$/, '');
    if (!trimmed) {
      setErr('Enter a valid relative path.');
      return;
    }
    if (action.kind === 'rename' && trimmed === action.targetPath) {
      onCancel();
      return;
    }

    setBusy(true);
    try {
      if (action.kind === 'new_file') {
        await daemonClient.writeWorkspaceFile(workspaceId, trimmed, '', {
          overwrite: false,
          createParents: true,
        });
        window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
        await onCompleted({ createdFilePath: trimmed });
      } else if (action.kind === 'new_folder') {
        await daemonClient.createWorkspaceDirectory(workspaceId, trimmed);
        window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
        await onCompleted({ wasDir: true });
      } else if (action.kind === 'rename') {
        await daemonClient.renameWorkspaceFile(workspaceId, action.targetPath, trimmed);
        window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
        await onCompleted({ renamedToPath: trimmed, wasDir: action.isDir });
      }
    } catch (error) {
      setErr(getErrorMessage(error, 'File operation failed'));
      setBusy(false);
    }
  };

  if (action.kind === 'delete') {
    return (
      <div className="rounded-md border border-task-failed/35 bg-task-failed/10 p-2 text-[11px] space-y-1.5">
        <div className="flex items-start gap-1.5 text-fg-editor">
          <Trash2 className="size-3.5 shrink-0 text-task-failed mt-0.5" />
          <span className="min-w-0 break-all">
            Delete {action.isDir ? 'folder' : 'file'}{' '}
            <code className="font-mono text-[10.5px] text-task-failed">{action.targetPath}</code>?
          </span>
        </div>
        {err && <p className="text-[10.5px] text-task-failed">{err}</p>}
        <div className="flex items-center justify-end gap-1.5">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="rounded border border-border-subtle bg-surface-1 px-2 py-0.5 text-[10.5px] text-fg-muted hover:text-fg-editor cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void submit()}
            className="rounded bg-task-failed px-2 py-0.5 text-[10.5px] font-medium text-canvas hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            {busy ? 'Deleting…' : 'Delete'}
          </button>
        </div>
      </div>
    );
  }

  const label =
    action.kind === 'new_file'
      ? 'New file path'
      : action.kind === 'new_folder'
        ? 'New folder path'
        : `Rename ${action.isDir ? 'folder' : 'file'}`;

  return (
    <form onSubmit={(e) => void submit(e)} className="rounded-md border border-border-subtle bg-surface-1/90 p-2 space-y-1.5">
      <div className="flex items-center justify-between text-[10.5px] text-fg-muted">
        <span className="font-medium text-fg-editor">{label}</span>
        <button
          type="button"
          onClick={onCancel}
          aria-label="Cancel file operation"
          className="rounded p-0.5 text-fg-subtle hover:text-fg-editor cursor-pointer"
        >
          <X className="size-3" />
        </button>
      </div>
      <input
        ref={inputRef}
        type="text"
        value={value}
        disabled={busy}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            onCancel();
          }
        }}
        placeholder={action.kind === 'new_folder' ? 'src/new-folder' : 'src/example.ts'}
        className="w-full rounded border border-border-subtle bg-canvas px-2 py-1 font-mono text-[11px] text-fg-editor outline-none focus:border-border-emphasis"
      />
      {err && <p className="text-[10.5px] text-task-failed">{err}</p>}
      <div className="flex items-center justify-end gap-1.5">
        <button
          type="button"
          disabled={busy}
          onClick={onCancel}
          className="rounded border border-border-subtle bg-surface-2 px-2 py-0.5 text-[10.5px] text-fg-muted hover:text-fg-editor cursor-pointer"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={busy || !value.trim()}
          className="rounded bg-workbench-accent px-2.5 py-0.5 text-[10.5px] font-medium text-on-accent disabled:opacity-40 cursor-pointer"
        >
          {busy ? 'Saving…' : action.kind === 'rename' ? 'Rename' : 'Create'}
        </button>
      </div>
    </form>
  );
};

function renderHighlightedSnippet(text: string, query: string, caseSensitive: boolean): React.ReactNode {
  const trimmed = text.trim();
  if (!query) return trimmed;
  const hay = caseSensitive ? trimmed : trimmed.toLowerCase();
  const needle = caseSensitive ? query : query.toLowerCase();
  const idx = hay.indexOf(needle);
  if (idx < 0) return trimmed;
  const start = Math.max(0, idx - 26);
  const prefix = (start > 0 ? '…' : '') + trimmed.slice(start, idx);
  const match = trimmed.slice(idx, idx + query.length);
  const suffix = trimmed.slice(idx + query.length, idx + query.length + 70);
  return (
    <>
      {prefix}
      <mark className="rounded-xs bg-amber-400/25 px-0.5 text-fg-editor font-semibold">{match}</mark>
      {suffix}
    </>
  );
}

export const CodingWorkspaceSearchView: React.FC<{
  workspaceId: string;
  focusNonce: number;
  onOpenTab?: DockOpenTabFn;
}> = ({ workspaceId, focusNonce, onOpenTab }) => {
  const [query, setQuery] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [matches, setMatches] = useState<Array<{ path: string; line: number; text: string }>>([]);
  const [truncated, setTruncated] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [collapsedFiles, setCollapsedFiles] = useState<Record<string, boolean>>({});
  const inputRef = useRef<HTMLInputElement>(null);
  const reqSeq = useRef(0);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
    return () => window.cancelAnimationFrame(id);
  }, [focusNonce, workspaceId]);

  const executeSearch = async (rawQuery: string, cs: boolean) => {
    const q = rawQuery.trim();
    if (!q) {
      reqSeq.current += 1;
      setMatches([]);
      setTruncated(false);
      setHasSearched(false);
      setSearching(false);
      setError(null);
      return;
    }
    const seq = ++reqSeq.current;
    setSearching(true);
    setError(null);
    try {
      const res = await daemonClient.searchWorkspaceFiles(workspaceId, q, cs, 150);
      if (seq !== reqSeq.current) return;
      setMatches(res.matches || []);
      setTruncated(Boolean(res.truncated));
      setHasSearched(true);
      setCollapsedFiles({});
    } catch (err) {
      if (seq !== reqSeq.current) return;
      setError(getErrorMessage(err, 'Workspace search failed'));
    } finally {
      if (seq === reqSeq.current) setSearching(false);
    }
  };

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      reqSeq.current += 1;
      setMatches([]);
      setTruncated(false);
      setHasSearched(false);
      setSearching(false);
      setError(null);
      return;
    }
    const timer = window.setTimeout(() => {
      void executeSearch(q, caseSensitive);
    }, 240);
    return () => window.clearTimeout(timer);
  }, [workspaceId, query, caseSensitive]);

  const grouped = useMemo(() => {
    const map = new Map<string, Array<{ path: string; line: number; text: string }>>();
    for (const m of matches) {
      const list = map.get(m.path);
      if (list) list.push(m);
      else map.set(m.path, [m]);
    }
    return Array.from(map.entries());
  }, [matches]);

  return (
    <div className="space-y-2">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void executeSearch(query, caseSensitive);
        }}
        className="relative flex items-center gap-1"
      >
        <div className="relative flex-1 flex items-center">
          <Search className="pointer-events-none absolute left-2 size-3 text-fg-subtle" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search text across repository…"
            aria-label="Search workspace files"
            className="w-full rounded-md border border-border-subtle bg-surface-1/80 py-1 pl-6 pr-12 text-[11px] text-fg-editor placeholder:text-fg-subtle outline-none focus:border-border-emphasis"
          />
          <div className="absolute right-1 flex items-center gap-0.5">
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search query"
                className="rounded p-0.5 text-fg-subtle hover:text-fg-editor cursor-pointer"
              >
                <X className="size-3" />
              </button>
            )}
            <button
              type="button"
              aria-pressed={caseSensitive}
              onClick={() => setCaseSensitive((v) => !v)}
              title="Match Case"
              className={`rounded px-1 py-0.5 font-mono text-[10px] font-semibold transition cursor-pointer ${
                caseSensitive
                  ? 'bg-workbench-accent/20 text-workbench-accent ring-1 ring-inset ring-workbench-accent/40'
                  : 'text-fg-subtle hover:bg-surface-2 hover:text-fg-editor'
              }`}
            >
              Aa
            </button>
          </div>
        </div>
      </form>

      {error && (
        <p role="alert" className="rounded-md border border-task-failed/30 bg-task-failed/10 p-2 text-[11px] text-task-failed">
          {error}
        </p>
      )}

      {searching && (
        <div className="flex items-center gap-1.5 px-1 text-[10.5px] text-fg-muted">
          <Loader2 className="size-3 animate-spin shrink-0" />
          <span>Searching repository…</span>
        </div>
      )}

      {!searching && hasSearched && matches.length > 0 && (
        <div className="flex items-center justify-between px-1 text-[10.5px] font-mono text-fg-muted">
          <span>
            {matches.length}{truncated ? '+' : ''} {matches.length === 1 ? 'result' : 'results'} in {grouped.length}{' '}
            {grouped.length === 1 ? 'file' : 'files'}
          </span>
          {truncated && <span className="text-fg-subtle">top 150</span>}
        </div>
      )}

      {!searching && !error && !hasSearched && (
        <Card icon={Search}>
          <p className="text-fg-muted">Type to search across all files in this workspace (`⌘⇧F`).</p>
        </Card>
      )}

      {!searching && !error && hasSearched && matches.length === 0 && (
        <Card icon={Search}>
          <p role="status" className="text-fg-muted">No matches found for &ldquo;{query.trim()}&rdquo;.</p>
        </Card>
      )}

      {grouped.length > 0 && (
        <div className="space-y-1.5">
          {grouped.map(([filePath, fileMatches]) => {
            const isCollapsed = Boolean(collapsedFiles[filePath]);
            const fileName = filePath.split('/').pop() || filePath;
            const dirName = parentDirOf(filePath);
            return (
              <div key={filePath} className="rounded-md border border-border-subtle/70 bg-surface-1/50 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setCollapsedFiles((prev) => ({ ...prev, [filePath]: !isCollapsed }))}
                  className="flex w-full items-center gap-1.5 px-2 py-1 text-left text-[11px] hover:bg-surface-2 transition cursor-pointer"
                  title={filePath}
                >
                  {isCollapsed ? (
                    <ChevronRight className="size-3 shrink-0 text-fg-subtle" />
                  ) : (
                    <ChevronDown className="size-3 shrink-0 text-fg-subtle" />
                  )}
                  <FileCode className="size-3 shrink-0 text-sky-400/90" />
                  <span className="font-medium text-fg-editor truncate">{fileName}</span>
                  {dirName && <span className="truncate text-[10px] font-mono text-fg-subtle flex-1">{dirName}</span>}
                  <span className="ml-auto shrink-0 rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[9.5px] text-fg-muted">
                    {fileMatches.length}
                  </span>
                </button>
                {!isCollapsed && (
                  <div className="border-t border-border-subtle/50 divide-y divide-border-subtle/30">
                    {fileMatches.map((m, idx) => (
                      <button
                        key={`${m.path}:${m.line}:${idx}`}
                        type="button"
                        onClick={(e) =>
                          onOpenTab?.(
                            'files',
                            `custos://file?path=${encodeURIComponent(m.path)}`,
                            fileName,
                            e.metaKey || e.ctrlKey || e.altKey ? 'split' : 'primary',
                            workspaceId
                          )
                        }
                        className="flex w-full items-baseline gap-1.5 px-2.5 py-1 text-left text-[11px] hover:bg-surface-2 transition cursor-pointer"
                        title={`${m.path}:${m.line}`}
                      >
                        <span className="shrink-0 font-mono text-[10px] text-fg-subtle">:{m.line}</span>
                        <span className="min-w-0 flex-1 truncate font-mono text-[10.5px] text-fg-muted">
                          {renderHighlightedSnippet(m.text, query.trim(), caseSensitive)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
