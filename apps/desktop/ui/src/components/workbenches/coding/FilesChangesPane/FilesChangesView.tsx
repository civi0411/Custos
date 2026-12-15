import React from 'react';
import { RefreshCw, FileCode } from 'lucide-react';
import { useAppContext } from '@/context/AppContext';
import { daemonClient } from '@/api/daemon_client';
import { CompanionFileViewer } from '@/components/viewer';
import type { FilesChangesPaneProps } from './types';
import { DiffViewerCanvas, formatDiffAnnotationBatch } from './DiffViewerCanvas';
import { EmptyCanvasView } from './EmptyCanvasView';
import { FilesCommitBar } from './FilesCommitBar';
import { buildAnchorSignature, reanchorAnnotations } from './reanchorComments';
import { useFilesChangesData } from './useFilesChangesData';

export const FilesChangesView: React.FC<FilesChangesPaneProps> = ({
  sessionId: _sessionId,
  initialWorkspaceId,
  initialFilePath,
  initialViewMode,
  activeWorkspaceId: propActiveWorkspaceId,
  onSelectWorkspace: _propOnSelectWorkspace,
  onFileSelected,
  onShowToast,
  onOpenTab,
}) => {
  const { handleOpenFolderDirect, activeWorkspaceId: ctxActiveWorkspaceId, workspaces: ctxWorkspaces, openInspectorTab } = useAppContext();
  const activeWorkspaceId = propActiveWorkspaceId ?? ctxActiveWorkspaceId;

  const {
    workspaces, selectedWorkspaceId, loading, workspaceLoadError, dataLoadError, dataLoading,
    diffSummary, workspaceFiles, selectedPath, fileContent, fileDiff, fileReadError, fileDiffError,
    loadingContent, actionInProgress, copied, fileViewMode, setFileViewMode, diffAnnotations,
    setDiffAnnotations, sendingAnnotations, setSendingAnnotations, setReloadTick, userToggledModeRef,
    loadWorkspaces, loadData, changedFileList, currentDiffIndex, selectFileAndSyncTab,
    handlePrevDiff, handleNextDiff, diffStats, currentDiffEntry, handlePrimaryAction,
    handleDiscardCurrent, handleCopyPath,
  } = useFilesChangesData({
    initialWorkspaceId,
    initialFilePath,
    initialViewMode,
    activeWorkspaceId,
    ctxWorkspaces,
    onFileSelected,
    onShowToast,
  });

  React.useEffect(() => {
    if (!fileContent?.content || diffAnnotations.length === 0) return;
    setDiffAnnotations((prev) => reanchorAnnotations(prev, fileContent.content));
  }, [fileContent?.content]);

  return (
    <div className="flex h-full bg-[var(--color-canvas)] text-[var(--color-editor-fg)]">
      {workspaceLoadError && workspaces.length === 0 && !loading ? (
        <div role="alert" className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
          <p className="text-sm text-[var(--color-editor-fg)]">Could not load workspaces</p>
          <p className="max-w-md text-xs text-[var(--color-fg-muted)]">{workspaceLoadError}</p>
          <button type="button" className="canvas-open-button" onClick={loadWorkspaces}>Retry</button>
        </div>
      ) : workspaces.length === 0 && !loading ? (
        <EmptyCanvasView type="no-workspace" onOpenFolderDirect={handleOpenFolderDirect} />
      ) : (
        <div className="flex-1 flex flex-col min-w-0 bg-[var(--color-canvas)] h-full overflow-hidden">
          {(dataLoading || dataLoadError) && (
            <div role={dataLoadError ? 'alert' : 'status'} className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--color-border-subtle)] px-3 py-2 text-xs">
              <span className="min-w-0 text-[var(--color-fg-muted)]">
                {dataLoading
                  ? 'Loading workspace files and changes…'
                  : selectedPath || diffSummary
                    ? `Could not refresh files and changes: ${dataLoadError}. Showing the last loaded view.`
                    : `Could not load files and changes: ${dataLoadError}`}
              </span>
              {dataLoadError && <button type="button" className="canvas-open-button shrink-0" onClick={() => void loadData()}>Retry</button>}
            </div>
          )}
          {!dataLoadError && fileDiffError && (
            <div role="alert" className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--color-border-subtle)] px-3 py-2 text-xs">
              <span className="min-w-0 text-[var(--color-fg-muted)]">Could not load this file’s diff: {fileDiffError}</span>
              <button type="button" className="canvas-open-button shrink-0" onClick={() => void loadData()}>Retry</button>
            </div>
          )}
          {selectedPath ? (
            loadingContent ? (
              <div className="flex h-full items-center justify-center text-xs text-[var(--color-fg-subtle)]">
                <RefreshCw className="mr-2 h-4 w-4 animate-spin text-fg-muted" />
                <span>Loading file details...</span>
              </div>
            ) : fileDiff && fileViewMode === 'diff' ? (
              <DiffViewerCanvas
                selectedPath={selectedPath}
                currentDiffEntry={currentDiffEntry}
                fileContent={fileContent}
                fileDiff={fileDiff}
                fileViewMode={fileViewMode}
                onSetFileViewMode={(m) => {
                  userToggledModeRef.current = selectedPath;
                  setFileViewMode(m);
                }}
                diffStats={diffStats}
                changedFileList={changedFileList}
                currentDiffIndex={currentDiffIndex}
                onPrevDiff={handlePrevDiff}
                onNextDiff={handleNextDiff}
                actionInProgress={dataLoadError || fileDiffError ? 'refresh-required' : actionInProgress}
                onPrimaryAction={handlePrimaryAction}
                onDiscardCurrent={handleDiscardCurrent}
                onCopyPath={handleCopyPath}
                copied={copied}
                annotations={diffAnnotations}
                onAddAnnotation={(ann) => {
                  const sig = fileContent?.content
                    ? buildAnchorSignature(fileContent.content.split('\n'), ann.startLine)
                    : {};
                  setDiffAnnotations((prev) => [...prev, { ...ann, ...sig, id: `ann-${Date.now()}-${Math.random()}` }]);
                }}
                onRemoveAnnotation={(id) =>
                  setDiffAnnotations((prev) => prev.filter((a) => a.id !== id))
                }
                onClearAnnotations={() => setDiffAnnotations([])}
                sendingAnnotations={sendingAnnotations}
                workspaceRoot={workspaces.find((w) => w.id === selectedWorkspaceId)?.path}
                onShowToast={onShowToast}
                onSendAnnotationBatch={async () => {
                  if (!selectedWorkspaceId || diffAnnotations.length === 0) return;
                  try {
                    setSendingAnnotations(true);
                    await daemonClient.steerWorkspaceAgent(
                      selectedWorkspaceId,
                      formatDiffAnnotationBatch(diffAnnotations)
                    );
                    setDiffAnnotations([]);
                    onShowToast?.('Sent inline diff review batch to workspace agent');
                  } catch (err) {
                    onShowToast?.(`Failed to steer agent: ${String(err)}`);
                  } finally {
                    setSendingAnnotations(false);
                  }
                }}
              />
            ) : fileContent ? (
              <CompanionFileViewer
                path={selectedPath}
                content={fileContent.content}
                isBinary={fileContent.is_binary}
                truncated={fileContent.truncated}
                sizeBytes={fileContent.size_bytes}
                lineCount={fileContent.lineCount ?? (fileContent as any).line_count}
                isReadOnly={true}
                onOpenInBrowser={(url) => {
                  const fileName = selectedPath.split('/').pop() || 'Web Preview';
                  onOpenTab?.('browser', url, `${fileName} - Browser`);
                  onShowToast?.(`Opened ${fileName} in Browser Workbench`);
                }}
                extraHeaderActions={
                  <div className="flex items-center gap-1.5">
                    {fileDiff && (
                      <div className="flex items-center rounded bg-[var(--color-surface-2)] p-0.5 border border-[var(--color-border-subtle)] text-[10px]">
                        <button
                          type="button"
                          onClick={() => {
                            userToggledModeRef.current = selectedPath;
                            setFileViewMode('diff');
                          }}
                          className={`px-2 py-0.5 rounded transition ${
                            fileViewMode === 'diff'
                              ? 'bg-[var(--color-surface-1)] text-[var(--color-editor-fg)] shadow-xs font-semibold'
                              : 'text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)]'
                          }`}
                        >
                          Git Diff
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            userToggledModeRef.current = selectedPath;
                            setFileViewMode('content');
                          }}
                          className={`px-2 py-0.5 rounded transition ${
                            fileViewMode === 'content'
                              ? 'bg-[var(--color-surface-1)] text-[var(--color-editor-fg)] shadow-xs font-semibold'
                              : 'text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)]'
                          }`}
                        >
                          Code Details
                        </button>
                      </div>
                    )}
                    {currentDiffEntry && (
                      <button
                        type="button"
                        disabled={!!actionInProgress || !!dataLoadError || !!fileDiffError}
                        onClick={handlePrimaryAction}
                        className={`flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium transition disabled:opacity-50 ${
                          currentDiffEntry.is_staged
                            ? 'bg-surface-3 hover:bg-surface-3 text-fg-editor'
                            : 'bg-surface-2 hover:bg-surface-2 text-fg-editor border border-border-subtle'
                        }`}
                      >
                        {currentDiffEntry.is_staged ? 'Unstage' : 'Stage'}
                      </button>
                    )}
                  </div>
                }
              />
            ) : (
              <div className="flex flex-col items-center justify-center h-full text-xs text-[var(--color-fg-subtle)] space-y-2 p-6 text-center">
                <FileCode className="w-8 h-8 opacity-40 text-fg-subtle" />
                <p className="font-semibold text-[var(--color-editor-fg)]">{selectedPath}</p>
                <p className="text-[11px] text-[var(--color-fg-muted)]">
                  {fileReadError ? `Could not read this file: ${fileReadError}` : 'File content is unavailable or unreadable.'}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    if (selectedPath) {
                      void loadData();
                      setReloadTick((t) => t + 1);
                    }
                  }}
                  className="px-3 py-1 rounded bg-[var(--color-surface-2)] hover:bg-[var(--color-surface-3)] text-[11px] text-[var(--color-editor-fg)] border border-[var(--color-border-subtle)] transition"
                >
                  Retry
                </button>
              </div>
            )
          ) : (
            <EmptyCanvasView
              type="no-file-selected"
              onOpenExplorer={() => openInspectorTab('files')}
              onOpenTab={onOpenTab}
              changedFileList={changedFileList}
              workspaceFiles={workspaceFiles}
              onSelectPath={selectFileAndSyncTab}
              workspaceId={selectedWorkspaceId}
            />
          )}
          {selectedWorkspaceId && (
            <FilesCommitBar
              workspaceId={selectedWorkspaceId}
              changedCount={changedFileList.length}
              onCommitted={loadData}
              onShowToast={onShowToast}
            />
          )}
        </div>
      )}
    </div>
  );
};
