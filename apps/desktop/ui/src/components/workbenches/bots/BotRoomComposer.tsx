import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Square } from 'lucide-react';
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
  const [sending, setSending] = useState(false);
  const submitLockRef = useRef(false);
  const [menuIndex, setMenuIndex] = useState(0);
  const [menuDismissed, setMenuDismissed] = useState(false);

  // Auto-resize textarea cleanly between 28px and 168px
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 28), 168)}px`;
  }, [value, textareaRef]);

  // Enable @bot autocomplete in BOTH Group Rooms and Boss DM!
  const mentionMatch = useMemo(() => {
    if (mode !== 'room' && !isBoss) return null;
    const match = value.match(/(?:^|\s)@([a-zA-Z0-9_-]*)$/);
    return match ? match[1].toLowerCase() : null;
  }, [mode, isBoss, value]);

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
    const next = /@([a-zA-Z0-9_-]*)$/.test(value)
      ? value.replace(/@([a-zA-Z0-9_-]*)$/, `@${handle} `)
      : `${value}${value && !value.endsWith(' ') ? ' ' : ''}@${handle} `;
    onChange(next);
    textareaRef.current?.focus();
  };

  const submitMessage = async () => {
    const text = value.trim();
    if (!text || sending || submitLockRef.current) return;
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
          className="rounded-2xl border border-border-default bg-surface-1/95 shadow-lg focus-within:border-border-emphasis transition"
        >
          <div className="px-3.5 pt-2.5 pb-1.5">
            <textarea
              ref={textareaRef}
              rows={1}
              value={value}
              aria-label={mode === 'persona' ? `Message ${target.name}` : `Message room ${target.title}`}
              onChange={(e) => onChange(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={
                isBoss
                  ? 'Ask Boss anything… (type @ to target a specialist Bot)'
                  : mode === 'persona'
                    ? `Message @${target.id}… (Enter to send, Shift+Enter for newline)`
                    : 'Message room (type @ to mention one or more bots)…'
              }
              className="w-full resize-none bg-transparent text-[13.5px] leading-relaxed text-fg-editor placeholder-fg-subtle focus:outline-none max-h-[168px]"
            />
          </div>
          <div className="flex items-center justify-between gap-2 px-3 pb-2 pt-0.5">
            <div className="flex items-center gap-1.5 text-[10.5px] text-fg-muted">
              {mode === 'persona' && (
                <button
                  type="button"
                  onClick={onEditPersona}
                  disabled={!onEditPersona}
                  title="Edit bot autonomy and guardrails"
                  className="rounded-md bg-surface-2/80 px-2 py-0.5 font-mono text-[10px] text-fg-muted hover:text-fg-editor disabled:cursor-default cursor-pointer transition"
                >
                  {autonomyLabel}
                </button>
              )}
              {(isBoss || mode === 'room') && (
                <span className="hidden sm:inline text-[10.5px] text-fg-subtle">
                  Type <kbd className="font-mono text-fg-muted">@</kbd> to mention
                </span>
              )}
            </div>

            {hasLiveRun && onStopLiveRun && !value.trim() ? (
              <button
                type="button"
                onClick={() => void onStopLiveRun()}
                title="Stop live run (Esc)"
                aria-label="Stop live run"
                className="inline-flex size-8 items-center justify-center rounded-full bg-task-failed text-white hover:opacity-90 cursor-pointer shrink-0 transition"
              >
                <Square className="size-3.5 fill-current" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={sending || !value.trim()}
                title="Send message (Enter)"
                aria-label="Send message"
                className="inline-flex size-8 items-center justify-center rounded-full bg-task-done text-on-accent hover:opacity-90 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer shrink-0 transition"
              >
                <ArrowUp className="size-4" />
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
