import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { TRANSITION_COLLAPSE } from '@/lib/motion';

export interface CollapsibleSectionProps {
  title: string;
  count?: number;
  defaultOpen?: boolean;
  storageKey?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}

function readStoredOpen(storageKey: string | undefined, fallback: boolean): boolean {
  if (!storageKey || typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (raw === '1') return true;
    if (raw === '0') return false;
  } catch {
    /* ignore storage errors */
  }
  return fallback;
}

/**
 * Canonical flush collapsible section header used across Left Sidebars,
 * Right Companion docks, and Workbench sub-lists.
 */
export const CollapsibleSection: React.FC<CollapsibleSectionProps> = ({
  title,
  count,
  defaultOpen = true,
  storageKey,
  actions,
  children,
  className = '',
  bodyClassName = 'px-1.5 pb-2 space-y-0.5',
}) => {
  const [open, setOpen] = useState<boolean>(() => readStoredOpen(storageKey, defaultOpen));

  useEffect(() => {
    if (!storageKey) return;
    setOpen(readStoredOpen(storageKey, defaultOpen));
  }, [storageKey, defaultOpen]);

  const toggle = () => {
    setOpen((prev) => {
      const next = !prev;
      if (storageKey && typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(storageKey, next ? '1' : '0');
        } catch {
          /* ignore */
        }
      }
      return next;
    });
  };

  return (
    <div className={className}>
      <div className="group flex h-7 items-center gap-1 px-1.5">
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          className="flex flex-1 min-w-0 items-center gap-1.5 text-left text-[11px] font-semibold text-fg-muted hover:text-fg-editor transition cursor-pointer"
        >
          {open ? (
            <ChevronDown className="size-3 shrink-0 text-fg-subtle" />
          ) : (
            <ChevronRight className="size-3 shrink-0 text-fg-subtle" />
          )}
          <span className="truncate">{title}</span>
          {typeof count === 'number' && (
            <span className="font-mono text-[10px] font-normal text-fg-subtle tabular-nums">
              {count}
            </span>
          )}
        </button>
        {actions && (
          <div className="flex items-center gap-0.5 shrink-0 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
            {actions}
          </div>
        )}
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto', transition: TRANSITION_COLLAPSE }}
            exit={{ opacity: 0, height: 0, transition: TRANSITION_COLLAPSE }}
            className={`overflow-hidden ${bodyClassName}`}
          >
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
