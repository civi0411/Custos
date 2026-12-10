import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Cpu, Square } from 'lucide-react';
import { ModelSelector } from '@/components/chat/ModelSelector';
import { formatModelDisplayName } from '@/components/chat/ModelSelector/types';
import { useAppContext } from '@/context/AppContext';
import { BotAvatar } from './BotAvatar';

export interface BotRoomComposerProps {
  mode: 'persona' | 'room';
  target: any;
  isBoss: boolean;
  mentionPool: any[];
  value: string;
  onChange: (next: string) => void;
  onSend: (text: string) => Promise<void>;
  hasLiveRun: boolean;
  onStopLiveRun?: () => Promise<void>;
  onEditPersona?: () => void;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
}

export const BotRoomComposer: React.FC<BotRoomComposerProps> = ({
  mode,
  target,
  isBoss,
  mentionPool,
  value,
  onChange,
  onSend,
  hasLiveRun,
  onStopLiveRun,
  onEditPersona,
  textareaRef,
}) => {
  const { selectedModel, handleSelectModel } = useAppContext();
  const [sending, setSending] = useState(false);
  const submitLockRef = useRef(false);
  const [menuIndex, setMenuIndex] = useState(0);
  const [menuDismissed, setMenuDismissed] = useState(false);
  const [cursorPos, setCursorPos] = useState<number | null>(null);

  // Auto-resize textarea cleanly between 28px and 168px
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 28), 168)}px`;
  }, [value, textareaRef]);

  // Enable @bot autocomplete in BOTH Group Rooms and Boss DM using cursor position!
  const mentionSpan = useMemo(() => {
    if (mode !== 'room' && !isBoss) return null;
    const caret = cursorPos !== null && cursorPos <= value.length ? cursorPos : value.length;
    const prefix = value.slice(0, caret);
    const match = prefix.match(/(?:^|\s)@([a-zA-Z0-9_-]*)$/);
    if (!match) return null;
    const tokenStart = prefix.lastIndexOf('@');
    return { query: match[1].toLowerCase(), start: tokenStart, end: caret };
  }, [mode, isBoss, value, cursorPos]);

  const mentionMatch = mentionSpan?.query ?? null;

  const mentionCandidates = useMemo(() => {
    if (mentionMatch === null || menuDismissed) return [];
    return mentionPool.filter(
      (m) =>
        m.id.toLowerCase().includes(mentionMatch) ||
        String(m.name || '').toLowerCase().includes(mentionMatch),
    );
  }, [mentionMatch, mentionPool, menuDismissed]);

  useEffect(() => {
    setMenuIndex(0);
    setMenuDismissed(false);
  }, [mentionMatch]);

  const insertMention = (handle: string) => {
    if (mentionSpan) {
      const before = value.slice(0, mentionSpan.start);
      const after = value.slice(mentionSpan.end);
      const inserted = `@${handle}${after.startsWith(' ') ? '' : ' '}`;
      const next = `${before}${inserted}${after}`;
      const nextCaret = before.length + inserted.length;
      onChange(next);
      requestAnimationFrame(() => {
        textareaRef.current?.focus();
        textareaRef.current?.setSelectionRange(nextCaret, nextCaret);
        setCursorPos(nextCaret);
      });
      return;
    }
    const next = `${value}${value && !value.endsWith(' ') ? ' ' : ''}@${handle} `;
    onChange(next);
    textareaRef.current?.focus();
  };

  const submitMessage = async () => {
    const text = value.trim();
    if (!text || sending || hasLiveRun || submitLockRef.current) return;
    submitLockRef.current = true;
    setSending(true);
    try {
      await onSend(text);
      onChange('');
    } catch {
      // Parent surfaces error toast; keep draft intact
    } finally {
      submitLockRef.current = false;
      setSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (mentionCandidates.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setMenuIndex((i) => (i + 1) % mentionCandidates.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setMenuIndex((i) => (i - 1 + mentionCandidates.length) % mentionCandidates.length);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setMenuDismissed(true);
        return;
      }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
        e.preventDefault();
        const picked = mentionCandidates[menuIndex] ?? mentionCandidates[0];
        if (picked) insertMention(picked.id);
        return;
      }
    }
    if (e.key === 'Escape' && hasLiveRun && onStopLiveRun) {
      e.preventDefault();
      void onStopLiveRun();
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void submitMessage();
    }
  };

  const autonomyLabel =
    target?.autonomy_level === 'l2_collaborator'
      ? 'Auto-run safe'
      : target?.autonomy_level === 'l3_consultant'
        ? 'Suggest only'
        : 'Ask before changes';

  return (
    <div className="relative px-4 pb-4 pt-2 bg-gradient-to-t from-canvas via-canvas/95 to-transparent">
      <div className="relative max-w-[740px] mx-auto">
        {mentionCandidates.length > 0 && (
          <div
            role="listbox"
            aria-label="Mention a bot"
            className="absolute bottom-full left-0 right-0 mb-2 rounded-xl border border-border-default bg-surface-1 p-1 shadow-xl z-20 max-h-52 overflow-y-auto"
          >
            {mentionCandidates.map((member, idx) => {
              const selected = idx === menuIndex;
              return (
                <button
                  key={member.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onMouseEnter={() => setMenuIndex(idx)}
                  onClick={() => insertMention(member.id)}
                  className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs cursor-pointer transition ${
                    selected ? 'bg-surface-2 text-fg-editor' : 'text-fg-muted hover:bg-surface-2/60'
                  }`}
                >
                  <BotAvatar botId={member.id} config={member.avatar} size={18} />
                  <span className="font-medium text-fg-editor">@{member.id}</span>
                  <span className="text-fg-muted truncate">{member.name}</span>
                  {member.default_workbench && (
                    <span className="ml-auto font-mono text-[10px] text-fg-subtle">
                      {member.default_workbench}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitMessage();
          }}
          className="rounded-2xl border border-border-default/80 bg-surface-1/95 shadow-[var(--shadow-soft)] focus-within:border-workbench-accent/45 focus-within:ring-2 focus-within:ring-workbench-accent/15 transition-all"
        >
          <div className="px-3.5 pt-2.5 pb-1.5">
            <textarea
              ref={textareaRef}
              rows={1}
              value={value}
              aria-label={mode === 'persona' ? `Message ${target.name}` : `Message room ${target.title}`}
              onChange={(e) => {
                onChange(e.target.value);
                setCursorPos(e.target.selectionStart);
              }}
              onClick={(e) => setCursorPos(e.currentTarget.selectionStart)}
              onKeyUp={(e) => setCursorPos(e.currentTarget.selectionStart)}
              onKeyDown={handleKeyDown}
              placeholder={
                isBoss
                  ? 'Message Boss…'
                  : mode === 'persona'
                    ? `Message ${target.name}…`
                    : 'Message room…'
              }
              className="w-full resize-none bg-transparent text-[13.5px] leading-relaxed text-fg-editor placeholder-fg-subtle focus:outline-none max-h-[168px]"
            />
          </div>
          <div className="flex items-center justify-between gap-2 px-3 pb-2 pt-0.5">
            <div className="flex items-center gap-1.5 text-[10.5px] text-fg-muted min-w-0">
              {mode === 'persona' && (
                <button
                  type="button"
                  onClick={onEditPersona}
                  disabled={!onEditPersona}
                  title="Edit bot autonomy and guardrails"
                  className="rounded-md bg-surface-2/80 px-2 py-0.5 font-mono text-[10px] text-fg-muted hover:text-fg-editor disabled:cursor-default cursor-pointer shrink-0 transition"
                >
                  {autonomyLabel}
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {mode === 'persona' && target?.preferred_model ? (
                <button
                  type="button"
                  onClick={onEditPersona}
                  disabled={!onEditPersona}
                  title={`Pinned model: ${target.preferred_model} (click to change in Bot Settings)`}
                  className="inline-flex items-center gap-1 rounded-full border border-border-subtle bg-surface-2/80 px-2 py-0.5 text-[10.5px] font-medium text-fg-editor hover:border-workbench-accent/50 cursor-pointer transition"
                >
                  <Cpu className="size-3 text-workbench-accent shrink-0" />
                  <span className="truncate max-w-[140px]">
                    {formatModelDisplayName(String(target.preferred_model))}
                  </span>
                </button>
              ) : (
                <ModelSelector currentModel={selectedModel} onSelectModel={handleSelectModel} compact />
              )}

              {hasLiveRun && onStopLiveRun ? (
                <button
                  type="button"
                  onClick={() => void onStopLiveRun()}
                  title="Stop live run (Esc)"
                  aria-label="Stop live run"
                  className="inline-flex size-8 items-center justify-center rounded-full bg-task-failed text-canvas hover:opacity-90 cursor-pointer shrink-0 transition"
                >
                  <Square className="size-3.5 fill-current" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={sending || !value.trim()}
                  title="Send message (Enter)"
                  aria-label="Send message"
                  className="inline-flex size-8 items-center justify-center rounded-full bg-workbench-accent text-on-accent hover:opacity-90 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer shrink-0 transition"
                >
                  <ArrowUp className="size-4" />
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
