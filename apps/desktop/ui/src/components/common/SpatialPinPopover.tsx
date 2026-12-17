import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Bot, BookmarkPlus, MessageSquarePlus, Pin, Sparkles } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { SPRING_POP, TRANSITION_DISMISS } from '@/lib/motion';
import {
  buildBlackboardPinPayload,
  buildSpatialAskPrompt,
  type SpatialAnchorContext,
} from '@/architecture/spatialPin';

export interface SpatialPinPopoverProps {
  anchor: { top: number; left: number; quote: string; sectionLabel?: string } | null;
  contextBase: Omit<SpatialAnchorContext, 'quote' | 'sectionLabel'>;
  onAskSplit: (draft: string, ctx: SpatialAnchorContext) => void;
  onAskWhy?: (ctx: SpatialAnchorContext) => void;
  onDelegateBot?: (draft: string, ctx: SpatialAnchorContext) => void;
  onPinBlackboard?: (ctx: SpatialAnchorContext) => void;
  extraAction?: {
    label: string;
    onClick: (ctx: SpatialAnchorContext) => void;
  };
  onShowToast?: (msg: string) => void;
  onClose: () => void;
}

export const SpatialPinPopover: React.FC<SpatialPinPopoverProps> = ({
  anchor,
  contextBase,
  onAskSplit,
  onAskWhy,
  onDelegateBot,
  onPinBlackboard,
  extraAction,
  onShowToast,
  onClose,
}) => {
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 12, left: 12 });

  useLayoutEffect(() => {
    if (!anchor) return;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const rect = toolbarRef.current?.getBoundingClientRect();
    const w = rect?.width || 380;
    const h = rect?.height || 44;
    const preferTop = anchor.top + h + 12 > vh ? anchor.top - h - 18 : anchor.top;
    setCoords({
      top: Math.max(12, Math.min(preferTop, vh - h - 12)),
      left: Math.max(12, Math.min(anchor.left, vw - w - 12)),
    });
  }, [anchor, extraAction]);

  useEffect(() => {
    if (!anchor) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose();
    };
    const onPointerDown = (ev: MouseEvent) => {
      if (toolbarRef.current && !toolbarRef.current.contains(ev.target as Node)) onClose();
    };
    const onScroll = () => onClose();
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
    };
  }, [anchor, onClose]);

  const fullCtx: SpatialAnchorContext = {
    ...contextBase,
    quote: (anchor?.quote ?? '').trim(),
    sectionLabel: anchor?.sectionLabel,
  };
  const promptDraft = buildSpatialAskPrompt(fullCtx);

  const handlePin = async () => {
    if (onPinBlackboard) {
      onPinBlackboard(fullCtx);
      onClose();
      return;
    }
    try {
      const payload = buildBlackboardPinPayload(fullCtx);
      await daemonClient.shared.publishBlackboardArtifact({
        kind: payload.kind,
        title: payload.title,
        summary: payload.summary,
        content: payload.content,
      });
      onShowToast?.(`Pinned "${payload.title}" to Blackboard.`);
    } catch (err) {
      onShowToast?.(`Pin failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      onClose();
    }
  };

  return createPortal(
    <AnimatePresence>
      {anchor && anchor.quote.trim() && (
        <motion.div
          ref={toolbarRef}
          role="toolbar"
          aria-label="Spatial Selection Actions"
          initial={{ opacity: 0, scale: 0.95, y: 4 }}
          animate={{ opacity: 1, scale: 1, y: 0, transition: SPRING_POP }}
          exit={{ opacity: 0, scale: 0.95, y: 2, transition: TRANSITION_DISMISS }}
          onMouseDown={(e) => e.preventDefault()}
          style={{ top: coords.top, left: coords.left }}
          className="fixed z-[100] flex max-w-[calc(100vw-24px)] flex-wrap items-center gap-1 rounded-lg border border-border-default bg-surface-1/95 px-1.5 py-1 shadow-xl backdrop-blur"
        >
      <button
        type="button"
        onClick={() => {
          onAskSplit(promptDraft, fullCtx);
          onClose();
        }}
        className="inline-flex items-center gap-1 rounded-md bg-workbench-accent/15 px-2 py-1 text-[10.5px] font-medium text-workbench-accent hover:bg-workbench-accent/25 cursor-pointer"
      >
        <MessageSquarePlus className="size-3" /> Ask Split
      </button>
      {onAskWhy && (
        <button
          type="button"
          onClick={() => {
            onAskWhy(fullCtx);
            onClose();
          }}
          className="inline-flex items-center gap-1 rounded-md border border-workbench-accent/35 bg-surface-2/80 px-2 py-1 text-[10.5px] font-medium text-workbench-accent hover:bg-surface-2 cursor-pointer"
        >
          <Sparkles className="size-3" /> Ask Why
        </button>
      )}
      {onDelegateBot && (
        <button
          type="button"
          onClick={() => {
            onDelegateBot(promptDraft, fullCtx);
            onClose();
          }}
          className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-surface-2/80 px-2 py-1 text-[10.5px] font-medium text-fg-editor hover:bg-surface-2 cursor-pointer"
        >
          <Bot className="size-3" /> @Bot
        </button>
      )}
      <button
        type="button"
        onClick={() => void handlePin()}
        className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-surface-2/80 px-2 py-1 text-[10.5px] font-medium text-fg-editor hover:bg-surface-2 cursor-pointer"
      >
        <Pin className="size-3" /> Pin
      </button>
      {extraAction && (
        <button
          type="button"
          onClick={() => {
            extraAction.onClick(fullCtx);
            onClose();
          }}
          className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-surface-2/80 px-2 py-1 text-[10.5px] font-medium text-fg-editor hover:bg-surface-2 cursor-pointer"
        >
          <BookmarkPlus className="size-3" /> {extraAction.label}
        </button>
      )}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};
