import type { ContextMenuAction } from './types';

export interface ActiveContextMenuState {
  x: number;
  y: number;
  actions: ContextMenuAction<any>[];
  ctx: unknown;
  returnFocusTo: HTMLElement | null;
}

type Listener = (state: ActiveContextMenuState | null) => void;

class ContextMenuServiceImpl {
  private state: ActiveContextMenuState | null = null;
  private listeners = new Set<Listener>();

  open<T>(x: number, y: number, actions: ContextMenuAction<T>[], ctx: T, returnFocusTo: HTMLElement | null = null): void {
    const visibleActions = actions.filter((action) => {
      try {
        return !action.isVisible || action.isVisible(ctx);
      } catch (error) {
        console.error(`Context menu visibility check failed for "${action.id}"`, error);
        return false;
      }
    });
    if (visibleActions.length === 0) {
      this.closeAll();
      return;
    }
    this.state = { x, y, actions: visibleActions, ctx, returnFocusTo };
    this.emit();
  }

  closeAll(): void {
    if (!this.state) return;
    this.state = null;
    this.emit();
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }
}

export const contextMenuService = new ContextMenuServiceImpl();
