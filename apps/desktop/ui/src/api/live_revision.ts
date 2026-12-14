/**
 * Monotonic live revision fence preventing stale in-flight HTTP/RPC fetches
 * from overwriting newer SSE `GlobalDaemonEvent` state updates.
 */
const liveRevisions = new Map<string, number>();

export function markLiveRevision(resourceKey: string): number {
  const next = (liveRevisions.get(resourceKey) ?? 0) + 1;
  liveRevisions.set(resourceKey, next);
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
