import React, { useRef, useState, useEffect, useMemo, useCallback, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';
import { buildBossRoomRoute } from '@/architecture/bossNavigation';
import { AlertCircle, Bot, Settings2 } from 'lucide-react';
import { WorkbenchOwlIcon } from '@/components/workbenches/WorkbenchMascotIcon';
import type { Session, ChatMessage } from '@/types';
import type { ActiveWorkbench } from '@/types/workbench';
import type { Task, ExecutionWorkspace } from '@/types/domain';
import type { OrcaTabId } from '@/components/workbenches/OrcaTabbedContainer';
import { CopilotLiveDesk } from './CopilotLiveDesk';
import { ConversationDockedComposer } from './ConversationDockedComposer';
import { ConversationMessageRow } from './ConversationMessageRow';
import { useStudioArtifactPane } from './artifacts';
import { useOptionalStage } from '@/components/stage/StageContext';
import { PlanPreviewCard, type PlanPreviewData } from './PlanPreviewCard';
import { UnifiedComposer, type AutonomyTier } from './UnifiedComposer';
import { usePromptQueue } from './usePromptQueue';
import { encodeComposerAttachments } from './attachmentEncoder';
import { TaskAnchorBanner } from '@/components/shell/TaskAnchorBanner';
import { daemonClient } from '@/api/daemon_client';
import { useAppContext } from '@/context/AppContext';
import { useGovernance } from '@/context/GovernanceContext';
import { useLiveRunSnapshot } from '@/context/app/scopedLiveRun';
import { TurnNavigatorRail } from '@/components/common/TurnNavigatorRail';
import {
  appendConversationDraft,
  clearAcceptedConversationDraft,
  readConversationDraft,
  subscribeComposer,
  writeConversationDraft,
} from './conversationDrafts';

export { appendConversationDraft, clearAcceptedConversationDraft, readConversationDraft, writeConversationDraft };

export interface ConversationPaneProps {
  session: Partial<Session> & { id: string; title: string; messages: ChatMessage[] };
  boundTask?: Task | null;
  boundWorkspace?: ExecutionWorkspace | null;
  taskAttentionCount?: number;
  mode: ActiveWorkbench;
  onSendMessage: (text: string) => Promise<boolean> | void;
  onOpenTab?: (id: OrcaTabId, url?: string, title?: string, targetPane?: 'primary' | 'split', targetWorkspaceId?: string) => void;
  onSelectTask?: (id: string) => void;
  onClearTask?: () => void;
  onPromoteToTask?: () => void;
  onOpenSplitCanvas?: () => void;
  onShowToast?: (msg: string) => void;
  isCompact?: boolean;
  isResourceActive?: boolean;
}

export function ConversationPane({
  session,
  boundTask,
  boundWorkspace,
  taskAttentionCount = 0,
  mode,
  onSendMessage,
  onOpenTab,
  onSelectTask,
  onClearTask: _onClearTask,
  onPromoteToTask,
  onOpenSplitCanvas,
  onShowToast,
  isCompact = false,
  isResourceActive = true,
}: ConversationPaneProps) {
  const navigate = useNavigate();
  const draftSessionId = session.id || '__pending_new_session__';
  const inputText = useSyncExternalStore(subscribeComposer, () => readConversationDraft(draftSessionId), () => '');
  const setInputText = (value: React.SetStateAction<string>) => writeConversationDraft(draftSessionId,
    typeof value === 'function' ? value(readConversationDraft(draftSessionId)) : value);
  const submitting = useRef(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [attachedFiles, setAttachedFiles] = useState<File[]>([]);
  const [isPlusMenuOpen, setIsPlusMenuOpen] = useState(false);
  const [scrollEdges, setScrollEdges] = useState({ top: false, bottom: false });

  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const {
    activeWorkspaceId,
    selectedModel,
    selectedModelAccountId,
    selectedReasoningEffort,
    handleSelectModel,
    handleStopRun,
    openSkills,
    openPlugins,
    openSetup,
    setActiveWorkbench,
    setIsInspectorOpen,
  } = useAppContext();
  const openWorkbenchSafely = (lens: 'engineering' | 'research' | 'quant') => {
    setActiveWorkbench(lens);
    return true;
  };
  const { personas, refresh: refreshGovernance } = useGovernance();
  const [llmConfigured, setLlmConfigured] = useState<boolean | null>(null);
  const [autonomyTier, setAutonomyTier] = useState<AutonomyTier>('balanced');
  const [planPreview, setPlanPreview] = useState<PlanPreviewData | null>(null);
  const [botDispatchNotice, setBotDispatchNotice] = useState<{ personaId: string; status: string; taskId: string; summary: string } | null>(null);
  const isPinnedToBottomRef = useRef(true);

  useEffect(() => {
    setAttachedFiles([]);
    setIsPlusMenuOpen(false);
  }, [session.id]);

  const hasMessages = session?.messages && session.messages.length > 0;
  useEffect(() => {
    if (hasMessages) return;
    let active = true;
    daemonClient
      .checkLlmStatus()
      .then((res) => {
        if (active) setLlmConfigured(Boolean(res?.configured));
      })
      .catch(() => {
        if (active) setLlmConfigured(null);
      });
    return () => {
      active = false;
    };
  }, [hasMessages]);
  const liveMessage = useMemo(() => {
    if (!session?.messages || session.messages.length === 0) return undefined;
    const reversed = [...session.messages].reverse();
    return reversed.find((m: ChatMessage) => m.role === 'assistant' && m.runStatus && !['completed', 'failed', 'cancelled', 'interrupted'].includes(m.runStatus));
  }, [session?.messages]);

  const liveSnapshot = useLiveRunSnapshot(liveMessage?.runId, isResourceActive);

  // Handle scroll shadows & smart stick-to-bottom
  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const isTop = el.scrollTop > 8;
    const distanceToBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const isBottom = distanceToBottom > 24;
    isPinnedToBottomRef.current = distanceToBottom <= 48;
    setScrollEdges((prev) =>
      prev.top === isTop && prev.bottom === isBottom ? prev : { top: isTop, bottom: isBottom },
    );
  }, []);

  useEffect(() => {
    handleScroll();
  }, [session?.messages, handleScroll]);

  // Auto scroll only when user stays near bottom
  useEffect(() => {
    if (scrollRef.current && isPinnedToBottomRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [session?.messages?.length, liveMessage?.text, liveSnapshot?.text]);

  const handleTriggerFileInput = () => {
    if (submitting.current) return;
    fileInputRef.current?.click();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (submitting.current) return;
    if (e.target.files && e.target.files.length > 0) {
      const newFiles = Array.from(e.target.files);
      setAttachedFiles((prev) => [...prev, ...newFiles]);
    }
    e.target.value = '';
  };

  const handleRemoveFile = (index: number) => {
    if (submitting.current) return;
    setAttachedFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const dispatchAskPersona = async (personaId: string, prompt: string, targetWorkbench?: string) => {
    const targetP = personas.find((p) => p.id === personaId);
    const usePinned = Boolean(targetP?.preferred_model);
    const routedModel = !usePinned && selectedModel ? selectedModel : undefined;
    const res = await daemonClient.personas.askPersona({
      persona_id: personaId,
      prompt,
      workbench: targetWorkbench || (mode === 'copilot' ? 'assistant' : mode === 'engineering' ? 'coding' : mode),
      workspace_id: boundWorkspace?.id || activeWorkspaceId || undefined,
      requested_risk: autonomyTier === 'auto' ? 'medium' : 'low',
      model: routedModel,
      provider_account_id: routedModel && selectedModelAccountId && !selectedModelAccountId.startsWith('ai-local') ? selectedModelAccountId : undefined,
      reasoning_effort: routedModel && selectedReasoningEffort ? selectedReasoningEffort : undefined,
    });
    setBotDispatchNotice({
      personaId,
      status: res?.status || 'dispatched',
      taskId: res?.task_id || '',
      summary: res?.status === 'awaiting_biometric_approval'
        ? 'Awaiting explicit approval in Action Inbox before execution.'
        : `Dispatched to @${personaId}.`,
    });
    void refreshGovernance();
    if (res?.status === 'awaiting_biometric_approval') setIsInspectorOpen(true);
    onShowToast?.(
      res?.status === 'awaiting_biometric_approval'
        ? `@${personaId} needs your approval in Action Inbox.`
        : `Delegated to @${personaId}.`
    );
  };

  const handleSend = async (overrideText?: string) => {
    if (submitting.current) return;
    const submitted = overrideText !== undefined ? overrideText : inputText;
    const sessionId = draftSessionId;
    const submittedFiles = attachedFiles;
    const text = submitted.trim();
    if (!text && attachedFiles.length === 0) return;

    // 1. Handle Slash Commands directly
    if (text.startsWith('/') && attachedFiles.length === 0) {
      const [cmdRaw, ...restParts] = text.split(/\s+/);
      const cmd = cmdRaw.toLowerCase();
      const rest = restParts.join(' ').trim();
      if (cmd === '/draft') {
        clearAcceptedConversationDraft(sessionId, submitted, overrideText === undefined);
        onOpenTab?.('drafts', 'custos://resource/drafts', 'Drafts');
        return;
      }
      if (cmd === '/note') {
        clearAcceptedConversationDraft(sessionId, submitted, overrideText === undefined);
        onOpenTab?.('notes', 'custos://resource/notes', 'Notes');
        return;
      }
      if (cmd === '/automate') {
        clearAcceptedConversationDraft(sessionId, submitted, overrideText === undefined);
        onOpenTab?.('automations', 'custos://resource/automations', 'Automations');
        return;
      }
      if (cmd === '/coding' || cmd === '/research' || cmd === '/quant') {
        const nextLens = cmd === '/coding' ? 'engineering' : cmd === '/research' ? 'research' : 'quant';
        const apiLens = cmd === '/coding' ? 'coding' : cmd === '/research' ? 'research' : 'quant';
        clearAcceptedConversationDraft(sessionId, submitted, overrideText === undefined);
        if (openWorkbenchSafely(nextLens) && (session.sessionId || session.id)) {
          void daemonClient.openSessionInLens(session.sessionId || session.id, apiLens).catch(() => {});
        }
        return;
      }
      if (cmd === '/promote') {
        if (!session.sessionId && !session.id) {
          onShowToast?.('Start a conversation first before promoting to a governed Task.');
          return;
        }
        try {
          const title = rest || session.title || 'Promoted task';
          const pack_id = mode === 'engineering' ? 'coding' : mode === 'copilot' ? 'assistant' : mode;
          await daemonClient.promoteSession(session.sessionId || session.id, {
            pack_id, name: title, description: title, required_capabilities: [], evidence_requirements: [],
          });
          clearAcceptedConversationDraft(sessionId, submitted, overrideText === undefined);
          onShowToast?.('Conversation promoted to a governed Task.');
        } catch (err) {
          onShowToast?.(`Could not promote session: ${err instanceof Error ? err.message : String(err)}`);
        }
        return;
      }
      if (cmd === '/plan') {
        const goal = rest || 'Inspect current workspace & propose execution plan';
        try {
          const report = await daemonClient.explainOI(goal, session.taskId || undefined);
          setPlanPreview({
            goal,
            chosen_topology: report?.chosen_topology,
            chosen_harness_id: report?.chosen_harness_id,
            estimated_tokens: report?.estimated_tokens,
            estimated_cost_usd: report?.estimated_cost_usd,
            reasoning: report?.reasoning,
            obligations: report?.obligations,
            compiled_nodes_preview: report?.compiled_nodes_preview,
          });
          clearAcceptedConversationDraft(sessionId, submitted, overrideText === undefined);
        } catch (err) {
          onShowToast?.(`Plan preview unavailable: ${err instanceof Error ? err.message : String(err)}`);
        }
        return;
      }
    }

    submitting.current = true; setIsSubmitting(true);
    try {
      // 2. Real @persona routing (leading, colon, or unambiguous mention anywhere in message)
      const leadMatch = text.match(/^@([a-zA-Z0-9_-]+)(?::|\s+)([\s\S]+)$/);
      const anyMention = leadMatch
        ? { id: leadMatch[1], prompt: leadMatch[2].trim() }
        : (() => {
            const matches = Array.from(text.matchAll(/(?:^|\s)@([a-zA-Z0-9_-]+)\b/g)).map((m) => m[1]);
            const hit = matches.find((id) => personas.some((p) => p.id.toLowerCase() === id.toLowerCase()));
            return hit ? { id: hit, prompt: text.replace(new RegExp(`@${hit}\\b`, 'i'), '').trim() || text } : null;
          })();
      const matchedPersona = anyMention ? personas.find((p) => p.id.toLowerCase() === anyMention.id.toLowerCase()) : null;
      if (matchedPersona && anyMention && attachedFiles.length === 0) {
        const sid = session.sessionId || session.id;
        if (sid) void daemonClient.appendSessionMessage(sid, 'user', text).catch(() => {});
        await dispatchAskPersona(matchedPersona.id, anyMention.prompt, matchedPersona.default_workbench);
        clearAcceptedConversationDraft(sessionId, submitted, overrideText === undefined);
        return;
      }

      const contents = await encodeComposerAttachments(attachedFiles);
      const prompt = [text, ...contents].filter(Boolean).join('\n\n');
      isPinnedToBottomRef.current = true;
      const accepted = await onSendMessage(prompt);
      clearAcceptedConversationDraft(sessionId, submitted, accepted === true);
      if (accepted === true) setAttachedFiles(current => current === submittedFiles ? [] : current);
    } catch (error) { onShowToast?.(`Message was not accepted: ${String(error)}`); }
    finally { submitting.current = false; setIsSubmitting(false); }
  };

  const handleSteer = async () => {
    const submitted = inputText;
    const text = submitted.trim();
    const sessionId = draftSessionId;
    if (!text || !liveMessage?.runId || submitting.current) return;
    if (!session.nativeHarnessId) {
      onShowToast?.('Stop the active model turn before sending a new message.');
      return;
    }
    submitting.current = true; setIsSubmitting(true);
    try {
      await daemonClient.steerHarness(session.nativeHarnessId, liveMessage.runId, text);
      clearAcceptedConversationDraft(sessionId, submitted, true);
      onShowToast?.('Additional guidance accepted by the agent.');
    } catch (error) { onShowToast?.(`Guidance was not accepted: ${String(error)}`); }
    finally { submitting.current = false; setIsSubmitting(false); }
  };

  const onStopClick = (runId: string) => { handleStopRun?.(runId); };
  const promptQueue = usePromptQueue(Boolean(liveMessage), async (qText) => { await handleSend(qText); });
  const stage = useOptionalStage();
  const artifactPane = useStudioArtifactPane(session.id || mode, session.messages ?? [], liveMessage?.runId, liveSnapshot);

  return (
    <div className={`flex flex-row h-full overflow-hidden bg-canvas relative select-text min-w-0 ${isCompact ? 'text-[12.5px]' : ''}`}>
      <div className="flex flex-1 flex-col h-full min-w-0 overflow-hidden relative">
      <input type="file" ref={fileInputRef} onChange={handleFileChange} className="hidden" multiple />

      {/* Task Anchor Banner docked cleanly above scroll container */}
      {boundTask && (
        <TaskAnchorBanner
          session={session as Session}
          task={boundTask}
          boundWorkspace={boundWorkspace}
          attentionCount={taskAttentionCount}
          hasMessages={Boolean(hasMessages)}
          onViewTask={() => {
            if (session.taskId && onSelectTask) {
              onSelectTask(session.taskId);
            }
          }}
          onOpenSplitCanvas={onOpenSplitCanvas}
          onPromoteToTask={onPromoteToTask}
        />
      )}

      {/* Main Dialogue Scroll Container */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className={`conversation-scroll flex-1 overflow-y-auto px-5 pt-6 pb-8 min-h-0 relative select-text ${hasMessages && session.messages.length >= 3 ? 'has-turn-rail' : ''}`}
      >
        {/* Empty State / Welcome Starters */}
        {!hasMessages ? (() => {
          const hero = mode === 'research'
            ? { title: 'Explore a study', copy: 'Review papers, check claims, or run a notebook experiment.' }
            : mode === 'quant'
            ? { title: 'Test a strategy', copy: 'Explore alpha ideas, inspect tearsheets, and check risk.' }
            : mode === 'copilot'
            ? { title: 'What can we work on?', copy: 'Ask a question, draft a note, or plan your next task.' }
            : { title: 'Ready to build', copy: 'Ask about this codebase, plan a change, or start a coding task.' };
          return (
          <div className="conversation-welcome flex flex-col items-center justify-center min-h-full py-6 max-w-2xl mx-auto px-4 select-none">
            <div className="mb-3 flex items-center justify-center">
              <WorkbenchOwlIcon workbench={mode} className="size-16 drop-shadow-sm" />
            </div>
            <h2 className="text-[22px] font-semibold text-fg-editor tracking-tight mb-1.5">{hero.title}</h2>
            <p className="text-[12.5px] text-fg-muted text-center max-w-md mb-6 leading-relaxed">{hero.copy}</p>

            {llmConfigured === false && (
              <div className="w-full mb-4 flex items-center justify-between gap-3 rounded-xl border border-task-blocked/25 bg-task-blocked/8 px-3.5 py-2.5 text-xs text-task-blocked">
                <div className="flex items-center gap-2 min-w-0">
                  <AlertCircle className="size-4 shrink-0 text-task-blocked" />
                  <span className="truncate">No AI provider connected yet. Configure Cloud AI or a Local Model first.</span>
                </div>
                <button
                  type="button"
                  onClick={() => openSetup('models')}
                  className="shrink-0 inline-flex items-center gap-1.5 rounded-md bg-task-blocked/20 hover:bg-task-blocked/30 border border-task-blocked/30 px-2.5 py-1 text-[11px] font-medium text-task-blocked transition cursor-pointer"
                >
                  <Settings2 className="size-3" />
                  Configure AI
                </button>
              </div>
            )}

            {/* Unified Command Composer */}
            <UnifiedComposer
              variant="welcome"
              mode={mode}
              session={session}
              liveMessage={liveMessage}
              selectedModel={selectedModel}
              inputText={inputText}
              setInputText={setInputText}
              attachedFiles={attachedFiles}
              onRemoveFile={handleRemoveFile}
              isPlusMenuOpen={isPlusMenuOpen}
              setIsPlusMenuOpen={setIsPlusMenuOpen}
              onTriggerFileInput={handleTriggerFileInput}
              onOpenSkills={openSkills}
              onOpenPlugins={openPlugins}
              textareaRef={textareaRef}
              onSelectModel={handleSelectModel}
              isSubmitting={isSubmitting}
              onSend={() => { void handleSend(); }}
              onSteer={() => { void handleSteer(); }}
              onStopClick={onStopClick}
              autonomyTier={autonomyTier}
              onChangeAutonomyTier={setAutonomyTier}
            />

            {planPreview && (
              <div className="w-full mt-3">
                <PlanPreviewCard
                  plan={planPreview}
                  onExecute={(goal) => {
                    setPlanPreview(null);
                    void handleSend(goal);
                  }}
                  onOpenWorkbench={(lens) => {
                    setPlanPreview(null);
                    openWorkbenchSafely(lens);
                  }}
                  onDismiss={() => setPlanPreview(null)}
                />
              </div>
            )}

            {mode === 'copilot' && (
              <CopilotLiveDesk
                onOpenTab={onOpenTab}
                onFocusComposer={() => textareaRef.current?.focus()}
                onPrefillPrompt={(text) => {
                  if (!inputText.trim()) setInputText(text);
                }}
              />
            )}
          </div>
          );
        })() : (
          <div className="space-y-7 max-w-[740px] mx-auto w-full pb-4">
            {session.messages.map((msg, i) => {
              const isLive = Boolean(liveMessage?.runId && msg.runId === liveMessage.runId);
              const text = isLive && liveSnapshot?.text !== undefined ? liveSnapshot.text : msg.text;
              const runStatus = isLive && liveSnapshot?.status ? liveSnapshot.status : msg.runStatus;
              const activities = isLive && liveSnapshot?.activities ? liveSnapshot.activities : msg.activities;
              const liveError = isLive && liveSnapshot?.error ? liveSnapshot.error : msg.liveError;

              return (
                <div key={msg.id || i} data-turn-id={String(msg.id || i)}>
                <ConversationMessageRow
                  msg={msg}
                  index={i}
                  session={session}
                  mode={mode}
                  text={text}
                  runStatus={runStatus}
                  activities={activities}
                  uiSurfaces={isLive ? liveSnapshot?.ui_surfaces : (msg as any).uiSurfaces}
                  artifacts={artifactPane.byTurn[String(msg.id || i)]}
                  activeArtifactKey={stage?.artifact?.key ?? artifactPane.activeArtifact?.key ?? null}
                  onOpenArtifact={artifactPane.openArtifact}
                  liveError={liveError}
                  activeLiveRunId={liveMessage?.runId}
                  onOpenTab={onOpenTab}
                  onShowToast={onShowToast}
                  onForwardAnswer={(answer) => { void handleSend(answer); }}
                />
                </div>
              );
            })}
            {planPreview && (
              <PlanPreviewCard
                plan={planPreview}
                onExecute={(goal) => {
                  setPlanPreview(null);
                  void handleSend(goal);
                }}
                onOpenWorkbench={(lens) => {
                  setPlanPreview(null);
                  setActiveWorkbench(lens);
                }}
                onDismiss={() => setPlanPreview(null)}
              />
            )}
          </div>
        )}
        {botDispatchNotice && (
          <div className="max-w-[740px] mx-auto w-full mt-3 flex items-center justify-between gap-2 rounded-xl border border-workbench-accent/30 bg-surface-1 px-3 py-2 text-xs">
            <span className="truncate text-fg-editor"><Bot className="inline size-3.5 mr-1.5 text-workbench-accent" />{botDispatchNotice.summary}</span>
            <div className="flex items-center gap-2 shrink-0">
              {onOpenTab && <button type="button" onClick={() => onOpenTab('bots', `custos://bots?persona=${encodeURIComponent(botDispatchNotice.personaId)}`, `@${botDispatchNotice.personaId}`, 'split')} className="text-[11px] font-medium text-fg-muted hover:text-fg-editor cursor-pointer">Split</button>}
              <button type="button" onClick={() => navigate(buildBossRoomRoute({ personaId: botDispatchNotice.personaId, workspaceId: boundWorkspace?.id || activeWorkspaceId || undefined }))} className="text-[11px] font-medium text-workbench-accent hover:underline cursor-pointer">Open Bot →</button>
            </div>
          </div>
        )}
      </div>

      {/* Scroll blur cue & Floating Turn Navigator + Hand-Off to @Boss */}
      {hasMessages && (
        <>
          <div aria-hidden="true" className={`conversation-scroll-blur conversation-scroll-blur-top ${scrollEdges.top ? 'is-visible' : ''}`} />
          <div className="conversation-turn-rail absolute right-2.5 top-1/2 -translate-y-1/2 z-10 flex flex-col items-end gap-2">
            <button
              type="button"
              onClick={() => {
                const tail = session.messages.slice(-4).map((m) => `${m.role}: ${(m.text || '').slice(0, 240)}`).join('\n');
                navigate(buildBossRoomRoute({ personaId: 'boss', workspaceId: boundWorkspace?.id || activeWorkspaceId || undefined, prompt: `Hand-off from ${mode} (${session.title}):\n${tail}` }));
              }}
              title="Hand off session summary to @Boss"
              className="rounded-full border border-border-subtle bg-surface-1/90 px-2 py-1 text-[10px] font-medium text-workbench-accent shadow-sm hover:bg-surface-2 cursor-pointer"
            >
              @Boss ↗
            </button>
            <TurnNavigatorRail
              turns={session.messages.map((m, idx) => ({ id: String(m.id || idx), role: m.role === 'user' ? 'user' : 'assistant', label: m.role === 'user' ? 'You' : 'Agent' }))}
              onSelectTurn={(id) => scrollRef.current?.querySelector<HTMLElement>(`[data-turn-id="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            />
          </div>
        </>
      )}

      {/* DOCKED BOTTOM COMPOSER - When hasMessages */}
      {hasMessages && (
        <ConversationDockedComposer
          showJumpToLatest={scrollEdges.bottom}
          onJumpToLatest={() => {
            isPinnedToBottomRef.current = true;
            if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
          }}
          mode={mode}
          session={session as Session}
          liveMessage={
            liveMessage
              ? {
                  ...liveMessage,
                  runStatus: liveSnapshot?.status || liveMessage.runStatus,
                  activities: liveSnapshot?.activities || liveMessage.activities,
                }
              : undefined
          }
          selectedModel={selectedModel}
          inputText={inputText}
          setInputText={setInputText}
          attachedFiles={attachedFiles}
          onRemoveFile={handleRemoveFile}
          isPlusMenuOpen={isPlusMenuOpen}
          setIsPlusMenuOpen={setIsPlusMenuOpen}
          onTriggerFileInput={handleTriggerFileInput}
          onOpenSkills={openSkills}
          onOpenPlugins={openPlugins}
          textareaRef={textareaRef}
          onSelectModel={handleSelectModel}
          isSubmitting={isSubmitting}
          onSend={() => { void handleSend(); }}
          onSteer={() => { void handleSteer(); }}
          onStopClick={onStopClick}
          autonomyTier={autonomyTier}
          onChangeAutonomyTier={setAutonomyTier}
          queuedPrompts={promptQueue.queue}
          onEnqueuePrompt={(t) => { promptQueue.enqueue(t); clearAcceptedConversationDraft(draftSessionId, inputText, true); }}
          onEditQueuedPrompt={(id) => { const t = promptQueue.popText(id); if (t) setInputText(t); }}
          onDropQueuedPrompt={promptQueue.drop}
        />
      )}
      </div>
    </div>
  );
}
