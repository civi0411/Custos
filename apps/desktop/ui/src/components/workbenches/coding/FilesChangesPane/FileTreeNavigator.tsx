import React from 'react';
import {
  Folder,
  FolderOpen,
  FolderTree,
  Filter,
  RefreshCw,
  PanelLeftClose,
  Search,
  ChevronRight,
  ChevronDown,
} from 'lucide-react';
import type { ExecutionWorkspace, WorkspaceDiffEntry, WorkspaceFileEntry } from '@/types/domain';
import { type TreeNode, getFileIcon } from './types';

export interface FileTreeNavigatorProps {
  fileEntries: WorkspaceFileEntry[];
  changedFilesMap: Map<string, WorkspaceDiffEntry>;
  folderChangeCounts: Map<string, number>;
  selectedPath: string | null;
  onSelectPath: (path: string) => void;
  loading: boolean;
  onRefresh: () => void;
  onClose: () => void;
  onlyChanged: boolean;
  setOnlyChanged: React.Dispatch<React.SetStateAction<boolean>>;
  filterQuery: string;
  setFilterQuery: (query: string) => void;
  expandedDirs: Set<string>;
  toggleDir: (dirPath: string) => void;
  treeRoot: TreeNode;
  workspaces: ExecutionWorkspace[];
  selectedWorkspaceId: string;
  onSelectWorkspace: (workspaceId: string) => void;
}

export const FileTreeNavigator: React.FC<FileTreeNavigatorProps> = ({
  fileEntries,
  changedFilesMap,
  folderChangeCounts,
  selectedPath,
  onSelectPath,
  loading,
  onRefresh,
  onClose,
  onlyChanged,
  setOnlyChanged,
  filterQuery,
  setFilterQuery,
  expandedDirs,
  toggleDir,
  treeRoot,
  workspaces,
  selectedWorkspaceId,
  onSelectWorkspace,
}) => {
  const renderTree = (node: TreeNode, depth = 0): React.ReactNode => {
    const isExpanded = expandedDirs.has(node.path);
    const hasDiff = changedFilesMap.get(node.path);
    const isSelected = selectedPath === node.path;
    const folderChangeCount = node.isDir ? folderChangeCounts.get(node.path) || 0 : 0;

    const sortedChildren = Array.from(node.children.values()).sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    // Root container directly renders its children
    if (node.path === '') {
      return (
        <div className="space-y-0.5">
          {sortedChildren.map((child) => renderTree(child, 0))}
        </div>
      );
    }

    if (node.isDir) {
      if (onlyChanged && folderChangeCount === 0) {
        return null;
      }

      return (
        <div key={node.path}>
          <button
            type="button"
            aria-expanded={isExpanded}
            onClick={() => toggleDir(node.path)}
            style={{ paddingLeft: `${depth * 12 + 6}px` }}
            className="flex w-full items-center justify-between py-1 px-1.5 text-left text-xs transition-colors rounded cursor-pointer select-none text-[var(--color-fg-muted)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-editor-fg)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent group"
          >
            <div className="flex items-center gap-1.5 min-w-0 pr-2">
              <span className="p-0.5 text-[var(--color-fg-subtle)]">
                {isExpanded ? (
                  <ChevronDown className="h-3 w-3" />
                ) : (
                  <ChevronRight className="h-3 w-3" />
                )}
              </span>
              {isExpanded ? (
                <FolderOpen className="h-3.5 w-3.5 shrink-0 text-fg-muted" />
              ) : (
                <Folder className="h-3.5 w-3.5 shrink-0 text-fg-subtle" />
              )}
              <span className="truncate">{node.name}</span>
            </div>
            {folderChangeCount > 0 && (
              <span className="text-[10px] font-mono font-medium text-fg-muted mr-1">
                {folderChangeCount}
              </span>
            )}
          </button>
          {isExpanded && (
            <div>
              {sortedChildren.map((child) => renderTree(child, depth + 1))}
            </div>
          )}
        </div>
      );
    }

    // Git Status coloring matching standard IDEs:
    let nameColorClass = 'text-[var(--color-editor-fg)]';
    let statusLetter = '';
    let statusColor = '';

    if (hasDiff) {
      if (hasDiff.status === 'added' || hasDiff.status === '??') {
        nameColorClass = 'text-fg-editor font-medium';
        statusLetter = hasDiff.status === '??' ? 'U' : 'A';
        statusColor = 'text-fg-muted';
      } else if (hasDiff.status === 'deleted') {
        nameColorClass = 'text-fg-subtle line-through';
        statusLetter = 'D';
        statusColor = 'text-fg-subtle';
      } else {
        nameColorClass = 'text-fg-editor font-medium';
        statusLetter = 'M';
        statusColor = 'text-fg-muted';
      }
    }

    return (
      <div
        key={node.path}
        role="button"
        tabIndex={0}
        onClick={() => onSelectPath(node.path)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelectPath(node.path);
          }
        }}
        style={{ paddingLeft: `${depth * 12 + 18}px` }}
        className={`flex w-full items-center justify-between py-1 px-1.5 text-left text-xs transition-colors rounded cursor-pointer select-none group ${
          isSelected
            ? 'bg-[var(--color-surface-2)] text-[var(--color-editor-fg)]'
            : 'hover:bg-[var(--color-surface-1)]'
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0 pr-2">
          {getFileIcon(node.name)}
          <span className={`truncate ${nameColorClass}`}>{node.name}</span>
        </div>
        {statusLetter && (
          <span className={`mr-1 shrink-0 font-mono text-[10px] font-bold ${statusColor}`}>
            {statusLetter}
          </span>
        )}
      </div>
    );
  };

  return (
    <div className="wb-master w-60 shrink-0 border-r border-[var(--color-border-subtle)] flex flex-col bg-[var(--color-surface-1)]/30 z-10 transition-all">
      {/* Explorer Header */}
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-[var(--color-border-subtle)] px-2.5 bg-[var(--color-surface-1)]/50">
        <div className="flex items-center gap-1.5 truncate">
          <FolderTree className="h-3.5 w-3.5 text-fg-muted shrink-0" />
          <span className="text-xs font-semibold text-[var(--color-editor-fg)] truncate">
            Files Navigator
          </span>
          {changedFilesMap.size > 0 && (
            <span className="text-[10px] font-mono text-fg-muted font-medium">
              ({changedFilesMap.size})
            </span>
          )}
        </div>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => setOnlyChanged((prev) => !prev)}
            className={`px-1.5 py-0.5 rounded text-[10px] font-medium transition flex items-center gap-1 ${
              onlyChanged
                ? 'bg-surface-2 text-fg-editor border border-border-subtle'
                : 'text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)] hover:bg-[var(--color-surface-2)]'
            }`}
            title={onlyChanged ? 'Show all files' : 'Show only changed files'}
          >
            <Filter className="h-3 w-3" />
            <span>{onlyChanged ? 'Changed' : 'All'}</span>
          </button>
          <button
            type="button"
            onClick={onRefresh}
            className="p-1 rounded text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)] hover:bg-[var(--color-surface-2)] transition"
            title="Refresh files"
          >
            <RefreshCw className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)] hover:bg-[var(--color-surface-2)] transition"
            title="Close files navigator"
          >
            <PanelLeftClose className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {workspaces.length > 1 && (
        <div className="border-b border-[var(--color-border-subtle)] px-2 py-1.5">
          <label htmlFor="files-workspace-select" className="sr-only">Files workspace</label>
          <select
            id="files-workspace-select"
            aria-label="Files workspace"
            value={selectedWorkspaceId}
            onChange={(event) => onSelectWorkspace(event.target.value)}
            className="w-full min-w-0 rounded border border-[var(--color-border-subtle)] bg-[var(--color-surface-1)] px-2 py-1.5 text-xs text-[var(--color-editor-fg)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
          >
            {workspaces.map((workspace) => (
              <option key={workspace.id} value={workspace.id}>
                {workspace.name}{workspace.kind.type === 'git' ? ` · ${workspace.kind.branch}` : ''}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Filter Box */}
      <div className="p-1.5 border-b border-[var(--color-border-subtle)]">
        <div className="relative">
          <Search className="absolute left-2 top-1.5 h-3 w-3 text-[var(--color-fg-subtle)]" />
          <input
            type="text"
            placeholder="Filter files..."
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            className="w-full rounded border border-[var(--color-border-subtle)] bg-[var(--color-surface-1)] pl-6 pr-2 py-0.5 text-xs text-[var(--color-editor-fg)] focus:outline-none focus:border-border-subtle"
          />
        </div>
      </div>

      {/* Tree */}
      <div className="flex-1 overflow-y-auto p-1 font-mono text-xs">
        {renderTree(treeRoot)}
        {fileEntries.length === 0 && !loading && (
          <div className="p-4 text-center text-xs text-[var(--color-fg-subtle)]">
            No files found.
          </div>
        )}
      </div>
    </div>
  );
};
