import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, Bell, CheckCheck, ChevronRight, CircleCheck, Clock3 } from 'lucide-react';
import { SPRING_POP, TRANSITION_DISMISS } from '@/lib/motion';
import { ActionIcon } from '@/components/common/ActionIcon';
import { daemonClient } from '@/api/daemon_client';
import type { SupervisionRunRecord } from '@/types/workflow_telemetry';

const NOTIFICATION_STATE_KEY = 'custos.notifications.read-state.v1';
const TERMINAL_RUN_STATUSES = new Set(['success', 'completed', 'succeeded', 'error', 'failed', 'cancelled', 'canceled']);
const SUCCESS_RUN_STATUSES = new Set(['success', 'completed', 'succeeded']);

type NotificationReadState = { initialized: boolean; personaInitialized: boolean; seenIds: string[]; readIds: string[] };
type InboxNotification = {
  id: string;
  title: string;
  summary: string;
  source: string;
  timestamp: number;
  succeeded: boolean;
  runId?: string;
  taskId?: string;
  flagId?: string;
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

import { useGovernance } from '@/context/GovernanceContext';
import { useAppContext } from '@/context/AppContext';

export function NotificationInbox({ onOpen }: { onOpen: () => void }) {
  const navigate = useNavigate();
  const { setActiveWorkbench, openInspectorTab } = useAppContext();
  const { recentRuns, botEscalations, botHandledItems, outboxActions, refresh: refreshGovernance } = useGovernance();
  const notificationRuns = useMemo(
    () => recentRuns.filter((run) => TERMINAL_RUN_STATUSES.has(run.status)),
    [recentRuns],
  );
  const personaItems = useMemo(
    () => [...botEscalations, ...botHandledItems],
    [botEscalations, botHandledItems],
  );
  const pendingOutboxCount = useMemo(
    () => outboxActions.filter((a) => ['pending', 'pending_approval'].includes((a.status || '').toLowerCase())).length,
    [outboxActions],
  );
  const [notificationReadState, setNotificationReadState] = useState(loadNotificationReadState);
  const [isOpen, setIsOpen] = useState(false);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const panelRef = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async () => {
    await refreshGovernance();
  }, [refreshGovernance]);

  useEffect(() => {
    const latestIds = [
      ...notificationRuns.map(notificationIdentity),
      ...personaItems
        .filter((item) => item.bucket === 'needs_you' || item.run_id || item.task_id)
        .map((item) => `persona:${item.id}`),
    ];
    if (latestIds.length === 0) return;
    setNotificationReadState((current) => {
      if (!current.initialized) {
        return {
          ...current,
          initialized: true,
          personaInitialized: true,
          seenIds: latestIds,
          readIds: latestIds,
        };
      }
      const nextSeen = Array.from(new Set([...current.seenIds, ...latestIds])).slice(-500);
      if (nextSeen.length === current.seenIds.length) return current;
      return { ...current, initialized: true, personaInitialized: true, seenIds: nextSeen };
    });
  }, [notificationRuns, personaItems]);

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
      flagId: typeof (item.payload_json as { flag_id?: unknown } | undefined)?.flag_id === 'string'
        ? ((item.payload_json as { flag_id?: string }).flag_id)
        : undefined,
      bucket: item.bucket === 'handled' ? 'history' : 'attention',
    }));
  const runIdsCoveredByPersona = new Set(canonicalNotifications.map((item) => item.runId).filter((id): id is string => !!id));
  const fallbackRunNotifications: InboxNotification[] = notificationRuns
    .filter((run) => !runIdsCoveredByPersona.has(run.run_id))
    .map((run) => {
      const ok = SUCCESS_RUN_STATUSES.has(run.status);
      return {
        id: notificationIdentity(run),
        title: ok ? 'Task run completed' : 'Task run needs attention',
        summary: run.workbench_id ? `${run.workbench_id} workspace` : 'Background run',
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
          const willOpen = !isOpen;
          if (willOpen) {
            onOpen();
            void refresh();
          }
          setIsOpen(willOpen);
        }}
      />
      {unreadCount > 0 && (
        <span aria-hidden="true" className="pointer-events-none absolute -right-0.5 -top-0.5 min-w-3.5 rounded-full border border-surface-0 bg-task-blocked px-1 text-center font-mono text-[8px] leading-3 text-on-accent">
          {unreadCount > 99 ? '99+' : unreadCount}
        </span>
      )}
      <AnimatePresence>
      {isOpen && (
        <motion.section
          role="dialog"
          aria-label="Notifications"
          initial={{ opacity: 0, scale: 0.94, y: -4 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: -2, transition: TRANSITION_DISMISS }}
          transition={SPRING_POP}
          style={{ transformOrigin: 'top right' }}
          className="absolute right-0 top-[calc(100%+10px)] z-[100] flex max-h-[min(70vh,520px)] w-[min(380px,calc(100vw-24px))] flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface-1 shadow-2xl"
        >
          <div className="flex items-center justify-between gap-3 border-b border-border-subtle px-4 py-3">
            <h2 className="text-sm font-semibold text-fg-editor">Notifications</h2>
            <button type="button" disabled={unreadCount === 0} onClick={() => markRead(notifications.map((item) => item.id))} className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[10px] text-fg-muted hover:bg-surface-2 hover:text-fg-editor disabled:cursor-default disabled:opacity-40">
              <CheckCheck size={12} /> Mark all read
            </button>
          </div>
          <div className="flex items-center justify-between gap-1 border-b border-border-subtle px-3 py-2">
            <div className="flex gap-1">
              {(['all', 'unread'] as const).map((value) => (
                <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)} className={`rounded-md px-2.5 py-1 text-[10px] font-medium transition ${filter === value ? 'bg-surface-3 text-fg-editor' : 'text-fg-muted hover:bg-surface-2 hover:text-fg-editor'}`}>
                  {value === 'all' ? 'All' : `Unread${unreadCount ? ` · ${unreadCount}` : ''}`}
                </button>
              ))}
            </div>
            {pendingOutboxCount > 0 && (
              <button
                type="button"
                onClick={() => { setIsOpen(false); setActiveWorkbench('copilot'); openInspectorTab('inbox'); navigate('/studio'); }}
                className="rounded-md bg-task-blocked/15 px-2 py-0.5 text-[10px] font-medium text-task-blocked hover:bg-task-blocked/25 cursor-pointer"
                title="Pending outbox permits / escalations"
              >
                {pendingOutboxCount} Outbox
              </button>
            )}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {shownNotifications.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <CircleCheck className="mx-auto size-5 text-task-done" />
                <p className="mt-2 text-xs font-medium">{filter === 'unread' ? 'You are all caught up' : 'No notifications yet'}</p>
              </div>
            ) : shownNotifications.map((item) => {
              const isUnread = !notificationReadState.readIds.includes(item.id);
              return (
                <button key={item.id} type="button" onClick={() => {
                  markRead([item.id]);
                  setIsOpen(false);
                  if (item.runId) navigate(`/dashboard?scope=all&bucket=${item.bucket}&runId=${encodeURIComponent(item.runId)}`);
                  else if (item.taskId) navigate(`/dashboard?scope=all&bucket=attention&taskId=${encodeURIComponent(item.taskId)}`);
                  else { setActiveWorkbench('copilot'); openInspectorTab('inbox'); navigate('/studio'); }
                }} className="group flex w-full items-start gap-3 border-b border-border-subtle/40 px-3 py-2 text-left transition hover:bg-surface-2/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
                  <span className={`mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full ${item.succeeded ? 'bg-task-done/10 text-task-done' : 'bg-task-blocked/10 text-task-blocked'}`}>
                    {item.succeeded ? <CircleCheck size={15} /> : <AlertCircle size={15} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-medium">{item.title}</span>
                      {isUnread && <span className="size-1.5 shrink-0 rounded-full bg-workbench-accent" aria-label="Unread" />}
                    </span>
                    <span className="mt-1 block truncate text-[10px] text-fg-muted">{item.source} · {item.summary || 'Completed'}</span>
                    <span className="mt-1 flex items-center gap-1 text-[10px] text-fg-subtle"><Clock3 size={10} />{relativeNotificationTime(item.timestamp)}</span>
                    {item.flagId && (
                      <span className="mt-1.5 flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                        {(['kept', 'stopped', 'escalated'] as const).map((dec) => (
                          <button
                            key={dec}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void daemonClient.gateway
                                .settleExperimentFlag(item.flagId!, dec)
                                .then(() => {
                                  markRead([item.id]);
                                  void refresh();
                                });
                            }}
                            className="rounded border border-border-default bg-surface-2 px-1.5 py-0.5 text-[9px] font-medium text-fg-editor hover:bg-surface-3 cursor-pointer"
                          >
                            {dec === 'kept' ? 'Keep' : dec === 'stopped' ? 'Stop' : 'Escalate'}
                          </button>
                        ))}
                      </span>
                    )}
                  </span>
                  <span className="mt-1 text-[10px] text-fg-subtle group-hover:text-fg-editor">View</span>
                </button>
              );
            })}
          </div>
          <button type="button" onClick={() => { setIsOpen(false); navigate('/dashboard?scope=all&bucket=history'); }} className="flex h-9 shrink-0 items-center justify-center gap-1.5 border-t border-border-subtle bg-surface-0 text-[11px] font-medium text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer">
            Open Activity <ChevronRight size={13} />
          </button>
        </motion.section>
      )}
      </AnimatePresence>
    </div>
  );
}
