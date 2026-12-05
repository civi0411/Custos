import React, { useRef } from 'react';
import type { Session, ProjectData, ModelCombo, ConnectedAccount } from '@/types';
import type { Task, ExecutionWorkspace } from '@/types/domain';
import type { AppearancePreferences } from '@/lib/appearance';
import { daemonClient } from '@/api/daemon_client';
import { isTransientAiLocalAccount } from './providers';
import { useLiveRunStream } from './liveRunStream';
import { useSessionsLifecycle } from './sessions_lifecycle';

export interface SessionsSliceDeps {
  currentProject: string;
  setCurrentProject: (name: string) => void;
  projectData: ProjectData;
  setProjectData: React.Dispatch<React.SetStateAction<ProjectData>>;
  activeSessionId: string;
  setActiveSessionId: (id: string | ((prev: string) => string)) => void;
  activeSession: Session | null;
  selectedModel: string;
  selectedModelAccountId: string;
  selectedReasoningEffort: string;
  selectedModelAvailable: boolean;
  combos: ModelCombo[];
  connectedAccounts: ConnectedAccount[];
  setConnectedAccounts: React.Dispatch<React.SetStateAction<ConnectedAccount[]>>;
  workspaces: ExecutionWorkspace[];
  activeWorkspaceId?: string;
  setTasks: React.Dispatch<React.SetStateAction<Task[]>>;
  setIsNewSessionOpen: (open: boolean) => void;
  showToast: (msg: string) => void;
  refreshCatalogAvailability: () => Promise<void>;
  appearance: AppearancePreferences;
  handleOpenFolderDirect: () => Promise<void>;
}

export function useSessionsSlice({
  currentProject,
  setCurrentProject,
  projectData,
  setProjectData,
  activeSessionId,
  setActiveSessionId,
  activeSession,
  selectedModel,
  selectedModelAccountId,
  selectedReasoningEffort,
  selectedModelAvailable,
  combos,
  connectedAccounts,
  setConnectedAccounts,
  workspaces,
  activeWorkspaceId,
  setTasks,
  setIsNewSessionOpen,
  showToast,
  refreshCatalogAvailability,
  appearance,
  handleOpenFolderDirect,
}: SessionsSliceDeps) {
  const pendingTurns = useRef(new Set<string>());
  const { followLiveRun, handleStopRun } = useLiveRunStream({
    currentProject,
    activeSessionId,
    appearance,
    setProjectData,
    refreshCatalogAvailability,
    showToast,
  });

  const startNativeConversation = async (instruction: string, harness: string, workspace: string) => {
    const session = await daemonClient.createSession('assisted');
    const task = await daemonClient.createTask({
      title: instruction.slice(0, 120),
      metadata: {
        kind: 'native_coding_agent',
        pack_id: 'engineering',
        harness_id: harness,
        workspace_id: workspace,
        conversation_session_id: session.id,
      },
    });
    await daemonClient.attachSession({ session_id: session.id, task_id: task.id });
    await daemonClient.appendSessionMessage(session.id, 'user', instruction);
    const project = currentProject || 'AgentHub';
    const chat: Session = {
      nativeHarnessId: harness,
      workspaceId: workspace,
      id: session.id,
      sessionId: session.id,
      taskId: task.id,
      source: 'daemon',
      title: instruction.slice(0, 80),
      time: 'Live',
      preview: harness,
      model: harness,
      pack: 'engineering',
      fileName: '',
      diffHunk: '',
      diffLinesCount: '',
      summary: '',
      diffCode: [],
      messages: [{ role: 'user', author: 'You', text: instruction }],
    };
    setProjectData(previous => ({ ...previous, [project]: [...(previous[project] || []), chat] }));
    const run = await daemonClient.startRun({
      background: true,
      task_id: task.id,
      session_id: session.id,
      turn_id: `turn_${crypto.randomUUID()}`,
      preferred_mode: 'native',
      harness_id: harness,
      workspace_id: workspace,
      prompt: instruction,
    });
    setProjectData(previous => ({
      ...previous,
      [project]: (previous[project] || []).map(c => c.id !== session.id ? c : {
        ...c,
        messages: [
          ...c.messages,
          {
            id: `live-${run.run_id}`,
            role: 'assistant' as const,
            author: harness,
            runId: run.run_id,
            runStatus: 'queued',
            badge: 'queued',
            text: '',
          },
        ],
      }),
    }));
    setCurrentProject(project);
    setActiveSessionId(session.id);
    followLiveRun(project, session.id, session.id, run.run_id, harness);
    return { run, sessionId: session.id };
  };

  const handleSendMessage = async (
    text: string,
    lens?: 'assistant' | 'coding' | 'research' | 'quant',
    sessionOverride?: Session | string
  ) => {
    const targetChat =
      typeof sessionOverride === 'string'
        ? (projectData[currentProject] || []).find((s) => s.id === sessionOverride) || activeSession
        : sessionOverride || activeSession;
    if (!targetChat) return false;
    if (targetChat.messages.some(message => message.runId && !['completed', 'failed', 'cancelled', 'interrupted'].includes(message.runStatus || ''))) {
      showToast('Stop or wait for the current run before sending another prompt.');
      return false;
    }
    if (pendingTurns.current.has(targetChat.id)) return false;
    if (!targetChat.nativeHarnessId && !selectedModelAvailable) {
      showToast('Select an available model/account and reasoning effort before sending.');
      return false;
    }
    pendingTurns.current.add(targetChat.id);
    let userJournalPersisted = false;
    let dispatchAttempted = false;
    const userMsg = {
      id: `pending-${crypto.randomUUID()}`,
      role: 'user' as const,
      author: 'You',
      text,
    };

    setProjectData((prev) => {
      const list = prev[currentProject] || [];
      const updatedList = list.map((s) => {
        if (s.id === targetChat.id) {
          return {
            ...s,
            messages: [...s.messages, userMsg],
          };
        }
        return s;
      });
      return {
        ...prev,
        [currentProject]: updatedList,
      };
    });

    const reportTurnFailure = (failure: {
      role: 'assistant';
      author: string;
      badge?: string;
      stepName?: string;
      text: string;
    }) => {
      setProjectData((prev) => {
        const list = prev[currentProject] || [];
        const updatedList = list.map((s) => {
          if (s.id === targetChat.id) {
            return {
              ...s,
              messages: s.messages.map((message) => message.id === userMsg.id
                ? { ...message, badge: dispatchAttempted ? 'Run status unknown' : userJournalPersisted ? 'Saved, not run' : 'Not sent', liveError: failure.text }
                : message),
            };
          }
          return s;
        });
        return {
          ...prev,
          [currentProject]: updatedList,
        };
      });
    };

    try {
      if (targetChat.nativeHarnessId && targetChat.workspaceId && targetChat.sessionId) {
        const harness = targetChat.nativeHarnessId;
        const taskId = targetChat.taskId;
        if (!taskId) {
          throw new Error('This coding conversation is not bound to a Task. Reopen it from Tasks before continuing.');
        }
        await daemonClient.appendSessionMessage(targetChat.sessionId, 'user', text);
        userJournalPersisted = true;
        dispatchAttempted = true;
        const run = await daemonClient.startRun({
          background: true,
          task_id: taskId,
          session_id: targetChat.sessionId,
          turn_id: `turn_${crypto.randomUUID()}`,
          preferred_mode: 'native',
          harness_id: harness,
          workspace_id: targetChat.workspaceId,
          prompt: text,
        });
        setProjectData(previous => ({
          ...previous,
          [currentProject]: (previous[currentProject] || []).map(chat => chat.id !== targetChat.id ? chat : {
            ...chat,
            messages: [
              ...chat.messages,
              {
                id: `live-${run.run_id}`,
                role: 'assistant' as const,
                author: harness,
                runId: run.run_id,
                runStatus: 'queued',
                badge: 'queued',
                text: '',
              },
            ],
          }),
        }));
        followLiveRun(currentProject, targetChat.id, targetChat.sessionId, run.run_id, harness);
        return true;
      }

      const chosenModel = (selectedModel || targetChat.model || '').trim();
      const selectedCombo = combos.find((combo) => combo.id.toLowerCase() === chosenModel.toLowerCase());

      if (!chosenModel) {
        reportTurnFailure({
          role: 'assistant',
          author: 'Custos Engine',
          badge: 'AI Local Unavailable',
          stepName: 'AI Local',
          text: 'No local model is available yet. Start Ollama and install at least one model, then use Retry models. You can chat without signing in as soon as AI Local discovers it.',
        });
        return false;
      }

      if (selectedCombo) {
        reportTurnFailure({
          role: 'assistant',
          author: 'Custos Engine',
          badge: 'Concrete Model Required',
          stepName: 'Model Gateway',
          text: 'Routing combos are not dispatched as a single model turn yet. Select one concrete live model from a connected account.',
        });
        return false;
      }

      const isNativeModel = chosenModel.startsWith('native:');
      let routedAccountId: string | undefined;
      let modelAccount: ConnectedAccount | undefined;
      let effort: string | undefined;

      if (isNativeModel) {
        const modelPath = chosenModel.slice('native:'.length);
        try {
          if (!modelPath) throw new Error('The selected local model has no file path');
          const loaded = await daemonClient.listLoadedInstances();
          if (!loaded.instances.some(instance => instance.model_path === modelPath)) {
            await daemonClient.loadLocalModel(modelPath);
          }
        } catch (error: any) {
          reportTurnFailure({ role: 'assistant', author: 'Custos Engine', badge: 'Local Model Unavailable', text: error?.message || String(error) });
          return false;
        }
      } else {
        const candidates = connectedAccounts.filter(account => account.status === 'active' && account.supportedModels.includes(chosenModel) &&
          (!selectedReasoningEffort || account.catalogModels?.some(model => model.id === chosenModel && model.efforts.includes(selectedReasoningEffort))));
        if (!candidates.length) {
          reportTurnFailure({ role: 'assistant', author: 'Custos', badge: 'Unavailable', text: 'Selected model is unavailable. Refresh models or choose another model.' });
          return false;
        }
        const preferredAccount = selectedModelAccountId
          ? candidates.find(account => account.id === selectedModelAccountId)
          : undefined;
        const transientAccount = preferredAccount && isTransientAiLocalAccount(preferredAccount)
          ? preferredAccount
          : candidates.find(isTransientAiLocalAccount);
        const reservation = (transientAccount || preferredAccount)
          ? undefined
          : await daemonClient.reserveProviderAccount(candidates[0].providerId, chosenModel, selectedReasoningEffort || undefined);
        modelAccount = preferredAccount || transientAccount || candidates.find(account => account.id === reservation?.account_id);
        if (!modelAccount) {
          reportTurnFailure({ role: 'assistant', author: 'Custos', badge: 'Unavailable', text: 'No available account supports this model and reasoning effort. Refresh models.' });
          return false;
        }
        routedAccountId = isTransientAiLocalAccount(modelAccount) ? undefined : modelAccount.id;
        const metadata = modelAccount.catalogModels?.find(model => model.id === chosenModel);
        effort = selectedReasoningEffort || metadata?.default_effort;
        if (effort && !metadata?.efforts.includes(effort)) {
          reportTurnFailure({ role: 'assistant', author: 'Custos', badge: 'Unavailable', text: 'Reasoning effort is no longer available. Select the model again.' });
          return false;
        }
      }

      if (chosenModel.startsWith('ollama/')) {
        const account = modelAccount;
        if (!account) {
          reportTurnFailure({ role: 'assistant', author: 'Custos Engine', badge: 'Ollama Unavailable', stepName: 'Model Gateway', text: 'Ollama is offline or the selected model is no longer installed. Start Ollama and use Retry models. Your prompt will not be sent to another provider.' });
          return false;
        }
        try {
          const probe = await daemonClient.probeModels(account.endpointUrl || 'http://localhost:11434', 'ollama');
          if (!probe.models.some(model => model.id === chosenModel)) {
            reportTurnFailure({ role: 'assistant', author: 'Custos Engine', badge: 'Model Removed', text: 'The selected Ollama model is no longer installed. Refresh models and choose an installed model.' });
            return false;
          }
        } catch {
          setConnectedAccounts(previous => previous.map(a => a.id === account.id ? { ...a, status: 'offline', statusLabel: 'Ollama offline', badgeColor: 'var(--color-fg-muted)', catalogSource: 'cached', catalogError: 'Ollama is unavailable. Start Ollama and retry models.' } : a));
          reportTurnFailure({ role: 'assistant', author: 'Custos Engine', badge: 'Ollama Offline', text: 'Cannot connect to Ollama. Start Ollama and retry models, then resend your prompt. No other provider was used.' });
          return false;
        }
      }

      const selectedAccount = modelAccount;
      const hasActiveAccount = Boolean(selectedAccount);
      if (!isNativeModel && !hasActiveAccount) {
        reportTurnFailure({
          role: 'assistant',
          author: 'Custos Engine',
          badge: 'Model Not Connected',
          stepName: 'Model Gateway',
          text: `Model "${chosenModel}" cannot be dispatched because no active provider accounts are connected. Please connect a provider in Settings > Providers first.`,
        });
        return false;
      }

      if (!chosenModel.startsWith('ollama/')) {
        const llmStatus = await daemonClient.checkLlmStatus();
        if (!llmStatus.configured) {
          const noLlmMsg = {
            role: 'assistant' as const,
            author: 'Custos Engine',
            badge: 'No LLM Available',
            stepName: 'LLM Gateway',
            text: `⚠️ No LLM providers configured.\n\n${llmStatus.message || 'No active AI provider or local model is connected. Please configure an API Key, OAuth account, or local Ollama model in Settings > Providers to enable AI reasoning.'}`,
          };
          reportTurnFailure(noLlmMsg);
          return false;
        }
      }

      let targetSessionId = targetChat.sessionId;
      const targetWorkspaceId = targetChat.workspaceId || activeWorkspaceId || undefined;
      let runTaskId = '';
      let createTaskError: unknown = null;

      if (!targetSessionId) {
        try {
          const createdSession = await daemonClient.createSession('assisted');
          targetSessionId = createdSession.id;
        } catch (e) {
          reportTurnFailure({
            role: 'assistant',
            author: 'Custos Kernel',
            badge: 'Session Error',
            stepName: 'Conversation Dispatch',
            text: `Could not create daemon session: ${e instanceof Error ? e.message : String(e)}`,
          });
          return false;
        }
      }

      try {
        const rawTitle = (targetChat.title || chosenModel).replace(/^(Chat turn:\s*)+/, '').trim();
        const turnTitle = rawTitle ? `Chat turn: ${rawTitle}` : `Chat turn: ${chosenModel}`;
        const createdTask = await daemonClient.createTask({
          title: turnTitle,
          metadata: {
            kind: 'conversation_chat_turn',
            pack_id: lens || targetChat.pack || 'assistant',
            conversation_session_id: targetSessionId || targetChat.id,
            source_task_id: targetChat.taskId || targetChat.id,
            model: chosenModel,
            ...(targetWorkspaceId ? { workspace_id: targetWorkspaceId } : {}),
            ...(!isNativeModel && !isTransientAiLocalAccount(selectedAccount)
              ? { provider_account_id: selectedAccount?.id }
              : {}),
          },
        });
        runTaskId = createdTask.id;
      } catch (e) {
        createTaskError = e;
        console.warn('[DaemonClient] Could not create chat turn task on daemon:', e);
      }

      if (!runTaskId) {
        reportTurnFailure({
          role: 'assistant',
          author: 'Custos Kernel',
          badge: 'Task Required',
          stepName: 'Conversation Dispatch',
          text: `Could not create an isolated chat task for this turn: ${
            createTaskError instanceof Error ? createTaskError.message : String(createTaskError || 'unknown error')
          }`,
        });
        return false;
      }

      if (targetSessionId) {
        await daemonClient.appendSessionMessage(targetSessionId, 'user', text);
        userJournalPersisted = true;
      }

      dispatchAttempted = true;
      const run = await daemonClient.startRun({
        background: true,
        turn_id: `turn_${crypto.randomUUID()}`,
        task_id: runTaskId,
        preferred_mode: 'model',
        session_id: targetSessionId,
        workspace_id: targetWorkspaceId,
        prompt: text,
        model: chosenModel,
        provider_account_id: routedAccountId,
        reasoning_effort: effort,
      });

      const runId = run.run_id;
      setProjectData(previous => ({
        ...previous,
        [currentProject]: (previous[currentProject] || []).map(chat => chat.id !== targetChat.id ? chat : {
          ...chat,
          sessionId: targetSessionId || chat.sessionId,
          workspaceId: targetWorkspaceId || chat.workspaceId,
          messages: [
            ...chat.messages.map(message => message.id === userMsg.id ? { ...message, badge: undefined, liveError: undefined } : message),
            { id: `live-${runId}`, role: 'assistant' as const, author: chosenModel, badge: 'queued', stepName: `Run #${runId.slice(0, 8)}`, text: '', runId, runStatus: 'queued' },
          ],
        }),
      }));
      if (targetSessionId) followLiveRun(currentProject, targetChat.id, targetSessionId, runId, chosenModel);
      return true;
    } catch (err: any) {
      void refreshCatalogAvailability();
      if ((selectedModel || targetChat.model || '').startsWith('ollama/') && String(err?.message || err).includes('Ollama connection failed')) {
        setConnectedAccounts(previous => previous.map(a => a.providerId === 'local' ? { ...a, status: 'offline', statusLabel: 'Ollama offline', badgeColor: 'var(--color-fg-muted)', catalogSource: 'cached', catalogError: 'Ollama stopped during the request. Start Ollama and resend your prompt.' } : a));
      }
      reportTurnFailure({ role: 'assistant', author: 'Custos', text: `${dispatchAttempted ? 'Could not confirm run start; check Activity before retrying' : 'Could not prepare the run'}: ${err?.message || err}` });
      return false;
    } finally {
      pendingTurns.current.delete(targetChat.id);
    }
  };

  const {
    handleClearHistory,
    handleDeleteConversation,
    handleAcceptAndRun,
    handleRejectDiff,
    handleCopyDiff,
    handleCreateNewSession,
    handleCreateChatSession,
    handleNewProjectPrompt,
  } = useSessionsLifecycle({
    currentProject,
    projectData,
    setProjectData,
    activeSessionId,
    setActiveSessionId,
    activeSession,
    selectedModel,
    selectedModelAccountId,
    selectedReasoningEffort,
    workspaces,
    setTasks,
    setIsNewSessionOpen,
    showToast,
    handleOpenFolderDirect,
  });

  return {
    followLiveRun,
    handleStopRun,
    startNativeConversation,
    handleSendMessage,
    handleClearHistory,
    handleDeleteConversation,
    handleAcceptAndRun,
    handleRejectDiff,
    handleCopyDiff,
    handleCreateNewSession,
    handleCreateChatSession,
    handleNewProjectPrompt,
  };
}
