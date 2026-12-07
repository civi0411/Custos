import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export function isMacOS(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.userAgent || navigator.platform || '');
}

export function isWindows(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Win/i.test(navigator.userAgent || navigator.platform || '');
}

export function isLinux(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Linux/i.test(navigator.userAgent || navigator.platform || '') && !/Android/i.test(navigator.userAgent || '');
}

export type PlatformOS = 'macos' | 'windows' | 'linux';

export function getPlatformOS(): PlatformOS {
  if (isMacOS()) return 'macos';
  if (isWindows()) return 'windows';
  return 'linux';
}

/** True when the OS primary shortcut modifier is pressed (⌘ without Ctrl on macOS; Ctrl without Super on Windows/Linux). */
export function isPrimaryMod(e: Pick<KeyboardEvent, 'metaKey' | 'ctrlKey'>): boolean {
  return isMacOS() ? Boolean(e.metaKey && !e.ctrlKey) : Boolean(e.ctrlKey && !e.metaKey);
}

/** True when keyboard focus is inside an interactive xterm terminal buffer. */
export function isTerminalTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return Boolean(el?.closest?.('.xterm'));
}

/** True when keyboard focus is inside an editable field or xterm terminal buffer. */
export function isEditableOrTerminalTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return Boolean(
    el.tagName === 'INPUT' ||
    el.tagName === 'TEXTAREA' ||
    el.tagName === 'SELECT' ||
    el.isContentEditable ||
    el.closest?.('.xterm')
  );
}

export interface KeyCombo {
  ctrlOrCmd?: boolean;
  ctrl?: boolean;
  shift?: boolean;
  alt?: boolean;
  key: string;
}

export function formatKeyCombo(combo: KeyCombo): string {
  const mac = isMacOS();
  const parts: string[] = [];

  if (combo.ctrl) {
    parts.push(mac ? '⌃' : 'Ctrl');
  }
  if (combo.ctrlOrCmd) {
    parts.push(mac ? '⌘' : 'Ctrl');
  }
  if (combo.alt) {
    parts.push(mac ? '⌥' : 'Alt');
  }
  if (combo.shift) {
    parts.push(mac ? '⇧' : 'Shift');
  }
  parts.push(combo.key);

  return mac ? parts.join('') : parts.join('+');
}

export function getErrorMessage(err: unknown, fallback = 'Unexpected error'): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'string' && err.trim()) return err;
  if (err && typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string') {
    return (err as { message: string }).message;
  }
  return fallback;
}
