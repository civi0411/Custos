import React from 'react';
import { FolderPlus } from 'lucide-react';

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
      <div className="px-2 py-4 text-center space-y-2 text-[11px] text-fg-muted">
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
      <div className="px-2 py-4 text-center space-y-2">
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
    <div className="px-2 py-4 text-center space-y-2">
      <div className="text-fg-editor font-medium text-[11.5px]">No project folder open</div>
      <div className="text-fg-subtle text-[10.5px] leading-relaxed">
        Use the welcome canvas to open or clone a repository.
      </div>
      <button
        type="button"
        onClick={onOpenFolder}
        className="px-2.5 py-1 border border-border-muted bg-surface-2 hover:bg-surface-3 text-fg-editor text-[11px] rounded-lg transition font-medium cursor-pointer inline-flex items-center gap-1.5"
      >
        <FolderPlus className="size-3" />
        <span>Open Folder</span>
      </button>
    </div>
  );
};
