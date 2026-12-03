import React, { useRef, useState, useEffect, useMemo, useCallback, useSyncExternalStore } from 'react';
import {
  AlertCircle,
  ArrowUp,
  Compass,
  Paperclip,
  Plus,
  Settings2,
  X,
} from 'lucide-react';
import type { Session, ChatMessage } from '@/types';
import type { ActiveWorkbench } from '@/types/workbench';
import type { Task, ExecutionWorkspace } from '@/types/domain';
import type { OrcaTabId } from '@/components/workbenches/OrcaTabbedContainer';
import { ModelSelector } from './ModelSelector';
import { AgentActionCard } from './AgentActionCard';
import { ComposerPlusMenu } from './ComposerPlusMenu';
import { ConversationCopilotWelcome } from './ConversationCopilotWelcome';
import { ConversationDockedComposer } from './ConversationDockedComposer';
import { ConversationMarkdown } from './ConversationMarkdown';
import { TaskAnchorBanner } from '@/components/shell/TaskAnchorBanner';
import { daemonClient } from '@/api/daemon_client';
import { useAppContext } from '@/context/AppContext';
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
    selectedModel,
    handleSelectModel,
    handleStopRun,
    openSkills,
    openPlugins,
    openSettings,
  } = useAppContext();
  const [llmConfigured, setLlmConfigured] = useState<boolean | null>(null);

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

  // Handle scroll shadows
  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const isTop = el.scrollTop > 8;
    const isBottom = el.scrollHeight - el.scrollTop - el.clientHeight > 8;
    setScrollEdges({ top: isTop, bottom: isBottom });
  }, []);

  useEffect(() => {
    handleScroll();
  }, [session?.messages, handleScroll]);

  // Auto scroll on new message or live streaming token
  useEffect(() => {
    if (scrollRef.current) {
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
  };

  const handleRemoveFile = (index: number) => {
    if (submitting.current) return;
    setAttachedFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSend = async () => {
    if (submitting.current) return;
    const submitted = inputText;
    const sessionId = draftSessionId;
    const submittedFiles = attachedFiles;
    const text = submitted.trim();
    if (!text && attachedFiles.length === 0) return;
    submitting.current = true; setIsSubmitting(true);
    try {
      const contents = await Promise.all(attachedFiles.map(async file => {
        if (file.size > 100000) throw new Error(`File ${file.name} exceeds the text attachment limit.`);
        if (!/^(text\/|application\/(json|xml|javascript))/.test(file.type) && !/\.(txt|md|csv|ts|tsx|js|json|py|rs|yaml|yml|toml|log|xml|html|css)$/i.test(file.name)) {
          throw new Error(`Binary attachment ${file.name} is not supported by this text composer.`);
        }
        return `--- Attached File: ${file.name} ---\n${await file.text()}`;
      }));
      const prompt = [text, ...contents].filter(Boolean).join('\n\n');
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

  const onStopClick = (runId: string) => {
    if (handleStopRun) {
      handleStopRun(runId);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (liveMessage) {
        if (inputText.trim()) handleSteer();
      } else {
        handleSend();
      }
    }
  };

  return (
    <div className={`flex flex-col h-full overflow-hidden bg-canvas relative select-text min-w-0 ${isCompact ? 'text-[12.5px]' : ''}`}>
      {/* Hidden file input */}
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileChange}
        className="hidden"
        multiple
      />

      {/* Main Dialogue Scroll Container */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="conversation-scroll flex-1 overflow-y-auto px-4 py-4 min-h-0 relative select-text"
      >
        {/* Task Anchor Banner (only when linked to a Task) */}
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

        {/* Empty State / Welcome Starters */}
        {!hasMessages ? (
          <div className="conversation-welcome flex flex-col items-center justify-center min-h-[70vh] max-w-2xl mx-auto px-4 select-none">
            <div className="size-11 rounded-2xl bg-surface-2 border border-border-subtle flex items-center justify-center mb-4 text-fg-editor shadow-inner">
              <Compass className="size-5 text-workbench-accent animate-pulse-subtle" />
            </div>
            <h2 className="text-xl font-semibold text-fg-editor tracking-tight mb-2">
              {mode === 'research'
                ? 'Research Workbench'
                : mode === 'quant'
                ? 'Quant Workbench'
                : mode === 'copilot'
                ? 'Personal Copilot'
                : 'Coding Workbench'}
            </h2>
            <p className="text-xs text-fg-muted text-center max-w-md mb-6 leading-relaxed">
              {mode === 'research'
                ? 'Explore literature, extract scientific claims, and run empirical tests in notebooks.'
                : mode === 'quant'
                ? 'Synthesize alpha factors, run lookahead-clean backtests, and audit execution risk.'
                : mode === 'copilot'
                ? 'Core assistant for dialogue, task coordination, and installing specialized workbenches on demand.'
                : 'Engineering discussion, assign agent tasks, and modify code in isolated worktrees.'}
            </p>

            {llmConfigured === false && (
              <div className="w-full mb-4 flex items-center justify-between gap-3 rounded-xl border border-task-blocked/25 bg-task-blocked/8 px-3.5 py-2.5 text-xs text-task-blocked">
                <div className="flex items-center gap-2 min-w-0">
                  <AlertCircle className="size-4 shrink-0 text-task-blocked" />
                  <span className="truncate">No AI provider connected yet. Configure an API key, OAuth account, or Ollama first.</span>
                </div>
                <button
                  type="button"
                  onClick={() => openSettings('providers')}
                  className="shrink-0 inline-flex items-center gap-1.5 rounded-md bg-task-blocked/20 hover:bg-task-blocked/30 border border-task-blocked/30 px-2.5 py-1 text-[11px] font-medium text-task-blocked transition cursor-pointer"
                >
                  <Settings2 className="size-3" />
                  Configure AI
                </button>
              </div>
            )}

            {/* Centered Large Composer Box */}
            <div className="conversation-welcome-composer w-full bg-surface-1/95 border border-border-subtle rounded-2xl p-3 shadow-2xl transition-all focus-within:border-workbench-accent/50 focus-within:ring-1 focus-within:ring-workbench-accent/20">
              {/* Attached Files Preview */}
              {attachedFiles.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pb-2 border-b border-border-subtle mb-2">
                  {attachedFiles.map((file, idx) => (
                    <div
                      key={idx}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-surface-2 text-fg-editor text-[11px] font-mono"
                    >
                      <Paperclip className="size-3 text-fg-muted" />
                      <span className="truncate max-w-[140px]">{file.name}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveFile(idx)}
                        className="text-fg-subtle hover:text-fg-editor transition-colors ml-0.5 cursor-pointer"
                      >
                        <X className="size-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Textarea */}
              <textarea
                ref={textareaRef}
                rows={3}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={
                  session.taskId
                    ? 'Ask Custos or assign next task step...'
                    : 'Ask Custos anything (Q&A, analysis, execution)...'
                }
                className="w-full bg-transparent border-none outline-none focus:outline-none focus:ring-0 text-fg-editor placeholder-fg-subtle text-[14px] resize-none leading-relaxed min-h-[64px]"
                autoFocus
              />

              {/* Bottom Toolbar inside the Box */}
              <div className="conversation-welcome-toolbar flex items-center justify-between pt-2 mt-1">
                <div className="flex items-center gap-2">
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setIsPlusMenuOpen((prev) => !prev)}
                      className="size-8 rounded-full hover:bg-surface-2 text-fg-muted hover:text-fg-editor flex items-center justify-center transition cursor-pointer"
                      title="Attach file, inspect skills, or view plugins"
                    >
                      <Plus className="size-4" />
                    </button>
                    <ComposerPlusMenu
                      isOpen={isPlusMenuOpen}
                      onClose={() => setIsPlusMenuOpen(false)}
                      onAddFilesOrPhotos={handleTriggerFileInput}
                      onOpenSkills={openSkills}
                      onAddPlugins={openPlugins}
                      position="top"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <ModelSelector
                    currentModel={session?.model || selectedModel}
                    onSelectModel={handleSelectModel}
                  />

                  <button
                    type="button"
                    onClick={handleSend}
                    disabled={isSubmitting || (!inputText.trim() && attachedFiles.length === 0)}
                    className={`size-8 rounded-full flex items-center justify-center transition ${
                      inputText.trim() || attachedFiles.length > 0
                        ? 'bg-task-done hover:opacity-90 text-on-accent shadow-xs cursor-pointer'
                        : 'bg-surface-2 text-fg-subtle cursor-not-allowed'
                    }`}
                  >
                    <ArrowUp className="size-4" />
                  </button>
                </div>
              </div>
            </div>

            {mode === 'copilot' && (
              <ConversationCopilotWelcome
                onOpenTab={onOpenTab}
                onFocusComposer={() => textareaRef.current?.focus()}
                onPrefillPrompt={(text) => {
                  if (!inputText.trim()) setInputText(text);
                }}
              />
            )}
          </div>
        ) : (
          <div className="space-y-6 max-w-3xl mx-auto w-full">
            {session.messages.map((msg, i) => {
              const isUser = msg.role === 'user';
              const isLive = Boolean(liveMessage?.runId && msg.runId === liveMessage.runId);
              const text = isLive && liveSnapshot?.text !== undefined ? liveSnapshot.text : msg.text;
              const runStatus = isLive && liveSnapshot?.status ? liveSnapshot.status : msg.runStatus;
              const activities = isLive && liveSnapshot?.activities ? liveSnapshot.activities : msg.activities;
              const liveError = isLive && liveSnapshot?.error ? liveSnapshot.error : msg.liveError;

              return (
                <div
                  key={msg.id || i}
                  aria-label={isUser ? "User message" : "Agent message"}
                  className={isUser ? "conversation-user-message space-y-2 mb-4" : "space-y-2.5 pb-6 border-b border-border-muted/40 last:border-b-0 min-w-0"}
                >
                  <div className="conversation-markdown text-[13px] leading-relaxed text-fg-editor space-y-3 min-w-0 break-words [overflow-wrap:anywhere]">
                    <ConversationMarkdown text={text} />
                    {!text && msg.runId && !['completed', 'failed', 'cancelled', 'interrupted'].includes(runStatus || '') && (
                      <p role="status" className="text-xs text-fg-muted">
                        {runStatus === 'thinking' ? 'Thinking...' : runStatus === 'suspended' ? 'Suspended (Awaiting approval)...' : 'Running...'}
                      </p>
                    )}
                    {liveError && <p role="alert" className="mt-2 text-xs text-task-blocked">{liveError}</p>}
                    {activities?.map((activity, index) => (
                      <AgentActionCard
                        key={`${msg.runId || i}-activity-${index}`}
                        activity={activity}
                        onOpenTab={onOpenTab}
                        onApproveAction={(actionId) => {
                          const reqId = (activity.payload as any)?.request_id;
                          const isHook = Boolean(reqId) || actionId.startsWith('hookperm');
                          const resolvedId = String(reqId || actionId);
                          const reqPromise = isHook
                            ? daemonClient.resolveHookPermission(resolvedId, true)
                            : daemonClient.approveOutbox(resolvedId);
                          reqPromise
                            .then(() => {
                              onShowToast?.('Action approved');
                              window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
                            })
                            .catch((err) => onShowToast?.(String(err)));
                        }}
                        onRejectAction={(actionId) => {
                          const reqId = (activity.payload as any)?.request_id;
                          const isHook = Boolean(reqId) || actionId.startsWith('hookperm');
                          const resolvedId = String(reqId || actionId);
                          const reqPromise = isHook
                            ? daemonClient.resolveHookPermission(resolvedId, false, 'Rejected by owner')
                            : daemonClient.rejectOutbox(resolvedId);
                          reqPromise
                            .then(() => {
                              onShowToast?.('Action rejected');
                              window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
                            })
                            .catch((err: unknown) => onShowToast?.(String(err)));
                        }}
                        onHandoffToCoding={(claimId, statement) =>
                          daemonClient.handoffClaimToCoding(claimId, statement)
                            .then(() => onShowToast?.('Scientific claim handed off to Engineering'))
                            .catch((err) => onShowToast?.(String(err)))
                        }
                        onSendAnswer={(answer) => {
                          if (liveMessage?.runId && session.nativeHarnessId) {
                            daemonClient.steerHarness(session.nativeHarnessId, liveMessage.runId, answer)
                              .then(() => onShowToast?.('Answer forwarded to Agent'))
                              .catch((err) => {
                                onShowToast?.(`Failed to forward answer to Agent: ${err?.message || err}`);
                              });
                          } else {
                            onSendMessage(answer);
                          }
                        }}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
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
          onKeyDown={handleKeyDown}
          onSelectModel={handleSelectModel}
          isSubmitting={isSubmitting}
          onSend={handleSend}
          onSteer={handleSteer}
          onStopClick={onStopClick}
        />
      )}
    </div>
  );
}
