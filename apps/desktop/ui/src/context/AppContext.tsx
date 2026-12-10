import React, { createContext, useContext, useState, useEffect, useRef, useCallback, useMemo } from 'react';
import type { MainTab, ProjectData, Session } from '../types';
import { daemonClient } from '../api/daemon_client';

import { useAppearanceSlice } from './app/appearance';
import { useTasksSlice } from './app/tasks';
import { useWorkspacesSlice } from './app/workspaces';
import { useCanvasLayoutSlice, type ActiveWorkbench } from './app/canvas_layout';
import { useModalsSlice } from './app/modals';
import { useProvidersSlice } from './app/providers';
import { useSessionsSlice } from './app/sessions';
import { bucketHydratedSessions, resolveSessionProjectName } from './app/sessions_lifecycle';

import type { AppContextType, WorkbenchPackageState } from './app/types';
import { agentMutationStore } from './app/agentMutationStore';
import { isPrimaryMod, isTerminalTarget } from '../lib/utils';

export type { ActiveWorkbench, AppContextType };

const AppContext = createContext<AppContextType | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Projects & Sessions state
  const [projectData, setProjectData] = useState<ProjectData>({ Workspace: [] });
  const [currentProject, setCurrentProject] = useState<string>('Workspace');
  const [activeSessionId, setActiveSessionId] = useState<string>('');

  // Toast state
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [savedWorkError, setSavedWorkError] = useState<string | null>(null);
  const [savedWorkAttempt, setSavedWorkAttempt] = useState(0);
  const retrySavedWork = useCallback(() => setSavedWorkAttempt((attempt) => attempt + 1), []);
  const toastTimeoutRef = useRef<number | null>(null);

  // Product-grade auto-reconnect: when daemon is temporarily offline on boot, poll cleanly and hydrate automatically.
  useEffect(() => {
    if (!savedWorkError) return;
    let cancelled = false;
    let attempts = 0;
    const timer = window.setInterval(async () => {
      if (cancelled || document.hidden || attempts >= 20) return;
      attempts += 1;
      const online = await daemonClient.checkHealth().catch(() => false);
      if (online && !cancelled) {
        retrySavedWork();
      }
    }, 3000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [savedWorkError, retrySavedWork]);

  const showToast = useCallback((msg: string) => {
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    setToastMessage(msg);
    toastTimeoutRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 2500);
  }, []);

  // Navigation state
  const [currentTab, setCurrentTab] = useState<MainTab>('studio');
  const [activeWorkbench, setActiveWorkbenchState] = useState<ActiveWorkbench>(() => {
    try {
      const saved = localStorage.getItem('custos.workspace.mode.v2');
      if (saved === 'copilot' || saved === 'chat') return 'copilot';
      if (saved === 'engineering' || saved === 'code') return 'engineering';
      if (saved === 'research') return 'research';
      if (saved === 'quant') return 'quant';
    } catch { }
    return 'copilot';
  });

  const setActiveWorkbench = useCallback((wb: ActiveWorkbench) => {
    setActiveWorkbenchState(wb);
    try {
      localStorage.setItem('custos.workspace.mode.v2', wb);
    } catch { }
  }, []);

  const [installedWorkbenches, setInstalledWorkbenches] = useState<string[]>(['assistant', 'copilot']);
  const [workbenchStates, setWorkbenchStates] = useState<Record<string, WorkbenchPackageState>>({
    assistant: 'builtin',
    coding: 'not_installed',
    research: 'not_installed',
    quant: 'not_installed',
  });

  const refreshInstalledWorkbenches = useCallback(async () => {
    try {
      const inv = await daemonClient.listPackageInventory();
      if (inv && Array.isArray(inv.items)) {
        const nextStates: Record<string, WorkbenchPackageState> = {
          assistant: 'builtin',
          coding: 'not_installed',
          research: 'not_installed',
          quant: 'not_installed',
        };
        const stateRank: Record<WorkbenchPackageState, number> = { not_installed: 0, bundled_ready: 1, disabled: 2, active: 3, builtin: 4 };
        const allAliases = new Set<string>(['assistant', 'copilot']);

        for (const item of inv.items) {
          const id = item.component_id === 'engineering' ? 'coding' : item.component_id === 'copilot' ? 'assistant' : item.component_id;
          const isEnabled = (item.state === 'builtin' || item.state === 'installed') && item.enabled_in_profile !== '0' && item.is_enabled !== false;
          const rawAvail = item.availability;
          const candidate: WorkbenchPackageState =
            rawAvail === 'builtin' || rawAvail === 'active' || rawAvail === 'disabled' || rawAvail === 'bundled_ready' || rawAvail === 'not_installed'
              ? (id !== 'assistant' && rawAvail === 'builtin' ? (isEnabled ? 'active' : 'disabled') : rawAvail)
              : id === 'assistant' && item.state === 'builtin'
              ? 'builtin'
              : isEnabled
              ? 'active'
              : item.state === 'builtin' || item.state === 'installed' || item.state === 'disabled' || item.state === 'discovered'
              ? 'disabled'
              : 'not_installed';
          if (stateRank[candidate] > stateRank[nextStates[id] ?? 'not_installed']) {
            nextStates[id] = candidate;
          }
          if (candidate === 'builtin' || candidate === 'active') {
            allAliases.add(id);
            if (id === 'coding') allAliases.add('engineering');
          }
        }

        setWorkbenchStates(nextStates);
        setInstalledWorkbenches(Array.from(allAliases));
      }
    } catch {
      setInstalledWorkbenches((prev) =>
        prev.length === 0 ? ['assistant', 'copilot'] : prev
      );
    }
  }, []);

  useEffect(() => {
    void refreshInstalledWorkbenches();
  }, [refreshInstalledWorkbenches, savedWorkAttempt]);

  useEffect(() => {
    let lastFocusRefreshAt = 0;
    const onFocus = () => {
      if (document.hidden || Date.now() - lastFocusRefreshAt < 5_000) return;
      lastFocusRefreshAt = Date.now();
      void refreshInstalledWorkbenches();
    };
    window.addEventListener('focus', onFocus);
    const unsub = daemonClient.subscribeGlobalEvents((ev) => {
      agentMutationStore.recordDomainEvent(ev);
      if (ev.type === 'domain_data_updated' && ev.topic === 'packages') {
        void refreshInstalledWorkbenches();
      }
    });
    return () => {
      window.removeEventListener('focus', onFocus);
      unsub();
    };
  }, [refreshInstalledWorkbenches]);

  // Modals slice
  const modalsSlice = useModalsSlice({ showToast });

  // Appearance slice
  const {
    appearance,
    resolvedTheme,
    updateAppearance,
    uiScale,
    handleSetUiScale,
    handleStepUiScale,
  } = useAppearanceSlice(showToast);

  // Tasks slice
  const {
    tasks,
    setTasks,
    refreshTasks,
    createTask,
    updateTask,
    advanceTask,
    completeTask,
    cancelTask,
    deleteTask,
  } = useTasksSlice(showToast);

  const providersSliceRef = useRef<ReturnType<typeof useProvidersSlice> | null>(null);
  const currentProjectRef = useRef(currentProject);
  currentProjectRef.current = currentProject;

  // Workspaces slice
  const {
    workspaces,
    activeWorkspaceId,
    setActiveWorkspaceId,
    activeWorkspace,
    refreshWorkspaces,
    activeDetection,
    setActiveDetection,
    refreshWorkspaceDetection,
    handleProjectOpened,
    handleOpenFolderDirect,
  } = useWorkspacesSlice({
    currentProject,
    setCurrentProject,
    activeWorkbench,
    onProjectRegistered: useCallback((projectName: string) => {
      setProjectData((prev) => {
        if (prev[projectName]) return prev;
        return {
          ...prev,
          [projectName]: [],
        };
      });
    }, []),
    onModelSelect: useCallback((model: string) => {
      providersSliceRef.current?.setSelectedModel(model);
    }, []),
    onOpenProjectFallback: useCallback(() => {
      modalsSlice.setIsOpenProjectOpen(true);
    }, [modalsSlice.setIsOpenProjectOpen]),
    showToast,
  });

  // Canvas Layout slice
  const canvasSlice = useCanvasLayoutSlice({
    currentProject,
    activeWorkbench,
    activeWorkspaceId,
    activeSessionId,
  });

  // Active session object
  const currentSessions = projectData[currentProject] || [];
  const activeSession: Session | null =
    currentSessions.find((s) => s.id === activeSessionId) || null;

  // Providers & Keys & Models slice
  const providersSlice = useProvidersSlice({
    currentProject,
    activeSessionId,
    activeSession,
    setProjectData,
    showToast,
    setIsAddProviderOpen: modalsSlice.setIsAddProviderOpen,
  });
  providersSliceRef.current = providersSlice;

  // Sessions action slice
  const sessionsSlice = useSessionsSlice({
    currentProject,
    setCurrentProject,
    projectData,
    setProjectData,
    activeSessionId,
    setActiveSessionId,
    activeSession,
    selectedModel: providersSlice.selectedModel,
    selectedModelAccountId: providersSlice.selectedModelAccountId,
    selectedReasoningEffort: providersSlice.selectedReasoningEffort,
    selectedModelAvailable: providersSlice.selectedModelAvailable,
    connectedAccounts: providersSlice.connectedAccounts,
    setConnectedAccounts: providersSlice.setConnectedAccounts,
    workspaces,
    activeWorkspaceId,
    setTasks,
    setIsNewSessionOpen: modalsSlice.setIsNewSessionOpen,
    showToast,
    refreshCatalogAvailability: providersSlice.refreshCatalogAvailability,
    appearance,
    handleOpenFolderDirect,
  });

  // Hydrate workspaces, tasks, and sessions atomically from Custos Daemon on Mount
  useEffect(() => {
    handleSetUiScale(uiScale);

    async function hydrateFromDaemon() {
      try {
        setSavedWorkError(null);
        const isOnline = await daemonClient.checkHealth();
        if (!isOnline) {
          setSavedWorkError('Local service is offline. Saved work could not be loaded.');
          return;
        }

        const [fetchedTasks, fetchedSessions, fetchedWorkspaces] = await Promise.all([
          daemonClient.listTasks(),
          daemonClient.listSessions(),
          daemonClient.listWorkspaces().catch(() => []),
        ]);

        const activeWorkspaces = (fetchedWorkspaces || []).filter((w) => {
          const s = typeof w.status === 'string' ? w.status : (w.status as any)?.setup_failed ? 'failed' : 'unknown';
          return s !== 'archived' && s !== 'failed';
        });
        const workspaceNames = activeWorkspaces.map((ws) => ws.name || ws.path.split('/').pop() || ws.id);
        const savedProject = localStorage.getItem('custos_current_project');
        if (workspaceNames.length > 0) {
          const resolvedProject = savedProject && workspaceNames.includes(savedProject)
            ? savedProject
            : workspaceNames[0];
          currentProjectRef.current = resolvedProject;
          setCurrentProject(resolvedProject);
          setProjectData((prev) => {
            const next = { ...prev };
            for (const wsName of workspaceNames) {
              if (!next[wsName]) next[wsName] = [];
            }
            return next;
          });
        }

        void providersSlice.refreshProviderState().catch((error) => {
          showToast(`Could not load provider settings: ${error instanceof Error ? error.message : String(error)}`);
        });

        setTasks(fetchedTasks);

        const makerSessions = fetchedSessions.filter((s) => {
          const attachedId = s.task_id || s.attached_to || (typeof s.mode === 'object' ? s.mode.attached?.task_id : undefined);
          const task = fetchedTasks.find((tk) => tk.id === attachedId);
          if (task?.metadata?.persona_id) return false;
          const label = task?.title || s.title || s.current_goal || '';
          return !/^\[(Boss|Room:)\b/i.test(label) && !/^Delegated to\s+/i.test(label);
        });

        // Hydrate journals only for the 12 most recent sessions on boot to prevent unbounded N-session RPC storms.
        const recentSessionsForBoot = makerSessions.slice(0, 12);
        const journalResults = await Promise.allSettled(
          recentSessionsForBoot.map(async (session) => {
            try {
              const journal = await daemonClient.getSessionJournal(session.id);
              return [session.id, journal] as const;
            } catch (err) {
              console.warn(`[Hydration] Failed to fetch journal for session ${session.id}:`, err);
              return [session.id, []] as const;
            }
          })
        );
        const journalBySession = new Map<string, any>();
        for (const res of journalResults) {
          if (res.status === 'fulfilled') {
            journalBySession.set(res.value[0], res.value[1]);
          }
        }

        if (makerSessions.length > 0) {
          const projectedSessions: Session[] = makerSessions.map((domainSession) => {
            const attachedTaskId = domainSession.task_id || domainSession.attached_to
              || (typeof domainSession.mode === 'object' ? domainSession.mode.attached?.task_id : undefined);
            const t = fetchedTasks.find((task) => task.id === attachedTaskId);
            const taskId = t?.id;
            const sessionId = domainSession.id;
            let selection: { model?: string; accountId?: string; effort?: string } = {};
            try {
              const saved = JSON.parse(localStorage.getItem(`custos.conversation_model.${sessionId}`) || '{}');
              if (saved && typeof saved.model === 'string') {
                selection = {
                  model: saved.model,
                  accountId: typeof saved.accountId === 'string' ? saved.accountId : undefined,
                  effort: typeof saved.effort === 'string' ? saved.effort : undefined,
                };
              }
            } catch {}
            const rawJournal = journalBySession.get(domainSession.id) || domainSession.journal || [];
            const journalList: any[] = Array.isArray(rawJournal)
              ? rawJournal
              : Array.isArray((rawJournal as any)?.entries)
              ? (rawJournal as any).entries
              : Array.isArray((rawJournal as any)?.journal)
              ? (rawJournal as any).journal
              : [];

            return {
              id: sessionId,
              nativeHarnessId: t?.metadata?.kind === 'native_coding_agent' ? t.metadata.harness_id : undefined,
              workspaceId: t?.metadata?.workspace_id,
              openedLenses: Array.from(new Set(journalList
                .filter((entry) => entry.entry_type === 'workbench_opened')
                .map((entry) => {
                  const raw = String(entry.entry_data || '').toLowerCase();
                  if (raw === 'assistant' || raw === 'copilot' || raw === 'chat') return 'chat';
                  if (raw === 'coding' || raw === 'engineering' || raw === 'code') return 'code';
                  if (raw === 'research' || raw === 'quant') return raw;
                  return '';
                })
                .filter((lens): lens is 'chat' | 'code' | 'research' | 'quant' =>
                  lens === 'chat' || lens === 'code' || lens === 'research' || lens === 'quant'))),
              taskId,
              taskTitle: t?.title,
              source: 'daemon',
              taskStatus: t ? String(t.status) : undefined,
              sessionId,
              pack: t?.metadata?.kind === 'native_coding_agent' ? 'engineering' : t?.contract?.pack_id || t?.contract?.pack || 'assistant',
              title: (() => {
                const raw = t?.title || domainSession.title || domainSession.current_goal || '';
                if (raw && !/^(Conversation|Session)\s+ses_/i.test(raw)) return raw;
                const firstUser = journalList.find((j) => j.role === 'user' || j.entry_type === 'user' || j.entry_type === 'user_message');
                const snippet = (firstUser?.content || firstUser?.entry_data || '').trim().split('\n')[0]?.slice(0, 48);
                return snippet || 'New chat';
              })(),
              time: 'Live',
              preview: t ? `Status: ${t.status}` : 'Ready',
              model: t?.metadata?.kind === 'native_coding_agent' ? t.metadata.harness_id : selection.model ?? (t?.contract as any)?.model ?? providersSlice.selectedModel ?? '',
              modelAccountId: selection.accountId || providersSlice.selectedModelAccountId,
              reasoningEffort: selection.effort || providersSlice.selectedReasoningEffort,
              fileName: '',
              diffHunk: '',
              diffLinesCount: '',
              summary: t ? `${t.title}: ${t.status}` : 'No Task bound',
              messages: journalList.filter((j) =>
                j.entry_type === 'user_message' || j.entry_type === 'assistant_message' ||
                j.entry_type === 'user' || j.entry_type === 'assistant' ||
                j.role === 'user' || j.role === 'assistant'
              ).map((j) => {
                const isUser =
                  j.role === 'user' ||
                  j.entry_type === 'user' ||
                  j.entry_type === 'user_message';
                return {
                  id: j.id || String(j.entry_id || `${sessionId}-${j.occurred_at}`),
                  recordedAt: j.occurred_at,
                  role: isUser ? 'user' : 'assistant',
                  author: isUser ? 'You' : (j.author && j.author !== 'Custos Kernel' ? j.author : 'Custos'),
                  badge: j.badge,
                  stepName: j.step_name,
                  duration: j.duration,
                  text: j.content || j.entry_data || '',
                };
              }),
              diffCode: [],
            };
          });

          const allProjected = projectedSessions;
          const targetProject = currentProjectRef.current || currentProject || 'Workspace';
          setProjectData((prev) => bucketHydratedSessions(prev, allProjected, activeWorkspaces, targetProject));

          // Hydrate runs only for top recent sessions in parallel instead of N+1 serial waterfall
          await Promise.allSettled(
            projectedSessions.slice(0, 3).map(async (chat) => {
              const chatProject = resolveSessionProjectName(chat, activeWorkspaces, targetProject);
              const runs = await daemonClient.listSessionRuns(chat.sessionId || chat.id);
              for (const run of runs) {
                if (run.journal_occurred_at) {
                  setProjectData(previous => ({
                    ...previous,
                    [chatProject]: (previous[chatProject] || []).map(item => item.id !== chat.id ? item : {
                      ...item,
                      messages: item.messages.map(message => message.recordedAt === run.journal_occurred_at ? {
                        ...message,
                        runId: run.run_id,
                        runStatus: run.status,
                        badge: run.status,
                        author: run.model || message.author,
                      } : message),
                    }),
                  }));
                }
                if (!['completed', 'failed', 'cancelled', 'interrupted'].includes((run.status || '').toLowerCase())) {
                  sessionsSlice.followLiveRun(chatProject, chat.id, chat.sessionId || chat.id, run.run_id, run.model || 'Custos');
                }
              }
            })
          );

          setCurrentProject(targetProject);
          setActiveSessionId((previous) => {
            const targetBucket = allProjected.filter((s) => resolveSessionProjectName(s, activeWorkspaces, targetProject) === targetProject);
            const pool = targetBucket.length > 0 ? targetBucket : allProjected;
            return pool.some((session) => session.id === previous) ? previous : (pool[0]?.id || '');
          });
        } else {
          const targetProject = currentProjectRef.current || currentProject || 'Workspace';
          setProjectData((previous) => ({ ...previous, [targetProject]: [] }));
          setActiveSessionId('');
        }
      } catch (err) {
        console.warn('[DaemonClient] Could not load data from daemon:', err);
        setSavedWorkError(`Could not load saved work: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    hydrateFromDaemon();
  }, [savedWorkAttempt]);

  // Global Keyboard Shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isTerminalTarget(e.target) && isPrimaryMod(e)) {
        if (e.key === ',' || e.key === '<') {
          e.preventDefault();
          if (e.shiftKey) {
            modalsSlice.setIsSettingsOpen(false);
            modalsSlice.setIsAccountOpen(false);
            modalsSlice.setIsSetupOpen((prev) => !prev);
          } else {
            modalsSlice.setIsSetupOpen(false);
            modalsSlice.setIsAccountOpen(false);
            modalsSlice.setIsSettingsOpen((prev) => !prev);
          }
          return;
        }
        if (!e.shiftKey && !e.altKey && e.key.toLowerCase() === 'b') {
          e.preventDefault();
          modalsSlice.setIsSidebarCollapsed((prev) => !prev);
          return;
        }
        if (e.key === '=' || e.key === '+') {
          e.preventDefault();
          handleStepUiScale(10);
          return;
        }
        if (e.key === '-' || e.key === '_') {
          e.preventDefault();
          handleStepUiScale(-10);
          return;
        }
        if (e.key === '0') {
          e.preventDefault();
          handleSetUiScale(100);
          return;
        }
      }
      if (e.key === 'Escape' && !e.defaultPrevented) {
        if (modalsSlice.isNewSessionOpen) {
          modalsSlice.setIsNewSessionOpen(false);
        } else if (modalsSlice.isOpenProjectOpen) {
          modalsSlice.setIsOpenProjectOpen(false);
        } else if (modalsSlice.isHelpOpen) {
          modalsSlice.setIsHelpOpen(false);
        } else if (modalsSlice.isGitHubAuthOpen) {
          modalsSlice.setIsGitHubAuthOpen(false);
        } else if (!modalsSlice.isPluginsOpen && !modalsSlice.isSkillsOpen) {
          modalsSlice.setIsSettingsOpen(false);
          modalsSlice.setIsAiSetupOpen(false);
          modalsSlice.setIsAccountOpen(false);
          modalsSlice.setIsAddProviderOpen(false);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [uiScale, modalsSlice, handleSetUiScale, handleStepUiScale]);

  const activateWorkbench = useCallback(async (rawId: string) => {
    const id = rawId === 'engineering' ? 'coding' : rawId === 'copilot' ? 'assistant' : rawId;
    if (id === 'assistant') return;
    const state = workbenchStates[id] ?? 'not_installed';
    const installRes = state === 'not_installed' ? await daemonClient.installPackage(id) : null;
    if (!installRes?.activated) {
      await daemonClient.enablePackage(id);
    }
    await refreshInstalledWorkbenches();
    await Promise.allSettled([refreshWorkspaces(), refreshTasks()]);
    retrySavedWork();
  }, [workbenchStates, refreshInstalledWorkbenches, refreshWorkspaces, refreshTasks, retrySavedWork]);

  const contextValue = useMemo<AppContextType>(() => ({
    projectData, setProjectData, currentProject, setCurrentProject,
    activeSessionId, setActiveSessionId, activeSession, currentSessions,
    tasks, refreshTasks, createTask, updateTask, advanceTask, completeTask, cancelTask, deleteTask,
    workspaces, activeWorkspaceId, setActiveWorkspaceId, activeWorkspace, refreshWorkspaces,
    currentTab, setCurrentTab, activeWorkbench, setActiveWorkbench,
    installedWorkbenches, workbenchStates, refreshInstalledWorkbenches, activateWorkbench,
    ...modalsSlice, ...canvasSlice,
    appearance, resolvedTheme, updateAppearance, uiScale, handleSetUiScale, handleStepUiScale,
    toastMessage, showToast, savedWorkError, retrySavedWork,
    activeDetection, setActiveDetection, refreshWorkspaceDetection, handleProjectOpened, handleOpenFolderDirect,
    ...providersSlice, ...sessionsSlice,
  }), [
    projectData, currentProject, activeSessionId, activeSession, currentSessions,
    tasks, refreshTasks, createTask, updateTask, advanceTask, completeTask, cancelTask, deleteTask,
    workspaces, activeWorkspaceId, activeWorkspace, refreshWorkspaces,
    currentTab, activeWorkbench, setActiveWorkbench, installedWorkbenches, workbenchStates,
    refreshInstalledWorkbenches, activateWorkbench,
    modalsSlice, canvasSlice, appearance, resolvedTheme, updateAppearance, uiScale,
    handleSetUiScale, handleStepUiScale, toastMessage, showToast, savedWorkError, retrySavedWork,
    activeDetection, setActiveDetection, refreshWorkspaceDetection, handleProjectOpened, handleOpenFolderDirect,
    providersSlice, sessionsSlice,
  ]);

  return (
    <AppContext.Provider value={contextValue}>
      {children}
    </AppContext.Provider>
  );
};

export const useAppContext = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useAppContext must be used within an AppProvider');
  }
  return context;
};
