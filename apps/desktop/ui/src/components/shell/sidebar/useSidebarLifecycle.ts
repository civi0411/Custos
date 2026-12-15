import { useState, useEffect, useMemo } from 'react';
import { daemonClient } from '@/api/daemon_client';
import { addRemovedProjectPaths, readRemovedProjectPaths } from '@/context/app/workspaces';
import type { ExecutionWorkspace, WorkspaceDetectionResult } from '@/types/domain';
import { normPath, type WorktreeItem } from './types';
import type { ResearchStudyItem } from './ResearchStudyExplorer';
import type { LifecycleModalTarget } from './WorkspaceLifecycleModal';

function loadInitialStudies(): ResearchStudyItem[] {
  try {
    const raw = localStorage.getItem('custos.research.studies-list');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
    const legacyPath = localStorage.getItem('custos_project_research_path');
    if (legacyPath) {
      const legacyName =
        localStorage.getItem('custos_project_research_name') ||
        legacyPath.split('/').filter(Boolean).pop() ||
        'Study';
      return [{ path: legacyPath, name: legacyName }];
    }
  } catch {}
  return [];
}

export function useSidebarLifecycle(params: {
  workspaces: ExecutionWorkspace[];
  activeWorkspaceId?: string;
  currentProjectPath?: string;
  onSelectWorkspace: (id: string) => void;
  refreshWorkspaces: () => Promise<ExecutionWorkspace[]>;
  refreshWorkspaceDetection?: () => Promise<void>;
  setActiveDetection?: React.Dispatch<React.SetStateAction<WorkspaceDetectionResult | null>>;
  setCurrentProject?: (name: string) => void;
  onSelectWorkspaceItem: (wsId: string, wsPath: string) => Promise<void>;
  onShowToast?: (msg: string) => void;
}) {
  const {
    workspaces,
    activeWorkspaceId,
    currentProjectPath,
    onSelectWorkspace,
    refreshWorkspaces,
    refreshWorkspaceDetection,
    setActiveDetection,
    setCurrentProject,
    onSelectWorkspaceItem,
    onShowToast,
  } = params;

  const [removedPathsVersion, setRemovedPathsVersion] = useState(0);
  const removedPaths = useMemo(() => {
    void removedPathsVersion;
    return readRemovedProjectPaths();
  }, [removedPathsVersion, workspaces.length]);

  useEffect(() => {
    const syncRemoved = () => setRemovedPathsVersion((v) => v + 1);
    window.addEventListener('custos:project-opened', syncRemoved);
    window.addEventListener('custos:projects-removed', syncRemoved);
    return () => {
      window.removeEventListener('custos:project-opened', syncRemoved);
      window.removeEventListener('custos:projects-removed', syncRemoved);
    };
  }, []);

  const [hiddenRepos, setHiddenRepos] = useState<Record<string, string>>(() => {
    try { return JSON.parse(localStorage.getItem('custos.sidebar.hidden-repos') || '{}'); }
    catch { return {}; }
  });
  const [sleepingWorktrees, setSleepingWorktrees] = useState<Set<string>>(() => new Set());
  const [lifecycleTarget, setLifecycleTarget] = useState<LifecycleModalTarget | null>(null);

  const [researchStudies, setResearchStudies] = useState<ResearchStudyItem[]>(loadInitialStudies);
  const [researchPath, setResearchPath] = useState<string | null>(() => {
    try { return localStorage.getItem('custos_project_research_path'); } catch { return null; }
  });
  const [researchDetection, setResearchDetection] = useState<WorkspaceDetectionResult | null>(null);

  useEffect(() => {
    try { localStorage.setItem('custos.sidebar.hidden-repos', JSON.stringify(hiddenRepos)); } catch {}
  }, [hiddenRepos]);

  useEffect(() => {
    try { localStorage.setItem('custos.research.studies-list', JSON.stringify(researchStudies)); } catch {}
  }, [researchStudies]);

  useEffect(() => {
    if (!researchPath) {
      setResearchDetection(null);
      return;
    }
    let isMounted = true;
    daemonClient
      .detectWorkspace(researchPath)
      .then((det) => { if (isMounted && det) setResearchDetection(det); })
      .catch(() => {});
    return () => { isMounted = false; };
  }, [researchPath]);

  const hiddenEntries = useMemo(
    () => Object.entries(hiddenRepos).map(([key, name]) => ({ key, name })),
    [hiddenRepos]
  );

  const handleOpenStudyFolder = async () => {
    try {
      const chosen = await daemonClient.pickFolder();
      if (!chosen) return;
      const det = await daemonClient.detectWorkspace(chosen);
      const studyName = det?.name || chosen.split('/').filter(Boolean).pop() || 'Study';
      localStorage.setItem('custos_project_research_path', chosen);
      localStorage.setItem('custos_project_research_name', studyName);
      window.dispatchEvent(new CustomEvent('custos:research-study-changed', { detail: { path: chosen, name: studyName } }));
      setResearchPath(chosen);
      setResearchDetection(det);
      setResearchStudies((prev) =>
        prev.some((s) => s.path === chosen) ? prev : [{ path: chosen, name: studyName }, ...prev]
      );
      const ws = await daemonClient.createWorkspace({
        name: studyName,
        path: chosen,
        kind: { type: 'folder', path: chosen },
        metadata: { pack: 'research' },
      });
      await refreshWorkspaces();
      if (ws?.id) onSelectWorkspace(ws.id);
      onShowToast?.(`Opened research study: ${studyName}`);
    } catch (err: any) {
      onShowToast?.(`Failed to open study: ${err?.message || err}`);
    }
  };

  const handleSelectStudy = (path: string) => {
    const item = researchStudies.find((s) => s.path === path);
    setResearchPath(path);
    try {
      localStorage.setItem('custos_project_research_path', path);
      if (item?.name) localStorage.setItem('custos_project_research_name', item.name);
    } catch {}
    window.dispatchEvent(new CustomEvent('custos:research-study-changed', { detail: { path, name: item?.name ?? null } }));
    const ws = workspaces.find((w) => normPath(w.path) === normPath(path));
    if (ws?.id) onSelectWorkspace(ws.id);
  };

  const handleCloseStudy = (path: string) => {
    const matchedWs = workspaces.find((w) => normPath(w.path) === normPath(path));
    if (matchedWs?.id) {
      void daemonClient.deleteWorkspace(matchedWs.id, false, false).then(() => refreshWorkspaces()).catch(() => {});
    }
    const next = researchStudies.filter((s) => s.path !== path);
    setResearchStudies(next);
    if (researchPath === path) {
      const successor = next[0] ?? null;
      setResearchPath(successor?.path ?? null);
      try {
        if (successor) {
          localStorage.setItem('custos_project_research_path', successor.path);
          localStorage.setItem('custos_project_research_name', successor.name);
        } else {
          localStorage.removeItem('custos_project_research_path');
          localStorage.removeItem('custos_project_research_name');
        }
      } catch {}
      window.dispatchEvent(new CustomEvent('custos:research-study-changed', { detail: { path: successor?.path ?? null, name: successor?.name ?? null } }));
    }
    onShowToast?.('Closed research study from sidebar.');
  };

  const wakeWorktree = (wsId: string) => {
    setSleepingWorktrees((prev) => {
      if (!prev.has(wsId)) return prev;
      const next = new Set(prev);
      next.delete(wsId);
      return next;
    });
  };

  const handleToggleSleepWorktree = (wt: WorktreeItem) => {
    const willSleep = !sleepingWorktrees.has(wt.id);
    setSleepingWorktrees((prev) => {
      const next = new Set(prev);
      if (willSleep) next.add(wt.id);
      else next.delete(wt.id);
      return next;
    });
    if (willSleep) {
      window.dispatchEvent(new CustomEvent('custos:sleep-workspace', { detail: { workspaceId: wt.id } }));
      onShowToast?.(`Put "${wt.branch || wt.name}" to sleep — live tabs closed.`);
    } else {
      void onSelectWorkspaceItem(wt.id, wt.path);
      onShowToast?.(`Woke "${wt.branch || wt.name}".`);
    }
  };

  const handleConfirmRemoveProject = async (workspaceIds: string[], name: string, targetPaths: string[] = []) => {
    const isSynthetic = (id: string) => !id || /^(sub_|wt_|ws_root$|proj_)/.test(id);
    const seedRealIds = new Set(workspaceIds.filter((id) => !isSynthetic(id)));
    const collectedPaths = new Set<string>(targetPaths.map((p) => normPath(p)).filter(Boolean));
    for (const id of seedRealIds) {
      const found = workspaces.find((w) => w.id === id);
      if (found?.path) collectedPaths.add(normPath(found.path));
      if (found?.kind?.type === 'git' && found.kind.repo_path) collectedPaths.add(normPath(found.kind.repo_path));
      if (found?.kind?.type === 'folder' && found.kind.path) collectedPaths.add(normPath(found.kind.path));
    }

    const matchesRemovedPath = (raw?: string | null) => {
      const clean = normPath(raw || '');
      if (!clean || collectedPaths.size === 0) return false;
      if (collectedPaths.has(clean)) return true;
      for (const rem of collectedPaths) {
        if (rem && clean.startsWith(`${rem}/`)) return true;
      }
      return false;
    };

    for (const ws of workspaces) {
      const wsPath = ws.path || (ws.kind?.type === 'folder' ? ws.kind.path : ws.kind?.type === 'git' ? ws.kind.repo_path : '');
      const repoPath = ws.kind?.type === 'git' ? ws.kind.repo_path : '';
      if (seedRealIds.has(ws.id) || matchesRemovedPath(wsPath) || matchesRemovedPath(repoPath)) {
        seedRealIds.add(ws.id);
        if (wsPath) collectedPaths.add(normPath(wsPath));
      }
    }

    const realIds = Array.from(seedRealIds);
    const allKnownIds = Array.from(new Set([...workspaceIds, ...realIds]));

    if (collectedPaths.size > 0) {
      addRemovedProjectPaths(Array.from(collectedPaths));
      setRemovedPathsVersion((v) => v + 1);
    }

    // Prune activeDetection immediately so synthetic multi-repo / single-repo nodes vanish synchronously
    let hasRemainingSubRepos = false;
    setActiveDetection?.((prev) => {
      if (!prev) return null;
      const rootNorm = normPath(prev.root_path || prev.path || '');
      if (rootNorm && matchesRemovedPath(rootNorm)) return null;
      if (prev.sub_repositories && prev.sub_repositories.length > 0) {
        const nextSubs = prev.sub_repositories.filter((sub) => !matchesRemovedPath(sub.path));
        hasRemainingSubRepos = nextSubs.length > 0;
        return nextSubs.length > 0 ? { ...prev, sub_repositories: nextSubs } : null;
      }
      return null;
    });

    // Close open tabs and terminate PTY sessions belonging to the removed project/worktrees
    window.dispatchEvent(
      new CustomEvent('custos:projects-removed', {
        detail: { workspaceIds: allKnownIds, paths: Array.from(collectedPaths) },
      })
    );
    for (const wsId of allKnownIds) {
      window.dispatchEvent(new CustomEvent('custos:sleep-workspace', { detail: { workspaceId: wsId } }));
    }

    if (realIds.length > 0) {
      try {
        await daemonClient.deleteWorkspace(realIds, false, false);
      } catch {
        for (const id of realIds) {
          await daemonClient.archiveWorkspace(id, false, false).catch(() => {});
        }
      }
    }

    const updated = await refreshWorkspaces();
    const remaining = (updated || []).filter((w) => !seedRealIds.has(w.id) && !matchesRemovedPath(w.path));
    const normRoot = normPath(currentProjectPath || '');
    const removedCurrentRoot =
      (normRoot && matchesRemovedPath(normRoot)) ||
      workspaceIds.includes('proj_root') ||
      workspaceIds.includes('ws_root') ||
      workspaceIds.includes('proj_agenthub');

    if (remaining.length === 0 && !hasRemainingSubRepos) {
      setActiveDetection?.(null);
      try {
        localStorage.removeItem('custos_current_project_path');
        localStorage.removeItem('custos_current_project');
        localStorage.setItem('custos.user_cleared_projects', '1');
      } catch {}
      onSelectWorkspace('');
      setCurrentProject?.('Workspace');
    } else if (removedCurrentRoot || (activeWorkspaceId && allKnownIds.includes(activeWorkspaceId))) {
      const successor = remaining[0];
      onSelectWorkspace(successor?.id ?? '');
      if (successor?.name) {
        setCurrentProject?.(successor.name);
        if (successor.path) {
          try {
            localStorage.setItem('custos_current_project', successor.name);
            localStorage.setItem('custos_current_project_path', successor.path);
          } catch {}
        }
      }
    }
    onShowToast?.(`Closed "${name}" (files kept on disk).`);
  };

  const handleConfirmDeleteWorktree = async (id: string, name: string, force: boolean, wtPath?: string, repoPath?: string) => {
    let targetId = id;
    if (id.startsWith('wt_') && wtPath && repoPath) {
      const reg = await daemonClient.createWorkspace({
        name,
        path: wtPath,
        kind: { type: 'git', repo_path: repoPath, branch: name },
      });
      targetId = reg.id;
    }
    try {
      await daemonClient.deleteWorkspace(targetId, true, force);
    } catch {
      await daemonClient.archiveWorkspace(targetId, true, force);
    }
    const closedIds = Array.from(new Set([id, targetId]));
    window.dispatchEvent(
      new CustomEvent('custos:projects-removed', {
        detail: { workspaceIds: closedIds, paths: wtPath ? [normPath(wtPath)] : [] },
      })
    );
    for (const cid of closedIds) {
      window.dispatchEvent(new CustomEvent('custos:sleep-workspace', { detail: { workspaceId: cid } }));
    }
    const [updated] = await Promise.all([
      refreshWorkspaces(),
      refreshWorkspaceDetection ? refreshWorkspaceDetection() : Promise.resolve(),
    ]);
    if (activeWorkspaceId === id || activeWorkspaceId === targetId) {
      const sameRepo = repoPath
        ? (updated || []).find((w) => w.id !== targetId && w.kind?.type === 'git' && normPath(w.kind.repo_path) === normPath(repoPath))
        : null;
      const successor = sameRepo || (updated || []).find((w) => w.id !== targetId);
      onSelectWorkspace(successor?.id ?? '');
    }
    onShowToast?.(`Deleted worktree "${name}".`);
  };

  return {
    removedPaths,
    hiddenRepos,
    setHiddenRepos,
    hiddenEntries,
    sleepingWorktrees,
    wakeWorktree,
    lifecycleTarget,
    setLifecycleTarget,
    researchStudies,
    researchPath,
    researchDetection,
    setResearchDetection,
    handleOpenStudyFolder,
    handleSelectStudy,
    handleCloseStudy,
    handleToggleSleepWorktree,
    handleConfirmRemoveProject,
    handleConfirmDeleteWorktree,
  };
}
