import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Crosshair, Eye, EyeOff, FolderGit2 } from 'lucide-react';
import { Tooltip } from '@/components/common';

export interface HiddenProjectEntry {
  key: string;
  name: string;
}

export interface SidebarFooterBarProps {
  hiddenItems: HiddenProjectEntry[];
  onShowItem: (key: string) => void;
  onShowAll: () => void;
  onRevealCurrent?: () => void;
  canRevealCurrent?: boolean;
}

export const SidebarFooterBar: React.FC<SidebarFooterBarProps> = ({
  hiddenItems,
  onShowItem,
  onShowAll,
  onRevealCurrent,
  canRevealCurrent = false,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);

  if (hiddenItems.length === 0 && !canRevealCurrent) return null;

  return (
    <div className="shrink-0 border-t border-border-subtle/70 bg-canvas-subtle">
      {drawerOpen && (
        <div className="max-h-36 overflow-y-auto px-2 py-1.5 space-y-1 border-b border-border-subtle/70 bg-surface-1/50">
          <div className="flex items-center justify-between px-1 pb-0.5 text-[10px] text-fg-subtle">
            <span>Hidden from sidebar</span>
            <button
              type="button"
              onClick={onShowAll}
              className="text-workbench-accent hover:underline cursor-pointer"
            >
              Show all
            </button>
          </div>
          {hiddenItems.map((item) => (
            <div
              key={item.key}
              className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-surface-1/70 border border-border-subtle/70 text-[11px]"
            >
              <span className="flex items-center gap-1.5 min-w-0 text-fg-muted">
                <FolderGit2 className="size-3 shrink-0 text-fg-subtle" />
                <span className="truncate">{item.name}</span>
              </span>
              <button
                type="button"
                onClick={() => onShowItem(item.key)}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium text-fg-editor bg-surface-2 hover:bg-surface-3 transition cursor-pointer shrink-0"
              >
                <Eye className="size-2.5" />
                Show
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="flex h-7 items-center justify-between gap-2 px-2.5 text-[10.5px] text-fg-muted">
        {hiddenItems.length > 0 ? (
          <button
            type="button"
            onClick={() => setDrawerOpen((prev) => !prev)}
            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] text-fg-muted hover:text-fg-editor hover:bg-surface-2 transition cursor-pointer"
          >
            {drawerOpen ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
            <EyeOff className="size-3 text-fg-subtle" />
            <span>Hidden ({hiddenItems.length})</span>
          </button>
        ) : (
          <span />
        )}

        {onRevealCurrent && (
          <Tooltip
            content={canRevealCurrent ? 'Reveal active item in sidebar' : 'No active item to reveal'}
            position="top"
            align="end"
          >
            <button
              type="button"
              disabled={!canRevealCurrent}
              onClick={onRevealCurrent}
              aria-label="Reveal current workspace"
              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] text-fg-muted hover:text-fg-editor hover:bg-surface-2 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
            >
              <Crosshair className="size-3" />
              <span>Locate</span>
            </button>
          </Tooltip>
        )}
      </div>
    </div>
  );
};
