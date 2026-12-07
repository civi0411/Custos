import React from 'react';
import { FolderPlus } from 'lucide-react';
import { CodingOwlIcon } from '@/components/workbenches/WorkbenchMascotIcon';

export interface EngineeringTreeEmptyStateProps {
  hasActiveFilter: boolean;
  hiddenCount: number;
  onClearFilters?: () => void;
  onShowAllHidden?: () => void;
  onOpenFolder: () => void | Promise<void>;
}

export const EngineeringTreeEmptyState: React.FC<EngineeringTreeEmptyStateProps> = ({
  hasActiveFilter,
  hiddenCount,
  onClearFilters,
  onShowAllHidden,
  onOpenFolder,
}) => {
  if (hasActiveFilter) {
    return (
      <div className="p-3 text-center space-y-2 rounded-xl border border-border-subtle/70 bg-surface-1/60 text-[11px] text-fg-muted my-1">
        <div>No workspaces match the current filter.</div>
        {onClearFilters && (
          <button
            type="button"
            onClick={onClearFilters}
            className="text-workbench-accent hover:underline font-medium cursor-pointer"
          >
            Clear filters
          </button>
        )}
      </div>
    );
  }
  if (hiddenCount > 0) {
    return (
      <div className="p-4 text-center space-y-2.5 rounded-2xl border border-border-subtle/80 bg-surface-1/70 my-1">
        <div className="text-xs font-medium text-fg-editor">All projects are hidden</div>
        <div className="text-[11px] text-fg-subtle">
          Restore a project from Hidden below or open a new folder.
        </div>
        <div className="flex items-center justify-center gap-2">
          {onShowAllHidden && (
            <button
              type="button"
              onClick={onShowAllHidden}
              className="px-3 py-1.5 bg-workbench-accent text-on-accent text-xs rounded-lg font-medium hover:opacity-90 transition cursor-pointer"
            >
              Show Hidden ({hiddenCount})
            </button>
          )}
        </div>
      </div>
    );
  }
  return (
    <div className="p-4 text-center space-y-3 rounded-2xl border border-border-subtle/80 bg-surface-1/70 my-1">
      <div className="mx-auto flex items-center justify-center">
        <CodingOwlIcon className="size-12 drop-shadow-xs" />
      </div>
      <div className="space-y-1">
        <div className="text-fg-editor font-semibold text-xs">No projects open yet</div>
        <div className="text-fg-subtle text-[11px] leading-relaxed">
          Open a Git repository or folder to manage worktrees and agent runs.
        </div>
      </div>
      <button
        type="button"
        onClick={onOpenFolder}
        className="px-3 py-1.5 bg-workbench-accent text-on-accent text-xs rounded-lg transition font-medium cursor-pointer hover:opacity-90 inline-flex items-center gap-1.5"
      >
        <FolderPlus className="size-3.5" />
        <span>Open Project Folder</span>
      </button>
    </div>
  );
};
