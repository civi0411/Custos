import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pin } from 'lucide-react';
import type { OrcaTab } from '@/components/workbenches/OrcaTabbedContainer';
import type { ExecutionWorkspace, Task } from '@/types/domain';
import type { Session } from '@/types';
import { RightSidebarDockPanels, type DockOpenTabFn } from './RightSidebarDockPanels';
import { useGovernance } from '@/context/GovernanceContext';
import {
  workbenchRegistry,
  type InspectorTabDescriptor,
  type RightSidebarTab,
} from '@/architecture/workbenchRegistry';

const DEFAULT_WIDTH = 300;
const MIN_WIDTH = 260;
const MAX_WIDTH = 480;

export type { RightSidebarTab };

export const getTabsForMode = (workbenchMode: string, isBotContext = false): InspectorTabDescriptor[] =>
  workbenchRegistry.getInspectorTabs(workbenchMode, isBotContext);

const getPinnedWorkbench = (tab?: OrcaTab): string =>
  workbenchRegistry.resolveByTabType(tab?.type || tab?.id).id;

export interface RightSidebarProps {
  isOpen: boolean;
  onClose: () => void;
  activeWorkspace?: ExecutionWorkspace | null;
  activeSession?: Session;
  activeTask?: Task | null;
  activeTab?: OrcaTab;
  allTabs?: OrcaTab[];
  workspaces?: ExecutionWorkspace[];
  onSelectWorkspace?: (workspaceId: string) => void;
  sessions?: Session[];
  tasks?: Task[];
  onOpenTab?: DockOpenTabFn;
  mode?: string;
}

export const RightSidebar: React.FC<RightSidebarProps> = ({
  isOpen,
  onClose,
  activeWorkspace,
  activeSession,
  activeTask,
  activeTab,
  allTabs,
  workspaces = [],
  onSelectWorkspace,
  sessions = [],
  tasks = [],
  onOpenTab,
  mode = 'engineering',
}) => {
  const [pinnedSnapshot, setPinnedSnapshot] = React.useState<{ tab: OrcaTab; workbench: string } | null>(null);
  const isInspectorPinned = !!pinnedSnapshot;
  const livePinnedTab = pinnedSnapshot && allTabs ? allTabs.find((t) => t.id === pinnedSnapshot.tab.id) : undefined;
  const pinnedTabStillOpen = !pinnedSnapshot || !allTabs || Boolean(livePinnedTab);
  const pinnedInspectorTab = pinnedTabStillOpen ? (livePinnedTab ?? pinnedSnapshot?.tab) : undefined;
  const inspectedTab = isInspectorPinned ? pinnedInspectorTab : activeTab;
  const inspectedWorkspace = isInspectorPinned
    ? inspectedTab?.workspaceId ? workspaces.find((workspace) => workspace.id === inspectedTab.workspaceId) || null : null
    : (activeTab?.workspaceId ? workspaces.find((workspace) => workspace.id === activeTab.workspaceId) : null) || activeWorkspace;
  const inspectedSession = isInspectorPinned
    ? inspectedTab?.sessionId ? sessions.find((session) => session.id === inspectedTab.sessionId) : undefined
    : (activeTab?.sessionId ? sessions.find((session) => session.id === activeTab.sessionId) : undefined) || activeSession;
  const inspectedTask = isInspectorPinned
    ? inspectedTab?.taskId ? tasks.find((task) => task.id === inspectedTab.taskId) || null : null
    : (activeTab?.taskId ? tasks.find((task) => task.id === activeTab.taskId) : null) || activeTask;
  const isInspectorResourceUnavailable = isInspectorPinned && (
    !pinnedTabStillOpen || !inspectedTab ||
    (!!inspectedTab?.workspaceId && !inspectedWorkspace) ||
    (!!inspectedTab?.sessionId && !inspectedSession) ||
    (!!inspectedTab?.taskId && !inspectedTask)
  );
  const activeTabType = inspectedTab?.type || inspectedTab?.id;
  const isBotContext = activeTabType === 'bots';
  const inspectorMode = isInspectorPinned ? (pinnedSnapshot?.workbench || getPinnedWorkbench(inspectedTab)) : mode;
  const { pendingCount } = useGovernance();
  const tabs = useMemo(() => getTabsForMode(inspectorMode, isBotContext), [inspectorMode, isBotContext]);
  const tabStorageKey = `custos.right-sidebar-tab.${isBotContext ? 'bots' : inspectorMode}`;

  const [activeTabId, setActiveTabId] = useState<RightSidebarTab>(() => {
    try {
      const saved = localStorage.getItem(tabStorageKey) as RightSidebarTab | null;
      return saved && tabs.some((tab) => tab.id === saved) ? saved : tabs[0].id;
    } catch {
      return tabs[0].id;
    }
  });
  const renderedTabId = tabs.some((tab) => tab.id === activeTabId) ? activeTabId : tabs[0].id;

  const [width, setWidth] = useState(() => {
    try {
      const saved = Number(localStorage.getItem('custos.right-sidebar-width'));
      return saved >= MIN_WIDTH && saved <= MAX_WIDTH ? saved : DEFAULT_WIDTH;
    } catch {
      return DEFAULT_WIDTH;
    }
  });
  const widthRef = useRef(width);
  const dragging = useRef(false);
  const asideRef = useRef<HTMLElement>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(tabStorageKey) as RightSidebarTab | null;
      if (saved && tabs.some((tab) => tab.id === saved)) {
        setActiveTabId(saved);
        return;
      }
    } catch {}
    setActiveTabId(tabs[0].id);
  }, [tabStorageKey, tabs]);

  const selectTab = useCallback((tab: RightSidebarTab) => {
    setActiveTabId(tab);
    try { localStorage.setItem(tabStorageKey, tab); } catch {}
  }, [tabStorageKey]);

  const resizeTo = useCallback((nextWidth: number) => {
    const bounded = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, nextWidth));
    widthRef.current = bounded;
    setWidth(bounded);
    window.dispatchEvent(new CustomEvent('custos:right-sidebar-resized', { detail: bounded }));
  }, []);

  useEffect(() => {
    const onPointerMove = (event: PointerEvent) => {
      if (!dragging.current) return;
      const panel = document.getElementById('custos-context-inspector');
      if (!panel) return;
      resizeTo(panel.getBoundingClientRect().right - event.clientX);
    };
    const onPointerUp = () => {
      if (!dragging.current) return;
      dragging.current = false;
      try { localStorage.setItem('custos.right-sidebar-width', String(widthRef.current)); } catch {}
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [resizeTo]);

  if (!isOpen) return null;

  const closeInspector = () => onClose();
  const handleSidebarKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeInspector();
    }
  };

  return (
    <>
    <aside
      ref={asideRef}
      id="custos-context-inspector"
      tabIndex={-1}
      style={{ width: `min(${width}px, max(${MIN_WIDTH}px, 36vw))` }}
      className="relative flex h-full shrink-0 flex-col overflow-hidden border-l border-border-subtle bg-canvas-subtle text-fg-editor"
      aria-label="Right Sidebar"
      onKeyDown={handleSidebarKeyDown}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize Right Sidebar"
        aria-valuemin={MIN_WIDTH}
        aria-valuemax={MAX_WIDTH}
        aria-valuenow={width}
        tabIndex={0}
        className="absolute inset-y-0 left-0 z-40 w-1 cursor-col-resize outline-none hover:bg-workbench-accent focus-visible:bg-workbench-accent"
        title="Resize Right Sidebar: drag or use Left/Right Arrow; Home/End for limits"
        onDoubleClick={() => {
          resizeTo(DEFAULT_WIDTH);
          try { localStorage.setItem('custos.right-sidebar-width', String(DEFAULT_WIDTH)); } catch {}
        }}
        onPointerDown={(event) => {
          event.preventDefault();
          event.currentTarget.setPointerCapture?.(event.pointerId);
          dragging.current = true;
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft') { event.preventDefault(); resizeTo(width + 16); }
          else if (event.key === 'ArrowRight') { event.preventDefault(); resizeTo(width - 16); }
          else if (event.key === 'Home') { event.preventDefault(); resizeTo(MIN_WIDTH); }
          else if (event.key === 'End') { event.preventDefault(); resizeTo(MAX_WIDTH); }
          else return;
          try { localStorage.setItem('custos.right-sidebar-width', String(widthRef.current)); } catch {}
        }}
      />

      <header className="flex h-9 shrink-0 items-center gap-1 border-b border-border-subtle bg-canvas-subtle px-2">
        <div className="flex h-full min-w-0 flex-1 items-stretch gap-1" role="tablist" aria-orientation="horizontal" aria-label="Right Sidebar sections">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const selected = renderedTabId === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`inspector-tab-${tab.id}`}
                aria-controls="inspector-panel-body"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                title={tab.title}
                onClick={() => selectTab(tab.id)}
                onKeyDown={(event) => {
                  const currentIndex = tabs.findIndex((item) => item.id === tab.id);
                  const nextIndex = event.key === 'ArrowRight'
                    ? (currentIndex + 1) % tabs.length
                    : event.key === 'ArrowLeft'
                      ? (currentIndex - 1 + tabs.length) % tabs.length
                      : event.key === 'Home'
                        ? 0
                        : event.key === 'End'
                          ? tabs.length - 1
                          : -1;
                  if (nextIndex < 0) return;
                  event.preventDefault();
                  const nextTab = tabs[nextIndex];
                  selectTab(nextTab.id);
                  event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(`#inspector-tab-${nextTab.id}`)?.focus();
                }}
                className={`relative flex min-w-0 flex-1 items-center justify-center gap-1.5 px-1.5 text-[11.5px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-workbench-accent cursor-pointer ${
                  selected
                    ? 'font-medium text-fg-editor after:absolute after:inset-x-1 after:bottom-0 after:h-[2px] after:rounded-full after:bg-workbench-accent'
                    : 'text-fg-muted hover:text-fg-editor'
                }`}
              >
                <Icon aria-hidden="true" className={`size-3.5 shrink-0 ${selected ? 'text-fg-editor' : 'text-fg-subtle'}`} />
                <span className="truncate">{tab.label}</span>
                {tab.id === 'inbox' && pendingCount > 0 && (
                  <span className="rounded-full bg-task-blocked/20 px-1.5 font-mono text-[9.5px] font-semibold tabular-nums text-task-blocked shrink-0">
                    {pendingCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          disabled={!isInspectorPinned && !inspectedTab}
          aria-pressed={isInspectorPinned}
          onClick={() => setPinnedSnapshot(isInspectorPinned ? null : (activeTab ? { tab: activeTab, workbench: mode } : null))}
          className={`flex size-6 shrink-0 items-center justify-center rounded-md transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-workbench-accent disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer ${isInspectorPinned ? 'text-workbench-accent' : 'text-fg-subtle hover:text-fg-editor'}`}
          aria-label={isInspectorPinned ? 'Unpin Right Sidebar resource' : 'Pin active resource in Right Sidebar'}
          title={isInspectorPinned ? 'Unpin resource from Right Sidebar' : 'Pin active resource to Right Sidebar'}
        >
          <Pin aria-hidden="true" className={`size-3 ${isInspectorPinned ? 'rotate-45' : ''}`} />
        </button>
      </header>

      <div
        id="inspector-panel-body"
        role={tabs.length > 1 ? 'tabpanel' : 'region'}
        aria-label={tabs.length === 1 ? tabs[0].label : undefined}
        aria-labelledby={tabs.length > 1 ? `inspector-tab-${renderedTabId}` : undefined}
        className="min-h-0 flex-1 overflow-y-auto p-2 text-xs"
      >
        {isInspectorResourceUnavailable ? (
          <div className="space-y-2 rounded-md border border-border-subtle bg-surface-2/50 p-3 text-[11px] text-fg-muted">
            <p role="status">The pinned tab or its bound workspace, session, or task is no longer available.</p>
            <button type="button" onClick={() => setPinnedSnapshot(null)} className="rounded border border-border-subtle px-2 py-1 text-fg-editor hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-workbench-accent">
              Unpin resource
            </button>
          </div>
        ) : (
          <RightSidebarDockPanels
            tabId={renderedTabId}
            inspectedTab={inspectedTab}
            activeWorkspace={inspectedWorkspace}
            activeSession={inspectedSession}
            activeTask={inspectedTask}
            workspaces={workspaces}
            onSelectWorkspace={onSelectWorkspace}
            onOpenTab={onOpenTab}
          />
        )}
      </div>
    </aside>
    </>
  );
};
