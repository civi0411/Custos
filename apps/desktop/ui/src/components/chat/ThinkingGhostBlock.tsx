import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Sparkles } from 'lucide-react';

export interface SplitThinkingResult {
  thinking: string | null;
  isThinkingOpen: boolean;
  answer: string;
}

/** Splits inline `<think>...</think>` blocks (including active unclosed streams) from visible text. */
export function splitInlineThinking(raw: string): SplitThinkingResult {
  if (!raw) return { thinking: null, isThinkingOpen: false, answer: '' };
  const openIdx = raw.indexOf('<think>');
  if (openIdx === -1) return { thinking: null, isThinkingOpen: false, answer: raw };

  const afterOpen = raw.slice(openIdx + '<think>'.length);
  const closeIdx = afterOpen.indexOf('</think>');
  if (closeIdx === -1) {
    return {
      thinking: afterOpen.trim(),
      isThinkingOpen: true,
      answer: raw.slice(0, openIdx).trim(),
    };
  }
  const thinking = afterOpen.slice(0, closeIdx).trim();
  const answer = `${raw.slice(0, openIdx)}${afterOpen.slice(closeIdx + '</think>'.length)}`.trim();
  return { thinking: thinking || null, isThinkingOpen: false, answer };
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
