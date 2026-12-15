import { useEffect, useState } from 'react';
import type { ActiveWorkbench } from '@/types/workbench';

export interface ResearchStudySelection {
  path: string | null;
  name: string | null;
}

function readResearchStudyFromStorage(): ResearchStudySelection {
  try {
    return {
      path: localStorage.getItem('custos_project_research_path'),
      name: localStorage.getItem('custos_project_research_name'),
    };
  } catch {
    return { path: null, name: null };
  }
}

export function useResearchStudySelection(): ResearchStudySelection {
  const [selection, setSelection] = useState<ResearchStudySelection>(readResearchStudyFromStorage);

  useEffect(() => {
    const sync = (event?: Event) => {
      if (event instanceof CustomEvent && event.detail && typeof event.detail === 'object') {
        const detail = event.detail as { path?: string | null; name?: string | null };
        setSelection({
          path: detail.path ?? null,
          name: detail.name ?? null,
        });
        return;
      }
      setSelection(readResearchStudyFromStorage());
    };
    window.addEventListener('custos:research-study-changed', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('custos:research-study-changed', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  return selection;
}

function normalizePath(p: string): string {
  return p.replace(/\/+$/, '');
}

export function resolveBoundWorkspace<TWorkspace extends { id: string; path: string }>(params: {
  mode: ActiveWorkbench;
  activeWorkspace: TWorkspace | null;
  workspaces: TWorkspace[];
  inspectedTab?: { workspaceId?: string; type?: string };
  isWebTabOpen: boolean;
  researchStudyPath: string | null;
  quantStrategyId: string;
}): TWorkspace | null {
  const {
    mode,
    activeWorkspace,
    workspaces,
    inspectedTab,
    isWebTabOpen,
    researchStudyPath,
    quantStrategyId,
  } = params;

  if (isWebTabOpen && inspectedTab?.workspaceId && (mode === 'engineering' || inspectedTab.type === 'files')) {
    return workspaces.find((w) => w.id === inspectedTab.workspaceId) || null;
  }

  if (mode === 'engineering') {
    return activeWorkspace;
  }

  if (mode === 'research') {
    if (!researchStudyPath) return null;
    const target = normalizePath(researchStudyPath);
    return workspaces.find((w) => normalizePath(w.path) === target) || null;
  }

  if (mode === 'quant') {
    if (quantStrategyId && inspectedTab?.workspaceId) {
      return workspaces.find((w) => w.id === inspectedTab.workspaceId) || null;
    }
    return null;
  }

  return null;
}
