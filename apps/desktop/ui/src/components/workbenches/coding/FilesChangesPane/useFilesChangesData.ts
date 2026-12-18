import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { daemonClient } from '@/api/daemon_client';
import { confirmDialog } from '@/components/common/ConfirmModal';
import { useAgentSurfaceSync } from '@/components/common/HumanAgentGuide';
import type {
  ExecutionWorkspace,
  WorkspaceFileEntry,
  WorkspaceFileContent,
  WorkspaceDiffSummary,
  WorkspaceDiffEntry,
  WorkspaceFileDiff,
} from '@/types/domain';
import { checkIsDir } from './types';
import type { DiffLineAnnotation } from './DiffViewerCanvas';

export interface UseFilesChangesDataParams {
  initialWorkspaceId?: string;
  initialFilePath?: string;
  initialViewMode?: 'content' | 'diff';
  activeWorkspaceId?: string | null;
  ctxWorkspaces: ExecutionWorkspace[];
  onFileSelected?: (path: string, hasDiff: boolean) => void;
  onShowToast?: (message: string) => void;
}

export function useFilesChangesData({
  initialWorkspaceId,
  initialFilePath,
  initialViewMode,
  activeWorkspaceId,
  ctxWorkspaces,
  onFileSelected,
  onShowToast,
}: UseFilesChangesDataParams) {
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

  const [diffSummary, setDiffSummary] = useState<WorkspaceDiffSummary | null>(null);
  const [workspaceFiles, setWorkspaceFiles] = useState<string[]>([]);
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
  const [reloadTick, setReloadTick] = useState(0);
  const userToggledModeRef = useRef<string | null>(null);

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
        const initialId = initialWorkspaceId && activeList.some((w) => w.id === initialWorkspaceId)
          ? initialWorkspaceId
          : activeWorkspaceId && activeList.some((w) => w.id === activeWorkspaceId)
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
    void loadWorkspaces();
  }, [loadWorkspaces]);

  useEffect(() => {
    const available = ctxWorkspaces.filter((w) => w.status !== 'archived');
    if (available.length) {
      setWorkspaces(available);
      setWorkspaceLoadError(null);
      if (!selectedWorkspaceIdRef.current) {
        const initialId = initialWorkspaceId && available.some((w) => w.id === initialWorkspaceId)
          ? initialWorkspaceId
          : activeWorkspaceId && available.some((w) => w.id === activeWorkspaceId)
            ? activeWorkspaceId
            : available.length === 1 ? available[0].id : '';
        if (initialId) {
          selectedWorkspaceIdRef.current = initialId;
          setSelectedWorkspaceId(initialId);
        }
      }
    }
  }, [activeWorkspaceId, ctxWorkspaces, initialWorkspaceId]);

  useEffect(() => {
    if (
      !initialWorkspaceId
      && activeWorkspaceId
      && activeWorkspaceId !== selectedWorkspaceIdRef.current
      && workspaces.some((w) => w.id === activeWorkspaceId)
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
    if (initialWorkspaceId && appliedInitialWorkspace.current !== initialWorkspaceId && workspaces.some((w) => w.id === initialWorkspaceId)) {
      appliedInitialWorkspace.current = initialWorkspaceId;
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
      const firstChanged = diff?.files?.[0]?.path || null;
      setSelectedPath((previous) => {
        if (previous) return previous;
        if (initialFilePath) return initialFilePath;
        if (firstChanged) {
          if (!initialViewMode && !userToggledModeRef.current) setFileViewMode('diff');
          return firstChanged;
        }
        return null;
      });
    } catch (error) {
      if (generation !== treeGeneration.current) return;
      setDataLoadError(error instanceof Error ? error.message : String(error));
    } finally {
      if (generation === treeGeneration.current) setDataLoading(false);
    }
  }, [selectedWorkspaceId, initialFilePath]);

  useEffect(() => {
    void loadData();
    return () => { treeGeneration.current++; };
  }, [loadData]);

  useAgentSurfaceSync(() => {
    void loadData();
  });

  const changedFilesMap = useMemo(() => {
    const map = new Map<string, WorkspaceDiffEntry>();
    if (diffSummary?.files) {
      diffSummary.files.forEach((f) => map.set(f.path, f));
    }
    return map;
  }, [diffSummary]);

  const selectedDiffEntry = useMemo(
    () => (selectedPath && diffSummary?.files ? diffSummary.files.find((f) => f.path === selectedPath) : undefined),
    [diffSummary, selectedPath],
  );
  const hasSelectedDiff = Boolean(selectedDiffEntry);
  const selectedDiffIsStaged = selectedDiffEntry?.is_staged ?? false;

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
    return () => { isMounted = false; };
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

  const currentDiffEntry = useMemo(
    () => (selectedPath ? changedFilesMap.get(selectedPath) : undefined),
    [selectedPath, changedFilesMap]
  );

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
    const ok = await confirmDialog({
      title: 'Discard local changes',
      message: `Permanently discard all local changes in "${selectedPath}"?`,
      confirmLabel: 'Discard',
      danger: true,
    });
    if (!ok) return;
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

  return {
    workspaces, selectedWorkspaceId, loading, workspaceLoadError, dataLoadError, dataLoading,
    diffSummary, workspaceFiles, selectedPath, fileContent, fileDiff, fileReadError, fileDiffError,
    loadingContent, actionInProgress, copied, fileViewMode, setFileViewMode, diffAnnotations,
    setDiffAnnotations, sendingAnnotations, setSendingAnnotations, setReloadTick, userToggledModeRef,
    loadWorkspaces, loadData, changedFileList, currentDiffIndex, selectFileAndSyncTab,
    handlePrevDiff, handleNextDiff, diffStats, currentDiffEntry, handlePrimaryAction,
    handleDiscardCurrent, handleCopyPath,
  };
}
