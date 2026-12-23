import { useCallback, useEffect, useRef } from 'react';
import {
  DEFAULT_RESOURCES,
  canonicalTabType,
  getTabType,
  type OrcaTab,
  type OrcaTabId,
  type ResourceTabsState,
} from '@/components/workbenches/OrcaTabbedContainer';
import { MULTI_INSTANCE_TAB_TYPES, workbenchRegistry, SESSION_INDEPENDENT_TAB_TYPES } from '@/architecture/workbenchRegistry';
import type { ActiveWorkbench } from '@/types/workbench';
import type { HarnessDescriptor } from '@/types/domain';
import type { Session } from '@/types';

interface UseWorkspaceTabRouterOptions {
  mode: ActiveWorkbench;
  onSwitchMode?: (mode: ActiveWorkbench) => void;
  isWebTabOpen: boolean;
  onToggleWebTab: () => void;
  resourceTabs: ResourceTabsState;
  activeWorkspaceId?: string;
  activeSession: Session;
  selectedTaskId: string | null;
  onShowToast?: (msg: string) => void;
  setIsResourcePickerOpen: (open: boolean) => void;
}

interface PendingCrossRoute {
  owner: ActiveWorkbench;
  id: OrcaTabId;
  url?: string;
  title?: string;
  agentId?: string;
  targetSessionId?: string;
  targetPane: 'primary' | 'split';
  workspaceId?: string;
  splitRatio?: number;
}

export function useWorkspaceTabRouter({
  mode,
  onSwitchMode,
  isWebTabOpen,
  onToggleWebTab,
  resourceTabs,
  activeWorkspaceId,
  activeSession,
  selectedTaskId,
  onShowToast,
  setIsResourcePickerOpen,
}: UseWorkspaceTabRouterOptions) {
  const pendingRouteRef = useRef<PendingCrossRoute | null>(null);

  const focusTab = useCallback((tabId: string, targetPane: 'primary' | 'split', splitRatio?: number) => {
    if (!isWebTabOpen) onToggleWebTab();
    if (targetPane === 'split') resourceTabs.requestSplitTab?.(tabId, splitRatio);
    else resourceTabs.setActiveTabId(tabId);
  }, [isWebTabOpen, onToggleWebTab, resourceTabs]);

  const openTab = useCallback((
    rawId: OrcaTabId,
    title: string,
    url: string,
    agentId?: string,
    workspaceId?: string,
    targetPane: 'primary' | 'split' = 'primary',
    targetSessionId?: string,
    splitRatio?: number,
  ) => {
    const id = canonicalTabType(rawId);
    const owner = workbenchRegistry.resolveOwnerForTab(id);
    const currentWorkbench = workbenchRegistry.resolve(mode).id;
    if (owner && owner !== currentWorkbench && onSwitchMode) {
      pendingRouteRef.current = { owner, id, url, title, agentId, targetSessionId, targetPane, workspaceId, splitRatio };
      onSwitchMode(owner);
      return;
    }

    if (!isWebTabOpen) onToggleWebTab();
    const urlParams = url.includes('?') ? new URLSearchParams(url.slice(url.indexOf('?') + 1)) : null;
    const urlSessionId = urlParams?.get('session') || undefined;
    const urlTaskId = urlParams?.get('task') || undefined;
    const activeTab = resourceTabs.tabs.find((t) => t.id === resourceTabs.activeTabId);
    const isSessionIndependent = SESSION_INDEPENDENT_TAB_TYPES.has(id);
    const resolvedWorkspaceId = workspaceId || (mode === 'engineering' ? activeWorkspaceId : undefined) || undefined;
    const resolvedSessionId = isSessionIndependent ? undefined : (targetSessionId || urlSessionId || activeSession.id || undefined);
    const resolvedTaskId = isSessionIndependent ? undefined : (urlTaskId || selectedTaskId || activeSession.taskId || undefined);

    const isSpecificFile = id === 'files' && Boolean(url && (url.startsWith('custos://file?') || url.startsWith('custos://diff?')));
    if (isSpecificFile) {
      const existingFile = resourceTabs.tabs.find((t) =>
        canonicalTabType(getTabType(t)) === 'files' && t.url === url && t.workspaceId === resolvedWorkspaceId
      );
      if (existingFile) {
        if (existingFile.isPreview) {
          resourceTabs.setTabs((prev) =>
            prev.map((t) => (t.id === existingFile.id ? { ...t, isPreview: false } : t))
          );
        }
        focusTab(existingFile.id, targetPane, splitRatio);
        return;
      }
      // VS Code / Orca single-slot preview replacement: reuse the single unpinned file/diff preview tab
      const existingPreview = targetPane !== 'split'
        ? resourceTabs.tabs.find(
            (t) =>
              t.isPreview &&
              canonicalTabType(getTabType(t)) === 'files' &&
              Boolean(t.url && (t.url.startsWith('custos://file?') || t.url.startsWith('custos://diff?')))
          )
        : undefined;
      if (existingPreview) {
        resourceTabs.setTabs((prev) =>
          prev.map((t) =>
            t.id === existingPreview.id
              ? { ...t, title, url, workspaceId: resolvedWorkspaceId, isPreview: true }
              : t
          )
        );
        focusTab(existingPreview.id, targetPane, splitRatio);
        return;
      }
    } else if (id === 'conversation') {
      const existingChat = resolvedSessionId
        ? resourceTabs.tabs.find((t) => canonicalTabType(getTabType(t)) === 'conversation' && t.sessionId === resolvedSessionId)
        : resourceTabs.tabs.find((t) => canonicalTabType(getTabType(t)) === 'conversation' && !t.sessionId);
      if (existingChat) { focusTab(existingChat.id, targetPane, splitRatio); return; }
    } else if (!MULTI_INSTANCE_TAB_TYPES.has(id)) {
      const hasAddressedResource = /[?&](?:artifact|task|run|source|claim|attempt|revision|strategy|action|draft|note|version)=/.test(url);
      const existing = resourceTabs.tabs.find((t) => {
        if (canonicalTabType(getTabType(t)) !== id) return false;
        if (id === 'files' && (t.url?.startsWith('custos://file?') || t.url?.startsWith('custos://diff?'))) return false;
        if ((t.workspaceId || undefined) !== resolvedWorkspaceId) return false;
        if ((t.taskId || undefined) !== resolvedTaskId) return false;
        if (hasAddressedResource && t.url !== url) return false;
        return !agentId || t.agentId === agentId;
      });
      if (existing) {
        resourceTabs.setTabs((prev) =>
          prev.map((t) =>
            t.id === existing.id
              ? {
                  ...t,
                  ...(url && existing.url !== url ? { url } : {}),
                  ...(title ? { title } : {}),
                  ...(resolvedWorkspaceId ? { workspaceId: resolvedWorkspaceId } : {}),
                  ...(resolvedTaskId ? { taskId: resolvedTaskId } : {}),
                }
              : t
          )
        );
        focusTab(existing.id, targetPane, splitRatio);
        return;
      }
    }

    const newTabId = `${id}-${crypto.randomUUID()}`;
    const newTab: OrcaTab = {
      id: newTabId,
      type: id,
      title,
      url,
      agentId,
      workspaceId: resolvedWorkspaceId,
      sessionId: resolvedSessionId,
      taskId: resolvedTaskId,
      ...(isSpecificFile ? { isPreview: true } : {}),
    };

    if (activeTab && getTabType(activeTab) === 'tools' && targetPane !== 'split') {
      resourceTabs.setTabs((prev) => prev.map((t) => (t.id === activeTab.id ? newTab : t)));
    } else {
      resourceTabs.setTabs((prev) => [...prev, newTab]);
    }
    focusTab(newTabId, targetPane, splitRatio);
  }, [mode, onSwitchMode, isWebTabOpen, onToggleWebTab, resourceTabs, activeWorkspaceId, activeSession.id, activeSession.taskId, selectedTaskId, focusTab]);

  const handleOpenTab = useCallback((
    rawId: OrcaTabId,
    customUrl?: string,
    customTitle?: string,
    targetPane: 'primary' | 'split' = 'primary',
    targetWorkspaceId?: string,
    splitRatio?: number,
  ) => {
    const id = canonicalTabType(rawId);
    const owner = workbenchRegistry.resolveOwnerForTab(id);
    const currentWorkbench = workbenchRegistry.resolve(mode).id;
    const targetOwner = owner || currentWorkbench;
    const effectiveWsId = targetWorkspaceId || (targetOwner === 'engineering' ? activeWorkspaceId : undefined);
    if (owner && owner !== currentWorkbench && onSwitchMode) {
      pendingRouteRef.current = { owner, id, url: customUrl, title: customTitle, targetPane, workspaceId: effectiveWsId, splitRatio };
      onSwitchMode(owner);
      return;
    }

    // Specific file editor or diff tab in center canvas
    if (id === 'files' && customUrl && (customUrl.startsWith('custos://file?') || customUrl.startsWith('custos://diff?'))) {
      let filePath = '';
      try {
        const qs = customUrl.includes('?') ? customUrl.slice(customUrl.indexOf('?') + 1) : '';
        filePath = new URLSearchParams(qs).get('path') || '';
      } catch { filePath = ''; }
      const parsedTitle = customTitle || filePath.split('/').pop() || 'File';
      openTab('files', parsedTitle, customUrl, undefined, effectiveWsId, targetPane, undefined, splitRatio);
      return;
    }

    // Conversation tab: focus active session's tab rather than duplicating identical chat panes
    if (id === 'conversation') {
      const title = customTitle || activeSession?.title || 'Chat';
      const url = customUrl || (activeSession?.id ? `custos://chat/${activeSession.id}` : 'custos://chat');
      openTab('conversation', title, url, undefined, effectiveWsId, targetPane, activeSession?.id || undefined, splitRatio);
      return;
    }

    if (id === 'stage') {
      const qs = customUrl && customUrl.includes('?') ? customUrl.slice(customUrl.indexOf('?') + 1) : '';
      const artId = qs ? new URLSearchParams(qs).get('artifact') || undefined : undefined;
      openTab('stage', customTitle || 'Sovereign Stage', customUrl || (artId ? `custos://stage?artifact=${encodeURIComponent(artId)}` : 'custos://resource/stage'), undefined, effectiveWsId, targetPane, undefined, splitRatio);
      return;
    }

    // True multi-instance runtimes (Terminal, Browser, Phone Simulator, Coding Agents)
    if (MULTI_INSTANCE_TAB_TYPES.has(id)) {
      const existingCount = resourceTabs.tabs.filter((t) => canonicalTabType(getTabType(t)) === id).length;
      const count = existingCount + 1;
      const baseTitle = id === 'terminal' ? 'Terminal'
        : id === 'browser' ? 'Browser Preview'
        : id === 'emulator' ? 'Phone Simulator'
        : 'Coding Agents';
      const title = customTitle || (count > 1 ? `${baseTitle} ${count}` : baseTitle);
      const url = customUrl || `custos://${id === 'agents' ? `agent/session-${count}` : `${id}/${count}`}`;
      openTab(id, title, url, undefined, effectiveWsId, targetPane, undefined, splitRatio);
      return;
    }

    // Singleton workbench surfaces (Tasks, Files, Activity, Worktrees, Lab, Sources, Alpha, Drafts, etc.)
    const canonicalTitle = DEFAULT_RESOURCES.find((r) => r.id === id)?.title;
    openTab(
      id,
      customTitle || canonicalTitle || (id.charAt(0).toUpperCase() + id.slice(1)),
      customUrl || `custos://resource/${id}`,
      undefined,
      effectiveWsId,
      targetPane,
      undefined,
      splitRatio,
    );
  }, [mode, onSwitchMode, resourceTabs.tabs, openTab, activeWorkspaceId, activeSession?.id, activeSession?.title]);

  // Complete cross-workbench tab open once mode switches to the owning workbench's tab scope.
  useEffect(() => {
    const pending = pendingRouteRef.current;
    if (!pending) return;
    if (workbenchRegistry.resolve(mode).id !== pending.owner) return;
    pendingRouteRef.current = null;
    openTab(
      pending.id,
      pending.title || pending.id,
      pending.url || '',
      pending.agentId,
      pending.workspaceId,
      pending.targetPane,
      pending.targetSessionId,
      pending.splitRatio,
    );
  }, [mode, openTab]);

  const handleLaunchAgentTab = useCallback((harness: HarnessDescriptor, targetPane: 'primary' | 'split' = 'primary') => {
    const existingAgentTabs = resourceTabs.tabs.filter((t) => t.type === 'agents' || t.agentId);
    const count = existingAgentTabs.length + 1;
    const title = count > 1 ? `${harness.name} #${count}` : harness.name;
    openTab('agents', title, `custos://agent/${harness.id}`, harness.id, activeWorkspaceId, targetPane);
    setIsResourcePickerOpen(false);
    onShowToast?.(`Launched ${harness.name}.`);
  }, [openTab, resourceTabs.tabs, activeWorkspaceId, onShowToast, setIsResourcePickerOpen]);

  return {
    openTab,
    handleOpenTab,
    handleLaunchAgentTab,
  };
}
