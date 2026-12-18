import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUp,
  Bot,
  Compass,
  FileCode,
  Plus,
  Shield,
  Slash,
  Square as StopIcon,
  X,
} from 'lucide-react';
import type { ChatMessage, Session } from '@/types';
import type { ActiveWorkbench } from '@/types/workbench';
import { useGovernance } from '@/context/GovernanceContext';
import { useAppContext } from '@/context/AppContext';
import { ComposerPlusMenu } from './ComposerPlusMenu';
import { ModelSelector } from './ModelSelector';
import { PromptQueueStack, type QueuedPromptItem } from './PromptQueueStack';
import { LocalVoiceDictationBar } from './LocalVoiceDictationBar';
import { AgentWorkingStatus } from './AgentWorkingStatus';
import { inspectVisionAttachmentState } from './attachmentEncoder';

export type AutonomyTier = 'supervised' | 'auto';

interface SlashItem {
  cmd: string;
  label: string;
  description: string;
  workbenches?: ActiveWorkbench[];
}

const SLASH_COMMANDS: SlashItem[] = [
  { cmd: '/plan ', label: '/plan <goal>', description: 'Preview steps & estimated cost before running' },
  { cmd: '/draft ', label: '/draft', description: 'Open Copilot Drafts or draft an external message', workbenches: ['copilot'] },
  { cmd: '/note ', label: '/note', description: 'Open personal Markdown Notes', workbenches: ['copilot'] },
  { cmd: '/automate', label: '/automate', description: 'Open Automations & schedules', workbenches: ['copilot'] },
  { cmd: '/promote ', label: '/promote', description: 'Turn this chat into a Task' },
  { cmd: '/coding', label: '/coding', description: 'Handoff to Coding Workbench', workbenches: ['copilot', 'research', 'quant'] },
  { cmd: '/research', label: '/research', description: 'Handoff to Research Workbench', workbenches: ['copilot', 'engineering', 'quant'] },
  { cmd: '/quant', label: '/quant', description: 'Handoff to Quant Workbench', workbenches: ['copilot', 'engineering', 'research'] },
];

export interface UnifiedComposerProps {
  variant: 'welcome' | 'docked';
  mode: ActiveWorkbench;
  session: Partial<Session>;
  liveMessage?: ChatMessage;
  selectedModel?: string;
  inputText: string;
  setInputText: (value: string) => void;
  attachedFiles: File[];
  onRemoveFile: (index: number) => void;
  isPlusMenuOpen: boolean;
  setIsPlusMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  onTriggerFileInput: () => void;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  onSelectModel: (modelId: string, effort?: string, accountId?: string) => void;
  isSubmitting: boolean;
  onSend: () => void;
  onSteer: () => void;
  onStopClick: (runId: string) => void;
  autonomyTier: AutonomyTier;
  onChangeAutonomyTier: (tier: AutonomyTier) => void;
  queuedPrompts?: QueuedPromptItem[];
  onEnqueuePrompt?: (text: string) => void;
  onEditQueuedPrompt?: (id: string) => void;
  onDropQueuedPrompt?: (id: string) => void;
  onSteerQueuedPrompt?: (id: string) => void;
}

export const UnifiedComposer: React.FC<UnifiedComposerProps> = ({
  variant,
  mode,
  session,
  liveMessage,
  selectedModel,
  inputText,
  setInputText,
  attachedFiles,
  onRemoveFile,
  isPlusMenuOpen,
  setIsPlusMenuOpen,
  onTriggerFileInput,
  textareaRef,
  onSelectModel,
  isSubmitting,
  onSend,
  onSteer,
  onStopClick,
  autonomyTier,
  onChangeAutonomyTier,
  queuedPrompts = [],
  onEnqueuePrompt,
  onEditQueuedPrompt,
  onDropQueuedPrompt,
  onSteerQueuedPrompt,
}) => {
  const { personas } = useGovernance();
  const { activeWorkspace, openSetup } = useAppContext();
  const [menuIndex, setMenuIndex] = useState(0);
  const [agentSkills, setAgentSkills] = useState<Array<{ id: string; name: string; description: string; enabled: boolean }>>([]);
  const [cursorPos, setCursorPos] = useState(0);
  const [menuDismissed, setMenuDismissed] = useState(false);

  useEffect(() => {
    let active = true;
    import('@/api/daemon_client').then(({ daemonClient }) =>
      daemonClient.gateway.listAgentSkills(activeWorkspace?.path).then((rows) => {
        if (active) setAgentSkills(rows.filter((s) => s.enabled));
      }).catch(() => {})
    );
    return () => { active = false; };
  }, [activeWorkspace?.path]);

  // Auto-resize textarea height cleanly between 1 and 8 lines
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const maxPx = variant === 'welcome' ? 200 : 168;
    const minPx = variant === 'welcome' ? 64 : 28;
    el.style.height = `${Math.max(minPx, Math.min(maxPx, el.scrollHeight))}px`;
  }, [inputText, variant, textareaRef]);

  // Detect @persona mention or /slash query at current cursor position
  const cursorPrefix = inputText.slice(0, Math.min(cursorPos, inputText.length));
  const mentionMatch = cursorPrefix.match(/(?:^|\s)@([a-zA-Z0-9_-]*)$/);
  const slashMatch = cursorPrefix.match(/(?:^|\s)\/([a-zA-Z0-9_-]*)$/);

  const mentionItems = useMemo(() => {
    if (!mentionMatch) return [];
    const q = mentionMatch[1].toLowerCase();
    return personas
      .filter((p) => p.enabled !== false)
      .filter((p) => !q || p.id.toLowerCase().includes(q) || p.name.toLowerCase().includes(q))
      .slice(0, 6);
  }, [mentionMatch, personas]);

  const slashItems = useMemo(() => {
    if (!slashMatch) return [];
    const q = slashMatch[1].toLowerCase();
    const skillItems: SlashItem[] = agentSkills.map((s) => ({
      cmd: `/${s.id} `,
      label: `/${s.id}`,
      description: s.description || s.name,
    }));
    const scopedCommands = SLASH_COMMANDS.filter((item) => !item.workbenches || item.workbenches.includes(mode));
    return [...scopedCommands, ...skillItems].filter((item) => !q || item.cmd.slice(1).toLowerCase().startsWith(q));
  }, [slashMatch, mode, agentSkills]);

  const showMentions = Boolean(!menuDismissed && mentionMatch && mentionItems.length > 0);
  const showSlash = Boolean(!menuDismissed && !showMentions && slashMatch && slashItems.length > 0);

  useEffect(() => {
    setMenuIndex(0);
  }, [showMentions, showSlash, inputText]);

  const applyMention = (personaId: string) => {
    const replacedPrefix = cursorPrefix.replace(/(?:^|\s)@([a-zA-Z0-9_-]*)$/, (full) =>
      full.startsWith(' ') ? ` @${personaId} ` : `@${personaId} `
    );
    setInputText(replacedPrefix + inputText.slice(Math.min(cursorPos, inputText.length)));
    setCursorPos(replacedPrefix.length);
    setMenuDismissed(false);
    textareaRef.current?.focus();
  };

  const applySlash = (cmd: string) => {
    const replacedPrefix = cursorPrefix.replace(/(?:^|\s)\/([a-zA-Z0-9_-]*)$/, (full) =>
      full.startsWith(' ') ? ` ${cmd}` : cmd
    );
    setInputText(replacedPrefix + inputText.slice(Math.min(cursorPos, inputText.length)));
    setCursorPos(replacedPrefix.length);
    setMenuDismissed(false);
    textareaRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'Escape' && (showMentions || showSlash)) {
      e.preventDefault();
      setMenuDismissed(true);
      return;
    }
    if (e.key === 'Escape' && liveMessage?.runId) {
      e.preventDefault();
      onStopClick(liveMessage.runId);
      return;
    }
    if (showMentions) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setMenuIndex((i) => (i + 1) % mentionItems.length); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setMenuIndex((i) => (i - 1 + mentionItems.length) % mentionItems.length); return; }
      if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey) {
        e.preventDefault();
        applyMention(mentionItems[menuIndex]?.id || mentionItems[0].id);
        return;
      }
    }
    if (showSlash) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setMenuIndex((i) => (i + 1) % slashItems.length); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setMenuIndex((i) => (i - 1 + slashItems.length) % slashItems.length); return; }
      if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey) {
        e.preventDefault();
        applySlash((slashItems[menuIndex] || slashItems[0]).cmd);
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (liveMessage) {
        if (inputText.trim() && session.nativeHarnessId) onSteer();
        else if (inputText.trim() && onEnqueuePrompt) onEnqueuePrompt(inputText);
      } else {
        onSend();
      }
    }
  };

  const displayModel = selectedModel || session?.model;
  const canSteer = Boolean(liveMessage && session.nativeHarnessId);
  const nextAutonomy = () =>
    onChangeAutonomyTier(autonomyTier === 'supervised' ? 'auto' : 'supervised');

  const contextBudget = useMemo(() => {
    const m = (displayModel || '').toLowerCase();
    const isLocalModel =
      m.startsWith('native:') || m.startsWith('ollama/') || m.startsWith('lmstudio/') || m.startsWith('local');
    const limit = m.includes('gemini') ? 1_000_000
      : m.includes('claude') || m.includes('gpt-5') || m.includes('gpt-6') || m.includes('o3') || m.includes('o4') ? 200_000
      : isLocalModel ? 8_192
      : 128_000;
    const msgChars = (session.messages || []).reduce((acc, item) => acc + (item.text?.length || 0), 0);
    const liveChars = (liveMessage?.text?.length || 0) + inputText.length;
    const usedTokens = Math.max(0, Math.ceil((msgChars + liveChars) / 4));
    const pct = Math.min(100, (usedTokens / limit) * 100);
    return { usedTokens, limit, pct };
  }, [displayModel, session.messages, liveMessage?.text, inputText]);

  const box = (
    <div className="relative w-full">
      {/* @ Mention or / Slash Popover */}
      {(showMentions || showSlash) && (
        <div
          role="listbox"
          aria-label={showMentions ? 'Mention a bot persona' : 'Copilot commands'}
          className="absolute bottom-full left-0 right-0 mb-2 z-50 rounded-xl border border-border-default bg-surface-1 p-1.5 shadow-2xl"
        >
          {showMentions
            ? mentionItems.map((p, idx) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyMention(p.id)}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs cursor-pointer ${
                    idx === menuIndex ? 'bg-surface-2 text-fg-editor' : 'text-fg-muted hover:bg-surface-2/60'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Bot className="size-3.5 text-workbench-accent shrink-0" />
                    <span className="font-mono text-fg-editor">@{p.id}</span>
                    <span className="truncate text-fg-muted">{p.name}</span>
                  </span>
                  {p.role && <span className="text-[10px] text-fg-subtle truncate max-w-[160px]">{p.role}</span>}
                </button>
              ))
            : slashItems.map((item, idx) => (
                <button
                  key={item.cmd}
                  type="button"
                  onClick={() => applySlash(item.cmd)}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs cursor-pointer ${
                    idx === menuIndex ? 'bg-surface-2 text-fg-editor' : 'text-fg-muted hover:bg-surface-2/60'
                  }`}
                >
                  <span className="flex items-center gap-2 font-mono text-fg-editor">
                    <Slash className="size-3 text-workbench-accent" />
                    {item.label}
                  </span>
                  <span className="truncate text-[10.5px] text-fg-subtle">{item.description}</span>
                </button>
              ))}
        </div>
      )}

      {attachedFiles.length > 0 && (() => {
        const vState = inspectVisionAttachmentState(attachedFiles, displayModel);
        return (
          <div className="flex flex-wrap items-center gap-1.5 pb-2 mb-1.5">
            {attachedFiles.map((file, idx) => (
              <div key={idx} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-surface-2 text-fg-editor text-[11px] font-mono">
                <FileCode className="size-3 text-fg-muted" />
                <span className="truncate max-w-[140px]">{file.name}</span>
                <button type="button" onClick={() => onRemoveFile(idx)} aria-label={`Remove attachment ${file.name}`} className="inline-flex size-5 items-center justify-center rounded text-fg-subtle hover:text-fg-editor ml-0.5 cursor-pointer">
                  <X className="size-3" />
                </button>
              </div>
            ))}
            {vState === 'paired_local' && (
              <span className="px-2 py-0.5 rounded-md border border-task-active/35 bg-task-active/10 text-[10px] font-mono text-task-active">
                Vision Ready (mmproj)
              </span>
            )}
            {vState === 'warn_unverified' && (
              <span className="px-2 py-0.5 rounded-md border border-task-blocked/35 bg-task-blocked/10 text-[10px] font-mono text-task-blocked">
                Model may lack mmproj vision projector
              </span>
            )}
            {vState === 'too_large' && (
              <span className="px-2 py-0.5 rounded-md border border-task-failed/35 bg-task-failed/10 text-[10px] font-mono text-task-failed">
                Image exceeds 5 MiB limit
              </span>
            )}
          </div>
        );
      })()}

      <div className={`conversation-welcome-composer bg-surface-1/95 border border-border-default/80 rounded-2xl transition-all focus-within:border-workbench-accent/45 focus-within:ring-2 focus-within:ring-workbench-accent/15 shadow-[var(--shadow-soft)] ${
        variant === 'welcome' ? 'p-3.5' : 'px-3.5 pt-2.5 pb-2'
      }`}>
        <textarea
          ref={textareaRef}
          rows={variant === 'welcome' ? 3 : 1}
          value={inputText}
          onChange={(e) => {
            setInputText(e.target.value);
            setCursorPos(e.target.selectionStart ?? e.target.value.length);
            setMenuDismissed(false);
          }}
          onSelect={(e) => setCursorPos(e.currentTarget.selectionStart ?? inputText.length)}
          onClick={(e) => setCursorPos(e.currentTarget.selectionStart ?? inputText.length)}
          onKeyUp={(e) => setCursorPos(e.currentTarget.selectionStart ?? inputText.length)}
          onKeyDown={handleKeyDown}
          autoFocus={variant === 'welcome'}
          placeholder={
            liveMessage
              ? canSteer
                ? 'Agent running… Type guidance to steer or press Esc to stop.'
                : 'Running… Press Esc or Stop to cancel.'
              : 'Ask Custos…'
          }
          className={`w-full bg-transparent border-none outline-none focus:outline-none focus:ring-0 text-fg-editor placeholder-fg-subtle resize-none leading-relaxed ${
            variant === 'welcome' ? 'text-[14px] min-h-[64px]' : 'text-[13.5px] max-h-[168px] min-h-[26px]'
          }`}
        />

        <div className={`conversation-welcome-toolbar flex items-center justify-between gap-2 ${variant === 'welcome' ? 'pt-2 mt-1' : 'pt-1.5'}`}>
          <div className="relative flex items-center gap-1.5">
            <button type="button" onClick={() => setIsPlusMenuOpen((p) => !p)} title="Attach file or skills" aria-label="Attach file or skills"
              className="size-8 rounded-full hover:bg-surface-2 text-fg-muted hover:text-fg-editor flex items-center justify-center transition cursor-pointer">
              <Plus className="size-4" />
            </button>
            <LocalVoiceDictationBar
              onTranscript={(spoken) => setInputText(inputText.trim() ? `${inputText.trim()} ${spoken}` : spoken)}
            />
            <ComposerPlusMenu
              isOpen={isPlusMenuOpen}
              onClose={() => setIsPlusMenuOpen(false)}
              onAddFilesOrPhotos={onTriggerFileInput}
              onInsertSkill={() => {
                setInputText(inputText.trim() ? `${inputText.trimEnd()} /` : '/');
                textareaRef.current?.focus();
              }}
              onInsertPlan={() => {
                setInputText(inputText.trimStart().startsWith('/plan') ? inputText : `/plan ${inputText}`);
                textareaRef.current?.focus();
              }}
              onOpenSkillsSetup={() => openSetup('extensions')}
              position="top"
            />
          </div>

          <div className="flex items-center gap-1.5">
            {/(^|\s)@[a-zA-Z0-9_-]+/.test(inputText) && (
              <button
                type="button"
                onClick={nextAutonomy}
                title={`Bot dispatch risk tier: ${autonomyTier === 'auto' ? 'Auto (medium)' : 'Ask (low)'}`}
                className="inline-flex items-center gap-1 rounded-full border border-border-subtle bg-surface-2/70 px-2 py-0.5 text-[10.5px] font-medium text-fg-muted hover:text-fg-editor cursor-pointer"
              >
                <Shield className="size-3 text-workbench-accent" />
                {autonomyTier === 'auto' ? 'Auto' : 'Ask'}
              </button>
            )}
            {contextBudget.usedTokens > 0 && (
              <span
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-mono text-fg-subtle select-none"
                title={`Estimated context: ~${contextBudget.usedTokens >= 1000 ? `${(contextBudget.usedTokens / 1000).toFixed(1)}k` : contextBudget.usedTokens} / ${Math.round(contextBudget.limit / 1000)}k tokens (${contextBudget.pct.toFixed(1)}%)`}
              >
                <svg width={13} height={13} viewBox="0 0 16 16" className="-rotate-90 shrink-0" aria-hidden="true">
                  <circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" strokeOpacity={0.2} strokeWidth="2" />
                  <circle
                    cx="8"
                    cy="8"
                    r="5.5"
                    fill="none"
                    stroke={contextBudget.pct >= 85 ? 'var(--color-task-failed)' : contextBudget.pct >= 65 ? 'var(--color-task-blocked)' : 'var(--color-task-active)'}
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeDasharray={34.56}
                    strokeDashoffset={34.56 * (1 - Math.min(1, Math.max(0.04, contextBudget.pct / 100)))}
                  />
                </svg>
                <span>{contextBudget.pct < 1 ? '<1%' : `${Math.round(contextBudget.pct)}%`}</span>
              </span>
            )}
            <ModelSelector currentModel={displayModel} onSelectModel={onSelectModel} />
            {liveMessage && inputText.trim() && onEnqueuePrompt && (
              <button
                type="button"
                onClick={() => onEnqueuePrompt(inputText)}
                className="px-2 py-1 rounded-full border border-border-default bg-surface-2 text-[10.5px] font-mono text-fg-editor hover:bg-surface-3 cursor-pointer"
                title="Queue follow-up prompt (auto-sends when turn finishes)"
              >
                + Queue
              </button>
            )}
            <button
              type="button"
              onClick={(event) => {
                if (event.detail > 1 || isSubmitting) return;
                if (liveMessage) {
                  if (canSteer && inputText.trim()) onSteer();
                  else if (liveMessage.runId) onStopClick(liveMessage.runId);
                } else {
                  onSend();
                }
              }}
              disabled={isSubmitting || (!liveMessage && !inputText.trim() && attachedFiles.length === 0)}
              aria-label={liveMessage ? (canSteer && inputText.trim() ? 'Steer agent' : 'Stop run') : 'Send message'}
              className={`size-8 rounded-full flex items-center justify-center transition disabled:cursor-not-allowed cursor-pointer ${
                liveMessage
                  ? canSteer && inputText.trim()
                    ? 'bg-task-blocked text-on-accent'
                    : 'bg-task-failed text-on-accent'
                  : inputText.trim() || attachedFiles.length > 0
                  ? 'bg-workbench-accent hover:opacity-90 text-on-accent'
                  : 'bg-surface-2 text-fg-subtle cursor-not-allowed'
              }`}
              title={liveMessage ? (canSteer && inputText.trim() ? 'Steer agent' : 'Stop run (Esc)') : 'Send message'}
            >
              {liveMessage ? (
                canSteer && inputText.trim() ? <Compass className="size-4" /> : <StopIcon className="size-3.5 fill-current" />
              ) : (
                <ArrowUp className="size-4" />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  if (variant === 'welcome') return box;

  return (
    <div className="shrink-0 bg-gradient-to-t from-canvas via-canvas/95 to-transparent px-4 pt-3 pb-3.5">
      {liveMessage && (
        <div className="max-w-[740px] mx-auto mb-2">
          <AgentWorkingStatus
            status={liveMessage.runStatus}
            runId={liveMessage.runId}
            harnessName={
              mode === 'research' ? 'Research Copilot'
                : mode === 'quant' ? 'Quant Strategist'
                : mode === 'copilot' ? 'Personal Copilot'
                : 'Coding Assistant'
            }
            currentActivity={liveMessage.activities?.[liveMessage.activities.length - 1]}
            onStop={() => liveMessage.runId && onStopClick(liveMessage.runId)}
            onFocusSteer={canSteer ? () => textareaRef.current?.focus() : undefined}
          />
        </div>
      )}
      <div className="max-w-[740px] mx-auto">
        {queuedPrompts.length > 0 && onEditQueuedPrompt && onDropQueuedPrompt && (
          <PromptQueueStack
            items={queuedPrompts}
            canSteer={canSteer}
            onEdit={onEditQueuedPrompt}
            onDrop={onDropQueuedPrompt}
            onSteerNow={onSteerQueuedPrompt}
          />
        )}
        {box}
      </div>
    </div>
  );
};
