import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BookOpen,
  FileDiff,
  FileText,
  FolderTree,
  ListChecks,
  Pin,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { OrcaTab } from '@/components/workbenches/OrcaTabbedContainer';
import type { ExecutionWorkspace, Task } from '@/types/domain';
import type { Session } from '@/types';
import { RightSidebarDockPanels, type DockOpenTabFn } from './RightSidebarDockPanels';

const DEFAULT_WIDTH = 300;
const MIN_WIDTH = 260;
const MAX_WIDTH = 480;

export type RightSidebarTab =
  | 'changes'
  | 'files'
  | 'checks'
  | 'library'
  | 'claims'
  | 'inbox'
  | 'vault'
  | 'live_risk'
  | 'bot_activity';

interface TabConfig {
  id: RightSidebarTab;
  label: string;
  icon: React.ElementType;
  title: string;
}

export const getTabsForMode = (workbenchMode: string, isBotContext = false): TabConfig[] => {
  if (isBotContext) {
    return [{ id: 'bot_activity', label: 'Activity', icon: Activity, title: 'Needs you, active items & triage' }];
  }
  if (workbenchMode === 'research') {
    return [
      { id: 'files', label: 'Files', icon: FolderTree, title: 'Files in the linked study workspace' },
      { id: 'library', label: 'Sources', icon: BookOpen, title: 'Research literature and citations' },
      { id: 'claims', label: 'Claims', icon: ListChecks, title: 'Claims, citations & findings' },
    ];
  }
  if (workbenchMode === 'copilot') {
    return [
      { id: 'inbox', label: 'Inbox', icon: ShieldCheck, title: 'Unified Action Inbox (Hooks, Bots, Outbox & Memory)' },
      { id: 'vault', label: 'Vault', icon: FileText, title: 'Notes, drafts, personal memory & active grants' },
      { id: 'files', label: 'Files', icon: FolderTree, title: 'Files in the linked workspace' },
    ];
  }
  if (workbenchMode === 'quant') {
    return [
      { id: 'files', label: 'Files', icon: FolderTree, title: 'Files in the linked strategy workspace' },
      { id: 'live_risk', label: 'Live Risk', icon: ShieldAlert, title: 'Open orders, positions & risk controls' },
    ];
  }
  return [
    { id: 'changes', label: 'Changes', icon: FileDiff, title: 'Staged, working changes & commit' },
    { id: 'files', label: 'Files', icon: FolderTree, title: 'Repository file explorer' },
    { id: 'checks', label: 'Checks', icon: ShieldCheck, title: 'Reviews, evidence & verification' },
  ];
};

const getPinnedWorkbench = (tab?: OrcaTab): string => {
  const type = tab?.type || tab?.id;
  if (['files', 'changes', 'checks', 'evidence', 'terminal', 'worktrees', 'agents', 'fleet'].includes(type || '')) return 'engineering';
  if (['literature', 'findings', 'lab', 'knowledge', 'artifacts', 'synthesis', 'claims', 'experiments', 'runs', 'training', 'notebook'].includes(type || '')) return 'research';
  if (['drafts', 'outbox', 'automations', 'connections', 'contacts', 'calendar', 'notes', 'conversation', 'chat', 'tasks', 'task'].includes(type || '')) return 'copilot';
  if (['alpha', 'tearsheet', 'risk_audit', 'execution', 'alphastudio', 'riskaudit'].includes(type || '')) return 'quant';
  return 'copilot';
};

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
    : activeTab?.workspaceId ? workspaces.find((workspace) => workspace.id === activeTab.workspaceId) || null : activeWorkspace;
  const inspectedSession = isInspectorPinned
    ? inspectedTab?.sessionId ? sessions.find((session) => session.id === inspectedTab.sessionId) : undefined
    : activeTab?.sessionId ? sessions.find((session) => session.id === activeTab.sessionId) : activeSession;
  const inspectedTask = isInspectorPinned
    ? inspectedTab?.taskId ? tasks.find((task) => task.id === inspectedTab.taskId) || null : null
    : activeTab?.taskId ? tasks.find((task) => task.id === activeTab.taskId) || null : activeTask;
  const isInspectorResourceUnavailable = (
    (isInspectorPinned && (!pinnedTabStillOpen || !inspectedTab)) ||
    (!!inspectedTab?.workspaceId && !inspectedWorkspace) ||
    (!!inspectedTab?.sessionId && !inspectedSession) ||
    (!!inspectedTab?.taskId && !inspectedTask)
  );
  const activeTabType = inspectedTab?.type || inspectedTab?.id;
  const isBotContext = activeTabType === 'bots';
  const inspectorMode = isInspectorPinned ? (pinnedSnapshot?.workbench || getPinnedWorkbench(inspectedTab)) : mode;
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

  const contextTitle = isInspectorResourceUnavailable
    ? `${isInspectorPinned ? 'Pinned ' : ''}Resource unavailable`
    : isBotContext
    ? 'Bot Companion'
    : inspectedTab
      ? `${inspectedTab.type} · ${inspectedTab.title}`
      : inspectedTask
        ? `Task · ${inspectedTask.title}`
        : inspectedSession
          ? `Conversation · ${inspectedSession.title}`
          : inspectedWorkspace?.name || 'Workspace';
  const contextScope = inspectedTab?.workspaceId
    ? inspectedTab.workspaceId === inspectedWorkspace?.id
      ? [inspectedWorkspace.name, inspectedWorkspace.active_branch].filter(Boolean).join(' · ')
      : `Workspace ${inspectedTab.workspaceId}`
    : inspectedTask
      ? `Task ${inspectedTask.id}`
      : inspectedSession
        ? `Session ${inspectedSession.id}`
        : inspectedWorkspace
          ? [inspectedWorkspace.name, inspectedWorkspace.active_branch].filter(Boolean).join(' · ')
          : '';

  const closeInspector = () => {
    onClose();
  };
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
      className="relative flex h-full shrink-0 flex-col overflow-hidden border-l border-border-subtle bg-surface-1 text-fg-editor shadow-xl"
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

      <header className="flex min-h-9 shrink-0 items-center justify-between gap-2 border-b border-border-subtle bg-surface-1 px-2.5 py-1">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 id="inspector-title" className="truncate text-[11px] font-semibold text-fg-editor" title={inspectedTab?.id || contextTitle}>
            {contextTitle}
          </h2>
          {!isBotContext && contextScope && <span className="truncate font-mono text-[9px] text-fg-subtle" title={contextScope}>{contextScope}</span>}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            disabled={!isInspectorPinned && !inspectedTab}
            aria-pressed={isInspectorPinned}
            onClick={() => setPinnedSnapshot(isInspectorPinned ? null : (activeTab ? { tab: activeTab, workbench: mode } : null))}
            className={`flex size-7 items-center justify-center rounded-md transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-workbench-accent disabled:cursor-not-allowed disabled:opacity-35 ${isInspectorPinned ? 'text-workbench-accent' : 'text-fg-muted hover:text-fg-editor'}`}
            aria-label={isInspectorPinned ? 'Unpin Right Sidebar resource' : 'Pin active resource in Right Sidebar'}
            title={isInspectorPinned ? 'Unpin resource from Right Sidebar' : 'Pin active resource to Right Sidebar'}
          >
            <Pin aria-hidden="true" className={`size-3.5 ${isInspectorPinned ? 'rotate-45' : ''}`} />
          </button>
        <button
          type="button"
          onClick={closeInspector}
          className="flex size-7 shrink-0 items-center justify-center rounded-md text-fg-muted transition hover:bg-surface-2 hover:text-fg-editor focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-workbench-accent cursor-pointer"
          aria-label="Close Right Sidebar"
          title="Close Right Sidebar (⌥I)"
        >
          <X aria-hidden="true" className="size-3.5" />
        </button>
        </div>
      </header>

      {tabs.length > 1 && <div className="shrink-0 border-b border-border-subtle px-2 py-1.5">
        <div className="flex items-center gap-1" role="tablist" aria-orientation="horizontal" aria-label="Right Sidebar sections">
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
                className={`flex h-8 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-md px-2 text-[10.5px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-workbench-accent cursor-pointer ${selected ? 'bg-surface-2 font-medium text-fg-editor' : 'text-fg-muted hover:bg-surface-2/60 hover:text-fg-editor'}`}
              >
                <Icon aria-hidden="true" className="size-3.5 shrink-0" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>}

      <div
        id="inspector-panel-body"
        role={tabs.length > 1 ? 'tabpanel' : 'region'}
        aria-label={tabs.length === 1 ? tabs[0].label : undefined}
        aria-labelledby={tabs.length > 1 ? `inspector-tab-${renderedTabId}` : undefined}
        className="min-h-0 flex-1 overflow-y-auto p-3 text-xs"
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
