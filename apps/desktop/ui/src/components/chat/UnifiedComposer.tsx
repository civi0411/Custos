import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowUp,
  Bot,
  Compass,
  Crown,
  FileCode,
  Plus,
  Shield,
  Slash,
  Square as StopIcon,
  X,
} from 'lucide-react';
import type { ChatMessage, Session } from '@/types';
import type { ActiveWorkbench } from '@/types/workbench';
import { buildBossRoomRoute } from '@/architecture/bossNavigation';
import { useAppContext } from '@/context/AppContext';
import { useGovernance } from '@/context/GovernanceContext';
import { AgentWorkingStatus } from './AgentWorkingStatus';
import { ComposerPlusMenu } from './ComposerPlusMenu';
import { ModelSelector } from './ModelSelector';

export type AutonomyTier = 'supervised' | 'balanced' | 'auto';

interface SlashItem {
  cmd: string;
  label: string;
  description: string;
}

const SLASH_COMMANDS: SlashItem[] = [
  { cmd: '/plan ', label: '/plan <goal>', description: 'Explain strategy, harness & estimated cost before running' },
  { cmd: '/draft ', label: '/draft', description: 'Open Copilot Drafts or draft an external message' },
  { cmd: '/note ', label: '/note', description: 'Open personal Markdown Notes' },
  { cmd: '/automate', label: '/automate', description: 'Open Automations & scheduled Interval/Cron triggers' },
  { cmd: '/promote ', label: '/promote', description: 'Promote this conversation to a governed Task' },
  { cmd: '/coding', label: '/coding', description: 'Handoff to Coding Workbench' },
  { cmd: '/research', label: '/research', description: 'Handoff to Research Workbench' },
  { cmd: '/quant', label: '/quant', description: 'Handoff to Quant Workbench' },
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
  onOpenSkills: () => void;
  onOpenPlugins: () => void;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  onSelectModel: (modelId: string, effort?: string, accountId?: string) => void;
  isSubmitting: boolean;
  onSend: () => void;
  onSteer: () => void;
  onStopClick: (runId: string) => void;
  autonomyTier: AutonomyTier;
  onChangeAutonomyTier: (tier: AutonomyTier) => void;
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
  onOpenSkills,
  onOpenPlugins,
  textareaRef,
  onSelectModel,
  isSubmitting,
  onSend,
  onSteer,
  onStopClick,
  autonomyTier,
  onChangeAutonomyTier,
}) => {
  const navigate = useNavigate();
  const { activeWorkspaceId } = useAppContext();
  const { personas } = useGovernance();
  const [menuIndex, setMenuIndex] = useState(0);

  const handleDelegateToBoss = () => {
    const draft = inputText.trim();
    navigate(
      buildBossRoomRoute({
        personaId: 'boss',
        workspaceId: session.workspaceId || activeWorkspaceId || undefined,
        prompt: draft || undefined,
      }),
    );
  };

  // Auto-resize textarea height cleanly between 1 and 8 lines
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const maxPx = variant === 'welcome' ? 200 : 168;
    const minPx = variant === 'welcome' ? 64 : 28;
    el.style.height = `${Math.max(minPx, Math.min(maxPx, el.scrollHeight))}px`;
  }, [inputText, variant, textareaRef]);

  // Detect @persona mention query at end of input or active token
  const mentionMatch = inputText.match(/(?:^|\s)@([a-zA-Z0-9_-]*)$/);
  const slashMatch = inputText.match(/^\/([a-zA-Z0-9_-]*)$/);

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
    return SLASH_COMMANDS.filter((item) => !q || item.cmd.slice(1).toLowerCase().startsWith(q));
  }, [slashMatch]);

  const showMentions = Boolean(mentionMatch && mentionItems.length > 0);
  const showSlash = Boolean(!showMentions && slashMatch && slashItems.length > 0);

  useEffect(() => {
    setMenuIndex(0);
  }, [showMentions, showSlash, inputText]);

  const applyMention = (personaId: string) => {
    const replaced = inputText.replace(/(?:^|\s)@([a-zA-Z0-9_-]*)$/, (full) =>
      full.startsWith(' ') ? ` @${personaId} ` : `@${personaId} `
    );
    setInputText(replaced);
    textareaRef.current?.focus();
  };

  const applySlash = (cmd: string) => {
    setInputText(cmd);
    textareaRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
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
      } else {
        onSend();
      }
    }
  };

  const displayModel = selectedModel || session?.model;
  const canSteer = Boolean(liveMessage && session.nativeHarnessId);
  const nextAutonomy = () =>
    onChangeAutonomyTier(autonomyTier === 'supervised' ? 'balanced' : autonomyTier === 'balanced' ? 'auto' : 'supervised');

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

      {attachedFiles.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pb-2 mb-1.5">
          {attachedFiles.map((file, idx) => (
            <div key={idx} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-surface-2 text-fg-editor text-[11px] font-mono">
              <FileCode className="size-3 text-fg-muted" />
              <span className="truncate max-w-[140px]">{file.name}</span>
              <button type="button" onClick={() => onRemoveFile(idx)} className="text-fg-subtle hover:text-fg-editor ml-0.5 cursor-pointer">
                <X className="size-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className={`bg-surface-1/95 border border-border-subtle rounded-2xl transition-all focus-within:border-workbench-accent/50 focus-within:ring-1 focus-within:ring-workbench-accent/20 shadow-xl ${
        variant === 'welcome' ? 'p-3' : 'px-3 py-1.5 flex items-end gap-2'
      }`}>
        {variant === 'docked' && (
          <div className="relative mb-0.5">
            <button type="button" onClick={() => setIsPlusMenuOpen((p) => !p)} title="Attach file or skills"
              className="size-8 rounded-full hover:bg-surface-2 text-fg-muted hover:text-fg-editor flex items-center justify-center transition cursor-pointer">
              <Plus className="size-4" />
            </button>
            <ComposerPlusMenu isOpen={isPlusMenuOpen} onClose={() => setIsPlusMenuOpen(false)} onAddFilesOrPhotos={onTriggerFileInput} onOpenSkills={onOpenSkills} onAddPlugins={onOpenPlugins} position="top" />
          </div>
        )}

        <textarea
          ref={textareaRef}
          rows={variant === 'welcome' ? 3 : 1}
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          onKeyDown={handleKeyDown}
          autoFocus={variant === 'welcome'}
          placeholder={
            liveMessage
              ? canSteer
                ? 'Agent running… Type guidance to steer or press Esc to stop.'
                : 'Running… Press Esc or Stop to cancel.'
              : mode === 'copilot'
              ? 'Ask Custos, delegate with @bot, or type /plan...'
              : 'Ask Custos or assign next task step...'
          }
          className={`w-full bg-transparent border-none outline-none focus:outline-none focus:ring-0 text-fg-editor placeholder-fg-subtle resize-none leading-relaxed ${
            variant === 'welcome' ? 'text-[14px] min-h-[64px]' : 'flex-1 text-[13.5px] py-1.5 max-h-42 min-h-[28px]'
          }`}
        />

        <div className={`flex items-center justify-between gap-1.5 ${variant === 'welcome' ? 'pt-2 mt-1' : 'shrink-0 mb-0.5'}`}>
          {variant === 'welcome' && (
            <div className="relative flex items-center gap-1.5">
              <button type="button" onClick={() => setIsPlusMenuOpen((p) => !p)} title="Attach file or skills"
                className="size-8 rounded-full hover:bg-surface-2 text-fg-muted hover:text-fg-editor flex items-center justify-center transition cursor-pointer">
                <Plus className="size-4" />
              </button>
              <ComposerPlusMenu isOpen={isPlusMenuOpen} onClose={() => setIsPlusMenuOpen(false)} onAddFilesOrPhotos={onTriggerFileInput} onOpenSkills={onOpenSkills} onAddPlugins={onOpenPlugins} position="top" />
            </div>
          )}

          <div className="flex items-center gap-1.5">
            {mode === 'copilot' && (
              <button
                type="button"
                onClick={nextAutonomy}
                title={`Autonomy tier: ${autonomyTier} (click to cycle)`}
                className="inline-flex items-center gap-1 rounded-full border border-border-subtle bg-surface-2/70 px-2 py-0.5 text-[10.5px] font-medium text-fg-muted hover:text-fg-editor cursor-pointer capitalize"
              >
                <Shield className="size-3 text-workbench-accent" />
                {autonomyTier}
              </button>
            )}
            <button
              type="button"
              onClick={handleDelegateToBoss}
              title="Hand off cross-workbench or multi-bot tasks to Boss in Team"
              className="inline-flex items-center gap-1 rounded-full border border-border-subtle bg-surface-2/70 px-2 py-0.5 text-[10.5px] font-medium text-fg-muted hover:border-workbench-accent/50 hover:text-fg-editor transition cursor-pointer"
            >
              <Crown className="size-3 text-emerald-500 dark:text-amber-400" />
              <span>Boss →</span>
            </button>
            <ModelSelector currentModel={displayModel} onSelectModel={onSelectModel} />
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
              className={`size-8 rounded-full flex items-center justify-center transition cursor-pointer ${
                liveMessage
                  ? canSteer && inputText.trim()
                    ? 'bg-task-blocked text-on-accent'
                    : 'bg-task-failed text-on-accent'
                  : inputText.trim() || attachedFiles.length > 0
                  ? 'bg-task-done hover:opacity-90 text-on-accent'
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
                : session.nativeHarnessId ? `Coding Agent (${session.nativeHarnessId})`
                : 'Coding Assistant'
            }
            currentActivity={liveMessage.activities?.[liveMessage.activities.length - 1]}
            onStop={() => liveMessage.runId && onStopClick(liveMessage.runId)}
            onFocusSteer={canSteer ? () => textareaRef.current?.focus() : undefined}
          />
        </div>
      )}
      <div className="max-w-[740px] mx-auto">{box}</div>
    </div>
  );
};
