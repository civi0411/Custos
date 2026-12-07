import React, { useMemo, useState } from 'react';
import { FolderGit2, FolderOpen, FolderTree, Search, FileCode } from 'lucide-react';
import type { WorkspaceDiffEntry } from '@/types/domain';
import type { OrcaTabId } from '@/components/workbenches/OrcaTabbedContainer';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';
import { getFileIcon } from './types';

export interface EmptyCanvasViewProps {
  type: 'no-workspace' | 'no-file-selected';
  onOpenFolderDirect?: () => void;
  onOpenExplorer?: () => void;
  onOpenTab?: (
    id: OrcaTabId,
    customUrl?: string,
    customTitle?: string,
    pane?: 'primary' | 'split',
    workspaceId?: string
  ) => void;
  changedFileList?: WorkspaceDiffEntry[];
  workspaceFiles?: string[];
  onSelectPath?: (path: string) => void;
  workspaceId?: string;
}

export const EmptyCanvasView: React.FC<EmptyCanvasViewProps> = ({
  type,
  onOpenFolderDirect,
  onOpenExplorer,
  onOpenTab,
  changedFileList = [],
  workspaceFiles = [],
  onSelectPath,
  workspaceId,
}) => {
  const [query, setQuery] = useState('');

  const matchingFiles = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return workspaceFiles.slice(0, 12);
    return workspaceFiles
      .filter((p) => p.toLowerCase().includes(q))
      .slice(0, 20);
  }, [workspaceFiles, query]);

  if (type === 'no-workspace') {
    return (
      <div className="flex-1 flex items-center justify-center p-6 bg-[var(--color-canvas)]">
        <div className="max-w-md w-full rounded-2xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-1)] p-6 text-center space-y-4 shadow-xl">
          <div className="w-12 h-12 rounded-xl bg-surface-2 border border-border-subtle text-fg-muted flex items-center justify-center mx-auto">
            <FolderGit2 className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-[var(--color-editor-fg)]">No Workspace Opened</h3>
            <p className="text-xs text-[var(--color-fg-muted)] leading-relaxed">
              Open a project folder or repository from your machine to browse files and review changes.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenFolderDirect}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-workbench-accent text-on-accent font-semibold text-xs hover:bg-task-active shadow-sm transition cursor-pointer"
          >
            <FolderOpen className="w-4 h-4 text-on-accent" />
            <span>Open Project Folder</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col items-center justify-center p-6 text-xs text-[var(--color-fg-subtle)] overflow-y-auto">
      <div className="w-full max-w-lg space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="size-8 rounded-lg bg-surface-2 border border-border-subtle text-fg-muted flex items-center justify-center shrink-0">
              <FileCode className="size-4" />
            </div>
            <div className="text-left">
              <h3 className="text-xs font-semibold text-[var(--color-editor-fg)]">
                Open File or Diff
              </h3>
              <p className="text-[11px] text-[var(--color-fg-muted)]">
                Search workspace files below or browse the tree in Right Inspector.
              </p>
            </div>
          </div>
          {onOpenExplorer && (
            <button
              type="button"
              onClick={onOpenExplorer}
              className="px-2.5 py-1.5 rounded-lg bg-[var(--color-surface-2)] hover:bg-[var(--color-surface-3)] text-[11px] font-medium text-[var(--color-editor-fg)] border border-[var(--color-border-subtle)] transition flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <FolderTree className="w-3.5 h-3.5 text-fg-muted" />
              <span>File Tree</span>
            </button>
          )}
        </div>

        {/* Quick Open Search */}
        <div className="relative">
          <Search className="size-3.5 text-fg-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && matchingFiles[0]) {
                e.preventDefault();
                onSelectPath?.(matchingFiles[0]);
              }
            }}
            placeholder="Search files by name or path… (Enter to open)"
            className="w-full rounded-xl border border-border-default bg-surface-1 pl-9 pr-3 py-2 text-xs text-fg-editor font-mono placeholder:font-sans placeholder:text-fg-subtle focus:outline-none focus:border-border-emphasis"
          />
        </div>

        {/* Modified Files (when not searching or matching) */}
        {!query.trim() && changedFileList.length > 0 && (
          <div className="text-left space-y-1.5">
            <div className="text-[10.5px] font-semibold uppercase tracking-wider text-fg-muted px-1">
              Modified ({changedFileList.length})
            </div>
            <div className="space-y-1 max-h-40 overflow-y-auto rounded-xl border border-border-subtle bg-surface-1/60 p-1">
              {changedFileList.slice(0, 12).map((f) => (
                <div
                  key={f.path}
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelectPath?.(f.path)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      onSelectPath?.(f.path);
                    }
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    contextMenuService.open(event.clientX, event.clientY, [
                      { id: 'open-file', label: 'Open Diff', execute: () => onSelectPath?.(f.path) },
                      {
                        id: 'open-split',
                        label: 'Open in Split',
                        execute: () => onOpenTab?.('files', `custos://diff?path=${encodeURIComponent(f.path)}`, f.path.split('/').pop() || f.path, 'split', workspaceId),
                      },
                      {
                        id: 'copy-path',
                        label: 'Copy Relative Path',
                        separatorBefore: true,
                        execute: async () => { await navigator.clipboard?.writeText(f.path); },
                      },
                    ], f, event.currentTarget);
                  }}
                  className="flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-[var(--color-surface-2)] cursor-pointer text-[11px] font-mono transition"
                >
                  <div className="flex items-center gap-1.5 truncate">
                    {getFileIcon(f.path)}
                    <span className="text-[var(--color-editor-fg)] truncate">{f.path}</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 font-mono text-[10px]">
                    {f.additions > 0 && <span className="text-task-active">+{f.additions}</span>}
                    {f.deletions > 0 && <span className="text-task-failed">-{f.deletions}</span>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Workspace Files Quick List */}
        {matchingFiles.length > 0 ? (
          <div className="text-left space-y-1.5">
            <div className="text-[10.5px] font-semibold uppercase tracking-wider text-fg-muted px-1">
              {query.trim() ? `Matches (${matchingFiles.length})` : 'Workspace Files'}
            </div>
            <div className="space-y-0.5 max-h-52 overflow-y-auto rounded-xl border border-border-subtle bg-surface-1/60 p-1">
              {matchingFiles.map((filePath) => (
                <button
                  key={filePath}
                  type="button"
                  onClick={() => onSelectPath?.(filePath)}
                  className="flex w-full items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--color-surface-2)] cursor-pointer text-[11px] font-mono text-left transition"
                >
                  {getFileIcon(filePath)}
                  <span className="text-[var(--color-editor-fg)] truncate">{filePath}</span>
                </button>
              ))}
            </div>
          </div>
        ) : query.trim() ? (
          <div className="rounded-xl border border-border-subtle bg-surface-1/40 py-6 text-center text-xs text-fg-muted">
            No files matching “{query}”.
          </div>
        ) : null}
      </div>
    </div>
  );
};
