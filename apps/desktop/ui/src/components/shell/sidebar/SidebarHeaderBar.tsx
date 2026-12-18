import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Clock, FolderPlus, MoreHorizontal, Plus, Search, X } from 'lucide-react';
import { Tooltip } from '@/components/common';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';
import { formatKeyCombo } from '@/lib/utils';
import type { WorkbenchSidebarConfig } from './workbenchConfig';

import { emitAppEvent } from '@/lib/appEvents';
export interface SidebarHeaderBarProps {
  activeWorkbench: string;
  config: WorkbenchSidebarConfig;
  filterQuery: string;
  setFilterQuery: (value: string) => void;
  filterActiveOnly: boolean;
  setFilterActiveOnly: (value: boolean) => void;
  hasProjects: boolean;
  hiddenCount: number;
  onPrimaryAction: () => void;
  onOpenProjectModal?: () => void;
  onRemoveCurrentProject?: () => void;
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
  hasProjects,
  hiddenCount,
  onPrimaryAction,
  onOpenProjectModal,
  onRemoveCurrentProject,
  onToggleCollapseAll,
  onRefresh,
  onShowAllHidden,
}) => {
  const navigate = useNavigate();
  const Icon = config.icon;
  const openKey = formatKeyCombo({ ctrlOrCmd: true, key: 'O' });
  const primaryTooltip =
    activeWorkbench === 'copilot'
      ? 'New Task'
      : activeWorkbench === 'research'
        ? `Open Study Folder (${openKey})`
        : activeWorkbench === 'quant'
          ? 'Open Alpha Studio'
          : `Open Project Folder (${openKey})`;
  const PrimaryIcon = activeWorkbench === 'copilot' || activeWorkbench === 'quant' ? Plus : FolderPlus;

  const openMoreMenu = (e: React.MouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    contextMenuService.open(
      rect.left,
      rect.bottom + 4,
      [
        ...(activeWorkbench === 'engineering' && onOpenProjectModal
          ? [{ id: 'open-switch-proj', label: `Open / Switch Project… (${openKey})`, execute: onOpenProjectModal }]
          : []),
        ...(activeWorkbench === 'engineering' && hasProjects && onToggleCollapseAll
          ? [{ id: 'collapse-all', label: 'Collapse / Expand All Repositories', execute: onToggleCollapseAll }]
          : []),
        { id: 'refresh', label: 'Refresh', execute: onRefresh },
        {
          id: 'continuity-handoff',
          label: 'Hand Off / Export Capsule…',
          separatorBefore: true,
          execute: () => emitAppEvent('custos:open-continuity-handoff'),
        },
        {
          id: 'continuity-resume',
          label: 'Resume .cstb Capsule…',
          execute: () => emitAppEvent('custos:open-continuity-resume'),
        },
        ...(activeWorkbench === 'engineering' && hiddenCount > 0 && onShowAllHidden
          ? [
              {
                id: 'show-hidden',
                label: `Show Hidden Projects (${hiddenCount})`,
                separatorBefore: true,
                execute: onShowAllHidden,
              },
            ]
          : []),
        ...(activeWorkbench === 'engineering' && hasProjects && onRemoveCurrentProject
          ? [
              {
                id: 'remove-current-proj',
                label: 'Remove Current Project from Custos…',
                separatorBefore: true,
                execute: onRemoveCurrentProject,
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

          <Tooltip content="Recent Activity & Supervision" position="bottom">
            <button
              type="button"
              onClick={() => navigate('/dashboard')}
              className="p-1 hover:text-fg-editor hover:bg-surface-2 rounded-md transition cursor-pointer relative"
              aria-label="Recent activity"
            >
              <Clock className="size-3.5" />
              {config.activeCount > 0 && (
                <span className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-task-active" />
              )}
            </button>
          </Tooltip>

          <Tooltip content="More sidebar options" position="bottom" align="end">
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

      {/* Compact single-row Search + inline Active filter toggle */}
      <div className="px-2.5 py-2 border-b border-border-subtle/70 shrink-0 flex items-center gap-1.5">
        <div className="relative flex flex-1 min-w-0 items-center">
          <Search className="size-3 text-fg-subtle absolute left-2.5 pointer-events-none" />
          <input
            type="text"
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            placeholder={config.searchPlaceholder}
            className="w-full bg-surface-1/80 hover:bg-surface-2/70 focus:bg-surface-2 border border-border-subtle/80 focus:border-border-emphasis rounded-full pl-7 pr-6 py-1 text-[11px] text-fg-editor placeholder-fg-subtle outline-none focus-visible:ring-2 focus-visible:ring-focus-ring transition font-sans"
          />
          {filterQuery && (
            <button
              type="button"
              onClick={() => setFilterQuery('')}
              className="absolute right-2 text-fg-muted hover:text-fg-editor cursor-pointer"
              aria-label="Clear filter"
            >
              <X className="size-3" />
            </button>
          )}
        </div>

        {config.activeCount > 0 || filterActiveOnly ? (
          <Tooltip content={filterActiveOnly ? `Showing ${config.activeLabel} only (click for all)` : `Filter to ${config.activeLabel} (${config.activeCount})`} position="bottom">
            <button
              type="button"
              onClick={() => setFilterActiveOnly(!filterActiveOnly)}
              aria-pressed={filterActiveOnly}
              className={`shrink-0 inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10.5px] transition cursor-pointer border ${
                filterActiveOnly
                  ? 'border-workbench-accent/40 bg-workbench-accent/12 text-workbench-accent font-medium'
                  : 'border-border-subtle/80 bg-surface-1/70 text-fg-muted hover:text-fg-editor hover:bg-surface-2'
              }`}
            >
              <span className="size-1.5 rounded-full bg-workbench-accent" />
              <span className="tabular-nums">{config.activeCount}</span>
            </button>
          </Tooltip>
        ) : null}
      </div>
    </>
  );
};
