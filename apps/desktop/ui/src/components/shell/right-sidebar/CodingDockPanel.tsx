import React, { useEffect, useState, type Dispatch, type FormEvent, type SetStateAction } from 'react';
import {
  ChevronDown, ChevronRight, Columns2, CornerLeftUp, File, FileCode, FileDiff,
  FileImage, FileJson, FileText, Folder, FolderOpen, GitCommitHorizontal, Minus, Plus, Search, X,
} from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';
import { useAppContext } from '@/context/AppContext';
import { isPrimaryMod, isTerminalTarget } from '@/lib/utils';
import type { ExecutionWorkspace, ReviewerRecord, Task, WorkspaceDiffEntry, WorkspaceFileEntry } from '@/types/domain';
import type { DockOpenTabFn } from '../RightSidebarDockPanels';
import { DockCard as Card, DockHeaderBar, DockSection, copyValue, openMenuFromKeyboard } from './DockPrimitives';
import { CodingGitHubSection, CodingGitSyncBar } from './CodingGitHubSection';
import {
  CodingFileCrudInlinePrompt, CodingFilesToolbar, CodingWorkspaceSearchView,
  parentDirOf, type FileCrudAction, type FilesTabMode,
} from './CodingFileSearchAndCrud';

let pendingSearchFocusRequest = false;

function renderFileIcon(name: string, isDir: boolean, isExpanded = false) {
  if (isDir) {
    return isExpanded ? <FolderOpen className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" /> : <Folder className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />;
  }
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '';
  if (ext === 'rs') return <FileCode className="size-3.5 shrink-0 text-orange-600 dark:text-orange-400" />;
  if (ext === 'ts' || ext === 'tsx' || ext === 'js' || ext === 'jsx') return <FileCode className="size-3.5 shrink-0 text-sky-600 dark:text-sky-400" />;
  if (ext === 'py' || ext === 'ipynb') return <FileCode className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />;
  if (ext === 'json' || ext === 'toml' || ext === 'yaml' || ext === 'yml') return <FileJson className="size-3.5 shrink-0 text-violet-600 dark:text-violet-400" />;
  if (ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'svg' || ext === 'webp') return <FileImage className="size-3.5 shrink-0 text-pink-600 dark:text-pink-400" />;
  if (ext === 'md' || ext === 'txt' || ext === 'pdf' || ext === 'tex' || ext === 'csv') return <FileText className="size-3.5 shrink-0 text-fg-muted" />;
  return <File className="size-3.5 shrink-0 text-fg-subtle" />;
}

const sortEntries = (entries: WorkspaceFileEntry[]) =>
  [...entries].sort((a, b) => Number(Boolean(b.is_dir ?? b.isDir)) - Number(Boolean(a.is_dir ?? a.isDir)) || a.name.localeCompare(b.name));

interface CodingDockPanelProps {
  tabId: 'changes' | 'files' | 'checks';
  inspectedTabUrl?: string;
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
  onStageAll?: () => void;
  onUnstageAll?: () => void;
  handleCommit: (event: FormEvent) => Promise<void>;
}

export const CodingDockPanel: React.FC<CodingDockPanelProps> = (props) => {
  const {
    tabId, inspectedTabUrl, activeWorkspace, workspaces = [], onSelectWorkspace, activeTask, onOpenTab, loading, hasCurrentData, refresh, filter, setFilter,
    diffFiles, diffBranch, diffStats, fileEntries, fileTreeTruncated, relativeDir,
    setRelativeDir, reviews, commitMsg, setCommitMsg, committing, handleToggleStage, onStageAll, onUnstageAll, handleCommit,
  } = props;
  const { openInspectorTab, activeWorkbench } = useAppContext();
  const [expandedDirs, setExpandedDirs] = useState<Record<string, boolean>>({});
  const [dirChildren, setDirChildren] = useState<Record<string, WorkspaceFileEntry[]>>({});
  const [filesMode, setFilesMode] = useState<FilesTabMode>(() => {
    if (!pendingSearchFocusRequest) return 'tree';
    pendingSearchFocusRequest = false;
    return 'search';
  });
  const [searchFocusNonce, setSearchFocusNonce] = useState(0);
  const [crudAction, setCrudAction] = useState<FileCrudAction | null>(null);

  useEffect(() => {
    setExpandedDirs({});
    setDirChildren({});
    setCrudAction(null);
  }, [activeWorkspace?.id, relativeDir]);

  useEffect(() => {
    if (tabId === 'files' && pendingSearchFocusRequest) {
      pendingSearchFocusRequest = false;
      setFilesMode('search');
      setSearchFocusNonce((n) => n + 1);
    }
  }, [tabId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (activeWorkbench !== 'engineering' || isTerminalTarget(e.target)) return;
      if (isPrimaryMod(e) && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setFilesMode('search');
        setSearchFocusNonce((n) => n + 1);
        if (tabId !== 'files') {
          pendingSearchFocusRequest = true;
          openInspectorTab('files');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeWorkbench, tabId, openInspectorTab]);

  const reloadExpandedDirs = async (wsId: string) => {
    const openPaths = Object.keys(expandedDirs).filter((p) => expandedDirs[p]);
    if (openPaths.length === 0) { setDirChildren({}); return; }
    const entries = await Promise.all(openPaths.map(async (dirPath) => {
      try {
        const res = await daemonClient.getWorkspaceFileTree(wsId, dirPath, 1);
        return [dirPath, sortEntries(res.entries || [])] as const;
      } catch { return null; }
    }));
    const next: Record<string, WorkspaceFileEntry[]> = {};
    for (const item of entries) if (item) next[item[0]] = item[1];
    setDirChildren(next);
  };

  const toggleInlineDir = async (dirPath: string) => {
    if (!activeWorkspace?.id) return;
    const willOpen = !expandedDirs[dirPath];
    setExpandedDirs((prev) => ({ ...prev, [dirPath]: willOpen }));
    if (willOpen && !dirChildren[dirPath]) {
      try {
        const res = await daemonClient.getWorkspaceFileTree(activeWorkspace.id, dirPath, 1);
        setDirChildren((prev) => ({ ...prev, [dirPath]: sortEntries(res.entries || []) }));
      } catch {}
    }
  };

  const activeOpenPath = inspectedTabUrl && (inspectedTabUrl.startsWith('custos://file?') || inspectedTabUrl.startsWith('custos://diff?'))
    ? new URLSearchParams(inspectedTabUrl.slice(inspectedTabUrl.indexOf('?') + 1)).get('path') || ''
    : '';
  const HeaderBar = ({ title, subtitle }: { title: string; subtitle?: string }) => (
    <DockHeaderBar title={title} subtitle={subtitle} loading={loading} onRefresh={() => { void refresh(); }} />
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
          subtitle={diffFiles.length > 0 ? `${diffFiles.length} changed` : undefined}
        />
        <CodingGitSyncBar workspace={activeWorkspace} onSynced={() => { void refresh(); }} />
        {!activeWorkspace ? (
          <Card icon={FileDiff}><p>Select a repository to inspect Git changes.</p></Card>
        ) : diffFiles.length === 0 ? (
          <Card icon={FileDiff}><p role="status">
            {!hasCurrentData && loading ? 'Loading Git changes…' : 'Working tree clean.'}
          </p></Card>
        ) : (
          <>
            <form onSubmit={(e) => void handleCommit(e)} className="space-y-1.5">
              <textarea
                rows={2}
                value={commitMsg}
                onChange={(e) => setCommitMsg(e.target.value)}
                onKeyDown={(e) => {
                  if (isPrimaryMod(e.nativeEvent) && e.key === 'Enter' && stagedCount > 0 && commitMsg.trim() && !committing) {
                    e.preventDefault();
                    e.currentTarget.form?.requestSubmit();
                  }
                }}
                placeholder={stagedCount > 0 ? `Commit ${stagedCount} staged file(s)… (⌘/Ctrl+Enter)` : 'Stage files to commit…'}
                className="w-full resize-none rounded border border-border-subtle bg-surface-2/60 px-2 py-1.5 text-[11px] text-fg-editor outline-none focus:border-border-emphasis"
              />
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1 text-[10px]">
                  {onStageAll && diffFiles.some((f) => !f.is_staged) && (
                    <button
                      type="button"
                      disabled={loading}
                      onClick={onStageAll}
                      className="rounded border border-border-subtle bg-surface-2 px-1.5 py-0.5 text-fg-muted hover:text-fg-editor cursor-pointer disabled:opacity-40"
                    >
                      Stage all
                    </button>
                  )}
                  {onUnstageAll && stagedCount > 0 && (
                    <button
                      type="button"
                      disabled={loading}
                      onClick={onUnstageAll}
                      className="rounded border border-border-subtle bg-surface-2 px-1.5 py-0.5 text-fg-muted hover:text-fg-editor cursor-pointer disabled:opacity-40"
                    >
                      Unstage all
                    </button>
                  )}
                </div>
                <button
                  type="submit"
                  disabled={committing || stagedCount === 0 || !commitMsg.trim()}
                  title="Commit staged changes (⌘/Ctrl+Enter)"
                  className="inline-flex items-center gap-1 rounded bg-workbench-accent px-2.5 py-1 text-[10.5px] font-medium text-on-accent disabled:opacity-40 cursor-pointer"
                >
                  <GitCommitHorizontal className="size-3" />
                  {committing ? 'Committing…' : 'Commit'}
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
                        const isActiveDiff = activeOpenPath === file.path;
                        return (
                          <div
                            key={`${file.path}-${file.is_staged}`}
                            className={`flex w-full items-center justify-between gap-1 rounded-md px-2 py-1 text-[11px] transition group ${
                              isActiveDiff ? 'bg-surface-2 font-medium ring-1 ring-inset ring-border-subtle' : 'hover:bg-surface-2'
                            }`}
                            title={file.path}
                          >
                            <button
                              type="button"
                              onKeyDown={openMenuFromKeyboard}
                              onClick={(e) => onOpenTab?.('files', `custos://diff?path=${encodeURIComponent(file.path)}`, name, e.metaKey || e.ctrlKey || e.altKey ? 'split' : 'primary', activeWorkspace.id)}
                              onContextMenu={(e) => {
                                e.preventDefault(); e.stopPropagation();
                                contextMenuService.open(e.clientX, e.clientY, [
                                  { id: 'view-diff', label: 'View Diff', execute: () => onOpenTab?.('files', `custos://diff?path=${encodeURIComponent(file.path)}`, name, 'primary', activeWorkspace.id) },
                                  { id: 'split-diff', label: 'Open Diff in Split', execute: () => onOpenTab?.('files', `custos://diff?path=${encodeURIComponent(file.path)}`, name, 'split', activeWorkspace.id) },
                                  { id: 'stage', label: file.is_staged ? 'Unstage File' : 'Stage File', separatorBefore: true, execute: () => void handleToggleStage(e, file) },
                                  { id: 'copy-path', label: 'Copy Relative Path', separatorBefore: true, execute: copyValue(file.path) },
                                ], file, e.currentTarget);
                              }}
                              className="flex min-w-0 flex-1 items-center gap-1.5 text-left cursor-pointer"
                            >
                              <FileDiff className="size-3.5 shrink-0 text-task-blocked" />
                              <span className="truncate text-fg-editor">{name}</span>
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenTab?.('files', `custos://diff?path=${encodeURIComponent(file.path)}`, name, 'split', activeWorkspace.id);
                              }}
                              className="inline-flex size-6 items-center justify-center rounded text-fg-muted opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 hover:bg-surface-3 hover:text-fg-editor transition cursor-pointer"
                              title="Open diff in split"
                              aria-label={`Open ${name} diff in split`}
                            >
                              <Columns2 className="size-3" />
                            </button>
                            <button
                              type="button"
                              disabled={loading}
                              onClick={(e) => void handleToggleStage(e, file)}
                              className="inline-flex size-6 items-center justify-center rounded text-fg-muted opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 hover:bg-surface-3 hover:text-fg-editor transition cursor-pointer"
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
    const renderTreeEntry = (entry: WorkspaceFileEntry, depth = 0): React.ReactNode => {
      const isDir = Boolean(entry.is_dir ?? entry.isDir);
      const isExp = Boolean(expandedDirs[entry.path]);
      const gitStatus = !isDir ? diffStatusByPath.get(entry.path) : undefined;
      const children = isDir && isExp ? (dirChildren[entry.path] || []).filter((c) => !q || c.name.toLowerCase().includes(q)) : [];
      return (
        <React.Fragment key={entry.path}>
          <div
            style={{ paddingLeft: `${8 + depth * 12}px` }}
            className={`group flex h-7 w-full items-center gap-1.5 rounded-md pr-2 text-left text-[11.5px] transition ${
              !isDir && activeOpenPath === entry.path ? 'bg-surface-2 font-medium text-fg-editor ring-1 ring-inset ring-border-subtle' : 'hover:bg-surface-2'
            }`}
            title={entry.path}
          >
            <button
              type="button"
              onKeyDown={openMenuFromKeyboard}
              onClick={(e) => {
                if (isDir) void toggleInlineDir(entry.path);
                else onOpenTab?.('files', `custos://file?path=${encodeURIComponent(entry.path)}`, entry.name, e.metaKey || e.ctrlKey || e.altKey ? 'split' : 'primary', activeWorkspace!.id);
              }}
              onDoubleClick={() => { if (isDir) setRelativeDir(entry.path); }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                const actions = isDir
                  ? [
                      { id: 'toggle-folder', label: isExp ? 'Collapse Folder' : 'Expand Folder', execute: () => void toggleInlineDir(entry.path) },
                      { id: 'open-folder', label: 'Focus Folder Root', execute: () => setRelativeDir(entry.path) },
                      { id: 'new-file-here', label: 'New File Here', separatorBefore: true, execute: () => { setFilesMode('tree'); setCrudAction({ kind: 'new_file', baseDir: entry.path }); } },
                      { id: 'new-folder-here', label: 'New Folder Here', execute: () => { setFilesMode('tree'); setCrudAction({ kind: 'new_folder', baseDir: entry.path }); } },
                      { id: 'rename-entry', label: 'Rename…', execute: () => { setFilesMode('tree'); setCrudAction({ kind: 'rename', targetPath: entry.path, isDir: true }); } },
                      { id: 'delete-entry', label: 'Delete', execute: () => { setFilesMode('tree'); setCrudAction({ kind: 'delete', targetPath: entry.path, isDir: true }); } },
                      { id: 'copy-path', label: 'Copy Relative Path', separatorBefore: true, execute: copyValue(entry.path) },
                    ]
                  : [
                      { id: 'open-file', label: 'Open File', execute: () => onOpenTab?.('files', `custos://file?path=${encodeURIComponent(entry.path)}`, entry.name, 'primary', activeWorkspace!.id) },
                      { id: 'open-split', label: 'Open in Split', execute: () => onOpenTab?.('files', `custos://file?path=${encodeURIComponent(entry.path)}`, entry.name, 'split', activeWorkspace!.id) },
                      { id: 'new-file-here', label: 'New File Here', separatorBefore: true, execute: () => { setFilesMode('tree'); setCrudAction({ kind: 'new_file', baseDir: parentDirOf(entry.path) }); } },
                      { id: 'new-folder-here', label: 'New Folder Here', execute: () => { setFilesMode('tree'); setCrudAction({ kind: 'new_folder', baseDir: parentDirOf(entry.path) }); } },
                      { id: 'rename-entry', label: 'Rename…', execute: () => { setFilesMode('tree'); setCrudAction({ kind: 'rename', targetPath: entry.path, isDir: false }); } },
                      { id: 'delete-entry', label: 'Delete', execute: () => { setFilesMode('tree'); setCrudAction({ kind: 'delete', targetPath: entry.path, isDir: false }); } },
                      { id: 'copy-path', label: 'Copy Relative Path', separatorBefore: true, execute: copyValue(entry.path) },
                    ];
                contextMenuService.open(e.clientX, e.clientY, actions, entry, e.currentTarget);
              }}
              className="flex min-w-0 flex-1 items-center gap-1.5 text-left cursor-pointer h-full"
            >
              {isDir && (isExp ? <ChevronDown className="size-3 shrink-0 text-fg-subtle" /> : <ChevronRight className="size-3 shrink-0 text-fg-subtle/70" />)}
              {renderFileIcon(entry.name, isDir, isExp)}
              <span className={`min-w-0 flex-1 truncate ${gitStatus ? 'text-fg-editor font-medium' : 'text-fg-editor'}`}>{entry.name}</span>
            </button>
            {!isDir && (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onOpenTab?.('files', `custos://file?path=${encodeURIComponent(entry.path)}`, entry.name, 'split', activeWorkspace!.id); }}
                className="rounded p-0.5 text-fg-muted opacity-0 group-hover:opacity-100 hover:bg-surface-3 hover:text-fg-editor transition cursor-pointer shrink-0"
                title="Open in split"
                aria-label={`Open ${entry.name} in split`}
              >
                <Columns2 className="size-3" />
              </button>
            )}
            {gitStatus && (
              <span className={`shrink-0 font-mono text-[9.5px] font-semibold ${gitStatus === 'A' || gitStatus === 'U' ? 'text-task-active' : 'text-task-blocked'}`}>
                {gitStatus}
              </span>
            )}
          </div>
          {depth < 4 && children.map((child) => renderTreeEntry(child, depth + 1))}
        </React.Fragment>
      );
    };
    return (
      <div className="space-y-2">
        {(dirSegments.length === 0 || filesMode === 'search') && (
          <HeaderBar title={activeWorkspace?.name || 'No workspace linked'} subtitle={dirLabel} />
        )}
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
            <CodingFilesToolbar
              mode={filesMode}
              onModeChange={(m) => { setFilesMode(m); if (m === 'search') setSearchFocusNonce((n) => n + 1); }}
              canMutate={Boolean(activeWorkspace)}
              onNewFile={() => { setFilesMode('tree'); setCrudAction({ kind: 'new_file', baseDir: relativeDir }); }}
              onNewFolder={() => { setFilesMode('tree'); setCrudAction({ kind: 'new_folder', baseDir: relativeDir }); }}
            />
            {crudAction && (
              <CodingFileCrudInlinePrompt
                workspaceId={activeWorkspace.id}
                action={crudAction}
                onCancel={() => setCrudAction(null)}
                onCompleted={async (opts) => {
                  const prevTarget = crudAction.kind === 'rename' ? crudAction.targetPath : '';
                  setCrudAction(null);
                  await Promise.all([refresh(), reloadExpandedDirs(activeWorkspace.id)]);
                  const openPath = opts?.createdFilePath || (opts?.renamedToPath && !opts.wasDir && activeOpenPath === prevTarget ? opts.renamedToPath : '');
                  if (openPath) onOpenTab?.('files', `custos://file?path=${encodeURIComponent(openPath)}`, openPath.split('/').pop() || openPath, 'primary', activeWorkspace.id);
                }}
              />
            )}
            {filesMode === 'search' ? (
              <CodingWorkspaceSearchView workspaceId={activeWorkspace.id} focusNonce={searchFocusNonce} onOpenTab={onOpenTab} />
            ) : (
              <>
                {dirSegments.length > 0 && (
                  <nav aria-label="Folder path" className="flex flex-wrap items-center gap-0.5 px-1 text-[10.5px] text-fg-muted">
                    <button type="button" onClick={() => setRelativeDir('')} className="rounded px-1 py-0.5 hover:bg-surface-2 hover:text-fg-editor transition cursor-pointer">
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
                            className={`max-w-[110px] truncate rounded px-1 py-0.5 transition cursor-pointer ${isLast ? 'font-medium text-fg-editor' : 'hover:bg-surface-2 hover:text-fg-editor'}`}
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
                    <button type="button" onClick={() => setFilter('')} aria-label="Clear file filter" className="absolute right-1.5 rounded p-0.5 text-fg-subtle hover:text-fg-editor cursor-pointer">
                      <X className="size-3" />
                    </button>
                  )}
                </div>
                <div className="flex flex-col gap-0.5">
                  {dirSegments.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setRelativeDir(dirSegments.slice(0, -1).join('/'))}
                      className="flex h-7 w-full items-center gap-1.5 rounded-md px-2 text-left text-[11px] text-fg-muted hover:bg-surface-2 hover:text-fg-editor transition cursor-pointer"
                      title="Up to parent folder"
                    >
                      <CornerLeftUp className="size-3 shrink-0" />
                      <span className="font-mono">..</span>
                    </button>
                  )}
                  {fileTreeTruncated && <Card><p role="status">Showing partial folder listing. Filter by name to narrow.</p></Card>}
                  {visible.map((entry) => renderTreeEntry(entry, 0))}
                  {visible.length === 0 && (
                    <Card icon={Folder}><p role="status">
                      {!hasCurrentData && loading ? 'Loading workspace files…' : filter.trim() ? 'No matching files.' : 'This folder is empty.'}
                    </p></Card>
                  )}
                </div>
              </>
            )}
          </>
        )}
      </div>
    );
  }

  // ── ENGINEERING: PRs, CI & CHECKS ──
  if (tabId === 'checks') {
    const hasGitRepo = activeWorkspace?.kind?.type === 'git';
    return (
      <div className="space-y-2.5">
        {hasGitRepo && <CodingGitHubSection workspace={activeWorkspace} initialBorder={false} />}
        {(!hasGitRepo || reviews.length > 0 || (!hasCurrentData && loading)) && (
          <div className={hasGitRepo ? 'border-t border-border-subtle pt-2.5 space-y-2' : 'space-y-2'}>
            <HeaderBar
              title={!hasCurrentData && loading ? 'Loading checks…' : reviews.length > 0 ? `${reviews.length} ${reviews.length === 1 ? 'check' : 'checks'}` : 'Checks'}
              subtitle={activeTask?.title || 'Proof & Evidence'}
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
                    <span className="truncate font-medium text-fg-editor">{r.reviewer || 'Verification check'}</span>
                    <span className={`shrink-0 font-mono text-[10px] ${r.status === 'approved' ? 'text-task-active' : 'text-task-blocked'}`}>
                      {r.status}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }


  return null;
};
