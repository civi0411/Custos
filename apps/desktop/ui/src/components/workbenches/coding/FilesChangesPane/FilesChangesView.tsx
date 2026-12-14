import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  RefreshCw,
  FileCode,
} from 'lucide-react';
import { useAppContext } from '@/context/AppContext';
import { daemonClient } from '@/api/daemon_client';
import { useAgentSurfaceSync } from '@/components/common/HumanAgentGuide';
import { CompanionFileViewer } from '@/components/viewer';
import type {
  ExecutionWorkspace,
  WorkspaceFileEntry,
  WorkspaceFileContent,
  WorkspaceDiffSummary,
  WorkspaceDiffEntry,
  WorkspaceFileDiff,
} from '@/types/domain';
import {
  type FilesChangesPaneProps,
  checkIsDir,
} from './types';
import {
  DiffViewerCanvas,
  formatDiffAnnotationBatch,
  type DiffLineAnnotation,
} from './DiffViewerCanvas';
import { EmptyCanvasView } from './EmptyCanvasView';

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

  const [workspaces, setWorkspaces] = useState<ExecutionWorkspace[]>([]);
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string>(initialWorkspaceId || activeWorkspaceId || '');
  const selectedWorkspaceIdRef = useRef(selectedWorkspaceId);
  const dataWorkspaceId = useRef(selectedWorkspaceId);
  const appliedInitialWorkspace = useRef<string | undefined>(undefined);
  const treeGeneration = useRef(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [workspaceLoadError, setWorkspaceLoadError] = useState<string | null>(null);
  const [dataLoadError, setDataLoadError] = useState<string | null>(null);
  const [dataLoading, setDataLoading] = useState(false);

  // Files & Diff state
  const [diffSummary, setDiffSummary] = useState<WorkspaceDiffSummary | null>(null);
  const [workspaceFiles, setWorkspaceFiles] = useState<string[]>([]);

  // Active selected file (never a folder)
  const [selectedPath, setSelectedPath] = useState<string | null>(initialFilePath || null);
  const [fileContent, setFileContent] = useState<WorkspaceFileContent | null>(null);
  const [fileDiff, setFileDiff] = useState<WorkspaceFileDiff | null>(null);
  const [fileReadError, setFileReadError] = useState<string | null>(null);
  const [fileDiffError, setFileDiffError] = useState<string | null>(null);
  const [loadingContent, setLoadingContent] = useState<boolean>(false);
  const [actionInProgress, setActionInProgress] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean>(false);
  const [fileViewMode, setFileViewMode] = useState<'content' | 'diff'>(initialViewMode || 'content');
  const [diffAnnotations, setDiffAnnotations] = useState<DiffLineAnnotation[]>([]);
  const [sendingAnnotations, setSendingAnnotations] = useState<boolean>(false);

  useEffect(() => {
    if (initialFilePath && initialFilePath !== selectedPath) {
      setSelectedPath(initialFilePath);
    }
  }, [initialFilePath]);

  useEffect(() => {
    if (initialViewMode) {
      setFileViewMode(initialViewMode);
    }
  }, [initialViewMode]);

  const loadWorkspaces = useCallback(async () => {
    try {
      setLoading(true);
      setWorkspaceLoadError(null);
      const list = await daemonClient.listWorkspaces();
      const activeList = Array.isArray(list) ? list.filter((w) => w.status !== 'archived') : [];
      setWorkspaces(activeList);
      if (!selectedWorkspaceIdRef.current) {
        const initialId = initialWorkspaceId && activeList.some((workspace) => workspace.id === initialWorkspaceId)
          ? initialWorkspaceId
          : activeWorkspaceId && activeList.some((workspace) => workspace.id === activeWorkspaceId)
            ? activeWorkspaceId
            : activeList.length === 1 ? activeList[0].id : '';
        if (initialId) {
          selectedWorkspaceIdRef.current = initialId;
          setSelectedWorkspaceId(initialId);
        }
      }
    } catch (error) {
      setWorkspaceLoadError(error instanceof Error ? error.message : String(error));
    } finally {
      setLoading(false);
    }
  }, [activeWorkspaceId, initialWorkspaceId]);

  useEffect(() => {
    loadWorkspaces();
  }, [loadWorkspaces]);

  useEffect(() => {
    const available = ctxWorkspaces.filter((workspace) => workspace.status !== 'archived');
    if (available.length) {
      setWorkspaces(available);
      setWorkspaceLoadError(null);
      if (!selectedWorkspaceIdRef.current) {
        const initialId = initialWorkspaceId && available.some((workspace) => workspace.id === initialWorkspaceId)
          ? initialWorkspaceId
          : activeWorkspaceId && available.some((workspace) => workspace.id === activeWorkspaceId)
            ? activeWorkspaceId
            : available.length === 1 ? available[0].id : '';
        if (initialId) {
          selectedWorkspaceIdRef.current = initialId;
          setSelectedWorkspaceId(initialId);
        }
      }
    }
  }, [activeWorkspaceId, ctxWorkspaces, initialWorkspaceId]);

  // Synchronize when activeWorkspaceId changes externally (e.g. from Left Sidebar click)
  useEffect(() => {
    if (
      !initialWorkspaceId
      && activeWorkspaceId
      && activeWorkspaceId !== selectedWorkspaceIdRef.current
      && workspaces.some((workspace) => workspace.id === activeWorkspaceId)
    ) {
      selectedWorkspaceIdRef.current = activeWorkspaceId;
      setSelectedWorkspaceId(activeWorkspaceId);
      setSelectedPath(null);
      setFileContent(null);
      setFileDiff(null);
      setDiffAnnotations([]);
    }
  }, [activeWorkspaceId, initialWorkspaceId, workspaces]);

  useEffect(() => {
    if (initialWorkspaceId && appliedInitialWorkspace.current !== initialWorkspaceId && workspaces.some((workspace) => workspace.id === initialWorkspaceId)) {
      appliedInitialWorkspace.current = initialWorkspaceId;
      // A specific file tab starts with this workspace already selected. Do not
      // clear its addressed path when the workspace list finishes loading.
      if (selectedWorkspaceIdRef.current !== initialWorkspaceId) {
        selectedWorkspaceIdRef.current = initialWorkspaceId;
        setSelectedWorkspaceId(initialWorkspaceId);
        setSelectedPath(null);
        setFileContent(null);
        setFileDiff(null);
      }
    }
  }, [initialWorkspaceId, workspaces]);

  const loadData = useCallback(async () => {
    const generation = ++treeGeneration.current;
    if (!selectedWorkspaceId) {
      dataWorkspaceId.current = '';
      setDiffSummary(null);
      setSelectedPath(null);
      setFileContent(null);
      setFileDiff(null);
      setDataLoadError(null);
      setDataLoading(false);
      return;
    }
    if (dataWorkspaceId.current !== selectedWorkspaceId) {
      dataWorkspaceId.current = selectedWorkspaceId;
      setDiffSummary(null);
      setSelectedPath(null);
      setFileContent(null);
      setFileDiff(null);
    }
    setDataLoadError(null);
    setDataLoading(true);
    try {
      const [tree, diff] = await Promise.all([
        daemonClient.getWorkspaceFileTree(selectedWorkspaceId),
        daemonClient.getWorkspaceDiff(selectedWorkspaceId),
      ]);
      if (generation !== treeGeneration.current) return;
      const files: WorkspaceFileEntry[] = (tree && Array.isArray(tree.entries)) ? tree.entries : [];
      setWorkspaceFiles(files.filter((file) => !checkIsDir(file)).map((file) => file.path));
      setDiffSummary(diff || null);

      // Only preserve an explicitly chosen or URL-addressed file; blank Code Editor opens Quick File Open.
      setSelectedPath((previous) => previous || initialFilePath || null);
    } catch (error) {
      if (generation !== treeGeneration.current) return;
      setDataLoadError(error instanceof Error ? error.message : String(error));
    } finally {
      if (generation === treeGeneration.current) setDataLoading(false);
    }
  }, [selectedWorkspaceId]);

  useEffect(() => {
    void loadData();
    return () => { treeGeneration.current++; };
  }, [loadData]);

  useAgentSurfaceSync(() => {
    void loadData();
  });

  // Changed files map
  const changedFilesMap = useMemo(() => {
    const map = new Map<string, WorkspaceDiffEntry>();
    if (diffSummary?.files) {
      diffSummary.files.forEach((f) => map.set(f.path, f));
    }
    return map;
  }, [diffSummary]);

  const [reloadTick, setReloadTick] = useState(0);
  const selectedDiffEntry = useMemo(
    () => (selectedPath && diffSummary?.files ? diffSummary.files.find((f) => f.path === selectedPath) : undefined),
    [diffSummary, selectedPath],
  );
  const hasSelectedDiff = Boolean(selectedDiffEntry);
  const selectedDiffIsStaged = selectedDiffEntry?.is_staged ?? false;
  const userToggledModeRef = useRef<string | null>(null);

  // Set default view mode cleanly only when the selected path or explicit initialViewMode changes
  useEffect(() => {
    userToggledModeRef.current = null;
  }, [selectedPath, initialViewMode]);

  useEffect(() => {
    if (!selectedPath) return;
    if (initialViewMode) setFileViewMode(initialViewMode);
    else if (userToggledModeRef.current !== selectedPath) {
      setFileViewMode(hasSelectedDiff ? 'diff' : 'content');
    }
  }, [selectedPath, initialViewMode, hasSelectedDiff]);

  // Load content and diff for selected file without churning on unrelated diffSummary object updates
  useEffect(() => {
    if (!selectedWorkspaceId || !selectedPath) {
      setFileContent(null);
      setFileDiff(null);
      setFileReadError(null);
      setFileDiffError(null);
      setLoadingContent(false);
      return;
    }

    let isMounted = true;
    setLoadingContent(true);
    setFileReadError(null);
    setFileDiffError(null);

    const promises: Promise<any>[] = [];

    // Fetch full file content
    promises.push(
      daemonClient
        .readWorkspaceFile(
          selectedWorkspaceId,
          selectedPath,
          /\.(pdf|png|jpe?g|gif|webp|avif)$/i.test(selectedPath) ? 10 * 1024 * 1024 : undefined
        )
        .then((content) => {
          if (isMounted) {
            setFileContent(content);
            setFileReadError(null);
          }
        })
        .catch((error) => {
          if (isMounted) {
            setFileContent(null);
            setFileReadError(error instanceof Error ? error.message : String(error));
          }
        })
    );

    // If diff entry exists, fetch file diff
    if (hasSelectedDiff) {
      promises.push(
        daemonClient
          .getWorkspaceFileDiff(selectedWorkspaceId, selectedPath, selectedDiffIsStaged)
          .then((diff) => {
            if (isMounted) {
              setFileDiff(diff);
              setFileDiffError(null);
            }
          })
          .catch((error) => {
            if (isMounted) {
              setFileDiff(null);
              setFileDiffError(error instanceof Error ? error.message : String(error));
            }
          })
      );
    } else {
      setFileDiff(null);
      setFileDiffError(null);
    }

    Promise.allSettled(promises).finally(() => {
      if (isMounted) setLoadingContent(false);
    });

    return () => {
      isMounted = false;
    };
  }, [selectedWorkspaceId, selectedPath, hasSelectedDiff, selectedDiffIsStaged, reloadTick]);

  const changedFileList = useMemo(() => diffSummary?.files || [], [diffSummary]);
  const currentDiffIndex = changedFileList.findIndex((f) => f.path === selectedPath);

  const selectFileAndSyncTab = (nextPath: string) => {
    setSelectedPath(nextPath);
    const hasDiff = Boolean(diffSummary?.files?.some((f) => f.path === nextPath));
    onFileSelected?.(nextPath, hasDiff);
  };

  const handlePrevDiff = () => {
    if (changedFileList.length === 0) return;
    const prev = currentDiffIndex <= 0 ? changedFileList.length - 1 : currentDiffIndex - 1;
    selectFileAndSyncTab(changedFileList[prev].path);
  };

  const handleNextDiff = () => {
    if (changedFileList.length === 0) return;
    const next = currentDiffIndex >= changedFileList.length - 1 ? 0 : currentDiffIndex + 1;
    selectFileAndSyncTab(changedFileList[next].path);
  };

  const diffStats = useMemo(() => {
    if (!fileDiff?.diff) return null;
    let added = 0;
    let deleted = 0;
    for (const line of fileDiff.diff.split('\n')) {
      if (line.startsWith('+') && !line.startsWith('+++')) added++;
      else if (line.startsWith('-') && !line.startsWith('---')) deleted++;
    }
    return { added, deleted };
  }, [fileDiff]);

  const currentDiffEntry = useMemo(() => {
    return selectedPath ? changedFilesMap.get(selectedPath) : undefined;
  }, [selectedPath, changedFilesMap]);

  const handlePrimaryAction = async () => {
    if (!selectedWorkspaceId || !selectedPath || dataLoadError || fileDiffError) return;
    const generation = treeGeneration.current;
    setActionInProgress('primary');
    try {
      if (currentDiffEntry?.is_staged) {
        await daemonClient.unstageWorkspaceFile(selectedWorkspaceId, selectedPath);
        onShowToast?.(`Unstaged ${selectedPath}`);
      } else {
        await daemonClient.stageWorkspaceFile(selectedWorkspaceId, selectedPath);
        onShowToast?.(`Staged ${selectedPath}`);
      }
      if (generation === treeGeneration.current) await loadData();
      window.dispatchEvent(new CustomEvent('custos:workspace-mutated', { detail: { workspaceId: selectedWorkspaceId } }));
    } catch (err: any) {
      onShowToast?.(`Action failed: ${err?.message || err}`);
    } finally {
      setActionInProgress(null);
    }
  };

  const handleDiscardCurrent = async () => {
    if (!selectedWorkspaceId || !selectedPath || dataLoadError || fileDiffError) return;
    if (!window.confirm(`Permanently discard all local changes in "${selectedPath}"?`)) return;
    const generation = treeGeneration.current;
    setActionInProgress('discard');
    try {
      await daemonClient.discardWorkspaceFile(selectedWorkspaceId, selectedPath);
      onShowToast?.(`Discarded changes in ${selectedPath}`);
      if (generation === treeGeneration.current) await loadData();
      window.dispatchEvent(new CustomEvent('custos:workspace-mutated', { detail: { workspaceId: selectedWorkspaceId } }));
    } catch (err: any) {
      onShowToast?.(`Failed to discard: ${err?.message || err}`);
    } finally {
      setActionInProgress(null);
    }
  };

  const handleCopyPath = async () => {
    if (!selectedPath) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
      await navigator.clipboard.writeText(selectedPath);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      onShowToast?.('Copied file path to clipboard');
    } catch (error) {
      onShowToast?.(`Could not copy file path: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  return (
    <div className="flex h-full bg-[var(--color-canvas)] text-[var(--color-editor-fg)]">
      {workspaceLoadError && workspaces.length === 0 && !loading ? (
        <div role="alert" className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
          <p className="text-sm text-[var(--color-editor-fg)]">Could not load workspaces</p>
          <p className="max-w-md text-xs text-[var(--color-fg-muted)]">{workspaceLoadError}</p>
          <button type="button" className="canvas-open-button" onClick={loadWorkspaces}>Retry</button>
        </div>
      ) : workspaces.length === 0 && !loading ? (
        <EmptyCanvasView
          type="no-workspace"
          onOpenFolderDirect={handleOpenFolderDirect}
        />
      ) : (
        <>
          {/* Main Column: Full-width Code & Diff Canvas */}
          <div className="flex-1 flex flex-col min-w-0 bg-[var(--color-canvas)] h-full overflow-hidden">
            {(dataLoading || dataLoadError) && <div role={dataLoadError ? 'alert' : 'status'} className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--color-border-subtle)] px-3 py-2 text-xs">
              <span className="min-w-0 text-[var(--color-fg-muted)]">
                {dataLoading
                  ? 'Loading workspace files and changes…'
                  : selectedPath || diffSummary
                    ? `Could not refresh files and changes: ${dataLoadError}. Showing the last loaded view.`
                    : `Could not load files and changes: ${dataLoadError}`}
              </span>
              {dataLoadError && <button type="button" className="canvas-open-button shrink-0" onClick={() => void loadData()}>Retry</button>}
            </div>}
            {!dataLoadError && fileDiffError && <div role="alert" className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--color-border-subtle)] px-3 py-2 text-xs">
              <span className="min-w-0 text-[var(--color-fg-muted)]">Could not load this file’s diff: {fileDiffError}</span>
              <button type="button" className="canvas-open-button shrink-0" onClick={() => void loadData()}>Retry</button>
            </div>}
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
                  onAddAnnotation={(ann) =>
                    setDiffAnnotations((prev) => [...prev, { ...ann, id: `ann-${Date.now()}-${Math.random()}` }])
                  }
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
          </div>
        </>
      )}
    </div>
  );
};
