import { useState, useEffect, useRef } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { useAppContext } from '@/context/AppContext';
import { type ActiveWorkbench, AppWorkspaceShell } from '@/components/shell';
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

  const sessionsForMode = (targetMode: ActiveWorkbench) => currentSessions.filter((session) =>
    homeMode(session) === targetMode || hasOpenedLens(session, targetMode)
  );

  const selectSession = (id: string) => {
    setActiveTaskId(null);
    setSidebarView(mode, 'chats');
    setActiveSessionId(id);
    setLastSessionByLens((previous) => ({ ...previous, [`${currentProject}:${mode}`]: id }));
  };

  const switchMode = (targetMode: ActiveWorkbench) => {
    setActiveTaskId(null);
    const candidates = sessionsForMode(targetMode);
    const remembered = lastSessionByLens[`${currentProject}:${targetMode}`];
    setMode(targetMode);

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
        setMode(homeMode(routed));
      }
      setActiveSessionId(sessionId);
    }
  }, [sessionId, currentSessions, mode, sessionLenses, setActiveSessionId]);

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

  // Global Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable = Boolean(
        target && (
          target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable ||
          target.closest('.xterm')
        )
      );
      const hasOpenModal = Boolean(document.querySelector('[aria-modal="true"]'));
      // Option/Alt + 1/2/3/4 to switch workbench mode (use e.code for macOS Option-key safety)
      if (e.altKey && !e.metaKey && !e.ctrlKey && !isEditable && !hasOpenModal) {
        if (e.code === 'Digit1' || e.key === '1') {
          e.preventDefault();
          switchMode('engineering');
        } else if (e.code === 'Digit2' || e.key === '2') {
          e.preventDefault();
          switchMode('research');
        } else if (e.code === 'Digit3' || e.key === '3') {
          e.preventDefault();
          switchMode('copilot');
        } else if (e.code === 'Digit4' || e.key === '4') {
          e.preventDefault();
          switchMode('quant');
        }
      }
      if (e.key.toLowerCase() === 'f' && e.shiftKey && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setIsSidebarCollapsed(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [showToast, currentProject, currentSessions, sessionLenses, lastSessionByLens, setIsSidebarCollapsed]);

  const previousMode = useRef(mode);
  useEffect(() => {
    if (previousMode.current !== mode) {
      setActiveTaskId(null);
      previousMode.current = mode;
    }
  }, [mode]);

  const activeModeSessions = sessionsForMode(mode);
  const displaySessions = activeModeSessions;

  return (
    <div className="h-full w-full bg-canvas overflow-hidden select-none">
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
    </div>
  );
}

export default StudioPage;
