/**
 * Custos Durable Draft Store:
 * - Scoped by workspace/persona/session key
 * - Debounced 250ms writes on keystrokes, immediate clear on send
 * - Flushes immediately on visibilitychange -> hidden
 * - Restores in-flight text automatically if send fails before daemon confirmation
 */

export interface StoredDraftPayload {
  text: string;
  planFirst: boolean;
  mentions: string[];
  updatedAt: number;
}

const PREFIX = 'custos.mobile.draft.v2:';
const DEBOUNCE_MS = 250;

export class DurableDraftStore {
  private readonly memory = new Map<string, StoredDraftPayload>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly inFlight = new Map<string, StoredDraftPayload>();

  constructor() {
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
          this.flushAll();
        }
      });
    }
  }

  read(scopeKey: string): StoredDraftPayload {
    const mem = this.memory.get(scopeKey);
    if (mem) return mem;
    const raw = this.readStorage(PREFIX + scopeKey);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as StoredDraftPayload;
        if (typeof parsed?.text === 'string') {
          this.memory.set(scopeKey, parsed);
          return parsed;
        }
      } catch {
        // Ignore malformed entry
      }
    }
    return { text: '', planFirst: false, mentions: [], updatedAt: 0 };
  }

  saveDebounced(scopeKey: string, payload: Omit<StoredDraftPayload, 'updatedAt'>): void {
    const record: StoredDraftPayload = { ...payload, updatedAt: Date.now() };
    this.memory.set(scopeKey, record);
    const prev = this.timers.get(scopeKey);
    if (prev) clearTimeout(prev);
    this.timers.set(
      scopeKey,
      setTimeout(() => {
        this.timers.delete(scopeKey);
        this.persistNow(scopeKey, record);
      }, DEBOUNCE_MS),
    );
  }

  beginSend(scopeKey: string): StoredDraftPayload {
    const current = this.read(scopeKey);
    this.inFlight.set(scopeKey, current);
    this.clear(scopeKey);
    return current;
  }

  confirmSend(scopeKey: string): void {
    this.inFlight.delete(scopeKey);
  }

  rollbackFailedSend(scopeKey: string): StoredDraftPayload | null {
    const snapshot = this.inFlight.get(scopeKey);
    if (!snapshot) return null;
    this.inFlight.delete(scopeKey);
    const current = this.read(scopeKey);
    // Preserve any new text typed while send was in flight
    const merged: StoredDraftPayload = current.text.trim()
      ? { ...current, text: `${snapshot.text}\n${current.text}` }
      : snapshot;
    this.memory.set(scopeKey, merged);
    this.persistNow(scopeKey, merged);
    return merged;
  }

  clear(scopeKey: string): void {
    const prev = this.timers.get(scopeKey);
    if (prev) {
      clearTimeout(prev);
      this.timers.delete(scopeKey);
    }
    const empty: StoredDraftPayload = { text: '', planFirst: false, mentions: [], updatedAt: Date.now() };
    this.memory.set(scopeKey, empty);
    this.removeStorage(PREFIX + scopeKey);
  }

  flushAll(): void {
    for (const [key, timer] of this.timers.entries()) {
      clearTimeout(timer);
      const val = this.memory.get(key);
      if (val) this.persistNow(key, val);
    }
    this.timers.clear();
  }

  private persistNow(scopeKey: string, record: StoredDraftPayload): void {
    if (!record.text.trim() && !record.planFirst && record.mentions.length === 0) {
      this.removeStorage(PREFIX + scopeKey);
      return;
    }
    this.writeStorage(PREFIX + scopeKey, JSON.stringify(record));
  }

  private readStorage(key: string): string | null {
    try {
      return typeof globalThis !== 'undefined' && globalThis.localStorage
        ? globalThis.localStorage.getItem(key)
        : null;
    } catch {
      return null;
    }
  }

  private writeStorage(key: string, val: string): void {
    try {
      if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
        globalThis.localStorage.setItem(key, val);
      }
    } catch {
      // Quota or private mode
    }
  }

  private removeStorage(key: string): void {
    try {
      if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
        globalThis.localStorage.removeItem(key);
      }
    } catch {
      // Ignore
    }
  }
}
