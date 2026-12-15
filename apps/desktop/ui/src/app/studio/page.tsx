import { useState, useEffect, useRef } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { useAppContext } from '@/context/AppContext';
import { studioHandoffRouter, type StudioHandoffTarget } from '@/architecture/studioHandoff';
import { appendConversationDraft } from '@/components/chat/conversationDrafts';
import { resolvePresentSurfaceRoute } from '@/components/workbenches/orcaSpatialHelpers';
import { type ActiveWorkbench, AppWorkspaceShell } from '@/components/shell';
import { canonicalWorkbenchId, WorkbenchNotInstalledPlaceholder } from '@/components/workbenches/registry';
import type { Session } from '@/types';
import { daemonClient } from '@/api/daemon_client';

const MODE_STORAGE_KEY = 'custos.workspace.mode.v2';
const LAST_SESSION_KEY = 'custos.workspace.last_session_by_lens.v1';
const SIDEBAR_VIEW_KEY = 'custos.sidebar.list_mode_by_lens.v1';

function homeMode(session: Session): ActiveWorkbench {
  if (!session.taskId && session.openedLenses?.length) {
    const home = session.openedLenses[0];
    if (home === 'research') return 'research';
    if (home === 'code') return 'engineering';
    if (home === 'quant') return 'quant';
    return 'copilot';
  }
  if (session.pack === 'research') return 'research';
  if (session.pack === 'quant') return 'quant';
  if (session.pack === 'engineering' || session.pack === 'coding' || session.pack === 'code') return 'engineering';
  return 'copilot';
}

export function StudioPage() {
  const {
    currentProject,
    projectData,
    setCurrentProject,
    currentSessions,
    activeSessionId,
    setActiveSessionId,
    setIsNewSessionOpen,
    handleSendMessage,
    handleCreateChatSession,
    handleDeleteConversation,
    handleAcceptAndRun,
    handleRejectDiff,
    handleCopyDiff,
    showToast,
    activeWorkbench: mode,
    setActiveWorkbench: setMode,
    installedWorkbenches,
    workbenchStates,
    activateWorkbench,
    setIsSidebarCollapsed,
    setIsWebTabOpen,
  } = useAppContext();

  const location = useLocation();
  const { sessionId } = useParams<{ sessionId?: string }>();
  const routeSessionId = useRef<string | undefined>(undefined);
  const [sessionLenses, setSessionLenses] = useState<Record<string, string[]>>({});
  const [lastSessionByLens, setLastSessionByLens] = useState<Record<string, string>>(() => {
    try {
      const value = JSON.parse(localStorage.getItem(LAST_SESSION_KEY) || '{}');
      return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    } catch { return {}; }
  });

  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [activatingWb, setActivatingWb] = useState(false);
  const [activationError, setActivationError] = useState<string | null>(null);
  const [sidebarViewByLens, setSidebarViewByLens] = useState<Record<string, 'chats' | 'tasks'>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(SIDEBAR_VIEW_KEY) || '{}');
      if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {};
      return Object.fromEntries(['copilot', 'engineering', 'research', 'quant'].map((lens) => [
        lens,
        saved[lens] === 'tasks' ? 'tasks' : 'chats',
      ]));
    } catch { return {}; }
  });
  const sidebarView = sidebarViewByLens[mode] || 'chats';
  const setSidebarView = (lens: ActiveWorkbench, view: 'chats' | 'tasks') => {
    const next = { ...sidebarViewByLens, [lens]: view };
    setSidebarViewByLens(next);
    try { localStorage.setItem(SIDEBAR_VIEW_KEY, JSON.stringify(next)); } catch { }
  };

  useEffect(() => {
    try {
      localStorage.setItem(MODE_STORAGE_KEY, mode);
    } catch { }
  }, [mode]);

  useEffect(() => {
    try { localStorage.setItem(LAST_SESSION_KEY, JSON.stringify(lastSessionByLens)); } catch { }
  }, [lastSessionByLens]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const view = params.get('view');
    if (view === 'tasks' && params.get('task')) setActiveTaskId(params.get('task'));
    if (view === 'chats' || view === 'tasks') {
      setSidebarView(mode, view);
      setIsSidebarCollapsed(false);
    }
  }, [location.key]);


  const canonicalLensKey = (targetMode: ActiveWorkbench) =>
    targetMode === 'copilot' ? 'assistant' : targetMode === 'engineering' ? 'coding' : targetMode;

  const hasOpenedLens = (session: typeof currentSessions[number], targetMode: ActiveWorkbench) => {
    const canonical = canonicalLensKey(targetMode);
    return (
      session.openedLenses?.includes(targetMode as any) ||
      session.openedLenses?.includes(canonical as any) ||
      sessionLenses[session.id]?.includes(targetMode) ||
      sessionLenses[session.id]?.includes(canonical as any)
    );
  };

  const isWorkbenchActive = (targetMode: ActiveWorkbench) => {
    const canonical = canonicalWorkbenchId(targetMode);
    if (canonical === 'assistant') return true;
    return (installedWorkbenches || []).some((id) => canonicalWorkbenchId(id) === canonical);
  };

  const sessionsForMode = (targetMode: ActiveWorkbench) => currentSessions.filter((session) => {
    if (session.id !== sessionId && /^\[(Boss|Room:)/i.test(session.title || '')) return false;
    const owner = homeMode(session);
    if (owner === targetMode || hasOpenedLens(session, targetMode)) return true;
    // Preserve access to conversations owned by disabled/uninstalled workbenches inside Copilot.
    return targetMode === 'copilot' && !isWorkbenchActive(owner);
  });

  const selectSession = (id: string) => {
    setActiveTaskId(null);
    setSidebarView(mode, 'chats');
    setActiveSessionId(id);
    setLastSessionByLens((previous) => ({ ...previous, [`${currentProject}:${mode}`]: id }));
  };

  const switchMode = (targetMode: ActiveWorkbench) => {
    setActiveTaskId(null);
    setActivationError(null);
    setMode(targetMode);
    if (!isWorkbenchActive(targetMode)) return;

    const candidates = sessionsForMode(targetMode);
    const remembered = lastSessionByLens[`${currentProject}:${targetMode}`];

    let nextSessionId = '';
    if (candidates.some((session) => session.id === remembered)) {
      nextSessionId = remembered;
    } else if (candidates.length > 0) {
      nextSessionId = candidates[0].id;
    }

    setActiveSessionId(nextSessionId);
    if (nextSessionId) {
      setLastSessionByLens((previous) => ({ ...previous, [`${currentProject}:${targetMode}`]: nextSessionId }));
    }

    // Auto-open workbench resource canvas on mode switch
    setIsWebTabOpen(true);
  };

  const openFullChatIn = async (targetMode: ActiveWorkbench, sourceId = activeSessionId) => {
    if (!isWorkbenchActive(targetMode)) {
      const canonical = canonicalWorkbenchId(targetMode);
      if (workbenchStates?.[canonical] === 'bundled_ready' && canonical !== 'assistant' && canonical !== 'unsupported') {
        try {
          await activateWorkbench(canonical);
        } catch (err) {
          showToast(`Could not open ${canonical} workbench: ${err instanceof Error ? err.message : String(err)}`);
          return;
        }
      } else {
        const label = targetMode === 'engineering' ? 'Coding' : targetMode === 'research' ? 'Research' : 'Quant';
        showToast(
          workbenchStates?.[canonical] === 'disabled'
            ? `${label} workbench is disabled — enable it to open this conversation there.`
            : `${label} workbench is not downloaded — download & enable it first.`
        );
        switchMode(targetMode);
        return;
      }
    }
    const source = currentSessions.find((session) => session.id === sourceId);
    if (!source) return;
    try {
      await daemonClient.openSessionInLens(source.sessionId || source.id,
        targetMode === 'copilot' ? 'assistant' : targetMode === 'engineering' ? 'coding' : targetMode === 'quant' ? 'quant' : 'research');
    } catch (error) {
      showToast(`Could not save workbench opening: ${String(error)}`);
      return;
    }
    setSessionLenses((previous) => ({
      ...previous,
      [source.id]: Array.from(new Set([...(previous[source.id] || []), targetMode])),
    }));
    setLastSessionByLens((previous) => ({ ...previous, [`${currentProject}:${targetMode}`]: source.id }));
    setActiveTaskId(null);
    setSidebarView(targetMode, 'chats');
    setActiveSessionId(source.id);
    setMode(targetMode);
  };

  // Synchronize session ID from URL if present
  useEffect(() => {
    if (sessionId && routeSessionId.current !== sessionId && currentSessions.some((item) => item.id === sessionId)) {
      routeSessionId.current = sessionId;
      const routed = currentSessions.find((item) => item.id === sessionId);
      if (routed && homeMode(routed) !== mode && !hasOpenedLens(routed, mode)) {
        const target = homeMode(routed);
        setMode(isWorkbenchActive(target) ? target : 'copilot');
      }
      setActiveSessionId(sessionId);
    }
  }, [sessionId, currentSessions, mode, sessionLenses, installedWorkbenches, setActiveSessionId]);

  useEffect(() => {
    const visible = sessionsForMode(mode);
    if (!activeSessionId) {
      const remembered = lastSessionByLens[`${currentProject}:${mode}`];
      const target = visible.find((session) => session.id === remembered) || visible[0];
      if (target) setActiveSessionId(target.id);
      return;
    }
    if (!visible.some((session) => session.id === activeSessionId)) {
      const remembered = lastSessionByLens[`${currentProject}:${mode}`];
      const target = visible.find((session) => session.id === remembered) || visible[0];
      setActiveSessionId(target ? target.id : '');
    }
  }, [activeSessionId, currentSessions, currentProject, mode, sessionLenses, lastSessionByLens]);

  // Listen for global Alt+1..4 workbench switch requests from RootLayout
  const switchModeRef = useRef(switchMode);
  switchModeRef.current = switchMode;
  useEffect(() => {
    const onSwitchWorkbench = (ev: Event) => {
      const targetMode = (ev as CustomEvent<{ mode?: ActiveWorkbench }>).detail?.mode;
      if (targetMode) switchModeRef.current(targetMode);
    };
    window.addEventListener('custos:switch-workbench', onSwitchWorkbench);
    return () => window.removeEventListener('custos:switch-workbench', onSwitchWorkbench);
  }, []);

  // Typed StudioHandoffRouter consumer (from /bots, /dashboard, and cross-workbench Synthesis)
  const handoffRefs = useRef({
    setMode,
    setActiveTaskId,
    setIsWebTabOpen,
    handleCreateChatSession,
    handleSendMessage,
    activeSessionId,
    currentSessions,
    showToast,
  });
  handoffRefs.current = {
    setMode,
    setActiveTaskId,
    setIsWebTabOpen,
    handleCreateChatSession,
    handleSendMessage,
    activeSessionId,
    currentSessions,
    showToast,
  };
  const handoffPreservingTaskRef = useRef(false);
  useEffect(() => {
    const applyHandoff = (target: StudioHandoffTarget) => {
      const refs = handoffRefs.current;
      if (target.taskId) {
        handoffPreservingTaskRef.current = true;
        refs.setActiveTaskId(target.taskId);
      }
      refs.setMode(target.workbench);
      refs.setIsWebTabOpen(true);
      const url =
        target.url ||
        (target.resourceId
          ? resolvePresentSurfaceRoute({
              workbench_id: target.workbench,
              tab: target.tab,
              resource_id: target.resourceId,
            }).url
          : undefined);
      window.setTimeout(() => {
        window.dispatchEvent(
          new CustomEvent('custos:open-resource-tab', {
            detail: {
              id: target.tab,
              title: target.title,
              url,
              placement: target.placement || 'primary',
              workspaceId: target.workspaceId,
            },
          }),
        );
        if (target.askDraft) {
          const lens =
            target.workbench === 'engineering'
              ? 'coding'
              : target.workbench === 'copilot'
                ? 'assistant'
                : target.workbench;
          const sid = refs.activeSessionId || refs.currentSessions[0]?.id;
          if (sid) {
            if (target.directSteer) void refs.handleSendMessage(target.askDraft, lens, sid);
            else appendConversationDraft(sid, target.askDraft);
          }
        }
      }, 40);
    };
    const unsub = studioHandoffRouter.subscribe(applyHandoff);
    studioHandoffRouter.drainPending().forEach(applyHandoff);
    return unsub;
  }, []);

  const previousMode = useRef(mode);
  useEffect(() => {
    if (previousMode.current !== mode) {
      if (handoffPreservingTaskRef.current) {
        handoffPreservingTaskRef.current = false;
      } else {
        setActiveTaskId(null);
      }
      previousMode.current = mode;
    }
  }, [mode]);

  const activeModeSessions = sessionsForMode(mode);
  const displaySessions = activeModeSessions;
  const currentCanonical = canonicalWorkbenchId(mode);
  const currentModeActive = isWorkbenchActive(mode);
  const currentPkgState = workbenchStates?.[currentCanonical] ?? 'not_installed';
  const wasModeActiveRef = useRef(currentModeActive);

  useEffect(() => {
    if (!wasModeActiveRef.current && currentModeActive) {
      setIsWebTabOpen(true);
    }
    wasModeActiveRef.current = currentModeActive;
  }, [currentModeActive, setIsWebTabOpen]);

  const handleActivateCurrentWorkbench = async () => {
    if (activatingWb || currentCanonical === 'assistant' || currentCanonical === 'unsupported') return;
    setActivatingWb(true);
    setActivationError(null);
    try {
      await activateWorkbench(currentCanonical);
      showToast(
        currentPkgState === 'not_installed'
          ? `Downloaded and enabled ${currentCanonical} workbench.`
          : `Enabled ${currentCanonical} workbench.`
      );
      setIsWebTabOpen(true);
    } catch (err) {
      setActivationError(err instanceof Error ? err.message : String(err));
    } finally {
      setActivatingWb(false);
    }
  };

  return (
    <div className="h-full w-full bg-canvas overflow-hidden select-none">
      {!currentModeActive ? (
        <WorkbenchNotInstalledPlaceholder
          workbenchId={currentCanonical}
          packageState={
            currentPkgState === 'disabled'
              ? 'disabled'
              : currentPkgState === 'bundled_ready'
              ? 'bundled_ready'
              : 'not_installed'
          }
          activating={activatingWb}
          error={activationError}
          onActivate={() => void handleActivateCurrentWorkbench()}
        />
      ) : (
      <AppWorkspaceShell
        mode={mode}
        onSwitchMode={switchMode}
        currentProject={currentProject}
        projectNames={Array.from(new Set([currentProject, 'AgentHub', ...Object.keys(projectData)].filter(Boolean)))}
        onSelectProject={(p) => {
          setActiveTaskId(null);
          setCurrentProject(p);
          const available = (projectData[p] || []).filter((session) =>
            homeMode(session) === mode || sessionLenses[session.id]?.includes(mode)
          );
          const remembered = lastSessionByLens[`${p}:${mode}`];
          setActiveSessionId(available.find((session) => session.id === remembered)?.id || available[0]?.id || '');
        }}
        sessions={displaySessions}
        allSessions={currentSessions}
        activeSessionId={activeSessionId}
        onSelectSession={selectSession}
        selectedTaskId={activeTaskId}
        onSelectTask={(id) => { setSidebarView(mode, 'tasks'); setActiveTaskId(id); }}
        onClearTask={() => setActiveTaskId(null)}
        sidebarView={sidebarView}
        onChangeSidebarView={(view) => setSidebarView(mode, view)}
        onOpenFullChatIn={openFullChatIn}
        onOpenSessionHere={(id) => void openFullChatIn(mode, id)}
        onNewSession={() => { setSidebarView(mode, 'chats'); setActiveTaskId(null); setIsNewSessionOpen(true); }}
        onEnsureSession={async () => {
          const pack = mode === 'engineering' ? 'engineering' : mode === 'copilot' ? 'assistant' : mode === 'quant' ? 'quant' : 'research';
          const created = await handleCreateChatSession(pack);
          if (!created) return null;
          const resolvedId = typeof created === 'string' ? created : created.id;
          setSessionLenses((previous) => ({
            ...previous,
            [resolvedId]: Array.from(new Set([...(previous[resolvedId] || []), mode])),
          }));
          return resolvedId;
        }}
        onNewSessionForTask={async taskId => {
          try {
            await handleCreateChatSession(
              mode === 'engineering' ? 'engineering' : mode === 'research' ? 'research' : mode === 'quant' ? 'quant' : 'assistant',
              taskId
            );
            setSidebarView(mode, 'chats');
            setActiveTaskId(taskId);
          } catch { /* The shared action reports the daemon failure and preserves current selection. */ }
        }}
        onSendMessage={async (message, targetSessionId) => {
          const lens = mode === 'engineering' ? 'coding' : mode === 'copilot' ? 'assistant' : mode === 'quant' ? 'quant' : 'research';
          const pack = mode === 'engineering' ? 'engineering' : mode === 'copilot' ? 'assistant' : mode === 'quant' ? 'quant' : 'research';
          let resolvedSession: import('@/types').Session | string | undefined = targetSessionId || activeSessionId;
          if (!resolvedSession) {
            resolvedSession = await handleCreateChatSession(pack);
            if (!resolvedSession) {
              showToast('Could not start a new conversation.');
              return false;
            }
          }
          const resolvedId = typeof resolvedSession === 'string' ? resolvedSession : resolvedSession.id;
          setSessionLenses((previous) => ({
            ...previous,
            [resolvedId]: Array.from(new Set([...(previous[resolvedId] || []), mode])),
          }));
          return handleSendMessage(message, lens, resolvedSession);
        }}
        onDeleteConversation={handleDeleteConversation}
        onAcceptAndRun={handleAcceptAndRun}
        onRejectDiff={handleRejectDiff}
        onCopyDiff={handleCopyDiff}
      />
      )}
    </div>
  );
}

export default StudioPage;
