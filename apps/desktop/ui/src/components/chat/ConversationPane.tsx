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
import { ArtifactPreviewPane, useStudioArtifactPane } from './artifacts';
import { PlanPreviewCard, type PlanPreviewData } from './PlanPreviewCard';
import { UnifiedComposer, type AutonomyTier } from './UnifiedComposer';
import { TaskAnchorBanner } from '@/components/shell/TaskAnchorBanner';
import { daemonClient } from '@/api/daemon_client';
import { useAppContext } from '@/context/AppContext';
import { useGovernance } from '@/context/GovernanceContext';
import { useLiveRunSnapshot } from '@/context/app/scopedLiveRun';

// Ephemeral presentation drafts only; daemon messages remain the durable record.
const conversationDrafts = new Map<string, string>();
export function readConversationDraft(sessionId: string): string {
  return conversationDrafts.get(sessionId) || '';
}
export function writeConversationDraft(sessionId: string, text: string): void {
  if (!sessionId) return;
  if (text) conversationDrafts.set(sessionId, text); else conversationDrafts.delete(sessionId);
  window.dispatchEvent(new Event('custos:composer-updated'));
}
export function appendConversationDraft(sessionId: string, text: string): void {
  if (!sessionId || !text) return;
  const previous = readConversationDraft(sessionId);
  writeConversationDraft(sessionId, previous ? `${previous}\n\n${text}` : text);
}
export function clearAcceptedConversationDraft(sessionId: string, submitted: string, accepted: boolean): boolean {
  if (!accepted || readConversationDraft(sessionId) !== submitted) return false;
  writeConversationDraft(sessionId, '');
  return true;
}
const subscribeComposer = (listener: () => void) => {
  window.addEventListener('custos:composer-updated', listener);
  return () => window.removeEventListener('custos:composer-updated', listener);
};

export interface ConversationPaneProps {
  session: Partial<Session> & { id: string; title: string; messages: ChatMessage[] };
  boundTask?: Task | null;
  boundWorkspace?: ExecutionWorkspace | null;
  taskAttentionCount?: number;
  mode: ActiveWorkbench;
  onSendMessage: (text: string) => Promise<boolean> | void;
  onOpenTab?: (id: OrcaTabId, url?: string, title?: string) => void;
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
    setScrollEdges({ top: isTop, bottom: isBottom });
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
    const routedModel = !usePinned && selectedModel && !selectedModel.startsWith('native:') ? selectedModel : undefined;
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
        if (session.sessionId || session.id) {
          void daemonClient.openSessionInLens(session.sessionId || session.id, apiLens).catch(() => {});
        }
        setActiveWorkbench(nextLens);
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
      // 2. Real @persona routing when prompt starts with @<persona_id>
      const personaMatch = text.match(/^@([a-zA-Z0-9_-]+)\s+([\s\S]+)$/);
      if (personaMatch && attachedFiles.length === 0) {
        const targetId = personaMatch[1];
        const matchedPersona = personas.find((p) => p.id.toLowerCase() === targetId.toLowerCase());
        if (matchedPersona) {
          const sid = session.sessionId || session.id;
          if (sid) void daemonClient.appendSessionMessage(sid, 'user', text).catch(() => {});
          await dispatchAskPersona(matchedPersona.id, personaMatch[2].trim(), matchedPersona.default_workbench);
          clearAcceptedConversationDraft(sessionId, submitted, overrideText === undefined);
          return;
        }
      }

      const contents = await Promise.all(attachedFiles.map(async file => {
        if (file.size > 100000) throw new Error(`File ${file.name} exceeds the text attachment limit.`);
        if (!/^(text\/|application\/(json|xml|javascript))/.test(file.type) && !/\.(txt|md|csv|ts|tsx|js|json|py|rs|yaml|yml|toml|log|xml|html|css)$/i.test(file.name)) {
          throw new Error(`Binary attachment ${file.name} is not supported by this text composer.`);
        }
        return `--- Attached File: ${file.name} ---\n${await file.text()}`;
      }));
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
        className="conversation-scroll flex-1 overflow-y-auto px-5 pt-6 pb-8 min-h-0 relative select-text"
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
                  <span className="truncate">No AI provider connected yet. Configure an API key, OAuth account, or Ollama first.</span>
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
                    setActiveWorkbench(lens);
                  }}
                  onDismiss={() => setPlanPreview(null)}
                />
              </div>
            )}

            {botDispatchNotice && (
              <div className="w-full mt-3 flex items-center justify-between gap-2 rounded-xl border border-workbench-accent/30 bg-surface-1 px-3 py-2 text-xs">
                <span className="truncate text-fg-editor"><Bot className="inline size-3.5 mr-1.5 text-workbench-accent" />{botDispatchNotice.summary}</span>
                <button type="button" onClick={() => navigate(buildBossRoomRoute({ personaId: botDispatchNotice.personaId, workspaceId: boundWorkspace?.id || activeWorkspaceId || undefined }))} className="shrink-0 text-[11px] font-medium text-workbench-accent hover:underline cursor-pointer">Open Bot →</button>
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
                <ConversationMessageRow
                  key={msg.id || i}
                  msg={msg}
                  index={i}
                  session={session}
                  mode={mode}
                  text={text}
                  runStatus={runStatus}
                  activities={activities}
                  uiSurfaces={isLive ? liveSnapshot?.ui_surfaces : (msg as any).uiSurfaces}
                  artifacts={artifactPane.byTurn[String(msg.id || i)]}
                  activeArtifactKey={artifactPane.activeArtifact?.key ?? null}
                  onOpenArtifact={artifactPane.openArtifact}
                  liveError={liveError}
                  activeLiveRunId={liveMessage?.runId}
                  onOpenTab={onOpenTab}
                  onShowToast={onShowToast}
                  onForwardAnswer={(answer) => { void handleSend(answer); }}
                />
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
            {botDispatchNotice && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-workbench-accent/30 bg-surface-1 px-3 py-2 text-xs">
                <span className="truncate text-fg-editor"><Bot className="inline size-3.5 mr-1.5 text-workbench-accent" />{botDispatchNotice.summary}</span>
                <button type="button" onClick={() => navigate(buildBossRoomRoute({ personaId: botDispatchNotice.personaId, workspaceId: boundWorkspace?.id || activeWorkspaceId || undefined }))} className="shrink-0 text-[11px] font-medium text-workbench-accent hover:underline cursor-pointer">Open Bot →</button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Scroll blur cue (top only — bottom has docked composer) */}
      {hasMessages && (
        <div aria-hidden="true" className={`conversation-scroll-blur conversation-scroll-blur-top ${scrollEdges.top ? 'is-visible' : ''}`} />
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
        />
      )}
      </div>
      {artifactPane.activeArtifact && (
        <ArtifactPreviewPane
          artifact={artifactPane.activeArtifact}
          versions={artifactPane.activeVersions}
          workspaceId={boundWorkspace?.id || activeWorkspaceId || undefined}
          onSelectVersion={artifactPane.openArtifact}
          onClose={artifactPane.closeArtifact}
          onAskToFix={(errMsg, art) => { void handleSend(`Fix the runtime error in artifact "${art.title}" (${art.artifactId}): ${errMsg}`); }}
        />
      )}
    </div>
  );
}
