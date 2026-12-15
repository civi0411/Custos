import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { OrcaTab } from '@/components/workbenches/OrcaTabbedContainer';
import type { ExecutionWorkspace, Task } from '@/types/domain';
import type { Session } from '@/types';
import { RightSidebarDockPanels, type DockOpenTabFn } from './RightSidebarDockPanels';
import { useAppContext } from '@/context/AppContext';
import { useGovernance } from '@/context/GovernanceContext';
import {
  workbenchRegistry,
  type InspectorTabDescriptor,
  type RightSidebarTab,
} from '@/architecture/workbenchRegistry';
import { useStage } from '@/components/stage/StageContext';

const DEFAULT_WIDTH = 300;
const MIN_WIDTH = 260;
const MAX_WIDTH = 480;
const STAGE_DEFAULT_WIDTH = 520;
const STAGE_MAX_WIDTH = 860;

export type { RightSidebarTab };

export const getTabsForMode = (workbenchMode: string, isBotContext = false): InspectorTabDescriptor[] =>
  workbenchRegistry.getInspectorTabs(workbenchMode, isBotContext);

export interface RightSidebarProps {
  isOpen: boolean;
  onClose: () => void;
  activeWorkspace?: ExecutionWorkspace | null;
  activeSession?: Session;
  activeTask?: Task | null;
  activeTab?: OrcaTab;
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
  workspaces = [],
  onSelectWorkspace,
  sessions = [],
  tasks = [],
  onOpenTab,
  mode = 'engineering',
}) => {
  const inspectedTab = activeTab;
  const inspectedWorkspace = (activeTab?.workspaceId && (mode === 'engineering' || activeTab.type === 'files')
    ? workspaces.find((workspace) => workspace.id === activeTab.workspaceId)
    : null) || (mode === 'engineering' ? activeWorkspace : null);
  const inspectedSession = (activeTab?.sessionId ? sessions.find((session) => session.id === activeTab.sessionId) : undefined) || activeSession;
  const inspectedTask = (activeTab?.taskId ? tasks.find((task) => task.id === activeTab.taskId) : null) || activeTask;
  const activeTabType = inspectedTab?.type || inspectedTab?.id;
  const isBotContext = activeTabType === 'bots';
  const inspectorMode = mode;
  const { requestedInspectorTab } = useAppContext();
  const { pendingCount } = useGovernance();
  const [badgeCounts, setBadgeCounts] = useState<{ changes: number; liveRisk: number }>({ changes: 0, liveRisk: 0 });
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
  const stage = useStage();

  const [savedWidth, setSavedWidth] = useState(() => {
    try {
      const saved = Number(localStorage.getItem('custos.right-sidebar-width'));
      return saved >= MIN_WIDTH && saved <= STAGE_MAX_WIDTH ? saved : DEFAULT_WIDTH;
    } catch {
      return DEFAULT_WIDTH;
    }
  });
  const width = renderedTabId === 'stage' ? Math.max(savedWidth, STAGE_DEFAULT_WIDTH) : Math.min(savedWidth, MAX_WIDTH);
  const effectiveMaxWidth = renderedTabId === 'stage' ? STAGE_MAX_WIDTH : MAX_WIDTH;
  const widthRef = useRef(width);
  const dragging = useRef(false);
  const asideRef = useRef<HTMLElement>(null);

  useEffect(() => {
    return stage.registerScopeBridge({ isDockStageActive: renderedTabId === 'stage' });
  }, [stage.registerScopeBridge, renderedTabId]);

  useEffect(() => {
    if (isOpen && renderedTabId === 'stage') {
      stage.markStageViewed();
    }
  }, [isOpen, renderedTabId, stage.markStageViewed]);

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
    if (tab === 'stage') stage.markStageViewed();
    try { localStorage.setItem(tabStorageKey, tab); } catch {}
  }, [stage.markStageViewed, tabStorageKey]);

  useEffect(() => {
    if (!requestedInspectorTab?.tab) return;
    if (tabs.some((tab) => tab.id === requestedInspectorTab.tab)) {
      selectTab(requestedInspectorTab.tab as RightSidebarTab);
    }
  }, [requestedInspectorTab, tabs, selectTab]);

  const resizeTo = useCallback((nextWidth: number) => {
    const bounded = Math.max(MIN_WIDTH, Math.min(effectiveMaxWidth, nextWidth));
    widthRef.current = bounded;
    setSavedWidth(bounded);
    window.dispatchEvent(new CustomEvent('custos:right-sidebar-resized', { detail: bounded }));
  }, [effectiveMaxWidth]);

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
        aria-valuemax={effectiveMaxWidth}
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
          else if (event.key === 'End') { event.preventDefault(); resizeTo(effectiveMaxWidth); }
          else return;
          try { localStorage.setItem('custos.right-sidebar-width', String(widthRef.current)); } catch {}
        }}
      />

      <header className="flex h-9 shrink-0 items-center justify-between gap-1.5 border-b border-border-subtle bg-canvas-subtle px-2">
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto no-scrollbar" role="tablist" aria-orientation="horizontal" aria-label="Right Sidebar sections">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const selected = renderedTabId === tab.id;
            const countBadge =
              tab.id === 'inbox'
                ? pendingCount
                : tab.id === 'changes'
                  ? badgeCounts.changes
                  : tab.id === 'live_risk'
                    ? badgeCounts.liveRisk
                    : 0;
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
                className={`inline-flex h-[26px] shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[11px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-workbench-accent cursor-pointer ${
                  selected
                    ? 'border-border-default bg-surface-2 font-semibold text-fg-editor shadow-2xs'
                    : 'border-transparent text-fg-muted hover:bg-surface-2/50 hover:text-fg-editor'
                }`}
              >
                <Icon aria-hidden="true" className={`size-3 shrink-0 ${selected ? 'text-fg-editor' : 'text-fg-subtle'}`} />
                <span className="truncate">{tab.label}</span>
                {tab.id === 'stage' && stage.unreadUpdate && !selected && (
                  <span
                    className="size-1.5 shrink-0 rounded-full bg-workbench-accent"
                    title="New artifact ready on Stage"
                  />
                )}
                {countBadge > 0 && (
                  <span className={`rounded-full px-1 min-w-[16px] text-center font-mono text-[9px] font-semibold tabular-nums shrink-0 ${
                    tab.id === 'inbox' ? 'bg-task-blocked/20 text-task-blocked' : 'bg-surface-1 border border-border-subtle text-fg-muted'
                  }`}>
                    {countBadge > 99 ? '99+' : countBadge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </header>

      <div
        id="inspector-panel-body"
        role={tabs.length > 1 ? 'tabpanel' : 'region'}
        aria-label={tabs.length === 1 ? tabs[0].label : undefined}
        aria-labelledby={tabs.length > 1 ? `inspector-tab-${renderedTabId}` : undefined}
        className={renderedTabId === 'stage' ? 'min-h-0 flex-1 overflow-hidden p-0 text-xs' : 'min-h-0 flex-1 overflow-y-auto p-2 text-xs'}
      >
        <RightSidebarDockPanels
          tabId={renderedTabId}
          workbenchMode={inspectorMode}
          inspectedTab={inspectedTab}
          activeWorkspace={inspectedWorkspace}
          activeSession={inspectedSession}
          activeTask={inspectedTask}
          tasks={tasks}
          workspaces={workspaces}
          onSelectWorkspace={onSelectWorkspace}
          onOpenTab={onOpenTab}
          onBadgeCountsChange={setBadgeCounts}
        />
      </div>
    </aside>
    </>
  );
};
