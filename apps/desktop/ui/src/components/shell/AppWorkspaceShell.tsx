import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Plus } from 'lucide-react';
import { appendConversationDraft, readConversationDraft } from '@/components/chat/ConversationPane';
import { Session } from '@/types';
import { OrcaTabbedContainer, type ResourceTabsState } from '@/components/workbenches/OrcaTabbedContainer';
import { WorkspaceSidebar, type SidebarTool } from '@/components/shell/WorkspaceSidebar';
import type { ActiveWorkbench } from '@/types/workbench';
import { RightSidebar } from '@/components/shell/RightSidebar';
import { useGovernance } from '@/context/GovernanceContext';
import { workbenchRegistry } from '@/architecture/workbenchRegistry';
import { useShellState } from './useShellState';
import { TabQuickLaunchMenu } from '@/components/workbenches/TabQuickLaunchMenu';
import { LENS_METADATA } from '@/components/shell/lensConfig';
import { useWorkspaceTabRouter } from '@/components/shell/useWorkspaceTabRouter';
import { ShellModals, type CreateTaskPrefill } from '@/components/shell/ShellModals';
import { useResourcePicker } from '@/components/shell/useResourcePicker';
import { useDownSidebar } from '@/components/shell/DownSidebar';
import { useSpatialLayout } from '@/hooks/useSpatialLayout';

export interface AppWorkspaceShellProps {
  mode: ActiveWorkbench;
  onSwitchMode: (mode: ActiveWorkbench) => void;
  sessions: Session[];
  allSessions: Session[];
  activeSessionId: string;
  onSelectSession: (id: string) => void;
  selectedTaskId: string | null;
  onSelectTask: (id: string) => void;
  onClearTask: () => void;
  sidebarView: 'chats' | 'tasks';
  onChangeSidebarView: (view: 'chats' | 'tasks') => void;
  onOpenFullChatIn?: (mode: ActiveWorkbench) => void;
  onOpenSessionHere?: (id: string) => void;
  onNewSession: () => void;
  onNewSessionForTask: (taskId: string) => Promise<void>;
  onSendMessage: (text: string, sessionId?: string) => Promise<boolean>;
  onDeleteConversation: (sessionId: string) => void | Promise<void>;
  onAcceptAndRun?: () => void;
  onRejectDiff?: () => void;
  onCopyDiff?: () => void;
  currentProject?: string;
  projectNames?: string[];
  onSelectProject?: (name: string) => void;
  tasks?: import('@/types/domain').Task[];
  onClearHistory?: () => void;
  onShowToast?: (msg: string) => void;
  onOpenSettings?: () => void;
  isSidebarCollapsed?: boolean;
  onToggleSidebar?: () => void;
  resourceTabs?: ResourceTabsState;
  isWebTabOpen?: boolean;
  isWebTabExpanded?: boolean;
  onToggleWebTab?: () => void;
  onToggleExpandWebTab?: () => void;
  openResources?: (expanded: boolean) => void;
  workspaces?: import('@/types/domain').ExecutionWorkspace[];
  activeWorkspaceId?: string;
  setActiveWorkspaceId?: (id: string) => void;
  onSelectWorkspace?: (id: string) => void;
  activeWorkspace?: import('@/types/domain').ExecutionWorkspace | null;
  refreshWorkspaces?: () => Promise<import('@/types/domain').ExecutionWorkspace[]>;
}

export const AppWorkspaceShell: React.FC<AppWorkspaceShellProps> = (props) => {
  const {
    mode, onSwitchMode, sessions, allSessions, activeSessionId, onSelectSession,
    selectedTaskId, onSelectTask, onClearTask, sidebarView, onChangeSidebarView,
    onOpenFullChatIn, onOpenSessionHere, onNewSession, onNewSessionForTask,
    onSendMessage, onDeleteConversation, onAcceptAndRun, onRejectDiff, onCopyDiff,
  } = props;
  const {
    ctx, workspaces, activeWorkspaceId, setActiveWorkspaceId, activeWorkspace, refreshWorkspaces,
    tasks, currentProject, projectNames, onSelectProject, isSidebarCollapsed, onShowToast,
    isWebTabOpen, isWebTabExpanded, resourceTabs, onToggleWebTab, onToggleExpandWebTab,
  } = useShellState(props);
  const {
    openSettings, setIsSidebarCollapsed: ctxSetIsSidebarCollapsed, createTask, advanceTask,
    completeTask, cancelTask, refreshTasks, setProjectData, isResourcePickerOpen,
    setIsResourcePickerOpen, splitPercent, savedWorkError, retrySavedWork, isInspectorOpen,
    setIsInspectorOpen,
  } = ctx;
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);

  const screenResourceTabs = resourceTabs;
  const activeTabRecord = screenResourceTabs.tabs.find((t) => t.id === screenResourceTabs.activeTabId);

  const { isCompact: compactWorkspace, shouldAutoCollapseRightOnSplit } = useSpatialLayout({
    isSidebarCollapsed,
    setIsSidebarCollapsed: ctxSetIsSidebarCollapsed,
    isInspectorOpen,
    setIsInspectorOpen,
    activeTabType: activeTabRecord?.type || activeTabRecord?.id,
  });

  const [isGlobalCreateTaskOpen, setIsGlobalCreateTaskOpen] = useState(false);
  const [createTaskPrefill, setCreateTaskPrefill] = useState<CreateTaskPrefill>({});

  const {
    pickerTargetPane,
    pickerAnchor,
    setPickerAnchor,
    handleOpenResourcePicker,
    pickerResources,
  } = useResourcePicker({
    isResourcePickerOpen,
    setIsResourcePickerOpen,
    isWebTabOpen,
    onToggleWebTab,
    mode,
  });

  const { botEscalations } = useGovernance();
  const taskAttentionCount = botEscalations.length;

  const containerRef = useRef<HTMLDivElement>(null);

  // Active session lookup
  const activeSession =
    sessions.find((s) => s.id === activeSessionId) ||
    allSessions.find((s) => s.id === activeSessionId) || {
      id: '',
      nativeHarnessId: undefined as string | undefined,
      title: 'No conversation',
      time: '',
      preview: '',
      model: '',
      fileName: '',
      diffHunk: '',
      diffLinesCount: '',
      summary: '',
      messages: [],
      diffCode: [],
    };

  const boundTask = activeSession.taskId ? (tasks.find((task) => task.id === activeSession.taskId) ?? null) : null;
  const boundWorkspace = workspaces.find((w) => w.id === (boundTask?.metadata?.workspace_id || activeWorkspaceId));

  const { openTab, handleOpenTab, handleLaunchAgentTab } = useWorkspaceTabRouter({
    isWebTabOpen,
    onToggleWebTab,
    resourceTabs: screenResourceTabs,
    activeWorkspaceId,
    activeSession,
    selectedTaskId,
    onShowToast,
    setIsResourcePickerOpen,
  });

  const { selectRun } = useDownSidebar();

  // Studio-local Keyboard Shortcuts (Cmd+K/P Jump Palette, Cmd+Shift+K Tasks, Cmd+N New Session).
  // Global Cmd+J (DownSidebar) and Alt+I (Inspector) live in RootLayout across all 3 rooms.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (document.querySelector('[aria-modal="true"]')) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        if (e.shiftKey && !e.altKey) {
          e.preventDefault();
          openTab('tasks', 'Tasks', 'custos://resource/tasks');
        } else if (!e.altKey) {
          e.preventDefault();
          setIsCommandPaletteOpen((prev) => !prev);
        }
      } else if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        onNewSession();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        setIsCommandPaletteOpen((prev) => !prev);
      }
    };
    const onOpenPalette = () => {
      setIsCommandPaletteOpen(true);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('custos:open-command-palette', onOpenPalette);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('custos:open-command-palette', onOpenPalette);
    };
  }, [openTab, onNewSession]);

  const handleResourceAskAgent = useCallback((draft: string, sessionId = activeSession.id) => {
    if (!sessionId || !allSessions.some(session => session.id === sessionId)) {
      onShowToast?.('Open the resource conversation before adding context.'); return;
    }
    if (readConversationDraft(sessionId) !== draft) appendConversationDraft(sessionId, draft);
    if (sessionId !== activeSession.id) onSelectSession(sessionId);
    onChangeSidebarView('chats');
    const existingChat = screenResourceTabs.tabs.find((t) => (t.type === 'conversation' || t.type === 'chat') && (!t.sessionId || t.sessionId === sessionId))
      || screenResourceTabs.tabs.find((t) => t.type === 'conversation' || t.type === 'chat');
    if (existingChat) {
      screenResourceTabs.setActiveTabId(existingChat.id);
    } else {
      openTab('conversation', 'Chat', `custos://chat/${sessionId}`, undefined, activeWorkspaceId, 'primary', sessionId);
    }
  }, [activeSession.id, allSessions, onSelectSession, onChangeSidebarView, onShowToast, screenResourceTabs, openTab, activeWorkspaceId]);

  const handleSelectSessionWithScreen = useCallback((id: string) => {
    onSelectSession(id);
    const targetSession = allSessions.find((s) => s.id === id) || sessions.find((s) => s.id === id);
    const title = targetSession?.title || 'Chat';
    const existingTab = screenResourceTabs.tabs.find((t) => (t.type === 'conversation' || t.type === 'chat') && t.sessionId === id);
    if (existingTab) {
      screenResourceTabs.setActiveTabId(existingTab.id);
    } else {
      const activeTab = screenResourceTabs.tabs.find((t) => t.id === screenResourceTabs.activeTabId);
      if (activeTab && (activeTab.type === 'conversation' || activeTab.type === 'chat')) {
        screenResourceTabs.setTabs((prev) => prev.map((t) => (t.id === activeTab.id ? { ...t, sessionId: id, title } : t)));
      } else {
        openTab('conversation', title, `custos://chat/${id}`, undefined, activeWorkspaceId, 'primary', id);
      }
    }
  }, [onSelectSession, allSessions, sessions, screenResourceTabs, openTab, activeWorkspaceId]);

  const handleSelectTaskWithScreen = useCallback((id: string) => {
    onSelectTask(id);
    const existing = screenResourceTabs.tabs.find((t) => t.type === 'tasks' || t.type === 'task');
    if (existing) {
      screenResourceTabs.setTabs((prev) => prev.map((t) => (t.id === existing.id ? { ...t, taskId: id } : t)));
      screenResourceTabs.setActiveTabId(existing.id);
    } else {
      openTab('tasks', 'Tasks & Timeline', 'custos://resource/tasks', undefined, activeWorkspaceId);
    }
  }, [onSelectTask, screenResourceTabs, openTab, activeWorkspaceId]);

  const handleChangeSidebarViewWithScreen = useCallback((view: 'chats' | 'tasks') => {
    onChangeSidebarView(view);
    if (view === 'tasks') {
      const existing = screenResourceTabs.tabs.find((t) => t.type === 'tasks' || t.type === 'task');
      if (existing) {
        screenResourceTabs.setActiveTabId(existing.id);
      } else {
        openTab('tasks', 'Tasks & Timeline', 'custos://resource/tasks', undefined, activeWorkspaceId);
      }
    } else {
      const existing = screenResourceTabs.tabs.find((t) => t.type === 'conversation' || t.type === 'chat');
      if (existing) {
        screenResourceTabs.setActiveTabId(existing.id);
      }
    }
  }, [onChangeSidebarView, screenResourceTabs, openTab, activeWorkspaceId]);

  const handleNewSession = useCallback(() => {
    onNewSession();
  }, [onNewSession]);

  const lensMeta = LENS_METADATA[mode];

  const workbenchTasks = tasks.filter(task => {
    if (task.metadata?.kind === 'conversation_chat_turn') return false;
    const pack = String(task.contract?.pack_id || task.metadata?.pack_id || '').toLowerCase();
    if (!pack) return true;
    return mode === 'engineering' ? ['engineering', 'coding', 'code'].includes(pack)
      : mode === 'research' ? pack === 'research'
      : mode === 'quant' ? pack === 'quant'
      : ['assistant', 'copilot'].includes(pack);
  });
  const inspectedTab = screenResourceTabs.tabs.find(tab => tab.id === screenResourceTabs.activeTabId);
  const inspectedWorkspace = isWebTabOpen && inspectedTab?.workspaceId ? workspaces.find(workspace => workspace.id === inspectedTab.workspaceId) : activeWorkspace;
  const inspectedSession = isWebTabOpen
    ? inspectedTab?.sessionId
      ? allSessions.find(session => session.id === inspectedTab.sessionId)
      : inspectedTab && ['conversation', 'chat'].includes(inspectedTab.type || inspectedTab.id) ? activeSession : undefined
    : activeSession;
  const inspectedTask = isWebTabOpen
    ? inspectedTab?.taskId
      ? tasks.find(task => task.id === inspectedTab.taskId) || null
      : inspectedTab && ['tasks', 'task'].includes(inspectedTab.type || inspectedTab.id)
        ? tasks.find(task => task.id === selectedTaskId) || boundTask
        : null
    : tasks.find(task => task.id === selectedTaskId) || boundTask;

  const lastAutoRunKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const latestRunMsg = [...(activeSession.messages || [])].reverse().find((m) => Boolean(m.runId));
    if (!latestRunMsg?.runId) return;
    const key = `${activeSession.id}:${latestRunMsg.runId}:${latestRunMsg.runStatus || ''}`;
    if (lastAutoRunKeyRef.current === key) return;
    lastAutoRunKeyRef.current = key;
    const raw = (latestRunMsg.runStatus || '').toLowerCase();
    const mappedStatus = ['completed', 'succeeded', 'success'].includes(raw)
      ? 'success'
      : ['failed', 'error', 'cancelled', 'canceled', 'interrupted'].includes(raw)
        ? 'error'
        : 'running';
    selectRun({
      runId: latestRunMsg.runId,
      sessionId: activeSession.sessionId || activeSession.id,
      taskId: activeSession.taskId,
      status: mappedStatus,
    });
  }, [activeSession.id, activeSession.sessionId, activeSession.taskId, activeSession.messages, selectRun]);

  const sidebarTools: SidebarTool[] = [];

  return (
    <div className="custos-workspace flex flex-col h-full w-full font-sans overflow-hidden select-none" data-workbench={mode}>
      {savedWorkError && (
        <div role="alert" className="flex items-center justify-between gap-3 border-b border-task-failed/30 bg-task-failed/10 px-4 py-2 text-xs text-task-failed">
          <span>{savedWorkError}</span>
          <button type="button" onClick={retrySavedWork} className="shrink-0 rounded border border-task-failed/30 px-2 py-1 hover:bg-task-failed/10">Retry</button>
        </div>
      )}

      {/* ── 2. ADAPTIVE WORKSPACE BODY ── */}
      <div className="flex-1 flex flex-col overflow-hidden min-h-0 relative">
        <div className="flex-1 flex overflow-hidden min-h-0 relative">
        {/* Shared Sidebar */}
        <WorkspaceSidebar
          activeWorkbench={mode}
          onSwitchWorkbench={onSwitchMode}
          currentProject={currentProject}
          projectNames={projectNames}
          onSelectProject={onSelectProject}
          sessions={sessions}
          allSessions={allSessions}
          activeSessionId={activeSessionId}
          onSelectSession={handleSelectSessionWithScreen}
          tasks={workbenchTasks}
          selectedTaskId={selectedTaskId}
          onSelectTask={handleSelectTaskWithScreen}
          onClearTask={() => {
            onClearTask();
          }}
          listMode={sidebarView}
          onChangeListMode={handleChangeSidebarViewWithScreen}
          onOpenFullChatIn={onOpenFullChatIn}
          onOpenSessionHere={onOpenSessionHere}
          onDeleteSession={onDeleteConversation}
          newTaskLabel={lensMeta.taskLabel}
          newTaskIcon={Plus}
          newTaskIconColor={lensMeta.iconColor}
          onNewSession={handleNewSession}
          onRequestCreateTask={() => {
            setCreateTaskPrefill({
              workspaceId: activeWorkspaceId,
              packId: workbenchRegistry.resolve(mode).taskPackId,
            });
            setIsGlobalCreateTaskOpen(true);
          }}
          tools={sidebarTools}
          sessionsTitle={lensMeta.title}
          emptySessionsMessage="No sessions yet"
          projectActiveColor={lensMeta.activeColor}
          avatarColor={lensMeta.avatarBg}
          avatarText={lensMeta.avatarText}
          avatarTextColor={lensMeta.avatarColor}
          onShowToast={onShowToast}
          onOpenSettings={(tab?: string) => openSettings(tab || 'general')}
          onOpenTab={handleOpenTab}
          onSwitchMode={onSwitchMode}
          isSidebarCollapsed={isSidebarCollapsed}
          workspaces={workspaces}
          activeWorkspaceId={activeWorkspaceId}
          onSelectWorkspace={setActiveWorkspaceId}
          refreshWorkspaces={refreshWorkspaces}
        />

        {/* Central Workspace Canvas: Tiling Canvas containing all Panes (Chat, Tasks, Terminal, Editor, Research) */}
        <div ref={containerRef} className="flex-1 flex flex-col overflow-hidden min-w-0 relative bg-canvas">
          <div className="flex-1 min-h-0 overflow-hidden relative">
            <OrcaTabbedContainer
              resourceTabs={screenResourceTabs}
              isPaneOpen={true}
              session={activeSession}
              onSendMessage={onSendMessage}
              boundTask={boundTask}
              boundWorkspace={boundWorkspace}
              taskAttentionCount={taskAttentionCount}
              onAcceptAndRun={onAcceptAndRun}
              onRejectDiff={onRejectDiff}
              onCopyDiff={onCopyDiff}
              onShowToast={onShowToast}
              isExpanded={isWebTabExpanded}
              onToggleExpand={onToggleExpandWebTab}
              onRequestSplitRoom={() => {
                if (shouldAutoCollapseRightOnSplit && isInspectorOpen) {
                  setIsInspectorOpen(false);
                  return true;
                }
                if (compactWorkspace && !isSidebarCollapsed) {
                  ctxSetIsSidebarCollapsed(true);
                  return true;
                }
                return false;
              }}
              mode={mode}
              splitPercent={splitPercent}
              onOpenTab={handleOpenTab}
              onOpenResourcePicker={handleOpenResourcePicker}
              onNewConversation={handleNewSession}
              onAskAgent={handleResourceAskAgent}
              onHandoffToCoding={async (_claims, result) => {
                const targetId = result.task_ids[0];
                if (!targetId) { onShowToast?.('The handoff returned no Coding Task.'); return; }
                try {
                  await refreshTasks();
                  if (result.workspace_id) setActiveWorkspaceId(result.workspace_id);
                  onSwitchMode('engineering');
                  window.setTimeout(() => onSelectTask(targetId), 0);
                } catch (error) { onShowToast?.(`Handoff created Task ${targetId}; could not open it: ${String(error)}`); }
              }}
              activeWorkspaceId={activeWorkspaceId}
              onSelectWorkspace={setActiveWorkspaceId}
              activeWorkspace={activeWorkspace}
              workspaces={workspaces}
              tasks={tasks.filter(task => task.metadata?.kind !== 'conversation_chat_turn')}
              allSessions={allSessions}
              selectedTaskId={selectedTaskId}
              onSelectTask={(id) => {
                if (id) {
                  handleSelectTaskWithScreen(id);
                } else {
                  screenResourceTabs.setTabs((prev) =>
                    prev.map((t) => (t.type === 'tasks' || t.type === 'task' ? { ...t, taskId: undefined } : t))
                  );
                  onClearTask();
                }
              }}
              onOpenSession={(sessionId) => {
                handleSelectSessionWithScreen(sessionId);
              }}
              onNewSessionForTask={taskId => { void onNewSessionForTask(taskId); }}
              onCreateTask={createTask}
              onAdvanceStatus={async (taskId, status) => {
                try {
                  await advanceTask(taskId, status);
                } catch (err) {
                  onShowToast?.(`Status update failed: ${err instanceof Error ? err.message : String(err)}`);
                }
              }}
              onCompleteTask={async (taskId, summary) => {
                try {
                  await completeTask(taskId, summary);
                } catch (err) {
                  onShowToast?.(`Complete task failed: ${err instanceof Error ? err.message : String(err)}`);
                }
              }}
              onCancelTask={async (taskId, reason) => {
                try {
                  await cancelTask(taskId, reason);
                } catch (err) {
                  onShowToast?.(`Cancel task failed: ${err instanceof Error ? err.message : String(err)}`);
                }
              }}
              onRefreshTasks={refreshTasks}
            />
          </div>
          <TabQuickLaunchMenu
            isOpen={isResourcePickerOpen}
            onClose={() => {
              setIsResourcePickerOpen(false);
              setPickerAnchor(null);
            }}
            anchor={pickerAnchor}
            pickerResources={pickerResources}
            onOpenResource={(resId) => {
              handleOpenTab(resId, undefined, undefined, pickerTargetPane);
              setIsResourcePickerOpen(false);
              setPickerAnchor(null);
            }}
            onLaunchAgent={(harness) => {
              handleLaunchAgentTab(harness, pickerTargetPane);
              setPickerAnchor(null);
            }}
            activeWorkspaceTitle={activeWorkspace?.name || activeWorkspace?.id}
            mode={mode}
          />
        </div>
        <RightSidebar
          isOpen={isInspectorOpen}
          onClose={() => setIsInspectorOpen(false)}
          activeWorkspace={inspectedWorkspace || activeWorkspace}
          activeSession={inspectedSession}
          activeTask={inspectedTask}
          activeTab={inspectedTab}
          allTabs={screenResourceTabs.tabs}
          workspaces={workspaces}
          onSelectWorkspace={setActiveWorkspaceId}
          sessions={allSessions}
          tasks={tasks}
          onOpenTab={handleOpenTab}
          mode={mode}
        />
        </div>
      </div>

      {/* ── 5. MODALS & POPUPS ── */}
      <ShellModals
        isCommandPaletteOpen={isCommandPaletteOpen}
        onCloseCommandPalette={() => setIsCommandPaletteOpen(false)}
        onSwitchMode={onSwitchMode}
        openTab={openTab}
        onNewSession={handleNewSession}
        onOpenSettings={() => openSettings('general')}
        mode={mode}
        isGlobalCreateTaskOpen={isGlobalCreateTaskOpen}
        onCloseCreateTask={() => setIsGlobalCreateTaskOpen(false)}
        createTaskPrefill={createTaskPrefill}
        createTask={createTask}
        setProjectData={setProjectData}
        onShowToast={onShowToast}
        onSelectTask={onSelectTask}
        onChangeSidebarView={onChangeSidebarView}
        workspaces={workspaces}
        activeWorkspaceId={activeWorkspaceId}
      />
    </div>
  );
};
