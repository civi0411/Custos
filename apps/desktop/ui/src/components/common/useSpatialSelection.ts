import { useCallback, useState } from 'react';
import type React from 'react';
export interface SpatialPinAnchor {
  top: number;
  left: number;
  quote: string;
  sectionLabel?: string;
}

export function useSpatialSelection(minChars = 6) {
  const [pinAnchor, setPinAnchor] = useState<SpatialPinAnchor | null>(null);

  const captureDomSelection = useCallback(
    (container: HTMLElement | null, sectionLabel?: string) => {
      if (typeof window === 'undefined' || !container) return;
      const sel = window.getSelection();
      const quote = sel?.toString().trim() || '';
      if (quote.length < minChars || !sel || sel.rangeCount === 0) {
        setPinAnchor(null);
        return;
      }
      const range = sel.getRangeAt(0);
      if (!container.contains(range.commonAncestorContainer)) {
        setPinAnchor(null);
        return;
      }
      const rect = range.getBoundingClientRect();
      setPinAnchor({
        top: Math.max(12, Math.min(window.innerHeight - 48, rect.bottom + 8)),
        left: Math.max(12, Math.min(window.innerWidth - 260, rect.left)),
        quote,
        sectionLabel,
      });
    },
    [minChars],
  );

  // macOS WKWebView <textarea> selection uses mouseup coords + selectionStart/End
  const captureTextareaSelection = useCallback(
    (e: React.MouseEvent<HTMLTextAreaElement>, sectionLabel?: string) => {
      const el = e.currentTarget;
      const quote = el.value.slice(el.selectionStart, el.selectionEnd).trim();
      if (quote.length < minChars) {
        setPinAnchor(null);
        return;
      }
      const rect = el.getBoundingClientRect();
      setPinAnchor({
        top: Math.min(rect.bottom - 12, Math.max(rect.top + 12, e.clientY + 12)),
        left: Math.min(rect.right - 24, Math.max(rect.left + 12, e.clientX)),
        quote,
        sectionLabel,
      });
    },
    [minChars],
  );

  const captureIframeRectSelection = useCallback(
    (
      iframeEl: HTMLIFrameElement | null,
      rect: { top: number; left: number; width: number; height: number } | undefined,
      quote: string,
      sectionLabel?: string,
    ) => {
      if (!quote || typeof window === 'undefined') return;
      const hostRect = iframeEl?.getBoundingClientRect();
      const rawTop = (hostRect?.top ?? 80) + (rect ? rect.top + rect.height + 8 : 24);
      const rawLeft = (hostRect?.left ?? 80) + (rect ? rect.left : 24);
      setPinAnchor({
        top: Math.max(12, Math.min(window.innerHeight - 48, rawTop)),
        left: Math.max(12, Math.min(window.innerWidth - 280, rawLeft)),
        quote,
        sectionLabel,
      });
    },
    [],
  );

  return {
    pinAnchor,
    setPinAnchor,
    captureDomSelection,
    captureTextareaSelection,
    captureIframeRectSelection,
  };
}
