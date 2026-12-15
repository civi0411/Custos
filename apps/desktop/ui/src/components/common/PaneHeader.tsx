import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { MoreHorizontal } from 'lucide-react';
import { TRANSITION_DISMISS, TRANSITION_MENU } from '@/lib/motion';

export interface PaneOverflowItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  separatorBefore?: boolean;
}

export interface PaneHeaderProps {
  leading?: React.ReactNode;
  controls?: React.ReactNode;
  actions?: React.ReactNode;
  overflow?: PaneOverflowItem[];
  overflowHeader?: React.ReactNode;
  overflowCustomContent?: React.ReactNode;
  density?: 'bar' | 'overlay';
  overlayDimmed?: boolean;
  className?: string;
}

export const PaneHeader: React.FC<PaneHeaderProps> = ({
  leading,
  controls,
  actions,
  overflow,
  overflowHeader,
  overflowCustomContent,
  density = 'bar',
  overlayDimmed = false,
  className = '',
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        triggerRef.current?.focus();
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const items = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') || []);
        if (items.length === 0) return;
        event.preventDefault();
        const idx = items.indexOf(document.activeElement as HTMLButtonElement);
        const next = event.key === 'ArrowDown'
          ? items[(idx + 1) % items.length]
          : items[(idx - 1 + items.length) % items.length];
        next?.focus();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const hasOverflow = Boolean((overflow && overflow.length > 0) || overflowCustomContent);

  const overflowNode = hasOverflow ? (
    <div ref={menuRef} className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        className="wb-icon-button"
        aria-label="More pane options"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        title="More options"
        onClick={() => setMenuOpen((prev) => !prev)}
      >
        <MoreHorizontal size={14} />
      </button>
      <AnimatePresence>
        {menuOpen && (
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0, transition: TRANSITION_MENU }}
            exit={{ opacity: 0, scale: 0.96, y: -2, transition: TRANSITION_DISMISS }}
            role="menu"
            className="pane-floating-menu absolute right-0 top-full z-40 mt-1 w-[min(13rem,calc(100vw-24px))] rounded-xl border border-border-default bg-surface-overlay p-1.5 text-xs shadow-xl space-y-0.5"
          >
          {overflowHeader && (
            <div className="mb-1 border-b border-border-subtle px-2 py-1 text-[10.5px] text-fg-muted">
              {overflowHeader}
            </div>
          )}
          {overflowCustomContent}
          {overflow?.map((item) => (
            <React.Fragment key={item.id}>
              {item.separatorBefore && <div className="my-1 border-t border-border-subtle" />}
              <button
                type="button"
                role="menuitem"
                disabled={item.disabled}
                onClick={() => {
                  setMenuOpen(false);
                  item.onClick();
                }}
                className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left transition disabled:opacity-40 cursor-pointer ${
                  item.danger
                    ? 'text-task-failed hover:bg-task-failed/10'
                    : 'text-fg-editor hover:bg-surface-2'
                }`}
              >
                {item.icon && <span className="shrink-0 opacity-80">{item.icon}</span>}
                <span className="truncate">{item.label}</span>
              </button>
            </React.Fragment>
          ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  ) : null;

  if (density === 'overlay') {
    return (
      <div
        className={`pane-overlay-bar absolute top-2 right-2 z-20 flex max-w-[calc(100%-16px)] items-center gap-0.5 overflow-x-auto no-scrollbar rounded-lg border border-border-subtle bg-surface-overlay/95 px-1.5 py-0.5 shadow-md backdrop-blur-sm transition-opacity ${
          overlayDimmed && !menuOpen
            ? 'opacity-70 hover:opacity-100 focus-within:opacity-100'
            : 'opacity-100'
        } ${className}`}
      >
        {leading}
        {controls}
        {actions}
        {overflowNode}
      </div>
    );
  }

  return (
    <div
      className={`pane-bar flex min-h-9 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border-subtle/75 bg-canvas px-3 py-1 text-xs ${className}`}
    >
      <div className="flex min-w-0 items-center gap-2">{leading}</div>
      {controls && <div className="flex min-w-0 items-center gap-1.5">{controls}</div>}
      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
        {actions}
        {overflowNode}
      </div>
    </div>
  );
};
