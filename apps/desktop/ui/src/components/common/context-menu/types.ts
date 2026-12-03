import type React from 'react';

export interface ContextMenuAction<T = unknown> {
  id: string;
  label: string;
  icon?: React.ElementType;
  shortcut?: string;
  danger?: boolean;
  separatorBefore?: boolean;
  isEnabled?: (ctx: T) => boolean;
  isVisible?: (ctx: T) => boolean;
  execute: (ctx: T) => void | Promise<void>;
}

/** Middle-button guard: blocks browser autoscroll & X11 primary-selection paste. */
export function preventMiddleButtonDefault(e: React.MouseEvent): void {
  if (e.button === 1) {
    e.preventDefault();
  }
}

export abstract class PointerInteractionController<T> {
  protected abstract buildContextActions(item: T): ContextMenuAction<T>[];

  handleMouseDown(e: React.MouseEvent): void {
    preventMiddleButtonDefault(e);
  }

  handleMouseUp(e: React.MouseEvent): void {
    preventMiddleButtonDefault(e);
  }

  handleContextMenu(
    e: React.MouseEvent,
    item: T,
    openMenu: (x: number, y: number, actions: ContextMenuAction<T>[], ctx: T) => void
  ): void {
    e.preventDefault();
    e.stopPropagation();
    const actions = this.buildContextActions(item).filter((a) => !a.isVisible || a.isVisible(item));
    if (actions.length > 0) {
      openMenu(e.clientX, e.clientY, actions, item);
    }
  }
}
