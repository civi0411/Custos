import React from 'react';
import { Gauge } from 'lucide-react';

export interface MessageTimingPillProps {
  duration?: string;
  badge?: string;
}

export const MessageTimingPill: React.FC<MessageTimingPillProps> = ({ duration, badge }) => {
  if (!duration && (!badge || ['queued', 'running'].includes(badge))) return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-md border border-border-subtle/80 bg-surface-1 px-1.5 py-0.5 font-mono text-[10px] text-fg-subtle tabular-nums">
      <Gauge className="size-2.5 text-fg-subtle" />
      {duration && <span>{duration}</span>}
      {duration && badge && !['queued', 'running'].includes(badge) && <span>·</span>}
      {badge && !['queued', 'running'].includes(badge) && <span>{badge}</span>}
    </span>
  );
};
