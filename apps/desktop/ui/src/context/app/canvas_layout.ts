import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  canonicalTabType,
  releaseTabResources,
  type OrcaTab,
  type OrcaTabId,
  type ResourceTabsState,
} from '@/components/workbenches/OrcaTabbedContainer';
import { MULTI_INSTANCE_TAB_TYPES, workbenchRegistry } from '@/architecture/workbenchRegistry';

export type ActiveWorkbench = 'copilot' | 'engineering' | 'research' | 'quant';

export const getDefaultTabForMode = (_mode: ActiveWorkbench, workspaceId?: string): { tabs: OrcaTab[]; activeTabId: string } => ({
  tabs: [{ id: 'conversation', type: 'conversation', title: 'Chat', url: 'custos://chat', ...(workspaceId ? { workspaceId } : {}) }],
  activeTabId: 'conversation',
});

export function sanitizeScopeTabs(scopeKey: string, tabs: OrcaTab[], activeTabId: string): { tabs: OrcaTab[]; activeTabId: string } {
  let scopeWorkbench: ActiveWorkbench | null = null;
  try {
    const parsed = JSON.parse(scopeKey);
    if (Array.isArray(parsed) && typeof parsed[1] === 'string') {
      scopeWorkbench = workbenchRegistry.resolve(parsed[1]).id;
    }
  } catch { /* legacy key */ }

  const seenSingletons = new Set<string>();
  const seenChatSessionKeys = new Set<string>();
  const cleaned: OrcaTab[] = [];
  for (const raw of tabs) {
    const type = canonicalTabType((raw.type || 'conversation') as OrcaTabId);
    if (type === 'unsupported') continue;
    const owner = workbenchRegistry.resolveOwnerForTab(type);
    if (scopeWorkbench && owner && owner !== scopeWorkbench) continue;
    if (scopeWorkbench && !workbenchRegistry.isTabAllowed(scopeWorkbench, type)) continue;
    if (type === 'conversation') {
      const chatKey = raw.sessionId || '__unbound__';
      if (seenChatSessionKeys.has(chatKey)) continue;
      seenChatSessionKeys.add(chatKey);
    } else if (!MULTI_INSTANCE_TAB_TYPES.has(type)) {
      if (seenSingletons.has(type)) continue;
      seenSingletons.add(type);
    }
    cleaned.push(type === raw.type ? raw : { ...raw, type });
  }
  const nextActive = cleaned.some((t) => t.id === activeTabId) ? activeTabId : (cleaned[0]?.id || '');
  return { tabs: cleaned, activeTabId: nextActive };
}

export interface CanvasLayoutDeps {
  currentProject: string;
  activeWorkbench: ActiveWorkbench;
  activeWorkspaceId: string;
  activeSessionId: string;
}

export function useCanvasLayoutSlice({
  currentProject,
  activeWorkbench,
  activeWorkspaceId,
  activeSessionId,
}: CanvasLayoutDeps) {
  const workspaceScope = activeWorkbench === 'copilot' ? '' : (activeWorkspaceId || '');
  const tabScope = useMemo(
    () => JSON.stringify([currentProject, activeWorkbench, workspaceScope]),
    [currentProject, activeWorkbench, workspaceScope]
  );
  const [canvasViews, setCanvasViews] = useState<Record<string, { open: boolean; expanded: boolean }>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('custos.canvas-views.v1') || '{}');
      return Object.fromEntries(Object.entries(saved).filter((entry): entry is [string, { open: boolean; expanded: boolean }] => {
        const value = entry[1] as { open?: unknown; expanded?: unknown } | null;
        return !!value && typeof value.open === 'boolean' && typeof value.expanded === 'boolean';
      }));
    } catch { return {}; }
  });
  const isWebTabOpen = canvasViews[tabScope]?.open ?? true;
  const isWebTabExpanded = canvasViews[tabScope]?.expanded ?? false;
  const setIsWebTabOpen = useCallback((update: React.SetStateAction<boolean>) => {
    setCanvasViews(previous => {
      const view = previous[tabScope] || { open: false, expanded: false };
      const open = typeof update === 'function' ? update(view.open) : update;
      return { ...previous, [tabScope]: { open, expanded: open && view.expanded } };
    });
  }, [tabScope]);
  const setIsWebTabExpanded = useCallback((update: React.SetStateAction<boolean>) => {
    setCanvasViews(previous => {
      const view = previous[tabScope] || { open: false, expanded: false };
      return { ...previous, [tabScope]: { ...view, expanded: typeof update === 'function' ? update(view.expanded) : update } };
    });
  }, [tabScope]);
  const toggleWebTab = useCallback(() => setIsWebTabOpen(previous => !previous), [setIsWebTabOpen]);
  const toggleExpandWebTab = useCallback(() => setIsWebTabExpanded(previous => !previous), [setIsWebTabExpanded]);

  const [isInspectorOpen, setIsInspectorOpen] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('custos.inspector-open');
      if (saved !== null) return saved === 'true';
      // Default Right Inspector closed across all viewports so the main workspace starts calm and wide.
      return false;
    } catch {
      return false;
    }
  });

  const setIsInspectorOpenPersisted = useCallback((update: React.SetStateAction<boolean>) => {
    setIsInspectorOpen((prev) => {
      const next = typeof update === 'function' ? update(prev) : update;
      try {
        localStorage.setItem('custos.inspector-open', String(next));
      } catch {}
      return next;
    });
  }, []);

  const toggleInspector = useCallback(() => setIsInspectorOpenPersisted((previous) => !previous), [setIsInspectorOpenPersisted]);
  const [requestedInspectorTab, setRequestedInspectorTab] = useState<{ tab: string; nonce: number } | null>(null);
  const openInspectorTab = useCallback((tab: string) => {
    setIsInspectorOpenPersisted(true);
    setRequestedInspectorTab({ tab, nonce: Date.now() });
  }, [setIsInspectorOpenPersisted]);
  const [isResourcePickerOpen, setIsResourcePickerOpen] = useState<boolean>(false);

  const [tabStates, setTabStates] = useState<Record<string, { tabs: OrcaTab[]; activeTabId: string }>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('custos.resource-tabs.v1') || '{}');
      if (saved.version !== 1 || !saved.scopes || typeof saved.scopes !== 'object') return {};
      return Object.fromEntries(Object.entries(saved.scopes).filter((entry): entry is [string, { tabs: OrcaTab[]; activeTabId: string }] => {
        const value = entry[1] as { tabs?: OrcaTab[]; activeTabId?: string } | null;
        return !!value && Array.isArray(value.tabs) && value.tabs.length <= 100 && typeof value.activeTabId === 'string'
          && new Set(value.tabs.map(tab => tab?.id)).size === value.tabs.length
          && value.tabs.every(tab => tab && typeof tab.id === 'string' && typeof tab.title === 'string' && typeof tab.url === 'string' && typeof tab.type === 'string' && ['workspaceId', 'sessionId', 'taskId', 'agentId', 'runId', 'artifactId', 'sourceId', 'revision'].every(key => tab[key as keyof OrcaTab] === undefined || typeof tab[key as keyof OrcaTab] === 'string'));
      }).map(([scopeKey, value]) => {
        return [scopeKey, sanitizeScopeTabs(scopeKey, value.tabs, value.activeTabId)];
      }));
    } catch { return {}; }
  });

  useEffect(() => {
    try {
      localStorage.setItem('custos.resource-tabs.v1', JSON.stringify({ version: 1, scopes: tabStates }));
    } catch { /* Ignore */ }
  }, [tabStates]);

  // Purge persisted tab scopes & live PTY bindings whenever projects/worktrees are closed or deleted
  useEffect(() => {
    const onProjectsRemoved = (ev: Event) => {
      const detail = (ev as CustomEvent<{ workspaceIds?: string[] }>).detail;
      const removedIds = new Set((detail?.workspaceIds || []).filter(Boolean));
      if (removedIds.size === 0) return;
      setTabStates((prev) => {
        let changed = false;
        const next: Record<string, { tabs: OrcaTab[]; activeTabId: string }> = {};
        for (const [scopeKey, state] of Object.entries(prev)) {
          let scopeWs = '';
          let scopeWb = '';
          try {
            const parsed = JSON.parse(scopeKey);
            if (Array.isArray(parsed)) {
              scopeWb = String(parsed[1] || '');
              scopeWs = String(parsed[2] || '');
            }
          } catch {}
          if (scopeWs && removedIds.has(scopeWs)) {
            changed = true;
            for (const t of state.tabs) releaseTabResources(t.id);
            try { localStorage.removeItem(`custos.canvas.v1:${scopeKey}`); } catch {}
            continue;
          }
          if (scopeWb === 'engineering' && !scopeWs) {
            changed = true;
            for (const t of state.tabs) releaseTabResources(t.id);
            try { localStorage.removeItem(`custos.canvas.v1:${scopeKey}`); } catch {}
            continue;
          }
          const filteredTabs = state.tabs.filter((t) => {
            if (t.workspaceId && removedIds.has(t.workspaceId)) {
              releaseTabResources(t.id);
              changed = true;
              return false;
            }
            return true;
          });
          next[scopeKey] = filteredTabs.length === state.tabs.length
            ? state
            : {
                tabs: filteredTabs,
                activeTabId: filteredTabs.some((t) => t.id === state.activeTabId)
                  ? state.activeTabId
                  : (filteredTabs[0]?.id || ''),
              };
        }
        return changed ? next : prev;
      });
    };
    window.addEventListener('custos:projects-removed', onProjectsRemoved);
    return () => window.removeEventListener('custos:projects-removed', onProjectsRemoved);
  }, []);

  const currentTabState = useMemo(() => {
    let rawState = tabStates[tabScope];
    if (!rawState && workspaceScope) {
      for (const [scopeKey, candidate] of Object.entries(tabStates)) {
        try {
          const parsed = JSON.parse(scopeKey);
          if (Array.isArray(parsed) && parsed[1] === activeWorkbench && parsed[2] === workspaceScope) {
            rawState = candidate;
            break;
          }
        } catch {}
      }
    }
    const baseState = rawState ?? getDefaultTabForMode(activeWorkbench, workspaceScope || undefined);
    const state = sanitizeScopeTabs(tabScope, baseState.tabs, baseState.activeTabId);
    const SESSION_INDEPENDENT_TABS = new Set([
      'tasks',
      'notes',
      'drafts',
      'outbox',
      'automations',
      'connections',
      'fleet',
    ]);

    return {
      ...state,
      tabs: state.tabs.map((tab) => ({
        ...tab,
        workspaceId: tab.workspaceId || workspaceScope || activeWorkspaceId || undefined,
        sessionId: SESSION_INDEPENDENT_TABS.has(tab.type || '')
          ? tab.sessionId
          : tab.sessionId || activeSessionId || undefined,
      })),
    };
  }, [tabStates, tabScope, activeWorkbench, workspaceScope, activeWorkspaceId, activeSessionId]);

  const setTabs = useCallback((update: React.SetStateAction<OrcaTab[]>) => {
    setTabStates((previous) => {
      const current = previous[tabScope] ?? getDefaultTabForMode(activeWorkbench, workspaceScope || undefined);
      const tabs = typeof update === 'function' ? update(current.tabs) : update;
      return { ...previous, [tabScope]: { ...current, tabs } };
    });
  }, [tabScope, activeWorkbench, workspaceScope]);

  const setActiveTabId = useCallback((update: React.SetStateAction<string>) => {
    setTabStates((previous) => {
      const current = previous[tabScope] ?? getDefaultTabForMode(activeWorkbench, workspaceScope || undefined);
      const activeTabId = typeof update === 'function' ? update(current.activeTabId) : update;
      return { ...previous, [tabScope]: { ...current, activeTabId } };
    });
  }, [tabScope, activeWorkbench, workspaceScope]);

  const [splitPercent, setSplitPercent] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('custos_split_pct');
      if (saved) {
        const val = parseFloat(saved);
        if (!isNaN(val) && val >= 20 && val <= 80) return val;
      }
    } catch {}
    return 42;
  });

  useEffect(() => {
    try {
      localStorage.setItem('custos_split_pct', splitPercent.toString());
    } catch {}
  }, [splitPercent]);

  const [splitTabId, setSplitTabId] = useState<string | null>(null);
  const [pendingSplit, setPendingSplit] = useState<{ tabId: string; nonce: number; ratio?: number } | null>(null);
  const requestSplitTab = useCallback((tabId: string, ratio = 60) => {
    setSplitTabId(tabId);
    setPendingSplit({ tabId, nonce: Date.now() + Math.random(), ratio });
  }, []);
  const [splitRatio, setSplitRatio] = useState<number>(50);

  const toggleSplitTab = useCallback((tabId: string) => {
    setSplitTabId((prev) => {
      if (prev === tabId) return null;
      if (tabId === currentTabState.activeTabId) {
        if (prev) return null;
        const other = currentTabState.tabs.find((t) => t.id !== tabId);
        return other ? other.id : null;
      }
      return tabId;
    });
  }, [currentTabState.activeTabId, currentTabState.tabs]);

  const closeSplitTab = useCallback(() => {
    setSplitTabId(null);
  }, []);

  const resourceTabs: ResourceTabsState = useMemo(() => ({
    ...currentTabState,
    scopeKey: tabScope,
    setTabs,
    setActiveTabId,
    splitTabId,
    setSplitTabId,
    pendingSplit,
    requestSplitTab,
    splitRatio,
    setSplitRatio,
    toggleSplitTab,
    closeSplitTab,
  }), [currentTabState, tabScope, setTabs, setActiveTabId, splitTabId, pendingSplit, requestSplitTab, splitRatio, toggleSplitTab, closeSplitTab]);

  const handleCloseResourceTab = useCallback((e: React.MouseEvent, tabId: string) => {
    e.stopPropagation();
    if (splitTabId === tabId) {
      setSplitTabId(null);
    }
    const nextTabs = resourceTabs.tabs.filter((t) => t.id !== tabId);
    resourceTabs.setTabs(nextTabs);
    if (nextTabs.length === 0) {
      setIsWebTabOpen(false);
      return;
    }
    if (resourceTabs.activeTabId === tabId) {
      const closedIndex = resourceTabs.tabs.findIndex((t) => t.id === tabId);
      const nextActive = nextTabs[Math.max(0, closedIndex - 1)];
      resourceTabs.setActiveTabId(nextActive.id);
    }
  }, [resourceTabs, splitTabId, setIsWebTabOpen]);

  return useMemo(() => ({
    tabScope,
    canvasViews,
    setCanvasViews,
    isWebTabOpen,
    setIsWebTabOpen,
    toggleWebTab,
    isWebTabExpanded,
    setIsWebTabExpanded,
    toggleExpandWebTab,
    isInspectorOpen,
    setIsInspectorOpen: setIsInspectorOpenPersisted,
    toggleInspector,
    requestedInspectorTab,
    openInspectorTab,
    isResourcePickerOpen,
    setIsResourcePickerOpen,
    tabStates,
    setTabStates,
    currentTabState,
    resourceTabs,
    handleCloseResourceTab,
    splitPercent,
    setSplitPercent,
    splitTabId,
    setSplitTabId,
    splitRatio,
    setSplitRatio,
    toggleSplitTab,
    closeSplitTab,
  }), [
    tabScope, canvasViews, isWebTabOpen, toggleWebTab,
    isWebTabExpanded, toggleExpandWebTab, isInspectorOpen, setIsInspectorOpenPersisted,
    toggleInspector, requestedInspectorTab, openInspectorTab, isResourcePickerOpen,
    tabStates, currentTabState, resourceTabs, handleCloseResourceTab,
    splitPercent, splitTabId, splitRatio, toggleSplitTab, closeSplitTab,
  ]);
}
