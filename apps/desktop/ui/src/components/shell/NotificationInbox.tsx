import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, Bell, CheckCheck, ChevronRight, CircleCheck, Clock3 } from 'lucide-react';
import { ActionIcon } from '@/components/common/ActionIcon';
import { daemonClient } from '@/api/daemon_client';
import type { SupervisionRunRecord } from '@/types/workflow_telemetry';

const NOTIFICATION_STATE_KEY = 'custos.notifications.read-state.v1';
const TERMINAL_RUN_STATUSES = new Set(['success', 'completed', 'succeeded', 'error', 'failed', 'cancelled', 'canceled']);
const SUCCESS_RUN_STATUSES = new Set(['success', 'completed', 'succeeded']);

type NotificationReadState = { initialized: boolean; personaInitialized: boolean; seenIds: string[]; readIds: string[] };
type PersonaInboxItem = {
  id: string;
  bucket: 'needs_you' | 'handled';
  kind: string;
  title: string;
  summary: string;
  persona_id?: string;
  task_id?: string;
  run_id?: string;
  created_at?: string;
  updated_at?: string;
};
type InboxNotification = {
  id: string;
  title: string;
  summary: string;
  source: string;
  timestamp: number;
  succeeded: boolean;
  runId?: string;
  taskId?: string;
  bucket: 'attention' | 'history';
};

function loadNotificationReadState(): NotificationReadState {
  try {
    const value = JSON.parse(localStorage.getItem(NOTIFICATION_STATE_KEY) || 'null');
    if (value && Array.isArray(value.seenIds) && Array.isArray(value.readIds)) {
      return {
        initialized: value.initialized === true,
        personaInitialized: value.personaInitialized === true,
        seenIds: value.seenIds.filter((id: unknown): id is string => typeof id === 'string'),
        readIds: value.readIds.filter((id: unknown): id is string => typeof id === 'string'),
      };
    }
  } catch { }
  return { initialized: false, personaInitialized: false, seenIds: [], readIds: [] };
}

function notificationIdentity(run: SupervisionRunRecord) {
  return `${run.run_id}:${run.status}`;
}

function relativeNotificationTime(timestamp: number) {
  const elapsed = Math.max(0, Date.now() - timestamp);
  if (elapsed < 60_000) return 'Just now';
  if (elapsed < 3_600_000) return `${Math.floor(elapsed / 60_000)}m ago`;
  if (elapsed < 86_400_000) return `${Math.floor(elapsed / 3_600_000)}h ago`;
  return new Date(timestamp).toLocaleDateString();
}

export function NotificationInbox({ onOpen }: { onOpen: () => void }) {
  const navigate = useNavigate();
  const [notificationRuns, setNotificationRuns] = useState<SupervisionRunRecord[]>([]);
  const [personaItems, setPersonaItems] = useState<PersonaInboxItem[]>([]);
  const [notificationReadState, setNotificationReadState] = useState(loadNotificationReadState);
  const [isOpen, setIsOpen] = useState(false);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const panelRef = useRef<HTMLDivElement>(null);
  const requestInFlight = useRef(false);

  const refresh = useCallback(async () => {
    if (requestInFlight.current) return;
    requestInFlight.current = true;
    try {
      const results = await Promise.allSettled([
        daemonClient.listSupervisionRuns({ limit: 50 }),
        daemonClient.personas.listPersonaItems(undefined, 'needs_you', 50),
        daemonClient.personas.listPersonaItems(undefined, 'handled', 50),
      ]);
      if (results[0].status === 'fulfilled') {
        setNotificationRuns((results[0].value.runs || []).filter((run) => TERMINAL_RUN_STATUSES.has(run.status)));
      }
      const needsYouItems = results[1].status === 'fulfilled' ? results[1].value.items || [] : [];
      const handledItems = results[2].status === 'fulfilled' ? results[2].value.items || [] : [];
      const nextPersonaItems = [...needsYouItems, ...handledItems];
      if (results[1].status === 'fulfilled' || results[2].status === 'fulfilled') {
        setPersonaItems((current) => [
          ...(results[1].status === 'fulfilled' ? needsYouItems : current.filter((item) => item.bucket === 'needs_you')),
          ...(results[2].status === 'fulfilled' ? handledItems : current.filter((item) => item.bucket === 'handled')),
        ]);
      }
      const latestIds = [
        ...(results[0].status === 'fulfilled' ? (results[0].value.runs || []).filter((run) => TERMINAL_RUN_STATUSES.has(run.status)).map(notificationIdentity) : []),
        ...nextPersonaItems
          .filter((item) => item.bucket === 'needs_you' || item.run_id || item.task_id)
          .map((item) => `persona:${item.id}`),
      ];
      setNotificationReadState((current) => {
        if (!current.initialized) return {
          ...current,
          initialized: true,
          personaInitialized: results[1].status === 'fulfilled' && results[2].status === 'fulfilled',
          seenIds: latestIds,
          readIds: latestIds,
        };
        const personaBaselineIds = !current.personaInitialized && results[1].status === 'fulfilled' && results[2].status === 'fulfilled'
          ? nextPersonaItems.map((item) => `persona:${item.id}`)
          : [];
        return {
          ...current,
          initialized: true,
          personaInitialized: current.personaInitialized || (results[1].status === 'fulfilled' && results[2].status === 'fulfilled'),
          seenIds: Array.from(new Set([...current.seenIds, ...latestIds])).slice(-500),
          readIds: Array.from(new Set([...current.readIds, ...personaBaselineIds])).slice(-500),
        };
      });
    } catch {
      // Keep the last real records visible when the daemon is temporarily unavailable.
    } finally {
      requestInFlight.current = false;
    }
  }, []);

  useEffect(() => {
    void refresh();
    const unsubscribeGlobal = daemonClient.subscribeGlobalEvents((event) => {
      if (
        event.type === 'persona_item_updated' ||
        event.type === 'hook_permission_requested' ||
        event.type === 'hook_permission_resolved' ||
        event.type === 'automation_job_dispatched'
      ) {
        void refresh();
      }
    });
    const interval = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 30_000);
    const onVisibilityChange = () => {
      if (!document.hidden) void refresh();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      unsubscribeGlobal();
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [refresh]);

  useEffect(() => {
    try {
      localStorage.setItem(NOTIFICATION_STATE_KEY, JSON.stringify(notificationReadState));
    } catch { }
  }, [notificationReadState]);

  useEffect(() => {
    if (!isOpen) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!panelRef.current?.contains(event.target as Node)) setIsOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsidePointer);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePointer);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [isOpen]);

  const canonicalNotifications: InboxNotification[] = personaItems
    .filter((item) => item.bucket === 'needs_you' || (item.kind === 'task_result' && (item.run_id || item.task_id)))
    .map((item) => ({
      id: `persona:${item.id}`,
      title: item.title,
      summary: item.summary,
      source: item.persona_id || 'Agent',
      timestamp: Date.parse(item.updated_at || item.created_at || '') || Date.now(),
      succeeded: item.bucket === 'handled',
      runId: item.run_id,
      taskId: item.task_id,
      bucket: item.bucket === 'handled' ? 'history' : 'attention',
    }));
  const runIdsCoveredByPersona = new Set(canonicalNotifications.map((item) => item.runId).filter((id): id is string => !!id));
  const fallbackRunNotifications: InboxNotification[] = notificationRuns
    .filter((run) => !runIdsCoveredByPersona.has(run.run_id))
    .map((run) => {
      const ok = SUCCESS_RUN_STATUSES.has(run.status);
      return {
        id: notificationIdentity(run),
        title: ok ? 'Run completed' : 'Run ended without success',
        summary: `Run ${run.run_id.slice(0, 8)}`,
        source: run.agent || run.workbench_id || 'Agent',
        timestamp: run.ended_at_ms || run.started_at_ms,
        succeeded: ok,
        runId: run.run_id,
        bucket: ok ? 'history' : 'attention',
      };
    });
  const notifications = [...canonicalNotifications, ...fallbackRunNotifications]
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, 20);
  const unreadCount = notifications.filter((item) => !notificationReadState.readIds.includes(item.id)).length;
  const shownNotifications = filter === 'unread'
    ? notifications.filter((item) => !notificationReadState.readIds.includes(item.id))
    : notifications;

  const markRead = (ids: string[]) => {
    setNotificationReadState((current) => ({
      ...current,
      readIds: Array.from(new Set([...current.readIds, ...ids])).slice(-500),
    }));
  };

  return (
    <div className="relative flex items-center" ref={panelRef}>
      <ActionIcon
        icon={Bell}
        tooltip="Notifications"
        ariaLabel={`Notifications${unreadCount ? `, ${unreadCount} unread` : ''}`}
        ariaPressed={isOpen}
        active={isOpen}
        size="sm"
        onClick={(event) => {
          event.stopPropagation();
          onOpen();
          setIsOpen((open) => !open);
          void refresh();
        }}
      />
      {unreadCount > 0 && (
        <span aria-hidden="true" className="pointer-events-none absolute -right-0.5 -top-0.5 min-w-3.5 rounded-full border border-surface-0 bg-task-blocked px-1 text-center font-mono text-[8px] leading-3 text-white">
          {unreadCount > 99 ? '99+' : unreadCount}
        </span>
      )}
      {isOpen && (
        <section role="dialog" aria-label="Notifications" className="absolute right-0 top-[calc(100%+10px)] z-[100] flex max-h-[min(70vh,520px)] w-[min(380px,calc(100vw-24px))] flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface-1 shadow-2xl">
          <div className="flex items-start justify-between gap-3 border-b border-border-subtle px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-fg-editor">Notifications</h2>
              <p className="mt-0.5 text-[11px] text-fg-muted">Task outcomes and items needing attention</p>
            </div>
            <button type="button" disabled={unreadCount === 0} onClick={() => markRead(notifications.map((item) => item.id))} className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[10px] text-fg-muted hover:bg-surface-2 hover:text-fg-editor disabled:cursor-default disabled:opacity-40">
              <CheckCheck size={12} /> Mark all read
            </button>
          </div>
          <div className="flex gap-1 border-b border-border-subtle px-3 py-2">
            {(['all', 'unread'] as const).map((value) => (
              <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)} className={`rounded-md px-2.5 py-1 text-[10px] font-medium transition ${filter === value ? 'bg-surface-3 text-fg-editor' : 'text-fg-muted hover:bg-surface-2 hover:text-fg-editor'}`}>
                {value === 'all' ? 'All' : `Unread${unreadCount ? ` · ${unreadCount}` : ''}`}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            {shownNotifications.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <CircleCheck className="mx-auto size-5 text-task-done" />
                <p className="mt-2 text-xs font-medium">{filter === 'unread' ? 'You are all caught up' : 'No notifications yet'}</p>
                <p className="mt-1 text-[10px] text-fg-muted">Custos will let you know when meaningful work finishes.</p>
              </div>
            ) : shownNotifications.map((item) => {
              const isUnread = !notificationReadState.readIds.includes(item.id);
              return (
                <button key={item.id} type="button" onClick={() => {
                  markRead([item.id]);
                  setIsOpen(false);
                  if (item.runId) navigate(`/dashboard?scope=all&bucket=${item.bucket}&runId=${encodeURIComponent(item.runId)}`);
                  else if (item.taskId) navigate(`/dashboard?scope=all&bucket=attention&taskId=${encodeURIComponent(item.taskId)}`);
                  else navigate('/studio?view=copilot');
                }} className="group flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left transition hover:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
                  <span className={`mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full ${item.succeeded ? 'bg-task-done/10 text-task-done' : 'bg-task-blocked/10 text-task-blocked'}`}>
                    {item.succeeded ? <CircleCheck size={15} /> : <AlertCircle size={15} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-medium">{item.title}</span>
                      {isUnread && <span className="size-1.5 shrink-0 rounded-full bg-workbench-accent" aria-label="Unread" />}
                    </span>
                    <span className="mt-1 block truncate text-[10px] text-fg-muted">{item.source} · {item.summary || (item.runId ? `Run ${item.runId.slice(0, 8)}` : 'Task')}</span>
                    <span className="mt-1 flex items-center gap-1 text-[10px] text-fg-subtle"><Clock3 size={10} />{relativeNotificationTime(item.timestamp)}</span>
                  </span>
                  <span className="mt-1 text-[10px] text-fg-subtle group-hover:text-fg-editor">Inspect</span>
                </button>
              );
            })}
          </div>
          <button type="button" onClick={() => { setIsOpen(false); navigate('/dashboard?scope=all&bucket=history'); }} className="flex h-9 shrink-0 items-center justify-center gap-1.5 border-t border-border-subtle bg-surface-0 text-[11px] font-medium text-fg-muted hover:bg-surface-2 hover:text-fg-editor">
            Open Supervision <ChevronRight size={13} />
          </button>
        </section>
      )}
    </div>
  );
}
