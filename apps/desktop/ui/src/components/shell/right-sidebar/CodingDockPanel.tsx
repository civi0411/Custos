import React, { type Dispatch, type FormEvent, type SetStateAction } from 'react';
import {
  ChevronRight,
  File,
  FileCode,
  FileDiff,
  FileImage,
  FileJson,
  FileText,
  Folder,
  GitCommitHorizontal,
  Minus,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';
import type { ExecutionWorkspace, ReviewerRecord, Task, WorkspaceDiffEntry, WorkspaceFileEntry } from '@/types/domain';
import type { DockOpenTabFn } from '../RightSidebarDockPanels';
import { DockCard as Card, DockHeaderBar, DockSection, copyValue, openMenuFromKeyboard } from './DockPrimitives';

function renderFileIcon(name: string, isDir: boolean) {
  if (isDir) return <Folder className="size-3.5 shrink-0 text-amber-400/90" />;
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '';
  if (ext === 'rs') return <FileCode className="size-3.5 shrink-0 text-orange-400/90" />;
  if (ext === 'ts' || ext === 'tsx' || ext === 'js' || ext === 'jsx') return <FileCode className="size-3.5 shrink-0 text-sky-400/90" />;
  if (ext === 'py' || ext === 'ipynb') return <FileCode className="size-3.5 shrink-0 text-emerald-400/90" />;
  if (ext === 'json' || ext === 'toml' || ext === 'yaml' || ext === 'yml') return <FileJson className="size-3.5 shrink-0 text-violet-400/90" />;
  if (ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'svg' || ext === 'webp') return <FileImage className="size-3.5 shrink-0 text-pink-400/90" />;
  if (ext === 'md' || ext === 'txt' || ext === 'pdf' || ext === 'tex' || ext === 'csv') return <FileText className="size-3.5 shrink-0 text-fg-muted" />;
  return <File className="size-3.5 shrink-0 text-fg-subtle" />;
}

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
  const HeaderBar = ({
    title,
    subtitle,
    splitAction,
  }: {
    title: string;
    subtitle?: string;
    splitAction?: { label: string; title: string; onClick: () => void };
  }) => (
    <DockHeaderBar title={title} subtitle={subtitle} loading={loading} onRefresh={() => { void refresh(); }} splitAction={splitAction} />
  );
  // ── ENGINEERING: CHANGES (Staged + Working + Inline Commit) ──
  if (tabId === 'changes') {
    const q = filter.trim().toLowerCase();
    const visible = diffFiles.filter((f) => !q || f.path.toLowerCase().includes(q));
    const stagedCount = diffFiles.filter((f) => f.is_staged).length;
    const repoLabel = activeWorkspace
      ? `${activeWorkspace.name}${diffBranch ? ` · ${diffBranch}` : ''}`
      : 'No repository selected';
    return (
      <div className="space-y-2.5">
        <HeaderBar
          title={!hasCurrentData && loading ? 'Loading changes…' : repoLabel}
          subtitle={repoLabel}
          splitAction={
            activeWorkspace && diffFiles.length > 0
              ? {
                  label: 'Diff',
                  title: 'Open Diff in split',
                  onClick: () => onOpenTab?.('files', undefined, `Changes (${activeWorkspace.name})`, 'split', activeWorkspace.id),
                }
              : undefined
          }
        />
        {!activeWorkspace ? (
          <Card icon={FileDiff}><p>Select a repository to inspect Git changes.</p></Card>
        ) : diffFiles.length === 0 ? (
          <Card icon={FileDiff}><p role="status">
            {!hasCurrentData && loading ? 'Loading Git changes…' : 'Working tree clean.'}
          </p></Card>
        ) : (
          <>
            <form onSubmit={(e) => void handleCommit(e)} className="space-y-1.5">
              <div className="flex gap-1">
                <input
                  type="text"
                  value={commitMsg}
                  onChange={(e) => setCommitMsg(e.target.value)}
                  placeholder={stagedCount > 0 ? `Commit ${stagedCount} staged file(s)…` : 'Stage files to commit…'}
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

            <div className="flex items-center gap-2 px-0.5 text-[10.5px] font-mono text-fg-muted">
              <span className="text-task-active">+{diffStats.add}</span>
              <span className="text-task-failed">-{diffStats.del}</span>
              <span className="text-fg-subtle">· {diffFiles.length} {diffFiles.length === 1 ? 'file' : 'files'}</span>
            </div>

            {diffFiles.length > 4 && (
              <input
                type="text"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter changed files…"
                className="w-full rounded border border-border-subtle bg-surface-2/60 px-2 py-1 text-[11px] text-fg-editor outline-none focus:border-border-emphasis"
              />
            )}

            {visible.length === 0 ? (
              <Card><p role="status">No matching changes.</p></Card>
            ) : (
              <div className="space-y-2">
                {[
                  { label: 'Staged', items: visible.filter((f) => f.is_staged) },
                  { label: 'Changes', items: visible.filter((f) => !f.is_staged) },
                ]
                  .filter((section) => section.items.length > 0)
                  .map((section) => (
                    <DockSection key={section.label} title={section.label} count={section.items.length}>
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
                    </DockSection>
                  ))}
              </div>
            )}
          </>
        )}
      </div>
    );
  }

  // ── UNIVERSAL: FILES (Orca-grade Explorer with Breadcrumbs, File Icons & Git Badges) ──
  if (tabId === 'files') {
    const q = filter.trim().toLowerCase();
    const visible = fileEntries.filter((e) => !q || e.name.toLowerCase().includes(q));
    const dirSegments = relativeDir ? relativeDir.split('/').filter(Boolean) : [];
    const diffStatusByPath = new Map(
      diffFiles.map((f) => [f.path, (f.status || 'M')[0].toUpperCase()]),
    );
    const dirLabel = activeWorkspace
      ? `${activeWorkspace.name}${relativeDir ? `/${relativeDir}` : ''}`
      : 'No workspace linked';
    return (
      <div className="space-y-2">
        <HeaderBar title={activeWorkspace?.name || 'No workspace linked'} subtitle={dirLabel} />
        {!activeWorkspace ? (
          <Card icon={Folder}>
            <p className="mb-2.5 text-fg-muted">Select a workspace to browse files.</p>
            {onSelectWorkspace && <select
              aria-label="Select workspace to browse files"
              className="w-full rounded-md border border-border-subtle bg-surface-2/60 px-2 py-1.5 text-[11px] text-fg-editor outline-none focus:border-border-emphasis"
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
            {dirSegments.length > 0 && (
              <nav aria-label="Folder path" className="flex flex-wrap items-center gap-0.5 px-1 text-[10.5px] text-fg-muted">
                <button
                  type="button"
                  onClick={() => setRelativeDir('')}
                  className="rounded px-1 py-0.5 hover:bg-surface-2 hover:text-fg-editor transition cursor-pointer"
                >
                  {activeWorkspace.name}
                </button>
                {dirSegments.map((seg, idx) => {
                  const targetPath = dirSegments.slice(0, idx + 1).join('/');
                  const isLast = idx === dirSegments.length - 1;
                  return (
                    <React.Fragment key={targetPath}>
                      <ChevronRight className="size-2.5 shrink-0 text-fg-subtle" />
                      <button
                        type="button"
                        onClick={() => setRelativeDir(targetPath)}
                        className={`max-w-[110px] truncate rounded px-1 py-0.5 transition cursor-pointer ${
                          isLast ? 'font-medium text-fg-editor' : 'hover:bg-surface-2 hover:text-fg-editor'
                        }`}
                      >
                        {seg}
                      </button>
                    </React.Fragment>
                  );
                })}
              </nav>
            )}
            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2 size-3 text-fg-subtle" />
              <input
                type="text"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter files…"
                className="w-full rounded-md border border-border-subtle bg-surface-1/80 py-1 pl-6 pr-6 text-[11px] text-fg-editor placeholder:text-fg-subtle outline-none focus:border-border-emphasis"
              />
              {filter && (
                <button
                  type="button"
                  onClick={() => setFilter('')}
                  aria-label="Clear file filter"
                  className="absolute right-1.5 rounded p-0.5 text-fg-subtle hover:text-fg-editor cursor-pointer"
                >
                  <X className="size-3" />
                </button>
              )}
            </div>
            <div className="flex flex-col gap-0.5">
              {fileTreeTruncated && <Card><p role="status">Showing partial folder listing. Filter by name to narrow.</p></Card>}
              {visible.map((entry) => {
                const isDir = Boolean(entry.is_dir ?? entry.isDir);
                const gitStatus = !isDir ? diffStatusByPath.get(entry.path) : undefined;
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
                  className="flex h-7 w-full items-center gap-1.5 rounded-md px-2 text-left text-[11.5px] hover:bg-surface-2 transition cursor-pointer"
                  title={entry.path}
                >
                  {renderFileIcon(entry.name, isDir)}
                  <span className={`min-w-0 flex-1 truncate ${gitStatus ? 'text-fg-editor font-medium' : 'text-fg-editor'}`}>
                    {entry.name}
                  </span>
                  {isDir ? (
                    <ChevronRight className="size-3 shrink-0 text-fg-subtle/60" />
                  ) : gitStatus ? (
                    <span className={`shrink-0 font-mono text-[9.5px] font-semibold ${
                      gitStatus === 'A' || gitStatus === 'U' ? 'text-task-active' : 'text-task-blocked'
                    }`}>
                      {gitStatus}
                    </span>
                  ) : null}
                </button>
                );
              })}
            {visible.length === 0 && (
              <Card icon={Folder}><p role="status">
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
        <HeaderBar
          title={!hasCurrentData && loading ? 'Loading checks…' : `${reviews.length} ${reviews.length === 1 ? 'check' : 'checks'}`}
          subtitle={activeTask?.title || 'Proof & Evidence'}
          splitAction={{
            label: 'Evidence',
            title: 'Open Evidence in split',
            onClick: () => onOpenTab?.('evidence', undefined, 'Evidence', 'split'),
          }}
        />
        {reviews.length === 0 ? (
          <Card><p role="status">
            {!hasCurrentData && loading ? 'Loading verification checks…' : 'No verification checks recorded yet.'}
          </p></Card>
        ) : (
          <div className="flex flex-col gap-0.5">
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
                className="flex h-7 w-full items-center justify-between gap-2 rounded-md px-2 text-left text-[11px] hover:bg-surface-2 transition cursor-pointer"
              >
                <span className="truncate font-medium text-fg-editor">{r.reviewer || r.target_id || r.id}</span>
                <span className={`shrink-0 font-mono text-[10px] ${r.status === 'approved' ? 'text-task-active' : 'text-task-blocked'}`}>
                  {r.status}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }


  return null;
};
