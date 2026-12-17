import React from 'react';
import { Columns2, X, Plus, MessageSquare, Maximize2, Minimize2 } from 'lucide-react';
import { canvasGroups, canvasReducer, createCanvas, reconcileCanvas, restoreCanvas, type CanvasAction, type CanvasState, type CanvasGroup } from '@/types/canvas';
import { ActionIcon } from '@/components/common';
import { confirmDialog } from '@/components/common/ConfirmModal';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';
import { preventMiddleButtonDefault } from '@/components/common/context-menu/types';
import { WorkbenchEmptyState } from '@/components/common/WorkbenchPane';
import { ResourceContent, type OrcaTabbedContainerProps } from './ResourceContent';
import { getTabIcon, getTabType, releaseTabResources, useResourceCatalog } from './workbenchResources';
import { workbenchRegistry } from '@/architecture/workbenchRegistry';
import { daemonClient } from '@/api/daemon_client';
import { OrcaLayoutMenu } from './CockpitPresetMenu';
import { computeCanvasLayoutRects, resolvePresentSurfaceRoute } from './orcaSpatialHelpers';
import { pickStageCanvasGroupId } from '@/components/stage/placement';
import { useOptionalStage } from '@/components/stage/StageContext';
import { isPrimaryMod, isTerminalTarget } from '@/lib/utils';
export * from './workbenchResources';
export { ResourceContent } from './ResourceContent';

export const OrcaTabbedContainer = React.memo(function OrcaTabbedContainer(props: OrcaTabbedContainerProps) {
  const { resourceTabs } = props;
  const stage = useOptionalStage();
  const catalog = useResourceCatalog();
  const scope = resourceTabs.scopeKey || 'default';
  const storageKey = `custos.canvas.v1:${scope}`;
  const tabIds = resourceTabs.tabs.map(tab => tab.id);
  const tabSignature = JSON.stringify(tabIds);
  React.useEffect(() => {
    contextMenuService.closeAll();
  }, [scope, tabSignature]);
  const loadFallback = React.useCallback(() => {
    try { return restoreCanvas(JSON.parse(localStorage.getItem(storageKey) || 'null'), tabIds, resourceTabs.activeTabId); }
    catch { return createCanvas(tabIds, resourceTabs.activeTabId); }
  }, [storageKey, tabSignature, resourceTabs.activeTabId]);
  const [layouts, setLayouts] = React.useState<Record<string, CanvasState>>({});
  const prevActiveTabIdRef = React.useRef<string>(resourceTabs.activeTabId);
  const externalActiveTab = prevActiveTabIdRef.current !== resourceTabs.activeTabId ? resourceTabs.activeTabId : undefined;
  prevActiveTabIdRef.current = resourceTabs.activeTabId;
  const activeCanvas = layouts[scope] || loadFallback();
  const state = reconcileCanvas(activeCanvas, tabIds, externalActiveTab);
  const stateRef = React.useRef(state);
  stateRef.current = state;
  const dispatch = React.useCallback((action: CanvasAction) => {
    const wasZoomed = Boolean(stateRef.current.zoomedGroupId);
    const next = canvasReducer(stateRef.current, action);
    stateRef.current = next;
    setLayouts(previous => ({ ...previous, [scope]: next }));
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch {}
    if (wasZoomed && !next.zoomedGroupId && typeof window !== 'undefined') {
      requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
    }
  }, [scope, storageKey]);
  const resize = React.useRef<{ id: string; axis: 'horizontal' | 'vertical'; rect: DOMRect } | null>(null);
  const [dragTarget, setDragTarget] = React.useState<string | null>(null);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const lastHandledSplitNonce = React.useRef<number | null>(null);
  const [visited, setVisited] = React.useState<Set<string>>(new Set());
  const visibleIds = canvasGroups(state.root).map(group => group.activeTabId).filter(Boolean);
  const visibleSignature = visibleIds.join(',');
  React.useEffect(() => {
    const activeVisible = visibleSignature ? visibleSignature.split(',') : [];
    setVisited((previous) => {
      const next = new Set([...previous, ...activeVisible].filter((id) => tabIds.includes(id)));
      if (next.size === previous.size && [...next].every((id) => previous.has(id))) {
        return previous;
      }
      return next;
    });

    // TabResidencyPolicy: hibernate hidden heavy tabs (browser/emulator/stage/terminal) after 20s idle.
    const heavyHiddenIds = resourceTabs.tabs
      .filter((t) => {
        if (activeVisible.includes(t.id)) return false;
        const kind = getTabType(t);
        return kind === 'browser' || kind === 'emulator' || kind === 'stage' || kind === 'terminal';
      })
      .map((t) => t.id);
    if (heavyHiddenIds.length === 0) return;
    const timer = window.setTimeout(() => {
      setVisited((previous) => {
        const next = new Set(previous);
        let changed = false;
        for (const hid of heavyHiddenIds) {
          if (next.delete(hid)) changed = true;
        }
        return changed ? next : previous;
      });
    }, 20_000);
    return () => window.clearTimeout(timer);
  }, [scope, tabSignature, visibleSignature]);
  React.useEffect(() => {
    const move = (event: PointerEvent) => {
      const current = resize.current;
      if (!current) return;
      const ratio = current.axis === 'horizontal'
        ? (event.clientX - current.rect.left) / current.rect.width * 100
        : (event.clientY - current.rect.top) / current.rect.height * 100;
      dispatch({ type: 'resize', splitId: current.id, ratio });
    };
    const stop = () => { resize.current = null; document.body.classList.remove('canvas-resizing'); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', stop); window.removeEventListener('pointercancel', stop); stop(); };
  }, [dispatch]);
  const focus = (group: CanvasGroup, tabId = group.activeTabId) => {
    dispatch({ type: 'focus', groupId: group.id, tabId });
    resourceTabs.setActiveTabId(tabId);
    const targetTab = resourceTabs.tabs.find((t) => t.id === tabId);
    if (targetTab?.sessionId && targetTab.sessionId !== props.session?.id && props.onOpenSession) {
      props.onOpenSession(targetTab.sessionId);
    }
    if (targetTab?.taskId && targetTab.taskId !== props.selectedTaskId && props.onSelectTask) {
      props.onSelectTask(targetTab.taskId);
    }
  };
  const split = React.useCallback((group: CanvasGroup, axis: 'horizontal' | 'vertical', tabId?: string, ratio?: number) => {
    const currentGroups = canvasGroups(stateRef.current.root);
    const widthPx = rootRef.current?.clientWidth || 0;
    if (axis === 'horizontal' && widthPx > 0) {
      const nextCols = currentGroups.length + 1;
      const estimatedPanePx = widthPx / Math.min(nextCols, 4);
      if (estimatedPanePx < 360 || currentGroups.length >= 3 && widthPx < 1440) {
        // Ask parent shell to collapse Right Dock if open, otherwise notify user cleanly.
        const gainedRoom = props.onRequestSplitRoom?.() ?? false;
        if (!gainedRoom && widthPx < 720) {
          props.onShowToast?.('Not enough width to split side-by-side (collapse a sidebar or split down).');
          return;
        }
      }
    }
    let targetTabId = tabId;
    if (!targetTabId && group.tabIds.length > 1) {
      targetTabId = group.tabIds.find(id => id !== group.activeTabId) || group.tabIds[1];
    }
    const newGroupId = crypto.randomUUID();
    dispatch({ type: 'split', groupId: group.id, newGroupId, axis, tabId: targetTabId, ratio });
    if (targetTabId) {
      resourceTabs.setActiveTabId(targetTabId);
    }
  }, [dispatch, props.onRequestSplitRoom, props.onShowToast, resourceTabs]);

  React.useEffect(() => {
    const pending = resourceTabs.pendingSplit;
    if (!pending || lastHandledSplitNonce.current === pending.nonce) return;
    if (!tabIds.includes(pending.tabId)) return;
    lastHandledSplitNonce.current = pending.nonce;
    const currentGroups = canvasGroups(stateRef.current.root);
    const focused = currentGroups.find((g) => g.id === stateRef.current.focusedGroupId) || currentGroups[0];
    const owner = currentGroups.find((g) => g.tabIds.includes(pending.tabId));
    const pendingTabObj = resourceTabs.tabs.find((t) => t.id === pending.tabId);
    const isStageTab = pendingTabObj ? getTabType(pendingTabObj) === 'stage' : false;
    if (currentGroups.length > 1) {
      const targetGroupId = isStageTab
        ? pickStageCanvasGroupId(
            currentGroups.map((g) => ({
              id: g.id,
              activeTabId: g.activeTabId,
              tabs: g.tabIds.map((tid) => {
                const t = resourceTabs.tabs.find((item) => item.id === tid);
                return { id: tid, type: t ? getTabType(t) : 'unknown' };
              }),
            })),
            focused?.id,
          )
        : undefined;
      const targetGroup = currentGroups.find((g) => g.id === targetGroupId)
        || (owner && owner.id !== focused?.id ? owner : currentGroups.find((g) => g.id !== focused?.id));
      if (targetGroup) {
        if (owner?.id === targetGroup.id) {
          focus(targetGroup, pending.tabId);
        } else {
          dispatch({ type: 'move', tabId: pending.tabId, groupId: targetGroup.id });
          resourceTabs.setActiveTabId(pending.tabId);
        }
      }
      return;
    }
    if (focused) {
      split(focused, 'horizontal', pending.tabId, pending.ratio ?? 60);
    }
  }, [resourceTabs.pendingSplit, tabSignature, split]);

  React.useEffect(() => {
    const activeWb = workbenchRegistry.resolve(props.mode).id;
    return daemonClient.subscribeGlobalEvents((ev) => {
      if (ev.type !== 'present_workbench_surface') return;
      const route = resolvePresentSurfaceRoute(ev);
      if (route.owner !== activeWb) return;
      props.onOpenTab?.(route.tabId, route.url, route.title, ev.placement === 'replace' ? 'primary' : 'split');
    });
  }, [props.mode, props.onOpenTab]);


  const { groups, leaves, separators } = computeCanvasLayoutRects(state.root, state.zoomedGroupId);
  const groupCount = groups.length;
  const hasActiveStageTab = groups.some((g) => {
    const t = resourceTabs.tabs.find((item) => item.id === g.activeTabId);
    return t ? getTabType(t) === 'stage' : false;
  });
  React.useEffect(() => {
    props.onCanvasLayoutChange?.({ groupCount, hasActiveStageTab });
  }, [groupCount, hasActiveStageTab, props.onCanvasLayoutChange]);
  const position = (rect: { x: number; y: number; w: number; h: number }) => ({ left: `${rect.x}%`, top: `${rect.y}%`, width: `${rect.w}%`, height: `${rect.h}%` });
  const emptyCanvas = workbenchRegistry.resolve(props.mode).emptyState;
  const close = async (tabId: string) => {
    const closingTab = resourceTabs.tabs.find(t => t.id === tabId);
    const linked = closingTab?.sessionId ? props.allSessions?.find(s => s.id === closingTab.sessionId) : null;
    if (linked?.taskStatus === 'running') {
      const ok = await confirmDialog({
        title: 'Close active tab',
        message: 'This tab has an active agent run. Close tab anyway?',
        confirmLabel: 'Close tab',
        danger: true,
      });
      if (!ok) return;
    }
    const liveGroups = canvasGroups(stateRef.current.root), owner = liveGroups.find(g => g.tabIds.includes(tabId)), idx = owner ? owner.tabIds.indexOf(tabId) : -1;
    if (owner && owner.tabIds.length <= 1 && liveGroups.length > 1) dispatch({ type: 'removeGroup', groupId: owner.id });
    else dispatch({ type: 'close', tabId });
    if (closingTab && getTabType(closingTab) === 'stage') stage?.notifyCanvasClosed();
    releaseTabResources(tabId); resourceTabs.setTabs(previous => previous.filter(tab => tab.id !== tabId));
    if (resourceTabs.activeTabId === tabId) {
      const remaining = owner?.tabIds.filter(id => id !== tabId) || [];
      resourceTabs.setActiveTabId((idx >= 0 ? (remaining[idx] ?? remaining[idx - 1]) : remaining[0]) || tabIds.find(id => id !== tabId) || '');
    }
  };
  const closeMany = (idsToClose: string[], nextActiveId?: string) => {
    if (!idsToClose.length) return;
    const drop = new Set(idsToClose);
    const liveGroups = canvasGroups(stateRef.current.root);
    let remainingGroupCount = liveGroups.length;
    for (const g of liveGroups) {
      if (remainingGroupCount > 1 && g.tabIds.every(tid => drop.has(tid))) {
        dispatch({ type: 'removeGroup', groupId: g.id });
        remainingGroupCount -= 1;
      }
    }
    for (const tid of idsToClose) {
      const closing = resourceTabs.tabs.find((t) => t.id === tid);
      if (closing && getTabType(closing) === 'stage') stage?.notifyCanvasClosed();
      dispatch({ type: 'close', tabId: tid });
      releaseTabResources(tid);
    }
    resourceTabs.setTabs(previous => previous.filter(tab => !drop.has(tab.id)));
    if (nextActiveId !== undefined) resourceTabs.setActiveTabId(nextActiveId);
  };
  const handlersRef = React.useRef({ focus, close, closeMany, tabs: resourceTabs.tabs });
  handlersRef.current = { focus, close, closeMany, tabs: resourceTabs.tabs };
  React.useEffect(() => {
    const onSleep = (ev: Event) => {
      const wsId = (ev as CustomEvent<{ workspaceId?: string }>).detail?.workspaceId;
      const toClose = wsId ? handlersRef.current.tabs.filter(t => t.workspaceId === wsId || (!t.workspaceId && wsId === props.activeWorkspaceId)).map(t => t.id) : [];
      if (toClose.length) handlersRef.current.closeMany(toClose, '');
    };
    const onSessionDeleted = (ev: Event) => {
      const sid = (ev as CustomEvent<{ sessionId?: string }>).detail?.sessionId;
      const toClose = sid ? handlersRef.current.tabs.filter(t => t.sessionId === sid).map(t => t.id) : [];
      if (toClose.length) handlersRef.current.closeMany(toClose, '');
    };
    window.addEventListener('custos:sleep-workspace', onSleep);
    window.addEventListener('custos:session-deleted', onSessionDeleted);
    return () => {
      window.removeEventListener('custos:sleep-workspace', onSleep);
      window.removeEventListener('custos:session-deleted', onSessionDeleted);
    };
  }, [props.activeWorkspaceId]);

  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!rootRef.current || rootRef.current.offsetParent === null) return;
      const modalOpen = Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'));
      if (event.key === 'Escape' && !modalOpen && stateRef.current.zoomedGroupId) {
        event.preventDefault();
        dispatch({ type: 'zoom', groupId: stateRef.current.zoomedGroupId });
        return;
      }
      if (!isPrimaryMod(event) || modalOpen || isTerminalTarget(event.target)) return;
      const currentGroups = canvasGroups(stateRef.current.root);
      const focused = currentGroups.find(group => group.id === stateRef.current.focusedGroupId) || currentGroups[0];
      if (!focused) return;
      if (event.key === '\\') {
        event.preventDefault();
        split(focused, event.shiftKey ? 'vertical' : 'horizontal');
      } else if (event.key.toLowerCase() === 't' && !event.shiftKey && !event.altKey) {
        event.preventDefault();
        handlersRef.current.focus(focused);
        const btn = rootRef.current?.querySelector<HTMLButtonElement>(`[data-group-id="${focused.id}"] .canvas-tab-new`) || rootRef.current?.querySelector<HTMLButtonElement>('.canvas-tab-new');
        const rect = btn?.getBoundingClientRect();
        props.onOpenResourcePicker?.('primary', rect ? { top: rect.bottom + 4, left: Math.max(12, Math.min(rect.left, window.innerWidth - 316)) } : undefined);
      } else if (event.key.toLowerCase() === 'w' && !event.shiftKey && !event.altKey) {
        event.preventDefault();
        if (focused.activeTabId) handlersRef.current.close(focused.activeTabId);
        else if (currentGroups.length > 1) dispatch({ type: 'removeGroup', groupId: focused.id });
      } else if (event.altKey && ['ArrowLeft', 'ArrowRight'].includes(event.key) && currentGroups.length > 1) {
        event.preventDefault();
        const index = currentGroups.findIndex(group => group.id === focused.id);
        const next = currentGroups[(index + (event.key === 'ArrowRight' ? 1 : currentGroups.length - 1)) % currentGroups.length];
        handlersRef.current.focus(next);
        rootRef.current?.querySelector<HTMLElement>(`[data-group-id="${next.id}"] [role="tab"]`)?.focus();
      } else if (event.shiftKey && ['[', ']'].includes(event.key) && focused.tabIds.length > 1) {
        event.preventDefault();
        const i = focused.tabIds.indexOf(focused.activeTabId);
        const nextId = focused.tabIds[(i + (event.key === ']' ? 1 : focused.tabIds.length - 1)) % focused.tabIds.length];
        handlersRef.current.focus(focused, nextId);
      } else if (!event.shiftKey && !event.altKey && /^[1-9]$/.test(event.key) && focused.tabIds.length > 0) {
        const idx = event.key === '9' ? focused.tabIds.length - 1 : Number(event.key) - 1;
        if (focused.tabIds[idx]) { event.preventDefault(); handlersRef.current.focus(focused, focused.tabIds[idx]); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dispatch, split, props.onOpenResourcePicker]);

  return (
    <div className="h-full min-h-0 flex flex-col bg-canvas">
      <div ref={rootRef} className="workspace-canvas flex-1 min-h-0 relative overflow-hidden bg-canvas" aria-label="Resource workspace">
        {leaves.map(({ group, rect }) => {
          const activeTabObj = resourceTabs.tabs.find((item) => item.id === group.activeTabId);
          const activeTabType = activeTabObj ? getTabType(activeTabObj) : null;
          const isCalmThread = groups.length === 1 && group.tabIds.length === 1 && (activeTabType === 'conversation' || activeTabType === 'chat');
          const isSingleStagePane = group.tabIds.length === 1 && activeTabType === 'stage';
          return (
          <section key={group.id} data-group-id={group.id} className={`canvas-group absolute flex flex-col overflow-hidden ${state.focusedGroupId === group.id ? 'is-focused' : ''}`}
            style={position(rect)} aria-label={`Resource group ${groups.indexOf(group) + 1}`}
            onPointerDown={(e) => { if (e.button === 0) focus(group); }}
            onDragOver={event => { if (event.dataTransfer.types.includes('application/custos-tab-id')) { event.preventDefault(); setDragTarget(group.id); } }}
            onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragTarget(null); }}
            onDrop={event => {
              const id = event.dataTransfer.getData('application/custos-tab-id');
              setDragTarget(null); if (!tabIds.includes(id)) return;
              event.preventDefault();
              const bounds = event.currentTarget.getBoundingClientRect();
              if (event.clientY > bounds.bottom - bounds.height * .22) split(group, 'vertical', id);
              else if (event.clientX > bounds.right - bounds.width * .22) split(group, 'horizontal', id);
              else dispatch({ type: 'move', tabId: id, groupId: group.id });
              resourceTabs.setActiveTabId(id);
            }}>
            {isCalmThread && props.onOpenResourcePicker && (
              <button type="button" aria-label="Open resource in group" title="Open tool in workspace"
                onClick={(e) => { focus(group); const r = e.currentTarget.getBoundingClientRect(); props.onOpenResourcePicker?.('primary', { top: r.bottom + 4, left: Math.max(12, Math.min(r.left, window.innerWidth - 316)) }); }}
                className="absolute top-2 right-12 z-20 inline-flex items-center gap-1 rounded-full border border-border-subtle bg-surface-1/90 px-2.5 py-1 text-[11px] font-medium text-fg-muted hover:text-fg-editor hover:bg-surface-2 shadow-sm transition cursor-pointer">
                <Plus className="size-3" /><span>Open tool</span>
              </button>
            )}
            <header className={`canvas-tabbar flex shrink-0 items-center gap-1 px-1 ${isCalmThread ? 'hidden' : ''}`}>
              <div
                role="tablist"
                aria-label="Resources"
                className="flex flex-1 min-w-0 items-center overflow-x-auto no-scrollbar py-0.5"
                onDrop={event => {
                  const id = event.dataTransfer.getData('application/custos-tab-id');
                  if (!tabIds.includes(id)) return;
                  event.preventDefault(); event.stopPropagation(); setDragTarget(null);
                  dispatch({ type: 'move', tabId: id, groupId: group.id });
                  resourceTabs.setActiveTabId(id);
                }}
                onClick={(e) => { if (e.target !== e.currentTarget) return; }}
                onDoubleClick={(e) => {
                  if (e.target !== e.currentTarget) return;
                  focus(group);
                  const rect = e.currentTarget.getBoundingClientRect();
                  props.onOpenResourcePicker?.('primary', { top: rect.bottom + 4, left: Math.max(12, Math.min(e.clientX, window.innerWidth - 316)) });
                }}
              >
                {(() => {
                  const distinctGroupWorkspaces = new Set(
                    group.tabIds
                      .map((tid) => resourceTabs.tabs.find((item) => item.id === tid)?.workspaceId)
                      .filter(Boolean)
                  );
                  const showWsDisambiguator = distinctGroupWorkspaces.size > 1;
                  return group.tabIds.map(id => {
                  const tab = resourceTabs.tabs.find(item => item.id === id);
                  if (!tab) return null;
                  const isChatTab = tab.type === 'conversation' || tab.type === 'chat';
                  const tabSession = isChatTab
                    ? (tab.sessionId ? props.allSessions?.find((s) => s.id === tab.sessionId) : (tab.id === 'conversation' ? props.session : null))
                    : null;
                  const tabTitle = tabSession?.title || tab.title;
                  const tabWs = tab.workspaceId ? props.workspaces?.find((w: import('@/types/domain').ExecutionWorkspace) => w.id === tab.workspaceId) : null;
                  const wsBadge = tabWs?.kind?.type === 'git' ? tabWs.kind.branch : (tabWs?.lineage?.target_branch || tabWs?.name);
                  const fullTabTitle = wsBadge ? `[${wsBadge}] ${tabTitle}` : tabTitle;
                  const shouldShowBadge = Boolean(wsBadge && (showWsDisambiguator || (props.activeWorkspaceId && tab.workspaceId && tab.workspaceId !== props.activeWorkspaceId)));
                  const isActive = group.activeTabId === id;
                  return <div key={id} className={`canvas-tab group flex items-center shrink-0 ${isActive ? 'is-active' : ''}`} draggable
                    onMouseDown={preventMiddleButtonDefault} onMouseUp={preventMiddleButtonDefault}
                    onAuxClick={event => { if (event.button === 1) { event.preventDefault(); event.stopPropagation(); close(id); } }}
                    onDoubleClick={event => {
                      event.stopPropagation();
                      if (tab.isPreview) { resourceTabs.setTabs(prev => prev.map(item => item.id === id ? { ...item, isPreview: false } : item)); return; }
                      dispatch({ type: 'zoom', groupId: group.id });
                    }}
                    onContextMenu={event => {
                      event.preventDefault();
                      event.stopPropagation();
                      const trigger = event.currentTarget.querySelector<HTMLButtonElement>('[role="tab"]');
                      contextMenuService.open(event.clientX, event.clientY, [
                        { id: 'close', label: 'Close Tab', shortcut: '⌘W', execute: () => close(id) },
                        { id: 'close-others', label: 'Close Other Tabs', isEnabled: () => group.tabIds.length > 1, execute: () => closeMany(group.tabIds.filter((tid) => tid !== id), id) },
                        { id: 'close-right', label: 'Close Tabs to the Right', isEnabled: () => group.tabIds.indexOf(id) < group.tabIds.length - 1, execute: () => closeMany(group.tabIds.slice(group.tabIds.indexOf(id) + 1), id) },
                        { id: 'close-all', label: 'Close All Tabs', isEnabled: () => group.tabIds.length > 0, execute: () => closeMany(group.tabIds, '') },
                        {
                          id: 'split-right',
                          label: 'Split Right',
                          separatorBefore: true,
                          execute: () => split(group, 'horizontal', id),
                        },
                        {
                          id: 'split-down',
                          label: 'Split Down',
                          execute: () => split(group, 'vertical', id),
                        },
                        {
                          id: 'close-pane',
                          label: 'Close Split Pane',
                          isVisible: () => groups.length > 1,
                          danger: true,
                          execute: () => dispatch({ type: 'removeGroup', groupId: group.id }),
                        },
                      ], tab, trigger);
                    }}
                    onDragStart={event => { event.dataTransfer.setData('application/custos-tab-id', id); event.dataTransfer.effectAllowed = 'move'; }}
                    onDragEnd={() => setDragTarget(null)}
                    onDragOver={event => { if (event.dataTransfer.types.includes('application/custos-tab-id')) event.preventDefault(); }}
                    onDrop={event => { const moved = event.dataTransfer.getData('application/custos-tab-id'); if (!tabIds.includes(moved)) return; event.stopPropagation(); event.preventDefault(); setDragTarget(null); dispatch({ type: 'move', tabId: moved, groupId: group.id, beforeTabId: id }); focus(group, moved); }}>
                    <button type="button" role="tab" id={`tab-${id}`} aria-selected={isActive} aria-controls={`resource-${id}`} tabIndex={isActive ? 0 : -1}
                      className="flex items-center gap-1.5 px-2.5 h-full min-w-0 select-none text-left" title={fullTabTitle} onClick={() => focus(group, id)}
                      onKeyDown={event => {
                        if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
                          event.preventDefault();
                          const rect = event.currentTarget.getBoundingClientRect();
                          event.currentTarget.dispatchEvent(new MouseEvent('contextmenu', {
                            bubbles: true,
                            clientX: rect.left,
                            clientY: rect.bottom,
                          }));
                          return;
                        }
                        if (event.altKey || event.metaKey || event.ctrlKey) return;
                        if (!['ArrowRight', 'ArrowLeft', 'Home', 'End', 'Delete'].includes(event.key)) return;
                        event.preventDefault(); event.stopPropagation();
                        const index = group.tabIds.indexOf(id);
                        if (event.key === 'Delete') {
                          const next = group.tabIds[index + 1] || group.tabIds[index - 1];
                          close(id);
                          if (next) { focus(group, next); requestAnimationFrame(() => document.getElementById(`tab-${next}`)?.focus()); }
                          else requestAnimationFrame(() => rootRef.current?.querySelector<HTMLButtonElement>('[data-group-id] button[aria-label="Open resource in group"]')?.focus());
                          return;
                        }
                        const next = group.tabIds[event.key === 'Home' ? 0 : event.key === 'End' ? group.tabIds.length - 1
                          : (index + (event.key === 'ArrowRight' ? 1 : group.tabIds.length - 1)) % group.tabIds.length];
                        focus(group, next); document.getElementById(`tab-${next}`)?.focus();
                      }}>
                      {getTabIcon(getTabType(tab), isActive, tab)}
                      <span className={`truncate max-w-40 text-[11px] ${tab.isPreview ? 'italic' : ''} ${isActive ? 'font-semibold text-fg-editor' : 'font-normal text-fg-muted'}`}>{tabTitle}</span>
                      {shouldShowBadge && wsBadge && (
                        <span className={`font-mono text-[10px] px-1 py-0.5 rounded shrink-0 ${isActive ? 'bg-surface-2 text-fg-editor border border-border-default' : 'bg-surface-1 text-fg-muted border border-border-subtle'}`}>
                          {wsBadge}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      className="canvas-tab-close mr-1"
                      aria-label={`Close ${tabTitle}`}
                      onClick={event => { event.stopPropagation(); close(id); }}
                    >
                      <X size={11} />
                    </button>
                  </div>;
                });
                })()}
              </div>

              {/* Pinned '+' button immediately outside horizontal scroll so it never overflows off-screen */}
              <button
                type="button"
                className="canvas-tab-new shrink-0 ml-0.5 cursor-pointer"
                title="New Tab"
                aria-label="Open resource in group"
                onClick={(e) => {
                  e.stopPropagation();
                  focus(group);
                  const rect = e.currentTarget.getBoundingClientRect();
                  props.onOpenResourcePicker?.('primary', {
                    top: rect.bottom + 4,
                    left: Math.max(12, Math.min(rect.left, window.innerWidth - 316)),
                  });
                }}
              >
                <Plus size={14} />
              </button>

              <div className="flex items-center gap-0.5 shrink-0 pl-1.5">
                {(groups.length > 1 || group.tabIds.length > 1) && (
                  <ActionIcon icon={Columns2} tooltip="Split right (⌘\)" size="xs" onClick={() => split(group, 'horizontal')} ariaLabel="Split group right" />
                )}
                {groups.length > 1 && !isSingleStagePane && (
                  <ActionIcon icon={state.zoomedGroupId ? Minimize2 : Maximize2} tooltip={state.zoomedGroupId ? 'Restore pane size' : 'Maximize this pane'} size="xs" active={Boolean(state.zoomedGroupId)} onClick={() => dispatch({ type: 'zoom', groupId: group.id })} ariaLabel="Zoom or restore group" />
                )}
                <OrcaLayoutMenu
                  activeTabId={group.activeTabId}
                  otherGroups={groups.filter(item => item.id !== group.id)}
                  onSplitDown={() => split(group, 'vertical')}
                  onMoveTab={(targetGroupId) => {
                    dispatch({ type: 'move', tabId: group.activeTabId, groupId: targetGroupId });
                    resourceTabs.setActiveTabId(group.activeTabId);
                  }}
                  onMergeAll={() => dispatch({ type: 'merge' })}
                  onClosePane={() => dispatch({ type: 'removeGroup', groupId: group.id })}
                />
              </div>
            </header>
            {!group.activeTabId && <WorkbenchEmptyState
              title={emptyCanvas.title}
              description={emptyCanvas.description}
              action={props.onNewConversation && <button type="button" className="canvas-open-button" onClick={props.onNewConversation}><MessageSquare size={13} />New conversation</button>}
            />}
            {dragTarget === group.id && <div className="absolute inset-x-1 bottom-1 top-9 z-40 pointer-events-none rounded border-2 border-dashed border-accent bg-accent/10 flex items-center justify-center text-xs text-fg-default">Drop to move · right edge to split · bottom edge to stack</div>}
          </section>
          );
        })}
        {resourceTabs.tabs.filter(tab => visited.has(tab.id) || leaves.some(({ group }) => group.activeTabId === tab.id)).map(tab => {
          const leaf = leaves.find(({ group }) => group.activeTabId === tab.id);
          const tabType = getTabType(tab);
          const isCalmLeaf = Boolean(leaf && groups.length === 1 && leaf.group.tabIds.length === 1 && (tabType === 'conversation' || tabType === 'chat'));
          return <div key={`${scope}:${tab.id}`} id={`resource-${tab.id}`} role="tabpanel" aria-labelledby={`tab-${tab.id}`}
            className="workbench-resource absolute overflow-hidden" hidden={!leaf}
            style={leaf ? { left: `${leaf.rect.x}%`, top: isCalmLeaf ? `${leaf.rect.y}%` : `calc(${leaf.rect.y}% + 36px)`, width: `${leaf.rect.w}%`, height: isCalmLeaf ? `${leaf.rect.h}%` : `calc(${leaf.rect.h}% - 36px)` } : { display: 'none' }}
            onPointerDown={() => { if (leaf) focus(leaf.group); }}
            onDragOver={event => { if (leaf && event.dataTransfer.types.includes('application/custos-tab-id')) { event.preventDefault(); setDragTarget(leaf.group.id); } }}
            onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragTarget(null); }}
            onDrop={event => {
              if (!leaf) return;
              const id = event.dataTransfer.getData('application/custos-tab-id');
              if (!tabIds.includes(id)) return;
              event.preventDefault(); setDragTarget(null);
              const bounds = event.currentTarget.getBoundingClientRect();
              if (event.clientY > bounds.bottom - bounds.height * .22) split(leaf.group, 'vertical', id);
              else if (event.clientX > bounds.right - bounds.width * .22) split(leaf.group, 'horizontal', id);
              else dispatch({ type: 'move', tabId: id, groupId: leaf.group.id });
              resourceTabs.setActiveTabId(id);
            }}>
            <ResourceContent {...props} catalog={catalog} session={tab.sessionId ? props.allSessions?.find(session => session.id === tab.sessionId) || (props.session?.id === tab.sessionId ? props.session : null) : props.session}
              onAskAgent={props.onAskAgent ? (draft, sId, opts) => props.onAskAgent?.(draft, sId || tab.sessionId || props.session?.id, opts) : undefined}
              onSendMessage={props.onSendMessage ? (text, sId) => props.onSendMessage?.(text, sId || tab.sessionId || props.session?.id) : undefined}
              activeWorkspaceId={tab.workspaceId || props.activeWorkspaceId} isResourceActive={!!leaf && props.isPaneOpen}
              onCloseTab={close}
              onToggleZoom={leaf ? () => dispatch({ type: 'zoom', groupId: leaf.group.id }) : undefined}
              resourceTabs={{ ...resourceTabs, activeTabId: tab.id, splitTabId: null }} />
          </div>;
        })}
        {separators.map(({ node, rect }) => <div key={node.id} role="separator" tabIndex={0} aria-label="Resize resource groups"
          aria-orientation={node.axis === 'horizontal' ? 'vertical' : 'horizontal'} aria-valuenow={Math.round(node.ratio)} aria-valuemin={20} aria-valuemax={80}
          className={`canvas-separator absolute z-30 ${node.axis === 'horizontal' ? 'is-horizontal' : 'is-vertical'}`}
          style={node.axis === 'horizontal' ? { left: `calc(${rect.x + rect.w * node.ratio / 100}% - 3px)`, top: `${rect.y}%`, width: 6, height: `${rect.h}%` } : { top: `calc(${rect.y + rect.h * node.ratio / 100}% - 3px)`, left: `${rect.x}%`, height: 6, width: `${rect.w}%` }}
          onDoubleClick={() => dispatch({ type: 'resize', splitId: node.id, ratio: 50 })}
          onKeyDown={event => { if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home'].includes(event.key)) return; event.preventDefault(); dispatch({ type: 'resize', splitId: node.id, ratio: event.key === 'Home' ? 50 : node.ratio + (['ArrowLeft', 'ArrowUp'].includes(event.key) ? -5 : 5) }); }}
          onPointerDown={event => {
            event.preventDefault();
            event.currentTarget.setPointerCapture?.(event.pointerId);
            const bounds = rootRef.current?.getBoundingClientRect(); if (!bounds) return;
            resize.current = { id: node.id, axis: node.axis, rect: new DOMRect(bounds.left + bounds.width * rect.x / 100, bounds.top + bounds.height * rect.y / 100, bounds.width * rect.w / 100, bounds.height * rect.h / 100) };
            document.body.classList.add('canvas-resizing');
          }} />)}
      </div>
    </div>
  );
});
