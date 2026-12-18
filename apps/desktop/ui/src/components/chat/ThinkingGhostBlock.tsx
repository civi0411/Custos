import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Sparkles } from 'lucide-react';

export interface SplitThinkingResult {
  thinking: string | null;
  isThinkingOpen: boolean;
  answer: string;
}

/** Splits all inline `<think>...</think>` blocks (including active unclosed streams) from visible text. */
export function splitInlineThinking(raw: string): SplitThinkingResult {
  if (!raw) return { thinking: null, isThinkingOpen: false, answer: '' };
  if (!raw.includes('<think>')) return { thinking: null, isThinkingOpen: false, answer: raw };

  const thoughts: string[] = [];
  const answerParts: string[] = [];
  let cursor = 0;
  let isThinkingOpen = false;

  while (cursor < raw.length) {
    const openIdx = raw.indexOf('<think>', cursor);
    if (openIdx === -1) {
      answerParts.push(raw.slice(cursor));
      break;
    }
    answerParts.push(raw.slice(cursor, openIdx));
    const afterOpen = openIdx + '<think>'.length;
    const closeIdx = raw.indexOf('</think>', afterOpen);
    if (closeIdx === -1) {
      const rest = raw.slice(afterOpen).trim();
      if (rest) thoughts.push(rest);
      isThinkingOpen = true;
      break;
    }
    const block = raw.slice(afterOpen, closeIdx).trim();
    if (block) thoughts.push(block);
    cursor = closeIdx + '</think>'.length;
  }

  return {
    thinking: thoughts.length > 0 ? thoughts.join('\n\n') : null,
    isThinkingOpen,
    answer: answerParts.join('').trim(),
  };
}

export const ThinkingGhostBlock: React.FC<{
  thinking: string;
  isStreaming: boolean;
  isActiveThink: boolean;
}> = ({ thinking, isStreaming, isActiveThink }) => {
  const [expanded, setExpanded] = useState(isActiveThink && isStreaming);

  useEffect(() => {
    if (!isActiveThink && expanded && isStreaming) {
      setExpanded(false);
    }
  }, [isActiveThink, expanded, isStreaming]);

  return (
    <div className="mb-2 rounded-xl border border-border-subtle/80 bg-surface-1/60 text-xs">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left text-[11px] font-mono text-fg-muted hover:text-fg-editor cursor-pointer"
      >
        <span className="inline-flex items-center gap-1.5">
          <Sparkles className={`size-3 text-fg-subtle ${isActiveThink && isStreaming ? 'animate-pulse text-workbench-accent' : ''}`} />
          <span>{isActiveThink && isStreaming ? 'Reasoning live…' : 'Reasoning trace'}</span>
        </span>
        {expanded ? <ChevronDown className="size-3.5 text-fg-subtle" /> : <ChevronRight className="size-3.5 text-fg-subtle" />}
      </button>
      {expanded && (
        <div className="px-3 pb-2.5 pt-1 border-t border-border-subtle/60 text-[12px] leading-relaxed text-fg-muted/85 whitespace-pre-wrap max-h-56 overflow-y-auto font-sans">
          {thinking}
        </div>
      )}
    </div>
  );
};
