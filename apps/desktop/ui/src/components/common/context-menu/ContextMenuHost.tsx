import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { useAppContext } from '@/context/AppContext';
import { TRANSITION_DISMISS, TRANSITION_MENU } from '@/lib/motion';
import { contextMenuService, type ActiveContextMenuState } from './ContextMenuService';

export const ContextMenuHost: React.FC = () => {
  const { showToast } = useAppContext();
  const [menu, setMenu] = useState<ActiveContextMenuState | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 });
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => contextMenuService.subscribe(setMenu), []);

  useEffect(() => {
    if (!menu) return;
    const firstEnabledItem = menuRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)');
    if (firstEnabledItem) firstEnabledItem.focus();
    else menuRef.current?.focus();
  }, [menu]);

  useLayoutEffect(() => {
    if (!menu) return;
    const el = menuRef.current;
    const width = el?.offsetWidth ?? 200;
    const height = el?.offsetHeight ?? 240;
    const left = Math.max(8, Math.min(menu.x, window.innerWidth - width - 8));
    const top = Math.max(8, Math.min(menu.y, window.innerHeight - height - 8));
    setPos({ left, top });
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        contextMenuService.closeAll();
      }
    };
    const onClose = () => contextMenuService.closeAll();
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('blur', onClose);
    window.addEventListener('resize', onClose);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('blur', onClose);
      window.removeEventListener('resize', onClose);
    };
  }, [menu]);

  if (typeof document === 'undefined') return null;

  const closeAndRestoreFocus = () => {
    const target = menu?.returnFocusTo;
    contextMenuService.closeAll();
    if (target?.isConnected) window.requestAnimationFrame(() => target.focus());
  };

  const handleMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') || []);
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeAndRestoreFocus();
      return;
    }
    if (!items.length) return;
    const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
    let nextIndex: number | null = null;
    if (event.key === 'ArrowDown') nextIndex = (currentIndex + 1 + items.length) % items.length;
    if (event.key === 'ArrowUp') nextIndex = (currentIndex - 1 + items.length) % items.length;
    if (event.key === 'Home') nextIndex = 0;
    if (event.key === 'End') nextIndex = items.length - 1;
    if (nextIndex !== null) {
      event.preventDefault();
      items[nextIndex]?.focus();
    } else if (event.key === 'Tab') {
      contextMenuService.closeAll();
    }
  };

  return createPortal(
    <AnimatePresence>
      {menu && (
        <motion.div
          ref={menuRef}
          role="menu"
          aria-label="Context menu"
          tabIndex={-1}
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1, transition: TRANSITION_MENU }}
          exit={{ opacity: 0, scale: 0.96, transition: TRANSITION_DISMISS }}
          style={{ left: pos.left, top: pos.top }}
          className="fixed z-[120] min-w-[180px] max-w-[260px] rounded-lg border border-border-subtle bg-surface-1 p-1 shadow-xl text-xs text-fg-editor select-none"
          onContextMenu={(e) => e.preventDefault()}
          onKeyDown={handleMenuKeyDown}
        >
      {menu.actions.map((action, idx) => {
        let disabled = false;
        try {
          disabled = action.isEnabled ? !action.isEnabled(menu.ctx) : false;
        } catch (error) {
          console.error(`Context menu enabled check failed for "${action.id}"`, error);
          disabled = true;
        }
        const Icon = action.icon;
        return (
          <React.Fragment key={action.id}>
            {action.separatorBefore && idx > 0 && (
              <div className="my-1 h-px bg-border-subtle" role="separator" />
            )}
            <button
              type="button"
              role="menuitem"
              disabled={disabled}
              tabIndex={-1}
              onClick={() => {
                if (disabled) return;
                contextMenuService.closeAll();
                void Promise.resolve()
                  .then(() => action.execute(menu.ctx))
                  .then(() => {
                    const target = menu.returnFocusTo;
                    if (target?.isConnected) {
                      window.requestAnimationFrame(() => {
                        if (document.activeElement === document.body && target.isConnected) target.focus();
                      });
                    }
                  })
                  .catch((error: unknown) => {
                    showToast(`Could not ${action.label.toLowerCase()}: ${error instanceof Error ? error.message : String(error)}`);
                    if (menu.returnFocusTo?.isConnected) window.requestAnimationFrame(() => menu.returnFocusTo?.focus());
                  });
              }}
              className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-[11.5px] transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                action.danger
                  ? 'text-task-failed hover:bg-task-failed/10'
                  : 'text-fg-editor hover:bg-surface-2'
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">
                {Icon && <Icon className="size-3.5 shrink-0 opacity-75" />}
                <span className="truncate">{action.label}</span>
              </span>
              {action.shortcut && (
                <span className="shrink-0 font-mono text-[10px] text-fg-subtle">{action.shortcut}</span>
              )}
            </button>
          </React.Fragment>
        );
      })}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};
