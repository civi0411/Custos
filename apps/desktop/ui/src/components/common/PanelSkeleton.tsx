import React from 'react';

export const PanelSkeleton: React.FC<{ label?: string }> = ({ label = 'Loading panel…' }) => (
  <div
    role="status"
    aria-label={label}
    className="flex flex-1 flex-col gap-3 p-4 min-h-[120px] bg-canvas"
  >
    <div className="h-4 w-40 rounded-md bg-surface-2 motion-safe:animate-pulse" />
    <div className="h-24 w-full rounded-lg bg-surface-1 border border-border-subtle motion-safe:animate-pulse" />
    <div className="h-16 w-3/4 rounded-lg bg-surface-1 border border-border-subtle motion-safe:animate-pulse" />
  </div>
);
