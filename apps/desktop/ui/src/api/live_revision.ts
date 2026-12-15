/**
 * Monotonic live revision fence (bounded LRU 256) preventing stale in-flight
 * HTTP/RPC fetches from overwriting newer SSE `GlobalDaemonEvent` state updates.
 */
const MAX_LIVE_REVISIONS = 256;
const liveRevisions = new Map<string, number>();

export function markLiveRevision(resourceKey: string): number {
  const next = (liveRevisions.get(resourceKey) ?? 0) + 1;
  if (liveRevisions.has(resourceKey)) {
    liveRevisions.delete(resourceKey);
  }
  liveRevisions.set(resourceKey, next);
  if (liveRevisions.size > MAX_LIVE_REVISIONS) {
    const oldest = liveRevisions.keys().next().value;
    if (oldest !== undefined) liveRevisions.delete(oldest);
  }
  return next;
}

export function captureLiveRevision(resourceKey: string): number {
  return liveRevisions.get(resourceKey) ?? 0;
}

export function isStaleFetch(resourceKey: string, capturedRevision: number): boolean {
  return (liveRevisions.get(resourceKey) ?? 0) > capturedRevision;
}

export function clearLiveRevision(resourceKey: string): void {
  liveRevisions.delete(resourceKey);
}
