import { useState, useEffect, useMemo } from 'react';
import { daemonClient } from '@/api/daemon_client';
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
  onSelectWorkspace: (id: string) => void;
  refreshWorkspaces: () => Promise<ExecutionWorkspace[]>;
  onSelectWorkspaceItem: (wsId: string, wsPath: string) => Promise<void>;
  onShowToast?: (msg: string) => void;
}) {
  const {
    workspaces,
    activeWorkspaceId,
    onSelectWorkspace,
    refreshWorkspaces,
    onSelectWorkspaceItem,
    onShowToast,
  } = params;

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
    const ws = workspaces.find((w) => normPath(w.path) === normPath(path));
    if (ws?.id) onSelectWorkspace(ws.id);
  };

  const handleCloseStudy = (path: string) => {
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

  const handleConfirmRemoveProject = async (workspaceIds: string[], name: string) => {
    for (const id of workspaceIds) {
      await daemonClient.archiveWorkspace(id, false, false);
    }
    const updated = await refreshWorkspaces();
    if (activeWorkspaceId && workspaceIds.includes(activeWorkspaceId)) {
      const successor = (updated || []).find((w) => !workspaceIds.includes(w.id));
      onSelectWorkspace(successor?.id ?? '');
    }
    onShowToast?.(`Removed "${name}" from Custos (files kept on disk).`);
  };

  const handleConfirmDeleteWorktree = async (id: string, name: string, force: boolean) => {
    await daemonClient.archiveWorkspace(id, true, force);
    const updated = await refreshWorkspaces();
    if (activeWorkspaceId === id) {
      const successor = (updated || []).find((w) => w.id !== id);
      onSelectWorkspace(successor?.id ?? '');
    }
    onShowToast?.(`Deleted worktree "${name}".`);
  };

  return {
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
