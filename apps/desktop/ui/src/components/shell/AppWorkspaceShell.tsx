import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Plus } from 'lucide-react';
import { appendConversationDraft, readConversationDraft } from '@/components/chat/ConversationPane';
import { Session } from '@/types';
import { OrcaTabbedContainer, canonicalTabType, getTabType, type OrcaTabId, type ResourceTabsState } from '@/components/workbenches/OrcaTabbedContainer';
import { WorkspaceSidebar, type SidebarTool } from '@/components/shell/WorkspaceSidebar';
import type { ActiveWorkbench } from '@/types/workbench';
import { RightSidebar } from '@/components/shell/RightSidebar';
import { useStageCanvasBridge } from '@/components/stage/useStageCanvasBridge';
import { useGovernance } from '@/context/GovernanceContext';
import { workbenchRegistry } from '@/architecture/workbenchRegistry';
import { useShellState } from './useShellState';
import { TabQuickLaunchMenu } from '@/components/workbenches/TabQuickLaunchMenu';
import { LENS_METADATA } from '@/components/shell/lensConfig';
import { useWorkspaceTabRouter } from '@/components/shell/useWorkspaceTabRouter';
import { ShellModals, type CreateTaskPrefill } from '@/components/shell/ShellModals';
import { useResourcePicker } from '@/components/shell/useResourcePicker';
import { DownSidebar, useDownSidebar } from '@/components/shell/DownSidebar';
import { useSpatialLayout } from '@/hooks/useSpatialLayout';
import { isPrimaryMod, isTerminalTarget } from '@/lib/utils';
import { useResearchStudySelection, resolveBoundWorkspace } from '@/components/shell/useWorkbenchBoundSelection';
import { useQuantSelection } from '@/components/workbenches/quant/quantSelectionStore';
const CodingWelcomeStage = React.lazy(() =>
  import('@/components/workbenches/coding/CodingWelcomeStage').then((m) => ({
    default: m.CodingWelcomeStage,
  })),
);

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
  onEnsureSession?: () => Promise<string | null>;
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
    onOpenFullChatIn, onOpenSessionHere, onNewSession, onEnsureSession, onNewSessionForTask,
    onSendMessage, onDeleteConversation, onAcceptAndRun, onRejectDiff, onCopyDiff,
  } = props;
  const {
    ctx, workspaces, activeWorkspaceId, setActiveWorkspaceId, activeWorkspace, refreshWorkspaces,
    tasks, currentProject, projectNames, onSelectProject, isSidebarCollapsed, onShowToast,
    isWebTabOpen, isWebTabExpanded, resourceTabs, onToggleWebTab, onToggleExpandWebTab,
  } = useShellState(props);
  const {
    openSettings, setIsSidebarCollapsed: ctxSetIsSidebarCollapsed, createTask, updateTask, advanceTask,
    completeTask, cancelTask, deleteTask, refreshTasks, setProjectData, isResourcePickerOpen,
    setIsResourcePickerOpen, splitPercent, savedWorkError, retrySavedWork, isInspectorOpen,
    setIsInspectorOpen,
  } = ctx;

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
    mode,
    onSwitchMode,
    isWebTabOpen,
    onToggleWebTab,
    resourceTabs: screenResourceTabs,
    activeWorkspaceId,
    activeSession,
    selectedTaskId,
    onShowToast,
    setIsResourcePickerOpen,
  });

  useStageCanvasBridge({
    workbenchId: mode,
    workspaceId: boundWorkspace?.id || activeWorkspaceId || undefined,
    taskId: boundTask?.id || selectedTaskId || undefined,
    sessionId: activeSession.id || undefined,
    canvasGroupCount: screenResourceTabs.splitTabId ? 2 : 1,
    splitOpen: Boolean(screenResourceTabs.splitTabId),
    activeStageTabInCanvas: screenResourceTabs.tabs.some(
      (t) =>
        (t.type === 'stage' || getTabType(t) === 'stage') &&
        (t.id === screenResourceTabs.activeTabId || t.id === screenResourceTabs.splitTabId),
    ),
    handleOpenTab,
  });

  const { selectRun } = useDownSidebar();

  // Studio-local Keyboard Shortcuts (Cmd+Shift+K Tasks, Cmd+N New Session) & palette resource opener.
  // Global Cmd+K/P (Command Palette), Cmd+J (DownSidebar), and Alt+I (Inspector) live in RootLayout across all 3 rooms.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (document.querySelector('[aria-modal="true"]') || isTerminalTarget(e.target)) return;
      if (isPrimaryMod(e) && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        handleOpenTab('tasks', 'custos://resource/tasks', 'Tasks');
      } else if (isPrimaryMod(e) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        onNewSession();
      }
    };
    const onOpenResource = (ev: Event) => {
      const detail = (ev as CustomEvent<{ id?: OrcaTabId; title?: string; url?: string; placement?: 'primary' | 'split'; workspaceId?: string }>).detail;
      if (detail?.id) {
        handleOpenTab(detail.id, detail.url, detail.title, detail.placement, detail.workspaceId);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('custos:open-resource-tab', onOpenResource);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('custos:open-resource-tab', onOpenResource);
    };
  }, [handleOpenTab, onNewSession]);

  const handleResourceAskAgent = useCallback((
    draft: string,
    requestedSessionId = activeSession.id,
    opts?: { placement?: 'primary' | 'split'; directSteer?: boolean },
  ) => {
    void (async () => {
      let targetSessionId =
        requestedSessionId && allSessions.some((session) => session.id === requestedSessionId)
          ? requestedSessionId
          : sessions[0]?.id || '';
      if (!targetSessionId && onEnsureSession) {
        const createdId = await onEnsureSession();
        if (createdId) targetSessionId = createdId;
      }
      if (!targetSessionId) {
        onShowToast?.('Could not open or create a conversation for this workbench.');
        return;
      }
      if (targetSessionId !== activeSession.id) onSelectSession(targetSessionId);
      onChangeSidebarView('chats');
      const currentActive = screenResourceTabs.tabs.find((t) => t.id === screenResourceTabs.activeTabId);
      const isCurrentlyOnChat = Boolean(currentActive && (currentActive.type === 'conversation' || currentActive.type === 'chat'));
      const placement: 'primary' | 'split' = opts?.placement || (isCurrentlyOnChat ? 'primary' : 'split');
      const existingChat =
        screenResourceTabs.tabs.find(
          (t) => (t.type === 'conversation' || t.type === 'chat') && (!t.sessionId || t.sessionId === targetSessionId)
        ) || screenResourceTabs.tabs.find((t) => t.type === 'conversation' || t.type === 'chat');
      if (existingChat) {
        if (placement === 'split') screenResourceTabs.requestSplitTab?.(existingChat.id, 60);
        else screenResourceTabs.setActiveTabId(existingChat.id);
      } else {
        openTab('conversation', 'Chat', `custos://chat/${targetSessionId}`, undefined, activeWorkspaceId, placement, targetSessionId);
      }
      if (opts?.directSteer && onSendMessage) {
        await onSendMessage(draft, targetSessionId);
      } else if (readConversationDraft(targetSessionId) !== draft) {
        appendConversationDraft(targetSessionId, draft);
      }
    })();
  }, [activeSession.id, sessions, allSessions, onEnsureSession, onSelectSession, onChangeSidebarView, onShowToast, onSendMessage, screenResourceTabs, openTab, activeWorkspaceId]);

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
    if (mode === 'copilot') {
      const existing = screenResourceTabs.tabs.find((t) => t.type === 'tasks' || t.type === 'task');
      if (existing) {
        screenResourceTabs.setTabs((prev) => prev.map((t) => (t.id === existing.id ? { ...t, taskId: id } : t)));
        screenResourceTabs.setActiveTabId(existing.id);
        return;
      }
    }
    handleOpenTab('tasks', `custos://resource/tasks?task=${encodeURIComponent(id)}`, 'Tasks');
  }, [mode, onSelectTask, screenResourceTabs, handleOpenTab]);

  const handleChangeSidebarViewWithScreen = useCallback((view: 'chats' | 'tasks') => {
    onChangeSidebarView(view);
    if (view === 'tasks') {
      handleOpenTab('tasks', 'custos://resource/tasks', 'Tasks');
    } else {
      const existing = screenResourceTabs.tabs.find((t) => t.type === 'conversation' || t.type === 'chat');
      if (existing) {
        screenResourceTabs.setActiveTabId(existing.id);
      }
    }
  }, [onChangeSidebarView, screenResourceTabs, handleOpenTab]);

  const handleNewSession = useCallback(() => {
    onNewSession();
  }, [onNewSession]);

  const lensMeta = LENS_METADATA[mode];

  const workbenchTasks = tasks.filter(task => {
    if (
      task.metadata?.kind === 'conversation_chat_turn' ||
      task.metadata?.persona_id ||
      /^\[(Boss|Morning|Alpha|Deep|PR)\b/i.test(task.title || '') ||
      /^Delegated to\s+/i.test(task.title || '')
    ) return false;
    const pack = String(task.contract?.pack_id || task.metadata?.pack_id || '').toLowerCase();
    if (!pack) return true;
    return mode === 'engineering' ? ['engineering', 'coding', 'code'].includes(pack)
      : mode === 'research' ? pack === 'research'
      : mode === 'quant' ? pack === 'quant'
      : ['assistant', 'copilot'].includes(pack);
  });
  const researchStudy = useResearchStudySelection();
  const quantSelection = useQuantSelection();
  const inspectedTab = screenResourceTabs.tabs.find(tab => tab.id === screenResourceTabs.activeTabId);
  const inspectedWorkspace = resolveBoundWorkspace({
    mode,
    activeWorkspace,
    workspaces,
    inspectedTab,
    isWebTabOpen,
    researchStudyPath: researchStudy.path,
    quantStrategyId: quantSelection.strategyId,
  });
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

        {/* Central Workspace Canvas: Tiling Canvas containing all Panes (or Coding Welcome Stage when no folder is open) */}
        <div ref={containerRef} className="flex-1 flex flex-col overflow-hidden min-w-0 relative bg-canvas">
          <div className="flex-1 min-h-0 overflow-hidden relative">
            {mode === 'engineering' && workspaces.length === 0 && !ctx.activeDetection ? (
              <React.Suspense fallback={null}>
                <CodingWelcomeStage
                  onOpenFolderDirect={ctx.handleOpenFolderDirect}
                  onOpenProjectModal={() => ctx.setIsOpenProjectOpen(true)}
                  onProjectOpened={ctx.handleProjectOpened}
                  refreshWorkspaces={refreshWorkspaces}
                  setActiveWorkspaceId={setActiveWorkspaceId}
                  onShowToast={onShowToast}
                />
              </React.Suspense>
            ) : (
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
              onAttachWorkspace={async (taskId, wsId) => {
                try {
                  await updateTask(taskId, { workspace_id: wsId || null });
                } catch (err) {
                  onShowToast?.(`Workspace binding failed: ${err instanceof Error ? err.message : String(err)}`);
                }
              }}
              onDeleteTask={async (taskId) => {
                try {
                  await deleteTask(taskId);
                  if (selectedTaskId === taskId) onClearTask();
                } catch (err) {
                  onShowToast?.(`Delete task failed: ${err instanceof Error ? err.message : String(err)}`);
                }
              }}
              onRefreshTasks={refreshTasks}
            />
            )}
          </div>
          <DownSidebar />
          <TabQuickLaunchMenu
            isOpen={isResourcePickerOpen}
            onClose={() => {
              setIsResourcePickerOpen(false);
              setPickerAnchor(null);
            }}
            anchor={pickerAnchor}
            pickerResources={pickerResources}
            openTabTypes={new Set(screenResourceTabs.tabs.map((t) => canonicalTabType(getTabType(t))))}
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
          activeWorkspace={mode === 'engineering' ? (inspectedWorkspace || activeWorkspace) : inspectedWorkspace}
          activeSession={inspectedSession}
          activeTask={inspectedTask}
          activeTab={inspectedTab}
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
