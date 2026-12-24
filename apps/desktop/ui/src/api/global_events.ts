import { markLiveRevision } from './live_revision';

export type GlobalDaemonEvent =
  | { type: 'hook_permission_requested'; request_id: string; tool_name: string; session_id?: string | null }
  | { type: 'hook_permission_resolved'; request_id: string; allow: boolean }
  | { type: 'automation_job_dispatched'; job_id: string; task_id: string }
  | { type: 'persona_item_updated'; persona_id: string; item_id: string; bucket: string }
  | { type: 'persona_room_message_added'; persona_id: string; room_id: string; message_id: string }
  | { type: 'outbox_updated'; id: string; status: string }
  | { type: 'memory_proposal_resolved'; proposal_id: string; accept: boolean }
  | { type: 'grant_updated'; id: string; action: 'created' | 'revoked' | string }
  | { type: 'harness_registry_updated'; harness_id: string; connected: boolean }
  | { type: 'run_updated'; run_id: string; task_id: string; status: string }
  | { type: 'blackboard_updated'; artifact_id?: string; task_id?: string | null; room_id?: string | null; kind?: string }
  | { type: 'terminal_output_ready'; session_id?: string; next_seq?: number; is_eof?: boolean }
  | { type: 'domain_data_updated'; workbench_id: string; topic: string; workspace_id?: string | null; task_id?: string | null; actor?: string | null }
  | {
      type: 'present_workbench_surface';
      workbench_id: string;
      tab: string;
      resource_id?: string | null;
      url?: string | null;
      title?: string | null;
      placement: 'replace' | 'split_right' | string;
      session_id?: string | null;
      actor?: string | null;
    }
  | { type: 'lagged' };

type GlobalEventListener = (event: GlobalDaemonEvent) => void;

const listeners = new Set<GlobalEventListener>();
let activeSource: EventSource | null = null;
let reconnectTimer: number | null = null;
let connecting = false;
let wasDisconnected = false;

async function ensureConnected(
  resolveHttpEndpoint: () => Promise<string>,
  resolveIpcToken?: () => Promise<string | null>
) {
  if (activeSource || connecting || listeners.size === 0 || typeof EventSource === 'undefined') return;
  connecting = true;
  try {
    const [base, token] = await Promise.all([
      resolveHttpEndpoint(),
      resolveIpcToken ? resolveIpcToken().catch(() => null) : Promise.resolve(null),
    ]);
    if (listeners.size === 0) return;
    const url = token
      ? `${base}/api/events/global?token=${encodeURIComponent(token)}`
      : `${base}/api/events/global`;
    const es = new EventSource(url);
    const dispatch = (parsed: GlobalDaemonEvent) => {
      if (parsed.type === 'run_updated') {
        markLiveRevision(`run:${parsed.run_id}`);
        markLiveRevision(`task:${parsed.task_id}`);
      } else if (parsed.type === 'blackboard_updated' && parsed.artifact_id) {
        markLiveRevision(`artifact:${parsed.artifact_id}`);
      } else if (parsed.type === 'domain_data_updated') {
        markLiveRevision(`domain:${parsed.workbench_id}:${parsed.topic}`);
      } else if (parsed.type === 'persona_item_updated') {
        markLiveRevision(`persona:${parsed.persona_id}`);
      }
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
    es.onopen = () => {
      if (wasDisconnected) {
        wasDisconnected = false;
        dispatch({ type: 'lagged' });
      }
    };
    es.addEventListener('daemon', handleEvent as EventListener);
    es.addEventListener('lagged', (() => dispatch({ type: 'lagged' })) as EventListener);
    es.onmessage = handleEvent;
    es.onerror = () => {
      wasDisconnected = true;
      es.close();
      if (activeSource === es) activeSource = null;
      if (listeners.size > 0 && reconnectTimer === null) {
        reconnectTimer = window.setTimeout(() => {
          reconnectTimer = null;
          void ensureConnected(resolveHttpEndpoint, resolveIpcToken);
        }, 3000);
      }
    };
    activeSource = es;
  } catch {
    // Invalidate snapshots once the first connection after an offline start opens.
    wasDisconnected = true;
    if (listeners.size > 0 && reconnectTimer === null) {
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        void ensureConnected(resolveHttpEndpoint, resolveIpcToken);
      }, 3000);
    }
  } finally {
    connecting = false;
  }
}

export function subscribeGlobalDaemonEvents(
  resolveHttpEndpoint: () => Promise<string>,
  listener: GlobalEventListener,
  resolveIpcToken?: () => Promise<string | null>
): () => void {
  listeners.add(listener);
  void ensureConnected(resolveHttpEndpoint, resolveIpcToken);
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
