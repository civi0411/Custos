import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, ChevronUp, Copy, Replace, Search, WrapText, X } from 'lucide-react';
import { isPrimaryMod } from '@/lib/utils';

interface CodeTextViewerProps {
  content: string;
  path?: string;
  isReadOnly?: boolean;
  onChangeText?: (text: string) => void;
  className?: string;
  language?: string;
  headerSlot?: HTMLElement | null;
}

export const CodeTextViewer: React.FC<CodeTextViewerProps> = ({
  content, isReadOnly = false, onChangeText, className = '', language, headerSlot,
}) => {
  const [wordWrap, setWordWrap] = useState(false);
  const [copied, setCopied] = useState(false);
  const [cursorPos, setCursorPos] = useState({ line: 1, col: 1 });
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [replaceText, setReplaceText] = useState('');
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);

  const gutterRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const findInputRef = useRef<HTMLInputElement>(null);
  const pendingSelectionRef = useRef<{ start: number; end: number } | null>(null);
  const lineCount = useMemo(() => (content ? content.split('\n').length : 1), [content]);

  const computeCursor = useCallback((offset: number, text: string) => {
    const clamped = Math.max(0, Math.min(offset, text.length));
    const before = text.slice(0, clamped);
    setCursorPos({ line: before.split('\n').length, col: clamped - (before.lastIndexOf('\n') + 1) + 1 });
  }, []);

  useLayoutEffect(() => {
    if (pendingSelectionRef.current && textareaRef.current) {
      const { start, end } = pendingSelectionRef.current;
      pendingSelectionRef.current = null;
      textareaRef.current.setSelectionRange(start, end);
      computeCursor(start, content);
    }
  }, [content, computeCursor]);

  const matches = useMemo(() => {
    if (!findQuery) return [] as Array<{ start: number; end: number }>;
    const hay = caseSensitive ? content : content.toLowerCase();
    const needle = caseSensitive ? findQuery : findQuery.toLowerCase();
    const out: Array<{ start: number; end: number }> = [];
    let pos = 0;
    while (needle && pos <= hay.length - needle.length && out.length < 2000) {
      const found = hay.indexOf(needle, pos);
      if (found === -1) break;
      out.push({ start: found, end: found + needle.length });
      pos = found + Math.max(1, needle.length);
    }
    return out;
  }, [content, findQuery, caseSensitive]);

  const safeMatchIdx = matches.length > 0 ? Math.min(activeMatchIdx, matches.length - 1) : 0;

  const scrollTextareaToOffset = useCallback((charOffset: number) => {
    const ta = textareaRef.current;
    if (!ta) return;
    const matchLine = content.slice(0, charOffset).split('\n').length - 1;
    const lh = parseFloat(window.getComputedStyle(ta).lineHeight) || 19.5;
    const nextScroll = Math.max(0, matchLine * lh - ta.clientHeight / 2 + lh);
    ta.scrollTop = nextScroll;
    if (gutterRef.current) gutterRef.current.scrollTop = nextScroll;
  }, [content]);

  const revealMatch = useCallback((idx: number, focusTextarea = false) => {
    if (matches.length === 0) return;
    const wrapped = ((idx % matches.length) + matches.length) % matches.length;
    setActiveMatchIdx(wrapped);
    const match = matches[wrapped];
    scrollTextareaToOffset(match.start);
    const ta = textareaRef.current;
    if (!ta) return;
    if (focusTextarea) ta.focus();
    ta.setSelectionRange(match.start, match.end);
    computeCursor(match.start, content);
  }, [matches, content, computeCursor, scrollTextareaToOffset]);

  useEffect(() => {
    setActiveMatchIdx(0);
    if (findOpen && matches.length > 0) scrollTextareaToOffset(matches[0].start);
  }, [findQuery, caseSensitive]);

  const openFindBar = useCallback(() => {
    const ta = textareaRef.current;
    if (ta && ta.selectionStart !== ta.selectionEnd) {
      const sel = content.slice(ta.selectionStart, ta.selectionEnd);
      if (sel && !sel.includes('\n') && sel.length <= 120) setFindQuery(sel);
    }
    setFindOpen(true);
    window.requestAnimationFrame(() => { findInputRef.current?.focus(); findInputRef.current?.select(); });
  }, [content]);

  const handleReplaceCurrent = () => {
    if (isReadOnly || matches.length === 0 || !onChangeText) return;
    const target = matches[safeMatchIdx];
    const caret = target.start + replaceText.length;
    pendingSelectionRef.current = { start: caret, end: caret };
    onChangeText(content.slice(0, target.start) + replaceText + content.slice(target.end));
  };

  const handleReplaceAll = () => {
    if (isReadOnly || matches.length === 0 || !onChangeText) return;
    let built = '';
    let cursor = 0;
    for (const m of matches) { built += content.slice(cursor, m.start) + replaceText; cursor = m.end; }
    onChangeText(built + content.slice(cursor));
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (isPrimaryMod(e.nativeEvent) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      openFindBar();
      return;
    }
    if (isReadOnly || !onChangeText || e.nativeEvent.isComposing) return;
    const { selectionStart: start, selectionEnd: end } = e.currentTarget;

    if (e.key === 'Tab' && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      if (!e.shiftKey && start === end) {
        pendingSelectionRef.current = { start: start + 2, end: start + 2 };
        onChangeText(content.slice(0, start) + '  ' + content.slice(end));
        return;
      }
      const lineStart = content.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
      const effectiveEnd = end > lineStart && content[end - 1] === '\n' ? end - 1 : end;
      const nlIdx = content.indexOf('\n', effectiveEnd);
      const blockEnd = nlIdx === -1 ? content.length : nlIdx;
      const lines = content.slice(lineStart, blockEnd).split('\n');
      if (!e.shiftKey) {
        pendingSelectionRef.current = { start: start + 2, end: end + lines.length * 2 };
        onChangeText(content.slice(0, lineStart) + lines.map((l) => '  ' + l).join('\n') + content.slice(blockEnd));
      } else {
        let firstRemoved = 0;
        let totalRemoved = 0;
        const transformed = lines.map((l, idx) => {
          const rm = l.startsWith('  ') ? 2 : l.startsWith(' ') || l.startsWith('\t') ? 1 : 0;
          if (idx === 0) firstRemoved = rm;
          totalRemoved += rm;
          return l.slice(rm);
        }).join('\n');
        if (totalRemoved > 0) {
          const nextStart = Math.max(lineStart, start - firstRemoved);
          pendingSelectionRef.current = { start: nextStart, end: Math.max(nextStart, end - totalRemoved) };
          onChangeText(content.slice(0, lineStart) + transformed + content.slice(blockEnd));
        }
      }
      return;
    }

    if (e.key === 'Enter' && !e.shiftKey && !e.altKey && !isPrimaryMod(e.nativeEvent)) {
      e.preventDefault();
      const lineStart = content.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
      const insert = '\n' + (content.slice(lineStart, start).match(/^[ \t]*/)?.[0] ?? '');
      pendingSelectionRef.current = { start: start + insert.length, end: start + insert.length };
      onChangeText(content.slice(0, start) + insert + content.slice(end));
    }
  };

  const toolbarControls = (
    <div className="flex items-center gap-1 shrink-0">
      <span className="hidden xl:inline text-[10.5px] font-mono text-[var(--color-fg-subtle)] mr-1">
        Ln {cursorPos.line}, Col {cursorPos.col}
      </span>
      <button
        type="button"
        aria-pressed={findOpen}
        onClick={() => (findOpen ? setFindOpen(false) : openFindBar())}
        className={`flex h-6 items-center gap-1 px-1.5 rounded text-[11px] transition cursor-pointer ${findOpen ? 'bg-[var(--color-surface-3)] text-[var(--color-editor-fg)]' : 'text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)] hover:bg-[var(--color-surface-2)]'}`}
        title="Find in file (⌘F / Ctrl+F)"
      >
        <Search className="h-3 w-3 shrink-0" />
        <span className="hidden sm:inline">Find</span>
      </button>
      <button
        type="button"
        onClick={() => setWordWrap(!wordWrap)}
        className={`flex h-6 items-center gap-1 px-1.5 rounded text-[11px] transition cursor-pointer ${wordWrap ? 'bg-[var(--color-surface-3)] text-[var(--color-editor-fg)]' : 'text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)]'}`}
        title={wordWrap ? 'Disable Word Wrap' : 'Enable Word Wrap'}
      >
        <WrapText className="h-3 w-3 shrink-0" />
        <span className="hidden sm:inline">Wrap</span>
      </button>
      <button
        type="button"
        onClick={handleCopy}
        className="flex h-6 items-center gap-1 px-1.5 rounded text-[11px] text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)] hover:bg-[var(--color-surface-2)] transition cursor-pointer"
        title="Copy code"
      >
        {copied ? <Check className="h-3.5 w-3.5 text-task-active shrink-0" /> : <Copy className="h-3.5 w-3.5 shrink-0" />}
      </button>
    </div>
  );

  return (
    <div
      onKeyDown={(e) => {
        if (isPrimaryMod(e.nativeEvent) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
          e.preventDefault();
          openFindBar();
        }
      }}
      className={`flex flex-col h-full bg-[var(--color-canvas)] text-[var(--color-editor-fg)] ${className}`}
    >
      {headerSlot ? (
        createPortal(toolbarControls, headerSlot)
      ) : headerSlot === undefined ? (
        <div className="flex h-9 shrink-0 items-center justify-between px-3 border-b border-[var(--color-border-subtle)] bg-[var(--color-surface-1)] text-xs select-none gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {language && (
              <span className="uppercase text-[10px] font-mono font-semibold tracking-wider px-1.5 py-0.5 rounded bg-[var(--color-surface-2)] text-[var(--color-fg-muted)] border border-[var(--color-border-subtle)] shrink-0">
                {language}
              </span>
            )}
            <span className="text-[11px] font-mono text-[var(--color-fg-subtle)] truncate">
              {lineCount.toLocaleString()} lines • {content.length.toLocaleString()} chars
            </span>
          </div>
          {toolbarControls}
        </div>
      ) : null}

      {findOpen && (
        <div className="flex flex-wrap items-center gap-1.5 px-4 py-1.5 border-b border-[var(--color-border-subtle)] bg-[var(--color-surface-1)]/90 text-xs">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2 h-3 w-3 text-[var(--color-fg-subtle)]" />
            <input
              ref={findInputRef}
              type="text"
              value={findQuery}
              onChange={(e) => setFindQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') { e.preventDefault(); setFindOpen(false); textareaRef.current?.focus(); }
                else if (e.key === 'Enter') { e.preventDefault(); revealMatch(e.shiftKey ? safeMatchIdx - 1 : safeMatchIdx + 1, false); }
              }}
              placeholder="Find…"
              aria-label="Find in file"
              className="w-44 rounded border border-border-subtle bg-canvas py-1 pl-6 pr-8 font-mono text-[11px] text-fg-editor outline-none focus:border-border-emphasis"
            />
            <button
              type="button"
              aria-pressed={caseSensitive}
              onClick={() => setCaseSensitive((v) => !v)}
              title="Match Case"
              className={`absolute right-1 rounded px-1 py-0.5 font-mono text-[10px] font-semibold cursor-pointer ${caseSensitive ? 'bg-workbench-accent/20 text-workbench-accent' : 'text-fg-subtle hover:text-fg-editor'}`}
            >
              Aa
            </button>
          </div>
          <span className="font-mono text-[10.5px] text-fg-muted min-w-[48px] text-center">
            {findQuery ? (matches.length > 0 ? `${safeMatchIdx + 1} of ${matches.length}` : '0 of 0') : '—'}
          </span>
          <button type="button" disabled={matches.length === 0} onClick={() => revealMatch(safeMatchIdx - 1, true)} title="Previous match (Shift+Enter)" aria-label="Previous match" className="rounded border border-border-subtle bg-surface-2 p-1 text-fg-muted hover:text-fg-editor disabled:opacity-40 cursor-pointer">
            <ChevronUp className="h-3 w-3" />
          </button>
          <button type="button" disabled={matches.length === 0} onClick={() => revealMatch(safeMatchIdx + 1, true)} title="Next match (Enter)" aria-label="Next match" className="rounded border border-border-subtle bg-surface-2 p-1 text-fg-muted hover:text-fg-editor disabled:opacity-40 cursor-pointer">
            <ChevronDown className="h-3 w-3" />
          </button>
          {!isReadOnly && onChangeText && (
            <>
              <div className="relative flex items-center ml-1">
                <Replace className="pointer-events-none absolute left-2 h-3 w-3 text-[var(--color-fg-subtle)]" />
                <input
                  type="text"
                  value={replaceText}
                  onChange={(e) => setReplaceText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') { e.preventDefault(); setFindOpen(false); textareaRef.current?.focus(); }
                    else if (e.key === 'Enter') { e.preventDefault(); handleReplaceCurrent(); }
                  }}
                  placeholder="Replace…"
                  aria-label="Replace text"
                  className="w-40 rounded border border-border-subtle bg-canvas py-1 pl-6 pr-2 font-mono text-[11px] text-fg-editor outline-none focus:border-border-emphasis"
                />
              </div>
              <button type="button" disabled={matches.length === 0} onClick={handleReplaceCurrent} className="rounded border border-border-subtle bg-surface-2 px-2 py-1 text-[10.5px] font-medium text-fg-muted hover:text-fg-editor disabled:opacity-40 cursor-pointer">Replace</button>
              <button type="button" disabled={matches.length === 0} onClick={handleReplaceAll} className="rounded border border-border-subtle bg-surface-2 px-2 py-1 text-[10.5px] font-medium text-fg-muted hover:text-fg-editor disabled:opacity-40 cursor-pointer">Replace All</button>
            </>
          )}
          <button type="button" onClick={() => { setFindOpen(false); textareaRef.current?.focus(); }} aria-label="Close find bar" className="ml-auto rounded p-1 text-fg-subtle hover:text-fg-editor cursor-pointer">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="flex-1 relative overflow-hidden flex">
        <div ref={gutterRef} className="select-none bg-[var(--color-surface-1)]/40 border-r border-[var(--color-border-subtle)]/60 py-4 px-2 text-right font-mono text-xs text-[var(--color-fg-subtle)] opacity-60 overflow-hidden shrink-0 min-w-[42px]">
          {Array.from({ length: Math.min(lineCount, 5000) }).map((_, i) => (
            <div key={i} className="leading-relaxed">{i + 1}</div>
          ))}
        </div>
        <textarea
          ref={textareaRef}
          value={content}
          readOnly={isReadOnly}
          onChange={(e) => { onChangeText?.(e.target.value); computeCursor(e.target.selectionStart, e.target.value); }}
          onScroll={(e) => { if (gutterRef.current) gutterRef.current.scrollTop = e.currentTarget.scrollTop; }}
          onKeyDown={handleTextareaKeyDown}
          onSelect={(e) => computeCursor(e.currentTarget.selectionStart, content)}
          onClick={(e) => computeCursor(e.currentTarget.selectionStart, content)}
          onKeyUp={(e) => computeCursor(e.currentTarget.selectionStart, content)}
          wrap={wordWrap ? 'soft' : 'off'}
          spellCheck={false}
          className={`flex-1 w-full h-full resize-none bg-[var(--color-canvas)] p-4 font-mono text-xs leading-relaxed text-[var(--color-editor-fg)] focus:outline-none selection:bg-surface-2 ${wordWrap ? 'whitespace-pre-wrap' : 'whitespace-pre overflow-x-auto'}`}
        />
      </div>
    </div>
  );
};
