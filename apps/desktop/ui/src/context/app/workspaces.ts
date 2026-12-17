import { useState, useCallback, useEffect, useRef, useMemo } from 'react';
import { daemonClient } from '@/api/daemon_client';
import type { ExecutionWorkspace, WorkspaceDetectionResult } from '@/types/domain';

import { emitAppEvent } from '@/lib/appEvents';
const STORAGE_KEY_ACTIVE_WORKSPACE = 'custos.active_workspace_id';
const LEGACY_STORAGE_KEY_ACTIVE_WORKSPACE = 'custos_active_workspace_id';
export const STORAGE_KEY_REMOVED_PATHS = 'custos.removed_project_paths.v1';
export const STORAGE_KEY_RECENT_PROJECTS = 'custos.recent_projects.v1';

export interface RecentProjectEntry {
  name: string;
  path: string;
  isGit?: boolean;
  branch?: string;
}

export function readRecentProjects(): RecentProjectEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_RECENT_PROJECTS);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((item): item is RecentProjectEntry => Boolean(item && typeof item.path === 'string' && item.path.trim()))
      .map((item) => ({
        name: String(item.name || item.path.split('/').filter(Boolean).pop() || 'Project'),
        path: item.path.trim().replace(/\/+$/, ''),
        isGit: Boolean(item.isGit),
        branch: typeof item.branch === 'string' ? item.branch : undefined,
      }));
  } catch {
    return [];
  }
}

export function recordRecentProject(entry: RecentProjectEntry): void {
  try {
    const cleanPath = (entry.path || '').trim().replace(/\/+$/, '');
    if (!cleanPath) return;
    const prev = readRecentProjects().filter((item) => item.path !== cleanPath);
    const next: RecentProjectEntry[] = [
      {
        name: entry.name || cleanPath.split('/').filter(Boolean).pop() || 'Project',
        path: cleanPath,
        isGit: entry.isGit,
        branch: entry.branch,
      },
      ...prev,
    ].slice(0, 10);
    localStorage.setItem(STORAGE_KEY_RECENT_PROJECTS, JSON.stringify(next));
  } catch {}
}

export function removeRecentProject(targetPath: string): void {
  try {
    const clean = (targetPath || '').trim().replace(/\/+$/, '');
    if (!clean) return;
    const next = readRecentProjects().filter(
      (item) => item.path !== clean && !item.path.startsWith(`${clean}/`)
    );
    localStorage.setItem(STORAGE_KEY_RECENT_PROJECTS, JSON.stringify(next));
  } catch {}
}

export function readRemovedProjectPaths(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_REMOVED_PATHS);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.map((p: string) => String(p).replace(/\/+$/, ''))) : new Set();
  } catch {
    return new Set();
  }
}

export function isProjectPathRemoved(removedPaths: Set<string> | undefined, rawPath?: string | null): boolean {
  if (!removedPaths || removedPaths.size === 0 || !rawPath) return false;
  const clean = String(rawPath).trim().replace(/\/+$/, '');
  if (!clean) return false;
  if (removedPaths.has(clean)) return true;
  for (const rem of removedPaths) {
    if (rem && clean.startsWith(`${rem}/`)) return true;
  }
  return false;
}

export function addRemovedProjectPaths(paths: string[]): void {
  try {
    const cur = readRemovedProjectPaths();
    for (const p of paths) {
      const clean = (p || '').trim().replace(/\/+$/, '');
      if (clean) cur.add(clean);
    }
    localStorage.setItem(STORAGE_KEY_REMOVED_PATHS, JSON.stringify(Array.from(cur)));
    localStorage.setItem('custos.workspaces_initialized.v1', '1');
  } catch {}
}

export function clearRemovedProjectPath(targetPath: string): void {
  try {
    const clean = (targetPath || '').trim().replace(/\/+$/, '');
    if (!clean) return;
    const cur = readRemovedProjectPaths();
    for (const item of Array.from(cur)) {
      if (item === clean || item.startsWith(`${clean}/`) || clean.startsWith(`${item}/`)) {
        cur.delete(item);
      }
    }
    localStorage.setItem(STORAGE_KEY_REMOVED_PATHS, JSON.stringify(Array.from(cur)));
    localStorage.removeItem('custos.user_cleared_projects');
    localStorage.setItem('custos.workspaces_initialized.v1', '1');
  } catch {}
}

function getStoredActiveWorkspaceId(): string {
  try {
    return localStorage.getItem(STORAGE_KEY_ACTIVE_WORKSPACE)
      || localStorage.getItem(LEGACY_STORAGE_KEY_ACTIVE_WORKSPACE)
      || '';
  } catch {
    return '';
  }
}

export interface WorkspacesSlice {
  workspaces: ExecutionWorkspace[];
  activeWorkspaceId: string;
  setActiveWorkspaceId: (id: string) => void;
  activeWorkspace: ExecutionWorkspace | null;
  refreshWorkspaces: () => Promise<ExecutionWorkspace[]>;
  activeDetection: WorkspaceDetectionResult | null;
  setActiveDetection: React.Dispatch<React.SetStateAction<WorkspaceDetectionResult | null>>;
  refreshWorkspaceDetection: () => Promise<void>;
  handleProjectOpened: (project: { name: string; path: string; isGit: boolean; branch?: string }) => void;
  handleOpenFolderDirect: () => Promise<void>;
}

export interface WorkspaceSliceDeps {
  currentProject: string;
  setCurrentProject: (name: string) => void;
  onProjectRegistered: (projectName: string) => void;
  onModelSelect?: (model: string) => void;
  onOpenProjectFallback?: () => void;
  activeWorkbench?: string;
  showToast: (msg: string) => void;
}

export function useWorkspacesSlice({
  setCurrentProject,
  onProjectRegistered,
  onModelSelect,
  onOpenProjectFallback,
  activeWorkbench = 'engineering',
  showToast,
}: WorkspaceSliceDeps): WorkspacesSlice {
  const [workspaces, setWorkspaces] = useState<ExecutionWorkspace[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceIdState] = useState<string>(() => {
    return getStoredActiveWorkspaceId();
  });
  const [activeDetection, setActiveDetection] = useState<WorkspaceDetectionResult | null>(null);
  const refreshSeqRef = useRef(0);
  const detectionSeqRef = useRef(0);
  const activeWorkspaceIdRef = useRef(activeWorkspaceId);
  activeWorkspaceIdRef.current = activeWorkspaceId;

  const setActiveWorkspaceId = useCallback((id: string) => {
    activeWorkspaceIdRef.current = id;
    setActiveWorkspaceIdState(id);
    try {
      localStorage.removeItem(LEGACY_STORAGE_KEY_ACTIVE_WORKSPACE);
      if (id) {
        localStorage.setItem(STORAGE_KEY_ACTIVE_WORKSPACE, id);
        const worktreeModel = localStorage.getItem(`custos.worktree_model.${id}`);
        if (worktreeModel) {
          onModelSelect?.(worktreeModel);
          localStorage.setItem('custos_selected_model', worktreeModel);
        }
      } else {
        localStorage.removeItem(STORAGE_KEY_ACTIVE_WORKSPACE);
      }
    } catch {}
  }, [onModelSelect]);

  const refreshWorkspaces = useCallback(async () => {
    const seq = ++refreshSeqRef.current;
    try {
      const list = await daemonClient.listWorkspaces();
      if (seq !== refreshSeqRef.current) return list;

      const removedSet =
        typeof readRemovedProjectPaths === 'function' ? readRemovedProjectPaths() : new Set<string>();
      const valid = list.filter((w) => {
        const s = typeof w.status === 'string' ? w.status : (w.status as any)?.setup_failed ? 'failed' : 'unknown';
        if (s === 'archived') return false;
        if (typeof isProjectPathRemoved === 'function' && removedSet.size > 0) {
          const wPath = w.path || (w.kind?.type === 'folder' ? w.kind.path : w.kind?.type === 'git' ? w.kind.repo_path : '');
          const repoPath = w.kind?.type === 'git' ? w.kind.repo_path : '';
          if (isProjectPathRemoved(removedSet, wPath) || (repoPath && isProjectPathRemoved(removedSet, repoPath))) {
            return false;
          }
        }
        return true;
      });

      // Live sync dirty manifest for active workspace so left badge, header, and diff are always synchronized
      const currentActive = activeWorkspaceIdRef.current;
      if (currentActive && valid.some((w) => w.id === currentActive)) {
        try {
          const dirty = await daemonClient.inspectWorkspaceDirty(currentActive);
          if (seq === refreshSeqRef.current) {
            const idx = valid.findIndex((w) => w.id === currentActive);
            if (idx >= 0) {
              valid[idx] = { ...valid[idx], dirty_manifest: dirty, dirtyManifest: dirty };
            }
          }
        } catch {}
      }

      if (seq === refreshSeqRef.current) {
        setWorkspaces(valid);
        const current = activeWorkspaceIdRef.current;
        if (!valid.some(workspace => workspace.id === current)) {
          setActiveWorkspaceId((valid.find(workspace => workspace.status === 'ready') || valid[0])?.id || '');
        }
      }
      return valid;
    } catch (e) {
      console.warn('[WorkspacesSlice] Failed to load workspaces:', e);
      // Preserve canonical state on transient failure instead of resetting to empty
      return [];
    }
  }, [setActiveWorkspaceId]);

  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId) || null;

  // SSE-driven workspace refresh with slow 60s fallback on engineering/quant lenses and 5s focus throttle.
  useEffect(() => {
    let lastRefreshAt = Date.now();
    void refreshWorkspaces();
    const shouldPollDirty = activeWorkbench === 'engineering' || activeWorkbench === 'quant';
    const unsub = daemonClient.subscribeGlobalEvents((ev) => {
      if ((ev.type === 'domain_data_updated' || ev.type === 'run_updated' || ev.type === 'lagged') && !document.hidden) {
        lastRefreshAt = Date.now();
        void refreshWorkspaces();
      }
    });
    const interval = shouldPollDirty
      ? setInterval(() => {
          if (!document.hidden) {
            lastRefreshAt = Date.now();
            void refreshWorkspaces();
          }
        }, 60_000)
      : null;
    const onFocus = () => {
      if (document.hidden || Date.now() - lastRefreshAt < 5_000) return;
      lastRefreshAt = Date.now();
      void refreshWorkspaces();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      refreshSeqRef.current++;
      unsub();
      if (interval) clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
  }, [refreshWorkspaces, activeWorkbench]);

  const refreshWorkspaceDetection = useCallback(async () => {
    const seq = ++detectionSeqRef.current;
    try {
      if (localStorage.getItem('custos.user_cleared_projects') === '1') {
        setActiveDetection(null);
        return;
      }
      const currentPath = localStorage.getItem('custos_current_project_path');
      if (!currentPath) {
        setActiveDetection(null);
        return;
      }
      const removed = readRemovedProjectPaths();
      if (isProjectPathRemoved(removed, currentPath)) {
        setActiveDetection(null);
        return;
      }
      const det = await daemonClient.detectWorkspace(currentPath);
      if (seq !== detectionSeqRef.current) return;
      const filteredDet = det?.sub_repositories?.length
        ? { ...det, sub_repositories: det.sub_repositories.filter((s) => !isProjectPathRemoved(removed, s.path)) }
        : det;
      setActiveDetection(filteredDet);
      if (filteredDet?.name && filteredDet.name !== 'Project') {
        setCurrentProject(filteredDet.name);
      }
    } catch (e) {
      console.warn('Failed to detect workspace:', e);
    }
  }, [setCurrentProject]);

  const handleProjectOpened = useCallback(
    (project: { name: string; path: string; isGit: boolean; branch?: string }) => {
      const seq = ++detectionSeqRef.current;
      setActiveDetection(null);
      onProjectRegistered(project.name);
      setCurrentProject(project.name);
      try {
        if (project.path) {
          if (typeof clearRemovedProjectPath === 'function') clearRemovedProjectPath(project.path);
          if (typeof recordRecentProject === 'function') recordRecentProject(project);
        }
        localStorage.setItem('custos_current_project', project.name);
        localStorage.setItem('custos_current_project_path', project.path);
        emitAppEvent('custos:project-opened', project);
      } catch {}
      if (project.path) {
        daemonClient
          .detectWorkspace(project.path)
          .then((det) => {
            if (seq !== detectionSeqRef.current) return;
            setActiveDetection(det);
          })
          .catch(() => {});
      }
    },
    [onProjectRegistered, setCurrentProject]
  );

  const handleOpenFolderDirect = useCallback(async () => {
    let seq = ++detectionSeqRef.current;
    try {
      const chosen = await daemonClient.pickFolder();
      if (!chosen || seq !== detectionSeqRef.current) return;
      if (typeof clearRemovedProjectPath === 'function') clearRemovedProjectPath(chosen);
      const detection = await daemonClient.detectWorkspace(chosen);
      if (seq !== detectionSeqRef.current) return;
      setActiveDetection(detection);
      const projectName = chosen.split('/').filter(Boolean).pop() || detection.name || 'Project';

      if (detection.sub_repositories && detection.sub_repositories.length > 0) {
        let firstWsId: string | null = null;
        for (const sub of detection.sub_repositories) {
          if (seq !== detectionSeqRef.current) return;
          if (typeof clearRemovedProjectPath === 'function') clearRemovedProjectPath(sub.path);
          try {
            const ws = await daemonClient.createWorkspace({
              name: sub.name,
              path: sub.path,
              kind: {
                type: 'git',
                repo_path: sub.path,
                branch: sub.branch || 'main',
              },
            });
            if (!firstWsId && ws?.id) firstWsId = ws.id;
          } catch (e) {
            console.warn(`Failed to auto-create workspace for sub-repo ${sub.name}:`, e);
          }
        }

        if (seq !== detectionSeqRef.current) return;
        handleProjectOpened({
          name: projectName,
          path: chosen,
          isGit: false,
        });

        seq = detectionSeqRef.current;
        const refreshed = await refreshWorkspaces();
        if (seq !== detectionSeqRef.current) return;
        if (firstWsId) {
          setActiveWorkspaceId(firstWsId);
        } else if (refreshed && refreshed[0]) {
          setActiveWorkspaceId(refreshed[0].id);
        }

        showToast(`Opened project "${projectName}" with ${detection.sub_repositories.length} workspaces.`);
        return;
      }

      const name = detection.name || projectName;
      const isGit = detection.is_git;
      const branch = detection.branch || 'main';
      const targetRoot = detection.root_path || chosen;
      if (typeof clearRemovedProjectPath === 'function') clearRemovedProjectPath(targetRoot);

      const ws = await daemonClient.createWorkspace({
        name,
        path: targetRoot,
        kind: isGit
          ? {
              type: 'git',
              repo_path: targetRoot,
              branch,
            }
          : {
              type: 'folder',
              path: targetRoot,
            },
      });

      if (seq !== detectionSeqRef.current) return;
      handleProjectOpened({
        name: projectName,
        path: targetRoot,
        isGit,
        branch: isGit ? branch : undefined,
      });

      seq = detectionSeqRef.current;
      const refreshed = await refreshWorkspaces();
      if (seq !== detectionSeqRef.current) return;
      if (ws?.id) {
        setActiveWorkspaceId(ws.id);
      } else if (refreshed && refreshed[0]) {
        setActiveWorkspaceId(refreshed[0].id);
      }
      showToast(`Opened folder "${name}" as a workspace.`);
    } catch (e) {
      if (seq !== detectionSeqRef.current) return;
      console.warn('Direct pick folder fallback to dialog:', e);
      if (onOpenProjectFallback) {
        onOpenProjectFallback();
      } else {
        showToast(`Error opening folder: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }, [handleProjectOpened, onOpenProjectFallback, refreshWorkspaces, setActiveWorkspaceId, showToast]);

  // Initial detection: honor explicit user close/remove state and never resurrect CWD projects once initialized
  useEffect(() => {
    let cancelled = false;
    const seq = ++detectionSeqRef.current;
    const initWorkspace = async () => {
      let currentPath: string | null = null;
      let userCleared = false;
      const removedPaths = new Set<string>();
      try {
        currentPath = localStorage.getItem('custos_current_project_path');
        userCleared = localStorage.getItem('custos.user_cleared_projects') === '1';
        const rawRemoved = localStorage.getItem('custos.removed_project_paths.v1');
        if (rawRemoved) {
          const parsed = JSON.parse(rawRemoved);
          if (Array.isArray(parsed)) {
            parsed.forEach((p: string) => removedPaths.add(String(p).replace(/\/+$/, '')));
          }
        }
      } catch {}
      const isRemovedLocal = (raw?: string | null) => {
        const clean = String(raw || '').trim().replace(/\/+$/, '');
        if (!clean || removedPaths.size === 0) return false;
        if (removedPaths.has(clean)) return true;
        for (const rem of removedPaths) {
          if (rem && clean.startsWith(`${rem}/`)) return true;
        }
        return false;
      };
      if (userCleared) {
        try { localStorage.removeItem('custos_current_project_path'); } catch {}
        return;
      }
      if (currentPath && isRemovedLocal(currentPath)) {
        try { localStorage.removeItem('custos_current_project_path'); } catch {}
        return;
      }
      if (!currentPath) {
        return;
      }
      const candidates = [currentPath];

      for (const probePath of candidates) {
        try {
          const det = await daemonClient.detectWorkspace(probePath);
          if (cancelled || seq !== detectionSeqRef.current) return;
          if (det && ((det.sub_repositories && det.sub_repositories.length > 0) || det.is_git || currentPath)) {
            const detectedPath = det.root_path || det.path || probePath;
            if (isRemovedLocal(detectedPath)) continue;
            const visibleSubs = det.sub_repositories
              ? det.sub_repositories.filter((s) => !isRemovedLocal(s.path))
              : undefined;
            if (det.sub_repositories && det.sub_repositories.length > 0 && (!visibleSubs || visibleSubs.length === 0)) {
              continue;
            }
            setActiveDetection(visibleSubs ? { ...det, sub_repositories: visibleSubs } : det);
            try {
              localStorage.setItem('custos_current_project_path', detectedPath);
              localStorage.setItem('custos.workspaces_initialized.v1', '1');
            } catch {}
            const projName = (det.name && det.name !== 'Project') ? det.name : detectedPath.split('/').filter(Boolean).pop() || 'Project';
            setCurrentProject(projName);
            onProjectRegistered(projName);

            if (visibleSubs && visibleSubs.length > 0) {
              const existingList = await daemonClient.listWorkspaces();
              if (cancelled || seq !== detectionSeqRef.current) return;
              for (const sub of visibleSubs) {
                if (cancelled || seq !== detectionSeqRef.current) return;
                const found = existingList.find((w) => w.path === sub.path && w.status !== 'archived');
                if (!found) {
                  await daemonClient.createWorkspace({
                    name: sub.name,
                    path: sub.path,
                    kind: {
                      type: 'git',
                      repo_path: sub.path,
                      branch: sub.branch || 'main',
                    },
                  }).catch(() => null);
                  if (cancelled || seq !== detectionSeqRef.current) return;
                }
              }
              await refreshWorkspaces();
            } else {
              const existingList = await daemonClient.listWorkspaces();
              if (cancelled || seq !== detectionSeqRef.current) return;
              if (existingList.length === 0 && detectedPath) {
                const ws = await daemonClient.createWorkspace({
                  name: det.name || 'Workspace',
                  path: detectedPath,
                  kind: det.is_git ? {
                    type: 'git',
                    repo_path: detectedPath,
                    branch: det.branch || 'main',
                  } : {
                    type: 'folder',
                    path: detectedPath,
                  },
                }).catch(() => null);
                if (cancelled || seq !== detectionSeqRef.current) return;
                if (ws?.id) {
                  setActiveWorkspaceId(ws.id);
                  await refreshWorkspaces();
                }
              }
            }
            return;
          }
        } catch {
          if (cancelled || seq !== detectionSeqRef.current) return;
        }
      }
    };

    void initWorkspace();
    return () => { cancelled = true; };
  }, [refreshWorkspaces, setActiveWorkspaceId, setCurrentProject, onProjectRegistered]);

  return useMemo(() => ({
    workspaces,
    activeWorkspaceId,
    setActiveWorkspaceId,
    activeWorkspace,
    refreshWorkspaces,
    activeDetection,
    setActiveDetection,
    refreshWorkspaceDetection,
    handleProjectOpened,
    handleOpenFolderDirect,
  }), [
    workspaces, activeWorkspaceId, setActiveWorkspaceId, activeWorkspace,
    refreshWorkspaces, activeDetection, refreshWorkspaceDetection,
    handleProjectOpened, handleOpenFolderDirect,
  ]);
}
