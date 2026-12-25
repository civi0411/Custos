//! Typed, topic-scoped UI event bus (`src/studio/events/studioBus.ts`, T3.12).
//! Replaces untyped `new CustomEvent('custos:workspace-mutated')` global refetch storms.

export interface StudioEventMap {
  'domain:updated': { topic: string; scopeId?: string; source?: string };
  'layout:morph': { mode: 'calm' | 'split_40_60' | 'pro'; focusTabId?: string };
  'proof:open': { urr: string; title?: string; placement?: 'split' | 'canvas' | 'zen' };
  'toast:show': { message: string; level?: 'info' | 'warning' | 'error' };
}

type StudioListener<K extends keyof StudioEventMap> = (payload: StudioEventMap[K]) => void;

const listeners = new Map<keyof StudioEventMap, Set<StudioListener<any>>>();

export const studioBus = {
  emit<K extends keyof StudioEventMap>(topic: K, payload: StudioEventMap[K]): void {
    const bucket = listeners.get(topic);
    if (!bucket) return;
    for (const fn of bucket) {
      try {
        fn(payload);
      } catch (err) {
        console.error(`[studioBus] listener failed for '${topic}':`, err);
      }
    }
  },

  subscribe<K extends keyof StudioEventMap>(
    topic: K,
    listener: StudioListener<K>,
  ): () => void {
    let bucket = listeners.get(topic);
    if (!bucket) {
      bucket = new Set();
      listeners.set(topic, bucket);
    }
    bucket.add(listener);
    return () => {
      bucket?.delete(listener);
      if (bucket && bucket.size === 0) listeners.delete(topic);
    };
  },

  listenerCount<K extends keyof StudioEventMap>(topic: K): number {
    return listeners.get(topic)?.size ?? 0;
  },
};
