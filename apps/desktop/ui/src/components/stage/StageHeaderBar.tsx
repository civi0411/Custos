import React from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Crosshair,
  Download,
  Maximize2,
  Minimize2,
  Monitor,
  Smartphone,
  Tablet,
  X,
} from 'lucide-react';
import { artifactKindIcon } from '@/components/chat/artifacts/ArtifactChipCard';
import type { StageArtifact, StageDomainDescriptor } from '@/types/stage';
import { StageShelfMenu } from './StageShelfMenu';

export type StageViewMode = 'preview' | 'code' | 'diff' | 'lineage';
export type ViewportPreset = 'desktop' | 'tablet' | 'mobile';

interface StageHeaderBarProps {
  variant: 'dock' | 'canvas' | 'zen';
  shelf: StageArtifact[];
  shelfLoading: boolean;
  shelfError?: string | null;
  artifact: StageArtifact | null;
  sortedVersions: StageArtifact[];
  hasDiff: boolean;
  activeSessionId?: string | null;
  mode: StageViewMode;
  setMode: (mode: StageViewMode) => void;
  viewport: ViewportPreset;
  setViewport: (vp: ViewportPreset) => void;
  pickerOn: boolean;
  togglePicker: () => void;
  copied: boolean;
  zenOpen: boolean;
  resolvedDomain: { descriptor: StageDomainDescriptor } | null;
  onSelectArtifact: (item: StageArtifact) => void;
  onRefreshShelf: () => void;
  onSelectVersion: (version: number) => void;
  onCopy: () => void;
  onDownload: () => void;
  onToggleExpand: () => void;
  onClose?: () => void;
  compareActive?: boolean;
  onToggleCompare?: () => void;
  headerRef?: React.RefObject<HTMLDivElement | null>;
}

export const StageHeaderBar: React.FC<StageHeaderBarProps> = ({
  shelf,
  shelfLoading,
  shelfError,
  artifact,
  sortedVersions,
  hasDiff,
  activeSessionId,
  mode,
  setMode,
  viewport,
  setViewport,
  pickerOn,
  togglePicker,
  copied,
  zenOpen,
  onSelectArtifact,
  onRefreshShelf,
  onSelectVersion,
  onCopy,
  onDownload,
  onToggleExpand,
  onClose,
  compareActive,
  onToggleCompare,
  variant,
  headerRef,
}) => {
  const KindIcon = artifact ? artifactKindIcon(artifact.kind) : null;
  const currentIdx = artifact ? sortedVersions.findIndex((v) => v.version === artifact.version) : -1;
  const previousArtifact = currentIdx > 0 ? sortedVersions[currentIdx - 1] : null;

  return (
    <div
      ref={headerRef}
      tabIndex={-1}
      className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border-subtle bg-surface-1/90 px-2.5 outline-none"
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <StageShelfMenu
          shelf={shelf}
          activeArtifactId={artifact?.artifactId}
          activeTaskId={artifact?.taskId}
          activeSessionId={activeSessionId || undefined}
          loading={shelfLoading}
          error={shelfError}
          onSelect={onSelectArtifact}
          onRefresh={onRefreshShelf}
        />
        {artifact && KindIcon && (
          <>
            <KindIcon className="ml-1 size-3.5 shrink-0 text-workbench-accent" />
            <span className="truncate text-[12px] font-semibold text-fg-editor" title={artifact.title}>
              {artifact.title}
            </span>
            {sortedVersions.length > 1 && (
            <div className="ml-1 flex items-center rounded border border-border-subtle bg-surface-0 text-[10.5px] font-mono">
              <button
                type="button"
                disabled={currentIdx <= 0}
                onClick={() => previousArtifact && onSelectVersion(previousArtifact.version)}
                className="px-1 py-0.5 text-fg-muted hover:text-fg-editor disabled:opacity-30 cursor-pointer"
                title="Previous version"
              >
                <ChevronLeft className="size-3" />
              </button>
              <span className="px-1 text-fg-editor">
                v{artifact.version}/{sortedVersions.length}
              </span>
              <button
                type="button"
                disabled={currentIdx < 0 || currentIdx >= sortedVersions.length - 1}
                onClick={() => {
                  const next = sortedVersions[currentIdx + 1];
                  if (next) onSelectVersion(next.version);
                }}
                className="px-1 py-0.5 text-fg-muted hover:text-fg-editor disabled:opacity-30 cursor-pointer"
                title="Next version"
              >
                <ChevronRight className="size-3" />
              </button>
              {onToggleCompare && (
                <button
                  type="button"
                  onClick={onToggleCompare}
                  aria-pressed={Boolean(compareActive)}
                  className={`border-l border-border-subtle px-1.5 py-0.5 text-[10px] font-sans cursor-pointer ${
                    compareActive ? 'bg-workbench-accent/20 text-workbench-accent font-medium' : 'text-fg-muted hover:text-fg-editor'
                  }`}
                  title="Compare side-by-side with previous version"
                >
                  Compare
                </button>
              )}
            </div>
            )}
          </>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {artifact && (
          <div className="mr-1 flex rounded border border-border-subtle bg-surface-0 p-0.5 text-[10.5px]">
            {(['preview', 'code', 'diff', 'lineage'] as StageViewMode[]).map((tabMode) => {
              if (tabMode === 'diff' && !hasDiff) return null;
              return (
                <button
                  key={tabMode}
                  type="button"
                  onClick={() => setMode(tabMode)}
                  className={`rounded px-1.5 py-0.5 capitalize transition cursor-pointer ${
                    mode === tabMode
                      ? 'bg-workbench-accent/20 font-medium text-workbench-accent'
                      : 'text-fg-muted hover:text-fg-editor'
                  }`}
                >
                  {tabMode}
                </button>
              );
            })}
          </div>
        )}

        {artifact && mode === 'preview' && (artifact.kind === 'html' || artifact.kind === 'react') && (
          <div className="hidden sm:flex items-center gap-0.5 rounded border border-border-subtle bg-surface-0 p-0.5 mr-1">
            <button
              type="button"
              onClick={togglePicker}
              title="Point & Steer: click an element in preview to edit it"
              aria-pressed={pickerOn}
              className={`rounded p-1 cursor-pointer ${
                pickerOn ? 'bg-workbench-accent text-on-accent' : 'text-fg-muted hover:text-fg-editor'
              }`}
            >
              <Crosshair className="size-3" />
            </button>
            <span className="mx-0.5 h-3 w-px bg-border-subtle" />
            {(
              [
                { id: 'mobile', Icon: Smartphone, label: 'Mobile (375px)' },
                { id: 'tablet', Icon: Tablet, label: 'Tablet (768px)' },
                { id: 'desktop', Icon: Monitor, label: 'Desktop (100%)' },
              ] as const
            ).map(({ id, Icon, label }) => (
              <button
                key={id}
                type="button"
                onClick={() => setViewport(id)}
                title={label}
                className={`rounded p-1 cursor-pointer ${
                  viewport === id ? 'bg-surface-2 text-workbench-accent' : 'text-fg-muted hover:text-fg-editor'
                }`}
              >
                <Icon className="size-3" />
              </button>
            ))}
          </div>
        )}

        {artifact && (
          <>
            <button
              type="button"
              onClick={onCopy}
              className="rounded p-1 text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
              title="Copy content"
            >
              {copied ? <Check className="size-3.5 text-emerald-500" /> : <Copy className="size-3.5" />}
            </button>
            <button
              type="button"
              onClick={onDownload}
              className="rounded p-1 text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
              title="Download artifact"
            >
              <Download className="size-3.5" />
            </button>
          </>
        )}

        <button
          type="button"
          onClick={onToggleExpand}
          className="rounded p-1 text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
          title={zenOpen ? 'Exit Zen Stage (Esc)' : 'Expand Stage'}
        >
          {zenOpen ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
        </button>
        {(variant === 'zen' || Boolean(onClose)) && (
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
            aria-label="Close Stage"
            title="Close Stage"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>
    </div>
  );
};
