import React, { useMemo, useState } from 'react';
import {
  ChevronUp,
  ChevronDown,
  Plus,
  Minus,
  Trash2,
  Copy,
  Check,
  MoreHorizontal,
  PanelLeft,
  PanelLeftClose,
  MessageSquarePlus,
} from 'lucide-react';
import type { WorkspaceDiffEntry, WorkspaceFileDiff, WorkspaceFileContent } from '@/types/domain';
import { GhostDismissButton } from '@/components/common/SecuritySurface';
import { DiffReviewBlameBar } from './DiffReviewBlameBar';
import { parseUnifiedDiff } from '@/lib/unifiedDiff';
import { getFileIcon } from './types';

export interface DiffLineAnnotation {
  id: string;
  filePath: string;
  startLine: number;
  endLine: number;
  linePreview: string;
  comment: string;
  orphanedAtTurn?: string;
  status?: 'draft' | 'sent_to_agent' | 'updated_verify' | 'pending' | 'human_resolved';
}

export function formatDiffAnnotationBatch(annotations: DiffLineAnnotation[]): string {
  return [
    `Inline Diff Review Batch (${annotations.length} notes):`,
    ...annotations.map(
      (a, i) =>
        `${i + 1}. ${a.filePath}:${a.startLine}${a.endLine !== a.startLine ? `-${a.endLine}` : ''} (${a.linePreview.trim().slice(0, 80)})\n   Note: ${a.comment}`
    ),
  ].join('\n');
}

export interface DiffViewerCanvasProps {
  selectedPath: string;
  isExplorerOpen?: boolean;
  onToggleExplorer?: () => void;
  currentDiffEntry?: WorkspaceDiffEntry;
  fileContent: WorkspaceFileContent | null;
  fileDiff: WorkspaceFileDiff;
  fileViewMode: 'content' | 'diff';
  onSetFileViewMode: (mode: 'content' | 'diff') => void;
  diffStats: { added: number; deleted: number } | null;
  changedFileList: WorkspaceDiffEntry[];
  currentDiffIndex: number;
  onPrevDiff: () => void;
  onNextDiff: () => void;
  actionInProgress: string | null;
  onPrimaryAction: () => void;
  onDiscardCurrent: () => void;
  onCopyPath: () => void;
  copied: boolean;
  annotations?: DiffLineAnnotation[];
  onAddAnnotation?: (annotation: Omit<DiffLineAnnotation, 'id'>) => void;
  onRemoveAnnotation?: (id: string) => void;
  onResolveAnnotation?: (id: string) => void;
  onSendAnnotationBatch?: () => void;
  onClearAnnotations?: () => void;
  sendingAnnotations?: boolean;
  workspaceRoot?: string;
  onShowToast?: (msg: string) => void;
}

export const DiffViewerCanvas: React.FC<DiffViewerCanvasProps> = ({
  selectedPath,
  isExplorerOpen,
  onToggleExplorer,
  currentDiffEntry,
  fileContent,
  fileDiff,
  fileViewMode,
  onSetFileViewMode,
  diffStats,
  changedFileList,
  currentDiffIndex,
  onPrevDiff,
  onNextDiff,
  actionInProgress,
  onPrimaryAction,
  onDiscardCurrent,
  onCopyPath,
  copied,
  annotations = [],
  onAddAnnotation,
  onRemoveAnnotation,
  onResolveAnnotation,
  onSendAnnotationBatch,
  onClearAnnotations,
  sendingAnnotations = false,
  workspaceRoot,
  onShowToast,
}) => {
  const [draftLine, setDraftLine] = useState<{ lineNum: number; endLine?: number; preview: string } | null>(null);
  const [selectedLine, setSelectedLine] = useState<number | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const parsedLines = useMemo(() => parseUnifiedDiff(fileDiff.diff || ''), [fileDiff.diff]);
  const [draftComment, setDraftComment] = useState('');
  const containerRef = React.useRef<HTMLDivElement>(null);
  const fileAnnotations = annotations.filter((a) => a.filePath === selectedPath);
  return (
    <>
      {/* Diff Header */}
      <div className="flex min-h-9 shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-1.5 border-b border-[var(--color-border-subtle)] px-3 py-1.5 text-xs bg-[var(--color-surface-1)]/40 font-mono">
        <div className="flex min-w-0 flex-1 items-center gap-2 text-[11px] text-[var(--color-fg-muted)]">
          {onToggleExplorer && (
            <>
              <button
                type="button"
                onClick={onToggleExplorer}
                className={`inline-flex size-6 items-center justify-center rounded transition mr-0.5 ${
                  isExplorerOpen
                    ? 'bg-[var(--color-surface-2)] text-[var(--color-editor-fg)]'
                    : 'text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)] hover:bg-[var(--color-surface-2)]'
                }`}
                aria-label={isExplorerOpen ? 'Hide Files Navigator' : 'Show Files Navigator'}
                title={isExplorerOpen ? 'Hide Files Navigator' : 'Show Files Navigator'}
              >
                {isExplorerOpen ? <PanelLeftClose className="h-3.5 w-3.5" /> : <PanelLeft className="h-3.5 w-3.5" />}
              </button>
              <span className="text-[var(--color-border-subtle)]">|</span>
            </>
          )}
          {getFileIcon(selectedPath)}
          <span className="text-[var(--color-editor-fg)] font-semibold truncate">{selectedPath}</span>
          {currentDiffEntry && (
            <span className="shrink-0 text-[10px] font-mono text-fg-muted">
              {currentDiffEntry.is_staged ? '• Staged' : '• Modified'}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* View Mode Toggle */}
          {fileContent && (
            <div className="flex items-center rounded bg-[var(--color-surface-2)] p-0.5 border border-[var(--color-border-subtle)] text-[10px] mr-1">
              <button
                type="button"
                aria-pressed={fileViewMode === 'diff'}
                onClick={() => onSetFileViewMode('diff')}
                className={`px-2 py-0.5 rounded transition cursor-pointer ${
                  fileViewMode === 'diff'
                    ? 'bg-[var(--color-surface-1)] text-[var(--color-editor-fg)] shadow-xs font-semibold'
                    : 'text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)]'
                }`}
              >
                Git Diff
              </button>
              <button
                type="button"
                aria-pressed={fileViewMode === 'content'}
                onClick={() => onSetFileViewMode('content')}
                className={`px-2 py-0.5 rounded transition cursor-pointer ${
                  fileViewMode === 'content'
                    ? 'bg-[var(--color-surface-1)] text-[var(--color-editor-fg)] shadow-xs font-semibold'
                    : 'text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)]'
                }`}
              >
                Code Details
              </button>
            </div>
          )}

          {diffStats && (
            <span className="flex items-center gap-1 font-mono text-[10px] px-1.5 py-0.5 rounded bg-[var(--color-surface-2)] border border-[var(--color-border-subtle)] mr-0.5">
              <span className="text-task-active font-semibold font-mono">+{diffStats.added}</span>
              <span className="text-task-failed font-semibold font-mono">-{diffStats.deleted}</span>
            </span>
          )}

          {changedFileList.length > 1 && (
            <div className="flex items-center gap-0.5 px-1 py-0.5 rounded bg-[var(--color-surface-2)] border border-[var(--color-border-subtle)] text-[10px] text-[var(--color-fg-muted)] mr-0.5">
              <button
                type="button"
                onClick={onPrevDiff}
                className="inline-flex size-6 items-center justify-center rounded hover:text-[var(--color-editor-fg)] hover:bg-surface-1 transition"
                aria-label="Previous changed file"
                title="Previous changed file"
              >
                <ChevronUp className="h-3 w-3" />
              </button>
              <span className="font-mono text-[10px] px-1 select-none">
                {currentDiffIndex >= 0 ? currentDiffIndex + 1 : 1}/{changedFileList.length}
              </span>
              <button
                type="button"
                onClick={onNextDiff}
                className="inline-flex size-6 items-center justify-center rounded hover:text-[var(--color-editor-fg)] hover:bg-surface-1 transition"
                aria-label="Next changed file"
                title="Next changed file"
              >
                <ChevronDown className="h-3 w-3" />
              </button>
            </div>
          )}

          {currentDiffEntry && (
            <button
              type="button"
              disabled={!!actionInProgress}
              onClick={onPrimaryAction}
              className={`flex items-center gap-1 px-2 py-1 rounded text-[10px] transition disabled:opacity-50 cursor-pointer ${
                currentDiffEntry.is_staged
                  ? 'border border-border-subtle bg-surface-2/60 text-fg-editor hover:bg-surface-2 font-medium'
                  : 'bg-workbench-accent text-on-accent hover:opacity-90 font-semibold'
              }`}
            >
              {currentDiffEntry.is_staged ? (
                <>
                  <Minus className="h-2.5 w-2.5" />
                  <span>Unstage</span>
                </>
              ) : (
                <>
                  <Plus className="h-2.5 w-2.5" />
                  <span>Stage</span>
                </>
              )}
            </button>
          )}

          <div className="relative">
            <button
              type="button"
              onClick={() => setMoreOpen((v) => !v)}
              aria-label="More diff actions"
              aria-expanded={moreOpen}
              className="inline-flex size-6 items-center justify-center rounded text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)] hover:bg-[var(--color-surface-2)] transition cursor-pointer"
            >
              <MoreHorizontal className="h-3.5 w-3.5" />
            </button>
            {moreOpen && (
              <div className="absolute right-0 top-full mt-1 z-40 min-w-[165px] rounded-lg border border-border-default bg-surface-1 p-1 shadow-xl text-[11px] font-sans">
                <button
                  type="button"
                  onClick={() => { setMoreOpen(false); onCopyPath(); }}
                  className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-fg-editor hover:bg-surface-2 cursor-pointer"
                >
                  {copied ? <Check className="h-3 w-3 text-task-active" /> : <Copy className="h-3 w-3" />}
                  <span>{copied ? 'Copied' : 'Copy file path'}</span>
                </button>
                {currentDiffEntry && (
                  <button
                    type="button"
                    disabled={!!actionInProgress}
                    onClick={() => { setMoreOpen(false); onDiscardCurrent(); }}
                    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-task-failed hover:bg-surface-2 disabled:opacity-50 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>Discard changes</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Unified Delta Review Bar: Semantic Units, Agent Blame, Queued Notes & Isolated Subthread */}
      <DiffReviewBlameBar
        selectedPath={selectedPath}
        unifiedDiff={fileDiff.diff || ''}
        workspaceRoot={workspaceRoot}
        activeLine={draftLine?.lineNum ?? selectedLine}
        queuedNotesCount={annotations.length}
        sendingNotes={sendingAnnotations}
        onSendQueuedNotes={onSendAnnotationBatch}
        onClearQueuedNotes={onClearAnnotations}
        onJumpToLine={(line) => {
          setSelectedLine(line);
          const el = containerRef.current?.querySelector(`[data-diff-line="${line}"]`);
          el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }}
        onShowToast={onShowToast}
      />

      {/* Diff Viewer Body */}
      <div ref={containerRef} className="flex-1 overflow-auto p-3 font-mono text-xs">
        <div className="space-y-0.5">
          {parsedLines.length > 0 ? (
            parsedLines.map(({ idx, raw: line, kind, fileLine }) => {
              const lineNum = fileLine;
              const lineNotes = lineNum != null && kind !== 'del' ? fileAnnotations.filter((a) => a.startLine === lineNum) : [];

              let lineClass = 'text-[var(--color-fg-muted)]';
              let bgClass = '';
              if (kind === 'add') {
                lineClass = 'text-task-active';
                bgClass = 'bg-task-active/10';
              } else if (kind === 'del') {
                lineClass = 'text-task-failed';
                bgClass = 'bg-task-failed/10';
              } else if (kind === 'hunk') {
                lineClass = 'text-task-done font-semibold';
                bgClass = 'bg-task-done/5';
              }

              return (
                <div key={idx} data-diff-line={lineNum ?? undefined}>
                  <div
                    className={`group flex items-start px-2 py-0.5 whitespace-pre rounded-xs ${lineClass} ${bgClass} ${
                      kind === 'add'
                        ? 'border-l-2 border-l-task-active/80'
                        : kind === 'del'
                          ? 'border-l-2 border-l-task-failed/80'
                          : selectedLine != null && lineNum === selectedLine
                            ? 'border-l-2 border-l-workbench-accent ring-1 ring-workbench-accent/50'
                            : 'border-l-2 border-l-transparent'
                    }`}
                  >
                    <button
                      type="button"
                      disabled={lineNum == null}
                      onClick={(e) => {
                        if (lineNum == null) return;
                        const anchorStart = e.shiftKey && selectedLine != null ? Math.min(selectedLine, lineNum) : lineNum;
                        const anchorEnd = e.shiftKey && selectedLine != null ? Math.max(selectedLine, lineNum) : lineNum;
                        setSelectedLine(lineNum);
                        if (!onAddAnnotation) return;
                        setDraftLine({ lineNum: anchorStart, endLine: anchorEnd, preview: line });
                        setDraftComment('');
                      }}
                      className="w-10 shrink-0 select-none text-[10px] text-[var(--color-fg-subtle)] hover:text-fg-editor text-right pr-2 cursor-pointer disabled:cursor-default disabled:opacity-40"
                      title={lineNum != null ? (onAddAnnotation ? `Click or Shift+Click gutter line ${lineNum}` : `Inspect line ${lineNum}`) : undefined}
                    >
                      <span className={onAddAnnotation && lineNum != null ? 'group-hover:hidden' : ''}>{lineNum ?? ''}</span>
                      {onAddAnnotation && lineNum != null && (
                        <MessageSquarePlus className="hidden group-hover:inline h-3 w-3 text-fg-editor" />
                      )}
                    </button>
                    <span>{line}</span>
                  </div>

                  {lineNotes.map((note) => (
                    <div
                      key={note.id}
                      className="ml-10 my-1 flex items-center justify-between gap-2 px-2.5 py-1 rounded bg-[var(--color-surface-2)] border border-[var(--color-border-default)] text-[11px] font-sans text-[var(--color-editor-fg)]"
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        {note.orphanedAtTurn != null && (
                          <span className="shrink-0 rounded bg-task-blocked/20 px-1 py-0.5 text-[9px] font-mono text-task-blocked">
                            orphaned@{note.orphanedAtTurn}
                          </span>
                        )}
                        {note.status && note.status !== 'draft' && (
                          <span className={`shrink-0 rounded px-1 py-0.5 text-[9px] font-mono ${
                            note.status === 'human_resolved'
                              ? 'bg-task-active/15 text-task-active'
                              : note.status === 'updated_verify'
                                ? 'bg-workbench-accent/15 text-workbench-accent'
                                : 'bg-surface-3 text-fg-muted'
                          }`}>
                            {note.status === 'sent_to_agent'
                              ? 'SentToAgent'
                              : note.status === 'updated_verify'
                                ? 'Updated — Verify'
                                : note.status === 'human_resolved'
                                  ? 'Human Resolved'
                                  : 'Pending'}
                          </span>
                        )}
                        <span className="truncate">{note.comment}</span>
                      </span>
                      <span className="flex items-center gap-1 shrink-0">
                        {onResolveAnnotation && note.status !== 'human_resolved' && (
                          <button
                            type="button"
                            onClick={() => onResolveAnnotation(note.id)}
                            className="rounded border border-border-subtle bg-surface-1 px-1.5 py-0.5 text-[10px] text-task-active hover:bg-surface-3 cursor-pointer"
                          >
                            Resolve
                          </button>
                        )}
                        {onRemoveAnnotation && (
                          <GhostDismissButton
                            label="Remove"
                            onClick={() => onRemoveAnnotation(note.id)}
                            className="py-0.5! text-[10px]!"
                          />
                        )}
                      </span>
                    </div>
                  ))}

                  {draftLine?.lineNum === lineNum && onAddAnnotation && (
                    <div className="ml-10 my-1 flex items-center gap-1.5 p-1.5 rounded bg-[var(--color-surface-1)] border border-[var(--color-border-default)] font-sans">
                      <input
                        autoFocus
                        value={draftComment}
                        onChange={(e) => setDraftComment(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && draftComment.trim()) {
                            onAddAnnotation({
                              filePath: selectedPath,
                              startLine: draftLine.lineNum,
                              endLine: draftLine.endLine ?? lineNum,
                              linePreview: draftLine.preview,
                              comment: draftComment.trim(),
                            });
                            setDraftLine(null);
                            setDraftComment('');
                          } else if (e.key === 'Escape') {
                            setDraftLine(null);
                          }
                        }}
                        placeholder={`Review note on line ${lineNum}…`}
                        className="flex-1 bg-transparent text-xs text-[var(--color-editor-fg)] focus:outline-none px-1"
                      />
                      <GhostDismissButton label="Cancel" onClick={() => setDraftLine(null)} />
                      <button
                        type="button"
                        disabled={!draftComment.trim()}
                        onClick={() => {
                          onAddAnnotation({
                            filePath: selectedPath,
                            startLine: draftLine.lineNum,
                            endLine: draftLine.endLine ?? lineNum,
                            linePreview: draftLine.preview,
                            comment: draftComment.trim(),
                          });
                          setDraftLine(null);
                          setDraftComment('');
                        }}
                        className="px-2 py-0.5 rounded bg-workbench-accent text-on-accent text-[11px] font-semibold disabled:opacity-40"
                      >
                        Add
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          ) : (
            <div className="text-[var(--color-fg-subtle)]">No diff changes detected in file.</div>
          )}
        </div>
      </div>
    </>
  );
};
