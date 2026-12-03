import React, { type Dispatch, type FormEvent, type SetStateAction } from 'react';
import { Columns2, FileCode, FileDiff, Folder, GitCommitHorizontal, Minus, Plus, ShieldCheck } from 'lucide-react';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';
import type { ExecutionWorkspace, ReviewerRecord, Task, WorkspaceDiffEntry, WorkspaceFileEntry } from '@/types/domain';
import type { DockOpenTabFn } from '../RightSidebarDockPanels';
import { DockCard as Card, DockHeaderBar, copyValue, openMenuFromKeyboard } from './DockPrimitives';

interface CodingDockPanelProps {
  tabId: 'changes' | 'files' | 'checks';
  activeWorkspace?: ExecutionWorkspace | null;
  workspaces?: ExecutionWorkspace[];
  onSelectWorkspace?: (workspaceId: string) => void;
  activeTask?: Task | null;
  onOpenTab?: DockOpenTabFn;
  loading: boolean;
  hasCurrentData: boolean;
  refresh: () => Promise<void>;
  filter: string;
  setFilter: Dispatch<SetStateAction<string>>;
  diffFiles: WorkspaceDiffEntry[];
  diffBranch: string | null;
  diffStats: { add: number; del: number };
  fileEntries: WorkspaceFileEntry[];
  fileTreeTruncated: boolean;
  relativeDir: string;
  setRelativeDir: Dispatch<SetStateAction<string>>;
  reviews: ReviewerRecord[];
  commitMsg: string;
  setCommitMsg: Dispatch<SetStateAction<string>>;
  committing: boolean;
  handleToggleStage: (event: React.MouseEvent, file: WorkspaceDiffEntry) => Promise<void>;
  handleCommit: (event: FormEvent) => Promise<void>;
}

export const CodingDockPanel: React.FC<CodingDockPanelProps> = (props) => {
  const {
    tabId, activeWorkspace, workspaces = [], onSelectWorkspace, activeTask, onOpenTab, loading, hasCurrentData, refresh, filter, setFilter,
    diffFiles, diffBranch, diffStats, fileEntries, fileTreeTruncated, relativeDir,
    setRelativeDir, reviews, commitMsg, setCommitMsg, committing, handleToggleStage, handleCommit,
  } = props;
  const HeaderBar = ({ title, subtitle }: { title: string; subtitle?: string }) => (
    <DockHeaderBar title={title} subtitle={subtitle} loading={loading} onRefresh={() => { void refresh(); }} />
  );
  // ── ENGINEERING: CHANGES (Staged + Working + Inline Commit) ──
  if (tabId === 'changes') {
    const q = filter.trim().toLowerCase();
    const visible = diffFiles.filter((f) => !q || f.path.toLowerCase().includes(q));
    const stagedCount = diffFiles.filter((f) => f.is_staged).length;
    return (
      <div className="space-y-2.5">
        <HeaderBar
          title={!hasCurrentData && loading ? 'Loading changes…' : `Changes (${diffFiles.length})`}
          subtitle={activeWorkspace ? `${activeWorkspace.name}${diffBranch ? ` · ${diffBranch}` : ''}` : 'No repo selected'}
        />
        {!activeWorkspace ? (
          <Card><p className="text-[11px] text-fg-muted">Select a repository or focus a workspace tab to inspect Git changes.</p></Card>
        ) : (
          <>
            <form onSubmit={(e) => void handleCommit(e)} className="space-y-1.5">
              <div className="flex gap-1">
                <input
                  type="text"
                  value={commitMsg}
                  onChange={(e) => setCommitMsg(e.target.value)}
                  placeholder={stagedCount > 0 ? `Commit ${stagedCount} staged file(s)...` : 'Stage files to commit...'}
                  className="flex-1 min-w-0 rounded border border-border-subtle bg-surface-2/60 px-2 py-1 text-[11px] text-fg-editor outline-none focus:border-border-emphasis"
                />
                <button
                  type="submit"
                  disabled={committing || stagedCount === 0 || !commitMsg.trim()}
                  title="Commit staged changes"
                  className="inline-flex items-center gap-1 rounded bg-workbench-accent px-2 py-1 text-[10.5px] font-medium text-on-accent disabled:opacity-40 cursor-pointer"
                >
                  <GitCommitHorizontal className="size-3" />
                  Commit
                </button>
              </div>
            </form>

            <div className="flex items-center justify-between text-[10.5px] font-mono text-fg-muted">
              <span className="text-task-active">+{diffStats.add}</span>
              <span className="text-task-failed">-{diffStats.del}</span>
              <button
                type="button"
                onClick={() => onOpenTab?.('files', undefined, `Changes (${activeWorkspace.name})`, 'split', activeWorkspace.id)}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] hover:bg-surface-2 text-fg-editor cursor-pointer"
                title="Open Diff in split"
              >
                <Columns2 className="size-3" /> Split Diff
              </button>
            </div>

            {diffFiles.length > 4 && (
              <input
                type="text"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter changed files..."
                className="w-full rounded border border-border-subtle bg-surface-2/60 px-2 py-1 text-[11px] text-fg-editor outline-none focus:border-border-emphasis"
              />
            )}

            {visible.length === 0 ? (
              <Card><p role="status" className="text-[11px] text-fg-muted">
                {!hasCurrentData && loading ? 'Loading Git changes…' : filter.trim() ? 'No matching changes.' : 'Working tree clean.'}
              </p></Card>
            ) : (
              <div className="space-y-3">
                {[
                  { label: 'Staged Changes', items: visible.filter((f) => f.is_staged) },
                  { label: 'Working Changes', items: visible.filter((f) => !f.is_staged) },
                ]
                  .filter((section) => section.items.length > 0)
                  .map((section) => (
                    <div key={section.label} className="space-y-1">
                      <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">
                        {section.label} ({section.items.length})
                      </div>
                      {section.items.map((file) => {
                        const name = file.path.split('/').pop() || file.path;
                        const statusChar = (file.status || 'M')[0].toUpperCase();
                        return (
                          <div
                            key={`${file.path}-${file.is_staged}`}
                            className="flex w-full items-center justify-between gap-1 rounded-md px-2 py-1 text-[11px] hover:bg-surface-2 transition group"
                            title={file.path}
                          >
                            <button
                              type="button"
                              onKeyDown={openMenuFromKeyboard}
                              onClick={(e) =>
                                onOpenTab?.(
                                  'files',
                                  `custos://diff?path=${encodeURIComponent(file.path)}`,
                                  name,
                                  e.metaKey || e.ctrlKey || e.altKey ? 'split' : 'primary',
                                  activeWorkspace.id
                                )
                              }
                              onContextMenu={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                contextMenuService.open(e.clientX, e.clientY, [
                                  {
                                    id: 'view-diff',
                                    label: 'View Diff',
                                    execute: () => onOpenTab?.('files', `custos://diff?path=${encodeURIComponent(file.path)}`, name, 'primary', activeWorkspace.id),
                                  },
                                  {
                                    id: 'split-diff',
                                    label: 'Open Diff in Split',
                                    execute: () => onOpenTab?.('files', `custos://diff?path=${encodeURIComponent(file.path)}`, name, 'split', activeWorkspace.id),
                                  },
                                  {
                                    id: 'stage',
                                    label: file.is_staged ? 'Unstage File' : 'Stage File',
                                    separatorBefore: true,
                                    execute: () => void handleToggleStage(e, file),
                                  },
                                  {
                                    id: 'copy-path',
                                    label: 'Copy Relative Path',
                                    separatorBefore: true,
                                    execute: async () => {
                                      if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
                                      await navigator.clipboard.writeText(file.path);
                                    },
                                  },
                                ], file, e.currentTarget);
                              }}
                              className="flex min-w-0 flex-1 items-center gap-1.5 text-left cursor-pointer"
                            >
                              <FileDiff className="size-3.5 shrink-0 text-task-blocked" />
                              <span className="truncate text-fg-editor">{name}</span>
                            </button>
                            <button
                              type="button"
                              disabled={loading}
                              onClick={(e) => void handleToggleStage(e, file)}
                              className="rounded p-0.5 text-fg-muted opacity-0 group-hover:opacity-100 hover:bg-surface-3 hover:text-fg-editor transition cursor-pointer"
                              title={file.is_staged ? 'Unstage file' : 'Stage file'}
                              aria-label={file.is_staged ? `Unstage ${name}` : `Stage ${name}`}
                            >
                              {file.is_staged ? <Minus className="size-3" /> : <Plus className="size-3" />}
                            </button>
                            <span className="shrink-0 font-mono text-[10px] text-fg-muted w-3 text-right">
                              {statusChar}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  ))}
              </div>
            )}
          </>
        )}
      </div>
    );
  }

  // ── ENGINEERING: FILES ──
  if (tabId === 'files') {
    const q = filter.trim().toLowerCase();
    const visible = fileEntries.filter((e) => !q || e.name.toLowerCase().includes(q));
    return (
      <div className="space-y-2.5">
        <HeaderBar
          title="Workspace Files"
          subtitle={activeWorkspace ? `${activeWorkspace.name}${relativeDir ? `/${relativeDir}` : ''}` : 'No workspace linked'}
        />
        {!activeWorkspace ? (
          <Card>
            <p className="mb-2 text-[11px] text-fg-muted">Select a workspace root to browse its files.</p>
            {onSelectWorkspace && <select
              aria-label="Select workspace to browse files"
              className="w-full rounded border border-border-subtle bg-surface-2/60 px-2 py-1.5 text-[11px] text-fg-editor outline-none focus:border-border-emphasis"
              value=""
              onChange={(event) => { if (event.target.value) onSelectWorkspace(event.target.value); }}
            >
              <option value="">Choose workspace…</option>
              {workspaces.filter(workspace => workspace.status !== 'archived').map(workspace => (
                <option key={workspace.id} value={workspace.id}>{workspace.name} · {workspace.path}</option>
              ))}
            </select>}
          </Card>
        ) : (
          <>
            <div className="flex items-center gap-1.5">
              {relativeDir && (
                <button
                  type="button"
                  onClick={() => setRelativeDir(relativeDir.split('/').slice(0, -1).join('/'))}
                  className="rounded border border-border-subtle px-1.5 py-0.5 text-[10px] text-fg-muted hover:text-fg-editor cursor-pointer"
                >
                  ..
                </button>
              )}
              <input
                type="text"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter files..."
                className="flex-1 min-w-0 rounded border border-border-subtle bg-surface-2/60 px-2 py-1 text-[11px] text-fg-editor outline-none focus:border-border-emphasis"
              />
            </div>
            <div className="space-y-0.5">
              {fileTreeTruncated && <Card><p role="status">This folder contains more entries than the current listing can show. Narrow the folder or filter by name.</p></Card>}
              {visible.map((entry) => {
                const isDir = Boolean(entry.is_dir ?? entry.isDir);
                return (
                <button
                  key={entry.path}
                  type="button"
                  onKeyDown={openMenuFromKeyboard}
                  onClick={(e) => {
                    if (isDir) {
                      setRelativeDir(entry.path);
                    } else {
                      onOpenTab?.(
                        'files',
                        `custos://file?path=${encodeURIComponent(entry.path)}`,
                        entry.name,
                        e.metaKey || e.ctrlKey || e.altKey ? 'split' : 'primary',
                        activeWorkspace.id
                      );
                    }
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const actions = isDir
                      ? [
                          { id: 'open-folder', label: 'Open Folder', execute: () => setRelativeDir(entry.path) },
                          {
                            id: 'copy-path', label: 'Copy Relative Path', separatorBefore: true,
                            execute: async () => {
                              if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
                              await navigator.clipboard.writeText(entry.path);
                            },
                          },
                        ]
                      : [
                          {
                            id: 'open-file', label: 'Open File',
                            execute: () => onOpenTab?.('files', `custos://file?path=${encodeURIComponent(entry.path)}`, entry.name, 'primary', activeWorkspace.id),
                          },
                          {
                            id: 'open-split', label: 'Open in Split',
                            execute: () => onOpenTab?.('files', `custos://file?path=${encodeURIComponent(entry.path)}`, entry.name, 'split', activeWorkspace.id),
                          },
                          {
                            id: 'copy-path', label: 'Copy Relative Path', separatorBefore: true,
                            execute: async () => {
                              if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
                              await navigator.clipboard.writeText(entry.path);
                            },
                          },
                        ];
                    contextMenuService.open(e.clientX, e.clientY, actions, entry, e.currentTarget);
                  }}
                  className="flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-[11px] hover:bg-surface-2 transition cursor-pointer"
                  title={entry.path}
                >
                  {isDir ? (
                    <Folder className="size-3.5 shrink-0 text-task-done" />
                  ) : (
                    <FileCode className="size-3.5 shrink-0 text-fg-muted" />
                  )}
                  <span className="truncate text-fg-editor">{entry.name}</span>
                </button>
                );
              })}
            {visible.length === 0 && (
              <Card><p role="status" className="text-[11px] text-fg-muted">
                {!hasCurrentData && loading ? 'Loading workspace files…' : filter.trim() ? 'No matching files.' : 'This folder is empty.'}
              </p></Card>
              )}
            </div>
          </>
        )}
      </div>
    );
  }

  // ── ENGINEERING: CHECKS (Reviews & Verification) ──
  if (tabId === 'checks') {
    return (
      <div className="space-y-2.5">
        <HeaderBar title={!hasCurrentData && loading ? 'Loading checks…' : `Checks (${reviews.length})`} subtitle={activeTask?.title || 'Proof & Evidence'} />
        {reviews.length === 0 ? (
          <Card><p role="status" className="text-[11px] text-fg-muted">
            {!hasCurrentData && loading ? 'Loading verification checks…' : 'No verification checks recorded yet.'}
          </p></Card>
        ) : (
          <div className="space-y-1.5">
            {reviews.slice(0, 10).map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => onOpenTab?.('evidence', `custos://evidence?review=${encodeURIComponent(r.id)}`, 'Evidence')}
                onKeyDown={openMenuFromKeyboard}
                onContextMenu={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  contextMenuService.open(event.clientX, event.clientY, [
                    { id: 'open-evidence', label: 'Open Evidence', execute: () => onOpenTab?.('evidence', `custos://evidence?review=${encodeURIComponent(r.id)}`, 'Evidence') },
                    { id: 'copy-review-id', label: 'Copy Review ID', separatorBefore: true, execute: copyValue(r.id) },
                  ], r, event.currentTarget);
                }}
                className="block w-full rounded-md border border-border-subtle bg-surface-2/30 p-2 text-left text-[11px] hover:bg-surface-2 cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium text-fg-editor">{r.reviewer || r.target_id || r.id}</span>
                  <span className={`shrink-0 font-mono text-[9.5px] ${r.status === 'approved' ? 'text-task-active' : 'text-task-blocked'}`}>
                    {r.status}
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}
        <button
          type="button"
          onClick={() => onOpenTab?.('evidence', undefined, 'Evidence', 'split')}
          className="flex w-full items-center justify-center gap-1.5 rounded-md border border-border-default bg-surface-2/50 py-1.5 text-[11px] text-fg-editor hover:bg-surface-2 cursor-pointer"
        >
          <ShieldCheck className="size-3.5" /> Open Evidence in Split
        </button>
      </div>
    );
  }


  return null;
};
