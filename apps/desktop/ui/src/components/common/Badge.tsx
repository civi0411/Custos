import React from 'react';

export type BadgeTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

export interface BadgeProps {
  tone?: BadgeTone;
  className?: string;
  children: React.ReactNode;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: 'bg-surface-2 text-fg-muted border-border-subtle',
  accent: 'bg-accent-subtle text-accent border-accent/30',
  success: 'bg-task-active/12 text-task-active border-task-active/30',
  warning: 'bg-task-blocked/12 text-task-blocked border-task-blocked/30',
  danger: 'bg-task-failed/12 text-task-failed border-task-failed/30',
};

export const Badge: React.FC<BadgeProps> = ({
  tone = 'neutral',
  className = '',
  children,
}) => (
  <span
    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium leading-none shrink-0 ${TONE_CLASSES[tone]} ${className}`}
  >
    {children}
  </span>
);
