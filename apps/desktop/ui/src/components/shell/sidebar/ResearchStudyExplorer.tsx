import React from 'react';
import { FlaskConical, FolderPlus } from 'lucide-react';
import type { WorkspaceDetectionResult } from '@/types/domain';

export interface ResearchStudyExplorerProps {
  researchPath: string | null;
  researchDetection: WorkspaceDetectionResult | null;
  handleOpenStudyFolder: () => void | Promise<void>;
}

export const ResearchStudyExplorer: React.FC<ResearchStudyExplorerProps> = ({
  researchPath,
  researchDetection,
  handleOpenStudyFolder,
}) => {
  if (!researchPath) {
    return (
      <div className="p-4 text-center space-y-3 border border-dashed border-border-subtle rounded-xl my-4">
        <FlaskConical className="size-7 text-fg-subtle mx-auto" />
        <div className="space-y-1">
          <div className="text-fg-editor font-medium text-xs">No research study opened</div>
          <div className="text-fg-subtle text-[11px] leading-relaxed">
            Open a study folder, scientific datasets, or experiment notebooks.
          </div>
        </div>
        <button
          type="button"
          onClick={handleOpenStudyFolder}
          className="px-3 py-1.5 bg-surface-2 hover:bg-surface-3 text-fg-editor border border-border-subtle text-xs rounded-lg transition font-medium cursor-pointer flex items-center gap-1.5 mx-auto"
        >
          <FolderPlus className="size-3.5" />
          <span>Open Study Folder (⌘O)</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="p-2.5 rounded-xl border border-border-subtle bg-surface-2/40 space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 min-w-0">
            <FlaskConical className="size-4 text-fg-muted shrink-0" />
            <span className="font-bold text-xs text-fg-editor truncate">
              {researchDetection?.name || researchPath.split('/').filter(Boolean).pop()}
            </span>
          </div>
          <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-surface-2 text-fg-muted border border-border-subtle">
            Study
          </span>
        </div>

        <div className="text-[10px] text-fg-subtle font-mono truncate" title={researchPath}>
          {researchPath}
        </div>

        <div className="pt-1.5 border-t border-border-subtle flex items-center justify-between">
          <span className="text-[10.5px] text-fg-muted">Study workspace ready</span>
          <button
            type="button"
            onClick={handleOpenStudyFolder}
            className="text-[10px] text-fg-muted hover:text-fg-editor transition underline cursor-pointer"
          >
            Switch study
          </button>
        </div>
      </div>
    </div>
  );
};
