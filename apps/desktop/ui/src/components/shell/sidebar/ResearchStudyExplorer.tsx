import React from 'react';
import { useNavigate } from 'react-router-dom';
import { FlaskConical, FolderPlus, X } from 'lucide-react';
import { ResearchOwlIcon } from '@/components/workbenches/WorkbenchMascotIcon';
import { buildBossRoomRoute } from '@/architecture/bossNavigation';
import { CollapsibleSection } from '@/components/common/CollapsibleSection';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';
import type { WorkspaceDetectionResult } from '@/types/domain';

export interface ResearchStudyItem {
  path: string;
  name: string;
}

export interface ResearchStudyExplorerProps {
  studies: ResearchStudyItem[];
  activeStudyPath: string | null;
  researchDetection: WorkspaceDetectionResult | null;
  filterQuery?: string;
  onClearFilters?: () => void;
  handleOpenStudyFolder: () => void | Promise<void>;
  onSelectStudy: (path: string) => void;
  onCloseStudy: (path: string) => void;
}

export const ResearchStudyExplorer: React.FC<ResearchStudyExplorerProps> = ({
  studies,
  activeStudyPath,
  researchDetection,
  filterQuery = '',
  onClearFilters,
  handleOpenStudyFolder,
  onSelectStudy,
  onCloseStudy,
}) => {
  const navigate = useNavigate();

  if (studies.length === 0) {
    return (
      <div className="p-4 text-center space-y-3 rounded-2xl border border-border-subtle/80 bg-surface-1/70 my-1">
        <div className="mx-auto flex items-center justify-center">
          <ResearchOwlIcon className="size-12 drop-shadow-xs" />
        </div>
        <div className="space-y-1">
          <div className="text-fg-editor font-semibold text-xs">No research study opened</div>
          <div className="text-fg-subtle text-[11px] leading-relaxed">
            Open a study folder, scientific dataset, or experiment notebook.
          </div>
        </div>
        <button
          type="button"
          onClick={handleOpenStudyFolder}
          className="px-3 py-1.5 bg-workbench-accent text-on-accent text-xs rounded-lg transition font-medium cursor-pointer hover:opacity-90 flex items-center gap-1.5 mx-auto"
        >
          <FolderPlus className="size-3.5" />
          <span>Open Study Folder</span>
        </button>
      </div>
    );
  }

  const q = filterQuery.trim().toLowerCase();
  const visibleStudies = q
    ? studies.filter(
        (s) => s.name.toLowerCase().includes(q) || s.path.toLowerCase().includes(q)
      )
    : studies;

  if (visibleStudies.length === 0) {
    return (
      <div className="p-3 text-center space-y-2 rounded-xl border border-border-subtle/70 bg-surface-1/60 text-[11px] text-fg-muted">
        <div>No studies match “{filterQuery}”.</div>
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

  return (
    <div className="space-y-2.5">
      <CollapsibleSection
        title="Open Studies"
        count={visibleStudies.length}
        storageKey="custos.research.studies"
        bodyClassName="space-y-1.5"
      >
        {visibleStudies.map((study) => {
          const isActive = activeStudyPath === study.path;
          const displayName =
            isActive && researchDetection?.name ? researchDetection.name : study.name;
          return (
            <div
              key={study.path}
              role="button"
              tabIndex={0}
              data-sidebar-active={isActive ? 'true' : undefined}
              onClick={() => onSelectStudy(study.path)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectStudy(study.path);
                }
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                contextMenuService.open(
                  e.clientX,
                  e.clientY,
                  [
                    { id: 'open', label: 'Open Study', execute: () => onSelectStudy(study.path) },
                    {
                      id: 'hand-boss',
                      label: 'Hand Study to Boss…',
                      separatorBefore: true,
                      execute: () =>
                        navigate(
                          buildBossRoomRoute({
                            personaId: 'boss',
                            threadId: 'new',
                            prompt: `Coordinate research review for study "${displayName}" at ${study.path}`,
                          }),
                        ),
                    },
                    {
                      id: 'copy-path',
                      label: 'Copy Study Path',
                      separatorBefore: true,
                      execute: async () => {
                        if (navigator.clipboard?.writeText) {
                          await navigator.clipboard.writeText(study.path);
                        }
                      },
                    },
                    {
                      id: 'close-study',
                      label: 'Close Study',
                      separatorBefore: true,
                      execute: () => onCloseStudy(study.path),
                    },
                  ],
                  study,
                  e.currentTarget,
                );
              }}
              className={`group p-2.5 rounded-xl border transition cursor-pointer space-y-1.5 ${
                isActive
                  ? 'border-border-default border-l-2 border-l-workbench-accent bg-surface-2'
                  : 'border-border-subtle/80 bg-surface-1/70 hover:bg-surface-2/80'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <FlaskConical className={`size-3.5 shrink-0 ${isActive ? 'text-workbench-accent' : 'text-fg-muted'}`} />
                  <span className="font-semibold text-xs text-fg-editor truncate">{displayName}</span>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCloseStudy(study.path);
                  }}
                  title="Close study"
                  aria-label={`Close ${displayName}`}
                  className="p-0.5 rounded-md text-fg-subtle opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-fg-editor hover:bg-surface-3 transition cursor-pointer shrink-0"
                >
                  <X className="size-3" />
                </button>
              </div>

              <div className="text-[10px] text-fg-subtle font-mono truncate" title={study.path}>
                {study.path}
              </div>

              {isActive && (
                <div className="pt-1 border-t border-border-subtle/70 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      navigate(
                        buildBossRoomRoute({
                          personaId: 'boss',
                          prompt: `Coordinate research review for study "${displayName}" at ${study.path}`,
                        }),
                      );
                    }}
                    className="text-[10px] font-medium text-workbench-accent hover:underline cursor-pointer"
                  >
                    Hand to Boss…
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleOpenStudyFolder();
                    }}
                    className="text-[10px] text-fg-muted hover:text-fg-editor transition cursor-pointer"
                  >
                    + Add study
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </CollapsibleSection>
    </div>
  );
};
