import React, { useState, useRef, useEffect, useCallback } from 'react';
import { appendConversationDraft, readConversationDraft } from '@/components/chat/ConversationPane';
import { Session } from '@/types';
import { OrcaTabbedContainer, canonicalTabType, getTabType, type OrcaTabId, type ResourceTabsState } from '@/components/workbenches/OrcaTabbedContainer';
import { WorkspaceSidebar } from '@/components/shell/WorkspaceSidebar';
import type { ActiveWorkbench } from '@/types/workbench';
import { RightSidebar } from '@/components/shell/RightSidebar';
import { useStageCanvasBridge } from '@/components/stage/useStageCanvasBridge';
import { useGovernance } from '@/context/GovernanceContext';
import { workbenchRegistry } from '@/architecture/workbenchRegistry';
import { useShellState } from './useShellState';
import { TabQuickLaunchMenu } from '@/components/workbenches/TabQuickLaunchMenu';
import { useWorkspaceTabRouter } from '@/components/shell/useWorkspaceTabRouter';
import { ShellModals, type CreateTaskPrefill } from '@/components/shell/ShellModals';
import { useResourcePicker } from '@/components/shell/useResourcePicker';
import { DownSidebar, useDownSidebar } from '@/components/shell/DownSidebar';
import { useSpatialLayout } from '@/hooks/useSpatialLayout';
import { isPrimaryMod, isTerminalTarget } from '@/lib/utils';
import { useResearchStudySelection, resolveBoundWorkspace } from '@/components/shell/useWorkbenchBoundSelection';
import { useQuantSelection } from '@/components/workbenches/quant/quantSelectionStore';
import { PanelSkeleton } from '@/components/common/PanelSkeleton';
import { useAppEvent } from '@/lib/appEvents';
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
    selectedTaskId, onSelectTask, onClearTask, onChangeSidebarView, onNewSession, onEnsureSession, onNewSessionForTask,
    onSendMessage, onDeleteConversation, onAcceptAndRun, onRejectDiff, onCopyDiff,
  } = props;
  const {
    ctx, workspaces, activeWorkspaceId, setActiveWorkspaceId, activeWorkspace, refreshWorkspaces,
    tasks, currentProject, isSidebarCollapsed, onShowToast,
    isWebTabOpen, isWebTabExpanded, resourceTabs, onToggleWebTab, onToggleExpandWebTab,
  } = useShellState(props);
  const {
    setIsSidebarCollapsed: ctxSetIsSidebarCollapsed, createTask, updateTask, advanceTask,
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

  const [canvasLayoutInfo, setCanvasLayoutInfo] = React.useState<{ groupCount: number; hasActiveStageTab: boolean }>({
    groupCount: 1,
    hasActiveStageTab: false,
  });

  useStageCanvasBridge({
    workbenchId: mode,
    workspaceId: workbenchRegistry.resolve(mode).requiresWorkspace ? (boundWorkspace?.id || activeWorkspaceId || undefined) : (boundWorkspace?.id || undefined),
    taskId: boundTask?.id || selectedTaskId || undefined,
    sessionId: activeSession.id || undefined,
    canvasGroupCount: canvasLayoutInfo.groupCount,
    splitOpen: canvasLayoutInfo.groupCount > 1,
    activeStageTabInCanvas: canvasLayoutInfo.hasActiveStageTab,
    handleOpenTab,
  });

  const splitTabIdRef = React.useRef(screenResourceTabs.splitTabId);
  splitTabIdRef.current = screenResourceTabs.splitTabId;
  const setSplitTabIdRef = React.useRef(screenResourceTabs.setSplitTabId);
  setSplitTabIdRef.current = screenResourceTabs.setSplitTabId;

  const handleCanvasLayoutChange = React.useCallback((info: { groupCount: number; hasActiveStageTab: boolean }) => {
    setCanvasLayoutInfo((prev) =>
      prev.groupCount === info.groupCount && prev.hasActiveStageTab === info.hasActiveStageTab ? prev : info,
    );
    if (info.groupCount <= 1 && splitTabIdRef.current) {
      setSplitTabIdRef.current?.(null);
    }
  }, []);

  const { selectRun } = useDownSidebar();
  const allSessionsRef = useRef(allSessions);
  allSessionsRef.current = allSessions;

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
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [handleOpenTab, onNewSession]);

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem('custos.pending_open_tab');
      if (!raw) return;
      sessionStorage.removeItem('custos.pending_open_tab');
      const d = JSON.parse(raw) as { id?: string; url?: string; title?: string; targetPane?: 'primary' | 'split'; placement?: 'primary' | 'split'; workspaceId?: string };
      if (d?.id) handleOpenTab(d.id as OrcaTabId, d.url, d.title, d.targetPane ?? d.placement, d.workspaceId);
    } catch { /* ignore malformed payload */ }
  }, [handleOpenTab]);

  useAppEvent(
    'custos:open-resource-tab',
    useCallback((detail) => {
      if (detail?.id) {
        handleOpenTab(
          detail.id as OrcaTabId,
          detail.url,
          detail.title,
          (detail.targetPane ?? (detail as { placement?: 'primary' | 'split' }).placement) as
            | 'primary'
            | 'split'
            | undefined,
          detail.workspaceId,
        );
      }
    }, [handleOpenTab]),
  );

  const handleResourceAskAgent = useCallback((
    draft: string,
    requestedSessionId = activeSession.id,
    opts?: { placement?: 'primary' | 'split'; directSteer?: boolean },
  ) => {
    const lockedWorkspaceId = activeWorkspaceId;
    void (async () => {
      let targetSessionId = requestedSessionId || '';
      let ensuredSessionId: string | null = null;
      if (targetSessionId && !allSessionsRef.current.some((session) => session.id === targetSessionId)) {
        onShowToast?.('That conversation is no longer available. Choose an active conversation and try again.');
        return;
      }
      if (!targetSessionId && onEnsureSession) {
        const createdId = await onEnsureSession();
        if (createdId) {
          targetSessionId = createdId;
          ensuredSessionId = createdId;
        }
      }
      if (!targetSessionId) {
        onShowToast?.('Could not open or create a conversation for this workbench.');
        return;
      }
      // Revalidate existing target after any await before opening or mutating its draft.
      if (!targetSessionId || (ensuredSessionId !== targetSessionId && !allSessionsRef.current.some((session) => session.id === targetSessionId))) {
        onShowToast?.('The conversation changed while opening. Choose it again before attaching this context.');
        return;
      }
      if (targetSessionId !== activeSession.id) onSelectSession(targetSessionId);
      onChangeSidebarView('chats');
      const currentActive = screenResourceTabs.tabs.find((t) => t.id === screenResourceTabs.activeTabId);
      const isCurrentlyOnChat = Boolean(currentActive && (currentActive.type === 'conversation' || currentActive.type === 'chat'));
      const placement: 'primary' | 'split' = opts?.placement || (isCurrentlyOnChat ? 'primary' : 'split');
      const existingChat = screenResourceTabs.tabs.find(
        (t) => (t.type === 'conversation' || t.type === 'chat') && t.sessionId === targetSessionId
      );
      if (existingChat) {
        if (placement === 'split') screenResourceTabs.requestSplitTab?.(existingChat.id, 60);
        else screenResourceTabs.setActiveTabId(existingChat.id);
      } else {
        openTab('conversation', 'Chat', `custos://chat/${targetSessionId}`, undefined, lockedWorkspaceId, placement, targetSessionId);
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

  const handleNewSession = useCallback(() => {
    onNewSession();
  }, [onNewSession]);

  const workbenchTasks = tasks.filter(task => {
    if (
      task.metadata?.kind === 'conversation_chat_turn' ||
      task.metadata?.persona_id ||
      /^\[(Boss|Morning|Alpha|Deep|PR)\b/i.test(task.title || '') ||
      /^Delegated to\s+/i.test(task.title || '')
    ) return false;
    const pack = String(task.contract?.pack_id || task.metadata?.pack_id || '').toLowerCase();
    if (!pack) return true;
    const expectedPack = workbenchRegistry.resolve(mode).taskPackId;
    if (expectedPack === 'code') return ['engineering', 'coding', 'code'].includes(pack);
    if (expectedPack === 'copilot') return ['assistant', 'copilot'].includes(pack);
    return pack === expectedPack;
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

  return (
    <div className="custos-workspace flex flex-col h-full w-full font-sans overflow-hidden" data-workbench={mode}>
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
          currentProject={currentProject}
          sessions={sessions}
          allSessions={allSessions}
          activeSessionId={activeSessionId}
          onSelectSession={handleSelectSessionWithScreen}
          tasks={workbenchTasks}
          selectedTaskId={selectedTaskId}
          onSelectTask={handleSelectTaskWithScreen}
          onDeleteSession={onDeleteConversation}
          onNewSession={handleNewSession}
          onRequestCreateTask={() => {
            setCreateTaskPrefill({
              workspaceId: mode === 'copilot' ? undefined : activeWorkspaceId,
              packId: workbenchRegistry.resolve(mode).taskPackId,
            });
            setIsGlobalCreateTaskOpen(true);
          }}
          onShowToast={onShowToast}
          onOpenTab={handleOpenTab}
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
              <React.Suspense fallback={<PanelSkeleton label="Loading welcome stage…" />}>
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
              onCanvasLayoutChange={handleCanvasLayoutChange}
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
            activeWorkspaceTitle={mode === 'engineering' ? (activeWorkspace?.name || activeWorkspace?.id) : undefined}
            mode={mode}
          />
        </div>
        <RightSidebar
          isOpen={isInspectorOpen}
          onClose={() => setIsInspectorOpen(false)}
          activeWorkspace={inspectedWorkspace}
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
