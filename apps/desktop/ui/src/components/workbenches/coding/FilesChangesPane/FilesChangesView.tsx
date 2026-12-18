import React from 'react';
import { RefreshCw, FileCode } from 'lucide-react';
import { useAppContext } from '@/context/AppContext';
import { daemonClient } from '@/api/daemon_client';
import { steerSession } from '@/api/git_projection_client';
import { CompanionFileViewer } from '@/components/viewer';
import type { FilesChangesPaneProps } from './types';
import { DiffViewerCanvas, formatDiffAnnotationBatch } from './DiffViewerCanvas';
import { EmptyCanvasView } from './EmptyCanvasView';
import { FilesCommitBar } from './FilesCommitBar';
import { TurnReviewLensBar } from './TurnReviewLensBar';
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
  onAskAgent,
  onOpenTab,
}) => {
  const { handleOpenFolderDirect, activeWorkspaceId: ctxActiveWorkspaceId, activeSession, activeSessionId, workspaces: ctxWorkspaces, openInspectorTab, activeWorkbench } = useAppContext();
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

  const [isEditingFile, setIsEditingFile] = React.useState(false);
  const [editedContent, setEditedContent] = React.useState<string | null>(null);

  React.useEffect(() => {
    setIsEditingFile(false);
    setEditedContent(null);
  }, [selectedPath, fileContent?.content]);

  React.useEffect(() => {
    if (!selectedPath || !fileContent?.content || diffAnnotations.length === 0) return;
    const content = fileContent.content;
    setDiffAnnotations((prev) => {
      const target = prev.filter((a) => a.filePath === selectedPath);
      if (target.length === 0) return prev;
      const updated = reanchorAnnotations(target, content);
      let idx = 0;
      return prev.map((a) => (a.filePath === selectedPath ? updated[idx++] : a));
    });
  }, [selectedPath, fileContent?.content]);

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
          {selectedWorkspaceId && (selectedPath || changedFileList.length > 0) && (
            <TurnReviewLensBar
              sessionId={activeSessionId || undefined}
              workspaceId={selectedWorkspaceId}
              workspaceRoot={workspaces.find((w) => w.id === selectedWorkspaceId)?.path}
              onShowToast={onShowToast}
              onReloadDiff={() => void loadData()}
            />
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
                onResolveAnnotation={(id) =>
                  setDiffAnnotations((prev) =>
                    prev.map((a) => (a.id === id ? { ...a, status: 'human_resolved' } : a))
                  )
                }
                onClearAnnotations={() => setDiffAnnotations([])}
                sendingAnnotations={sendingAnnotations}
                workspaceRoot={workspaces.find((w) => w.id === selectedWorkspaceId)?.path}
                onShowToast={onShowToast}
                onSendAnnotationBatch={async () => {
                  if (!selectedWorkspaceId || diffAnnotations.length === 0) return;
                  try {
                    setSendingAnnotations(true);
                    const batchMsg = formatDiffAnnotationBatch(diffAnnotations);
                    if (activeSessionId && activeSession?.taskId) {
                      await steerSession(activeSessionId, batchMsg, activeSession.taskId);
                    } else {
                      await daemonClient.steerWorkspaceAgent(selectedWorkspaceId, batchMsg);
                    }
                    setDiffAnnotations((prev) =>
                      prev.map((a) => ({ ...a, status: 'sent_to_agent' }))
                    );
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
                content={isEditingFile && editedContent !== null ? editedContent : fileContent.content}
                isBinary={fileContent.is_binary}
                truncated={fileContent.truncated}
                sizeBytes={fileContent.size_bytes}
                lineCount={fileContent.lineCount ?? (fileContent as any).line_count}
                isReadOnly={!isEditingFile}
                isDirty={Boolean(isEditingFile && editedContent !== null && editedContent !== fileContent.content)}
                onChangeText={isEditingFile ? (txt) => setEditedContent(txt) : undefined}
                onSave={isEditingFile && selectedWorkspaceId ? async () => {
                  try {
                    await daemonClient.writeWorkspaceFile(selectedWorkspaceId, selectedPath, editedContent ?? fileContent.content);
                    setIsEditingFile(false);
                    setEditedContent(null);
                    onShowToast?.(`Saved ${selectedPath}`);
                    await loadData();
                  } catch (err) {
                    onShowToast?.(`Save failed: ${err instanceof Error ? err.message : String(err)}`);
                  }
                } : undefined}
                onOpenInBrowser={(url) => {
                  const fileName = selectedPath.split('/').pop() || 'Web Preview';
                  onOpenTab?.('browser', url, `${fileName} - Browser`);
                  onShowToast?.(`Opened ${fileName} in Browser Workbench`);
                }}
                extraHeaderActions={
                  <div className="flex items-center gap-1.5">
                    {!fileContent.is_binary && !fileContent.truncated && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!isEditingFile) setEditedContent(fileContent.content);
                          setIsEditingFile((v) => !v);
                        }}
                        className={`px-2 py-0.5 rounded text-[10px] font-medium border transition cursor-pointer ${
                          isEditingFile
                            ? 'border-workbench-accent/50 bg-workbench-accent/15 text-fg-editor'
                            : 'border-[var(--color-border-subtle)] bg-[var(--color-surface-2)] text-[var(--color-fg-muted)] hover:text-fg-editor'
                        }`}
                      >
                        {isEditingFile ? 'Editing' : 'Edit'}
                      </button>
                    )}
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
              onOpenExplorer={() => {
                if (activeWorkbench === 'engineering' || activeWorkbench === 'research') {
                  openInspectorTab('files');
                }
              }}
              onOpenTab={onOpenTab}
              changedFileList={changedFileList}
              workspaceFiles={workspaceFiles}
              onSelectPath={selectFileAndSyncTab}
              workspaceId={selectedWorkspaceId}
            />
          )}
          {selectedWorkspaceId && activeWorkbench === 'engineering' && (
            <FilesCommitBar
              changedCount={changedFileList.length}
              workspaceId={selectedWorkspaceId}
              workspaceRoot={workspaces.find((w) => w.id === selectedWorkspaceId)?.path}
              onAskAgentReview={
                onAskAgent
                  ? () => {
                      const sample = changedFileList.slice(0, 6).map((f) => f.path).join(', ');
                      onAskAgent(
                        `Review the ${changedFileList.length} uncommitted change(s) (${sample}) for regressions, edge cases, and test coverage before shipping to Git.`,
                      );
                    }
                  : undefined
              }
              onShipped={loadData}
              onShowToast={onShowToast}
            />
          )}
        </div>
      )}
    </div>
  );
};
