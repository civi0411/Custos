import React from 'react';
import { Clock, FolderPlus, MoreHorizontal, Plus, Search, X } from 'lucide-react';
import { Tooltip } from '@/components/common';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';
import type { WorkbenchSidebarConfig } from './workbenchConfig';

export interface SidebarHeaderBarProps {
  activeWorkbench: string;
  config: WorkbenchSidebarConfig;
  filterQuery: string;
  setFilterQuery: (value: string) => void;
  filterActiveOnly: boolean;
  setFilterActiveOnly: (value: boolean) => void;
  isRecentOpen: boolean;
  setIsRecentOpen: (value: boolean) => void;
  hasActiveRecent: boolean;
  hasProjects: boolean;
  hiddenCount: number;
  onPrimaryAction: () => void;
  onToggleCollapseAll?: () => void;
  onRefresh: () => void;
  onShowAllHidden?: () => void;
}

export const SidebarHeaderBar: React.FC<SidebarHeaderBarProps> = ({
  activeWorkbench,
  config,
  filterQuery,
  setFilterQuery,
  filterActiveOnly,
  setFilterActiveOnly,
  isRecentOpen,
  setIsRecentOpen,
  hasActiveRecent,
  hasProjects,
  hiddenCount,
  onPrimaryAction,
  onToggleCollapseAll,
  onRefresh,
  onShowAllHidden,
}) => {
  const Icon = config.icon;
  const primaryTooltip =
    activeWorkbench === 'copilot'
      ? 'New Task'
      : activeWorkbench === 'research'
        ? 'Open Study Folder (⌘O)'
        : activeWorkbench === 'quant'
          ? 'Open Alpha Studio'
          : 'Open Project Folder (⌘O)';
  const PrimaryIcon = activeWorkbench === 'copilot' || activeWorkbench === 'quant' ? Plus : FolderPlus;

  const openMoreMenu = (e: React.MouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    contextMenuService.open(
      rect.left,
      rect.bottom + 4,
      [
        ...(activeWorkbench === 'engineering' && hasProjects && onToggleCollapseAll
          ? [{ id: 'collapse-all', label: 'Collapse / Expand All Repositories', execute: onToggleCollapseAll }]
          : []),
        { id: 'refresh', label: 'Refresh Registry', execute: onRefresh },
        ...(hiddenCount > 0 && onShowAllHidden
          ? [
              {
                id: 'show-hidden',
                label: `Show Hidden Projects (${hiddenCount})`,
                separatorBefore: true,
                execute: onShowAllHidden,
              },
            ]
          : []),
      ],
      null,
      e.currentTarget,
    );
  };

  return (
    <>
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border-subtle bg-canvas-subtle px-3">
        <div className="flex flex-1 items-center gap-1.5 font-semibold text-[12px] min-w-0 text-workbench-accent">
          <Icon className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{config.title}</span>
        </div>

        <div className="flex items-center gap-0.5 text-fg-muted shrink-0">
          <Tooltip content={primaryTooltip} position="bottom">
            <button
              type="button"
              onClick={onPrimaryAction}
              className="p-1 hover:text-fg-editor hover:bg-surface-2 rounded-md transition cursor-pointer"
              aria-label={primaryTooltip}
            >
              <PrimaryIcon className="size-3.5" />
            </button>
          </Tooltip>

          <Tooltip content="Recent Activity (Chats & Tasks)" position="bottom">
            <button
              type="button"
              onClick={() => setIsRecentOpen(!isRecentOpen)}
              className={`p-1 rounded-md transition cursor-pointer relative ${
                isRecentOpen
                  ? 'text-fg-editor bg-surface-2'
                  : 'text-fg-muted hover:text-fg-editor hover:bg-surface-2'
              }`}
              aria-label="Recent activity"
            >
              <Clock className="size-3.5" />
              {hasActiveRecent && (
                <span className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-task-active animate-pulse" />
              )}
            </button>
          </Tooltip>

          <Tooltip content="More sidebar options" position="bottom">
            <button
              type="button"
              onClick={openMoreMenu}
              className="p-1 hover:text-fg-editor hover:bg-surface-2 rounded-md transition cursor-pointer"
              aria-label="More sidebar options"
            >
              <MoreHorizontal className="size-3.5" />
            </button>
          </Tooltip>
        </div>
      </div>

      {/* Unified Search & Filter Bar across all 4 workbenches */}
      <div className="px-2.5 py-2 border-b border-border-subtle/80 shrink-0 space-y-1.5">
        <div className="relative flex items-center">
          <Search className="size-3 text-fg-subtle absolute left-2 pointer-events-none" />
          <input
            type="text"
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            placeholder={config.searchPlaceholder}
            className="w-full bg-surface-1/80 hover:bg-surface-2/70 focus:bg-surface-2 border border-border-subtle/80 focus:border-border-emphasis rounded-lg pl-6 pr-6 py-1 text-[11px] text-fg-editor placeholder-fg-subtle outline-none transition font-sans"
          />
          {filterQuery && (
            <button
              type="button"
              onClick={() => setFilterQuery('')}
              className="absolute right-1.5 text-fg-muted hover:text-fg-editor cursor-pointer"
              aria-label="Clear filter"
            >
              <X className="size-3" />
            </button>
          )}
        </div>

        <div className="flex items-center justify-between gap-1 text-[10.5px]">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setFilterActiveOnly(false)}
              className={`px-2 py-0.5 rounded-md transition cursor-pointer ${
                !filterActiveOnly
                  ? 'bg-surface-2 text-workbench-accent font-medium'
                  : 'text-fg-muted hover:text-fg-editor'
              }`}
            >
              {config.allLabel} ({config.allCount})
            </button>
            <button
              type="button"
              onClick={() => setFilterActiveOnly(true)}
              className={`px-2 py-0.5 rounded-md transition flex items-center gap-1 cursor-pointer ${
                filterActiveOnly
                  ? 'bg-surface-2 text-workbench-accent font-medium'
                  : 'text-fg-muted hover:text-fg-editor'
              }`}
            >
              <span className="size-1.5 rounded-full bg-workbench-accent" />
              <span>
                {config.activeLabel} ({config.activeCount})
              </span>
            </button>
          </div>
          {(filterQuery.trim() || filterActiveOnly) && (
            <button
              type="button"
              onClick={() => {
                setFilterQuery('');
                setFilterActiveOnly(false);
              }}
              className="text-[10px] text-workbench-accent hover:underline cursor-pointer shrink-0"
            >
              Clear
            </button>
          )}
        </div>
      </div>
    </>
  );
};
