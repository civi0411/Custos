import React, { useEffect, useRef, useState } from 'react';
import type {
  MobileFileEntry,
  MobileModelOption,
  MobilePersona,
  ReasoningEffort,
} from '@mobile-core/index';
import { useMobileCore } from '../providers/MobileCoreProvider';
import { MobileBotAvatar } from './MobileBotAvatar';
import {
  CheckIcon,
  ChevronDownIcon,
  CloseIcon,
  FileIcon,
  PlusIcon,
  SendIcon,
  StopIcon,
} from './MobileIcons';

export interface PowerComposerSendPayload {
  text: string;
  model?: string;
  effort: ReasoningEffort;
  planFirst: boolean;
  steer?: boolean;
}

export const PowerComposer: React.FC<{
  draftKey: string;
  placeholder?: string;
  isRunning?: boolean;
  canStop?: boolean;
  onStop?: () => void;
  onSend: (payload: PowerComposerSendPayload) => Promise<void>;
  mentionBots?: MobilePersona[];
  mentionFiles?: MobileFileEntry[];
  externalInsertText?: string | null;
  onConsumedExternalInsert?: () => void;
}> = ({
  draftKey,
  placeholder = 'Ask anything…',
  isRunning = false,
  canStop = false,
  onStop,
  onSend,
  mentionBots = [],
  mentionFiles = [],
  externalInsertText,
  onConsumedExternalInsert,
}) => {
  const { core, showToast } = useMobileCore();
  const initial = core.drafts.read(draftKey);
  const [text, setText] = useState(initial.text);
  const [planFirst, setPlanFirst] = useState(initial.planFirst);
  const [focused, setFocused] = useState(false);
  const [sending, setSending] = useState(false);

  const [models, setModels] = useState<MobileModelOption[]>([]);
  const [selectedModel, setSelectedModel] = useState<string>('');
  const [effort, setEffort] = useState<ReasoningEffort>('medium');

  const [optionsOpen, setOptionsOpen] = useState(false);
  const [addSheetOpen, setAddSheetOpen] = useState(false);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const saved = core.drafts.read(draftKey);
    setText(saved.text);
    setPlanFirst(saved.planFirst);
  }, [core.drafts, draftKey]);

  useEffect(() => {
    if (!externalInsertText) return;
    setText((prev) => {
      const next = prev.trim() ? `${prev.trim()}\n${externalInsertText}` : externalInsertText;
      core.drafts.saveDebounced(draftKey, { text: next, planFirst, mentions: [] });
      return next;
    });
    setFocused(true);
    onConsumedExternalInsert?.();
  }, [core.drafts, draftKey, externalInsertText, onConsumedExternalInsert, planFirst]);

  useEffect(() => {
    void core.sessions.listModelCatalog().then(setModels);
  }, [core.sessions]);

  const clearDraft = () => {
    setText('');
    setMentionQuery(null);
    core.drafts.saveDebounced(draftKey, { text: '', planFirst, mentions: [] });
  };

  const handleTextChange = (val: string) => {
    setText(val);
    core.drafts.saveDebounced(draftKey, { text: val, planFirst, mentions: [] });
    const atMatch = val.match(/(?:^|\s)@([a-zA-Z0-9_./-]*)$/);
    setMentionQuery(atMatch ? atMatch[1].toLowerCase() : null);
  };

  const insertMention = (token: string) => {
    const next = text.replace(/(?:^|\s)@[a-zA-Z0-9_./-]*$/, (m) =>
      m.startsWith(' ') ? ` @${token} ` : `@${token} `,
    );
    setText(next);
    setMentionQuery(null);
    core.drafts.saveDebounced(draftKey, { text: next, planFirst, mentions: [] });
    textareaRef.current?.focus();
  };

  const submit = async (steer = false) => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setSending(true);
    core.drafts.beginSend(draftKey);
    setText('');
    setMentionQuery(null);
    try {
      await onSend({
        text: trimmed,
        model: selectedModel || undefined,
        effort,
        planFirst,
        steer,
      });
      core.drafts.confirmSend(draftKey);
    } catch (e) {
      const restored = core.drafts.rollbackFailedSend(draftKey);
      if (restored) setText(restored.text);
      showToast(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  };

  const expanded = focused || text.trim().length > 0 || planFirst || optionsOpen || addSheetOpen;
  const activeModelLabel = selectedModel
    ? models.find((m) => m.id === selectedModel)?.label || selectedModel
    : 'Auto Model';

  const matchingBots =
    mentionQuery !== null
      ? mentionBots
          .filter(
            (b) =>
              b.id.toLowerCase().includes(mentionQuery) ||
              b.name.toLowerCase().includes(mentionQuery),
          )
          .slice(0, 4)
      : [];
  const matchingFiles =
    mentionQuery !== null
      ? mentionFiles.filter((f) => !f.isDir && f.path.toLowerCase().includes(mentionQuery)).slice(0, 5)
      : [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flexShrink: 0 }}>
      {/* Floating @Mention Autocomplete */}
      {mentionQuery !== null && (matchingBots.length > 0 || matchingFiles.length > 0) && (
        <div className="mob-group" style={{ maxHeight: 196, overflowY: 'auto' }}>
          {matchingBots.map((b) => (
            <button
              key={b.id}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insertMention(b.id)}
              className="mob-row"
              style={{ minHeight: 42, padding: '7px 11px' }}
            >
              <MobileBotAvatar botId={b.id} remoteAvatar={b.avatar} size={22} />
              <span style={{ fontSize: 13, fontWeight: 600 }}>{b.name}</span>
              <span className="mob-mono" style={{ fontSize: 11, color: 'var(--fg-muted)' }}>
                @{b.id}
              </span>
            </button>
          ))}
          {matchingFiles.map((f) => (
            <button
              key={f.path}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insertMention(f.path)}
              className="mob-row"
              style={{ minHeight: 42, padding: '7px 11px' }}
            >
              <FileIcon size={15} color="var(--accent)" />
              <span
                className="mob-mono"
                style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
              >
                {f.path}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Single-Textarea Auto-Grow Composer (Never drops mobile keyboard on focus) */}
      <div
        ref={frameRef}
        style={{
          background: 'var(--surface-1)',
          border: `1px solid ${focused ? 'var(--accent)' : 'var(--border-default)'}`,
          boxShadow: focused ? '0 0 0 3px var(--accent-soft)' : undefined,
          borderRadius: expanded ? 18 : 24,
          padding: expanded ? '10px 11px 8px' : '6px 8px',
          display: 'flex',
          flexDirection: expanded ? 'column' : 'row',
          alignItems: expanded ? 'stretch' : 'center',
          gap: 8,
          transition: 'border-radius 150ms ease, box-shadow 150ms ease, border-color 150ms ease',
        }}
      >
        {!expanded && (
          <button
            type="button"
            aria-label="Add context or options"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setAddSheetOpen(true)}
            className="mob-btn"
            style={{ minHeight: 38, width: 38, borderRadius: 999, padding: 0, flexShrink: 0 }}
          >
            <PlusIcon size={16} />
          </button>
        )}

        <textarea
          ref={textareaRef}
          rows={expanded ? Math.min(7, Math.max(2, text.split('\n').length)) : 1}
          value={text}
          onFocus={() => setFocused(true)}
          onBlur={(e) => {
            if (frameRef.current?.contains(e.relatedTarget as Node)) return;
            if (!text.trim() && !planFirst) setFocused(false);
          }}
          onChange={(e) => handleTextChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            const finePointer =
              typeof window !== 'undefined' &&
              Boolean(window.matchMedia?.('(pointer: fine)').matches);
            if (
              e.key === 'Enter' &&
              (e.metaKey || e.ctrlKey || (!e.shiftKey && finePointer))
            ) {
              e.preventDefault();
              void submit(isRunning);
            }
          }}
          placeholder={placeholder}
          style={{
            flex: 1,
            width: '100%',
            resize: 'none',
            border: 0,
            background: 'transparent',
            outline: 'none',
            fontSize: 16,
            lineHeight: 1.42,
            color: 'var(--fg-editor)',
            maxHeight: 164,
            padding: expanded ? '0 2px' : '6px 2px',
          }}
        />

        {!expanded ? (
          isRunning && canStop && onStop ? (
            <button
              type="button"
              aria-label="Stop active run"
              onClick={onStop}
              className="mob-btn mob-btn-danger"
              style={{ minHeight: 38, width: 38, borderRadius: 999, padding: 0, flexShrink: 0 }}
            >
              <StopIcon size={14} />
            </button>
          ) : (
            <button
              type="button"
              aria-label="Expand composer"
              onClick={() => {
                setFocused(true);
                textareaRef.current?.focus();
              }}
              className="mob-btn mob-btn-primary"
              style={{ minHeight: 38, width: 38, borderRadius: 999, padding: 0, opacity: 0.6, flexShrink: 0 }}
            >
              <SendIcon size={15} />
            </button>
          )
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, overflowX: 'auto' }}>
              <button
                type="button"
                aria-label="Add context"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setAddSheetOpen(true)}
                className="mob-btn"
                style={{ minHeight: 38, width: 38, borderRadius: 999, padding: 0, flexShrink: 0 }}
              >
                <PlusIcon size={16} />
              </button>

              <button
                type="button"
                aria-label="Model and chat options"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setOptionsOpen(true)}
                className="mob-pill"
                style={{ minHeight: 36, padding: '0 11px', background: 'var(--surface-2)' }}
              >
                <span style={{ maxWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {activeModelLabel}
                </span>
                {effort !== 'medium' && (
                  <span style={{ fontSize: 10.5, color: 'var(--fg-muted)', textTransform: 'capitalize' }}>
                    · {effort}
                  </span>
                )}
                <ChevronDownIcon size={13} />
              </button>

              {planFirst && (
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setPlanFirst(false)}
                  className="mob-pill"
                  style={{
                    minHeight: 36,
                    borderColor: 'var(--accent)',
                    color: 'var(--accent)',
                    background: 'var(--accent-soft)',
                  }}
                >
                  <span>Plan</span>
                  <CloseIcon size={12} />
                </button>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
              {isRunning && canStop && onStop && !text.trim() && (
                <button
                  type="button"
                  aria-label="Stop active run"
                  onClick={onStop}
                  className="mob-btn mob-btn-danger"
                  style={{ minHeight: 38, width: 38, borderRadius: 999, padding: 0 }}
                >
                  <StopIcon size={14} />
                </button>
              )}
              {isRunning && text.trim() ? (
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => void submit(true)}
                  className="mob-btn mob-btn-primary"
                  style={{ minHeight: 38, borderRadius: 999, padding: '0 13px', fontSize: 12.5 }}
                >
                  Steer
                </button>
              ) : (
                <button
                  type="button"
                  aria-label="Send message"
                  disabled={sending || !text.trim()}
                  onClick={() => void submit(false)}
                  className="mob-btn mob-btn-primary"
                  style={{ minHeight: 38, width: 38, borderRadius: 999, padding: 0 }}
                >
                  <SendIcon size={16} />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Add Context & Mode Sheet */}
      {addSheetOpen && (
        <div className="mob-sheet-backdrop" onClick={() => setAddSheetOpen(false)}>
          <div
            className="mob-sheet"
            onClick={(e) => e.stopPropagation()}
            style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
          >
            <div className="mob-grabber" />
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 16, fontWeight: 700 }}>Add to Message</span>
              <button
                type="button"
                aria-label="Close add context"
                onClick={() => setAddSheetOpen(false)}
                className="mob-btn"
                style={{ minHeight: 36, width: 36, padding: 0 }}
              >
                <CloseIcon size={15} />
              </button>
            </div>
            <div className="mob-group">
              <button
                type="button"
                onClick={() => {
                  setAddSheetOpen(false);
                  setFocused(true);
                  handleTextChange(`${text}${text.endsWith(' ') || !text ? '' : ' '}@`);
                  textareaRef.current?.focus();
                }}
                className="mob-row"
              >
                <span style={{ fontSize: 14, fontWeight: 550 }}>@ Mention Workspace File or Bot</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = !planFirst;
                  setPlanFirst(next);
                  core.drafts.saveDebounced(draftKey, { text, planFirst: next, mentions: [] });
                  setAddSheetOpen(false);
                }}
                className="mob-row"
                style={{ justifyContent: 'space-between' }}
              >
                <span style={{ fontSize: 14, fontWeight: 550 }}>Plan First Before Edits</span>
                {planFirst && <CheckIcon size={16} color="var(--accent)" />}
              </button>
              {text.trim().length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    clearDraft();
                    setAddSheetOpen(false);
                  }}
                  className="mob-row"
                  style={{ color: 'var(--task-failed)' }}
                >
                  <span style={{ fontSize: 14, fontWeight: 600 }}>Clear Draft</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Chat Options Sheet */}
      {optionsOpen && (
        <div className="mob-sheet-backdrop" onClick={() => setOptionsOpen(false)}>
          <div
            className="mob-sheet"
            onClick={(e) => e.stopPropagation()}
            style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
          >
            <div className="mob-grabber" />
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 16, fontWeight: 700 }}>Chat Options</span>
              <button
                type="button"
                aria-label="Close chat options"
                onClick={() => setOptionsOpen(false)}
                className="mob-btn"
                style={{ minHeight: 36, width: 36, padding: 0 }}
              >
                <CloseIcon size={15} />
              </button>
            </div>

            <div>
              <div className="mob-section-label" style={{ marginBottom: 6 }}>
                Reasoning Effort
              </div>
              <div className="mob-segmented" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
                {(['low', 'medium', 'high'] as const).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    className="mob-seg-btn"
                    data-active={effort === lvl}
                    style={{ textTransform: 'capitalize' }}
                    onClick={() => setEffort(lvl)}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="mob-section-label" style={{ marginBottom: 6 }}>
                Model
              </div>
              <div className="mob-group" style={{ maxHeight: 240, overflowY: 'auto' }}>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedModel('');
                    setOptionsOpen(false);
                  }}
                  className="mob-row"
                  style={{ justifyContent: 'space-between', minHeight: 44 }}
                >
                  <span style={{ fontSize: 13.5, fontWeight: selectedModel === '' ? 650 : 500 }}>
                    Auto (Host Default)
                  </span>
                  {selectedModel === '' && <CheckIcon size={15} color="var(--accent)" />}
                </button>
                {models.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setSelectedModel(m.id);
                      setOptionsOpen(false);
                    }}
                    className="mob-row"
                    style={{ justifyContent: 'space-between', minHeight: 44 }}
                  >
                    <span
                      style={{
                        fontSize: 13.5,
                        fontWeight: selectedModel === m.id ? 650 : 500,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {m.label}
                    </span>
                    {selectedModel === m.id && <CheckIcon size={15} color="var(--accent)" />}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
