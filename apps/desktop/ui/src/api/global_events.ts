export type GlobalDaemonEvent =
  | { type: 'hook_permission_requested'; request_id: string; tool_name: string; session_id?: string | null }
  | { type: 'hook_permission_resolved'; request_id: string; allow: boolean }
  | { type: 'automation_job_dispatched'; job_id: string; task_id: string }
  | { type: 'persona_item_updated'; persona_id: string; item_id: string; bucket: string }
  | { type: 'persona_room_message_added'; persona_id: string; room_id: string; message_id: string }
  | { type: 'outbox_updated'; id: string; status: string }
  | { type: 'memory_proposal_resolved'; proposal_id: string; accept: boolean }
  | { type: 'grant_updated'; id: string; action: 'created' | 'revoked' | string }
  | { type: 'run_updated'; run_id: string; task_id: string; status: string }
  | { type: 'lagged' };

type GlobalEventListener = (event: GlobalDaemonEvent) => void;

const listeners = new Set<GlobalEventListener>();
let activeSource: EventSource | null = null;
let reconnectTimer: number | null = null;
let connecting = false;

async function ensureConnected(resolveHttpEndpoint: () => Promise<string>) {
  if (activeSource || connecting || listeners.size === 0 || typeof EventSource === 'undefined') return;
  connecting = true;
  try {
    const base = await resolveHttpEndpoint();
    if (listeners.size === 0) return;
    const es = new EventSource(`${base}/api/events/global`);
    const dispatch = (parsed: GlobalDaemonEvent) => {
      for (const fn of listeners) {
        try {
          fn(parsed);
        } catch {
          // Isolate listener errors so other subscribers still receive events
        }
      }
    };
    const handleEvent = (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(String(ev.data)) as GlobalDaemonEvent;
        dispatch(parsed);
      } catch {
        // Ignore malformed SSE heartbeats
      }
    };
    es.addEventListener('daemon', handleEvent as EventListener);
    es.addEventListener('lagged', (() => dispatch({ type: 'lagged' })) as EventListener);
    es.onmessage = handleEvent;
    es.onerror = () => {
      es.close();
      if (activeSource === es) activeSource = null;
      if (listeners.size > 0 && reconnectTimer === null) {
        reconnectTimer = window.setTimeout(() => {
          reconnectTimer = null;
          void ensureConnected(resolveHttpEndpoint);
        }, 3000);
      }
    };
    activeSource = es;
  } catch {
    // Daemon offline; reconnect cleanly when listeners remain active
    if (listeners.size > 0 && reconnectTimer === null) {
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        void ensureConnected(resolveHttpEndpoint);
      }, 3000);
    }
  } finally {
    connecting = false;
  }
}

export function subscribeGlobalDaemonEvents(
  resolveHttpEndpoint: () => Promise<string>,
  listener: GlobalEventListener
): () => void {
  listeners.add(listener);
  void ensureConnected(resolveHttpEndpoint);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (activeSource) {
        activeSource.close();
        activeSource = null;
      }
    }
  };
}
