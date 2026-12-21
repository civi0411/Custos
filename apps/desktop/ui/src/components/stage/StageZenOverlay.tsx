import React, { useEffect } from 'react';
import { useStage } from './StageContext';
import { SovereignStagePanel } from './SovereignStagePanel';

/**
 * Fullscreen Zen overlay for Sovereign Stage (activated on compact viewports or Cmd+Shift+M).
 * Escape exits Zen first without unexpectedly dismissing the docked Right Sidebar behind it.
 */
export const StageZenOverlay: React.FC = () => {
  const { zenOpen, setZenOpen } = useStage();

  useEffect(() => {
    if (!zenOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopImmediatePropagation();
        event.preventDefault();
        setZenOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [setZenOpen, zenOpen]);

  if (!zenOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Sovereign Stage Zen"
    >
      <div className="flex h-full w-full max-w-[1440px] flex-col overflow-hidden rounded-xl border border-border-emphasis bg-surface-0 shadow-2xl">
        <SovereignStagePanel variant="zen" onClose={() => setZenOpen(false)} />
      </div>
    </div>
  );
};
