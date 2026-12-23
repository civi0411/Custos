import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
} from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { useAppContext } from '@/context/AppContext';
import { useGovernance } from '@/context/GovernanceContext';
import { buildBossRoomRoute } from '@/architecture/bossNavigation';
import { RunWaterfallInspector } from '@/components/workbenches/shared/run-inspector/RunWaterfallInspector';
import { studioHandoffRouter } from '@/architecture/studioHandoff';
import { DashboardHeader } from './DashboardHeader';
import { DashboardTaskDetail } from './DashboardTaskDetail';
import { WorkQueueCard } from './WorkQueueCard';
import type {
  SupervisionOverview,
  SupervisionRunRecord,
  SupervisionFinding,
} from '@/types/workflow_telemetry';
import type { Task } from '@/types/domain';
import type { RecordedRun, WorkItem, Bucket } from './types';

export type { RecordedRun, WorkItem, Bucket };

export function supervisionBucket(status: string): Bucket {
  const v = status.toLowerCase();
  return v === 'blocked' || v === 'suspended' ? 'attention' : ['pending', 'queued', 'active', 'running'].includes(v) ? 'running' : v === 'completed' ? 'review' : 'history';
}

export function recordedSuccessRate(runs: Array<{ status: string }>): number | null {
  const terminal = runs.filter(run => ['completed', 'succeeded', 'success', 'failed', 'error', 'cancelled', 'canceled'].includes(run.status.toLowerCase()));
  if (!terminal.length) return null;
  const successful = terminal.filter(run => ['completed', 'succeeded', 'success'].includes(run.status.toLowerCase())).length;
  return Math.round(successful / terminal.length * 100);
}

/** Read-only aggregation, bounded independently of the number of mounted Screens. */
export async function loadSupervisionRuns(
  sessionIds: string[],
  read: (id: string) => Promise<RecordedRun[]>
) {
  const ids = [...new Set(sessionIds)];
  const rows: Array<RecordedRun & { sessionId: string }> = [];
  const failures: string[] = [];
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(4, ids.length) }, async () => {
      while (cursor < ids.length) {
        const id = ids[cursor++];
        try {
          const runRows = await read(id);
          rows.push(...runRows.map((run) => ({ ...run, sessionId: id })));
        } catch { failures.push(id); }
      }
    })
  );
  return { rows, failures };
}

export const DashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const app = useAppContext();
  const { botEscalations, refresh: refreshGovernance } = useGovernance();

  const [scope, setScope] = useState<'project' | 'all'>(() => searchParams.get('scope') === 'all' ? 'all' : 'project');
  const [workbenchFilter, setWorkbenchFilter] = useState<string>('all');
  const [bucket, setBucket] = useState<Bucket>(() => {
    const requested = searchParams.get('bucket');
    return requested === 'attention' || requested === 'running' || requested === 'review' || requested === 'history' ? requested : 'attention';
  });
  const [search, setSearch] = useState('');

  const [overview, setOverview] = useState<SupervisionOverview | null>(null);
  const [telemetryRuns, setTelemetryRuns] = useState<SupervisionRunRecord[]>([]);
  const [sessionRuns, setSessionRuns] = useState<Array<RecordedRun & { sessionId: string }>>([]);
  const [allFindings, setAllFindings] = useState<SupervisionFinding[]>([]);
  const [remoteSessions, setRemoteSessions] = useState<Awaited<ReturnType<typeof daemonClient.listSessions>>>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [failures, setFailures] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);

  const [selectedRun, setSelectedRun] = useState<WorkItem | null>(null);
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);

  const inFlight = useRef(false);
  const mounted = useRef(false);

  const refresh = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setLoading(true);
    try {
      const readErrors: string[] = [];
      const read = async <T,>(label: string, request: Promise<T>): Promise<T | null> => {
        try { return await request; }
        catch (cause) { readErrors.push(`${label}: ${cause instanceof Error ? cause.message : String(cause)}`); return null; }
      };
      const [sessions, overviewData, runsData, findingsData, tasksData] = await Promise.all([
        read('Sessions', daemonClient.listSessions()),
        read('Overview', daemonClient.getSupervisionOverview()),
        read('Runs', daemonClient.listSupervisionRuns({ limit: 200 })),
        read('Findings', daemonClient.listSupervisionFindings({ unresolved_only: true, limit: 200 })),
        read('Tasks', daemonClient.listTasks()),
      ]);

      const work = sessions ? await loadSupervisionRuns(sessions.slice(0, 20).map(session => session.id), id => daemonClient.listSessionRuns(id)) : null;
      if (!mounted.current) return;
      if (sessions) setRemoteSessions(sessions);
      if (overviewData) setOverview(overviewData);
      if (runsData) setTelemetryRuns(runsData.runs ?? []);
      if (findingsData) setAllFindings(findingsData.findings ?? []);
      if (work) {
        const failedIds = new Set(work.failures);
        setSessionRuns(previous => [...work.rows, ...previous.filter(row => failedIds.has(row.sessionId))]);
        setFailures(work.failures);
      }
      if (tasksData) setTasks(tasksData);
      if (!readErrors.length && !work?.failures.length) setUpdatedAt(Date.now());
      setError(readErrors.join('; '));
    } catch (cause) {
      if (mounted.current) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      inFlight.current = false;
      if (mounted.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void refresh();
    const unsub = daemonClient.subscribeGlobalEvents((ev) => {
      if ((ev.type === 'run_updated' || ev.type === 'domain_data_updated' || ev.type === 'persona_item_updated' || ev.type === 'lagged') && !document.hidden) {
        void refresh();
        if (ev.type === 'persona_item_updated' || ev.type === 'lagged') void refreshGovernance();
      }
    });
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 120_000);
    return () => {
      mounted.current = false;
      unsub();
      window.clearInterval(timer);
    };
  }, [refresh, refreshGovernance]);

  useEffect(() => {
    setSelectedRun(null);
    setSelectedTask(null);
  }, [scope, app.currentProject]);

  const indexed = useMemo(
    () =>
      Object.entries(app.projectData).flatMap(([project, sessions]) =>
        sessions.map((session) => ({ project, session }))
      ),
    [app.projectData]
  );

  const visibleSessionIds = useMemo(
    () => new Set(indexed.filter((entry) => entry.project === app.currentProject).map((e) => e.session.id)),
    [indexed, app.currentProject]
  );

  const findingsByRun = useMemo(() => {
    const map = new Map<string, SupervisionFinding[]>();
    for (const f of allFindings) {
      const list = map.get(f.run_id) ?? [];
      list.push(f);
      map.set(f.run_id, list);
    }
    return map;
  }, [allFindings]);

  const items: WorkItem[] = useMemo(() => {
    const map = new Map<string, WorkItem>();
    for (const run of sessionRuns) {
      if (scope === 'project' && !visibleSessionIds.has(run.sessionId)) continue;
      const local = indexed.find((entry) => entry.session.id === run.sessionId);
      const remote = remoteSessions.find((s) => s.id === run.sessionId);
      const taskId =
        local?.session.taskId ||
        remote?.attached_to ||
        remote?.task_id ||
        (typeof remote?.status === 'object' && remote.status && 'promoted' in remote.status
          ? remote.status.promoted.task_id
          : undefined);

      const parentTaskTitle = taskId ? tasks.find((t) => t.id === taskId)?.title : undefined;
      map.set(run.run_id, {
        ...run,
        taskId,
        title: (run as any).task_title || local?.session.title || remote?.title || parentTaskTitle || 'Conversation run',
        project: local?.project || app.currentProject,
        lens: local?.session.pack,
        workspaceId: local?.session.workspaceId,
        findings: findingsByRun.get(run.run_id) ?? [],
      });
    }

    for (const tr of telemetryRuns) {
      const existing = map.get(tr.run_id);
      if (existing) {
        existing.duration_ms = tr.duration_ms ?? existing.duration_ms;
        existing.tokens = tr.tokens ?? existing.tokens;
        existing.cost_usd = tr.cost_usd ?? existing.cost_usd;
        existing.workbench_id = tr.workbench_id ?? existing.workbench_id;
        existing.workspaceId = tr.workspace_id ?? existing.workspaceId;
        if (!existing.findings || existing.findings.length === 0) {
          existing.findings = findingsByRun.get(tr.run_id) ?? [];
        }
      } else if (scope === 'all') {
        map.set(tr.run_id, {
          run_id: tr.run_id,
          status: tr.status,
          model: tr.agent,
          duration_ms: tr.duration_ms,
          tokens: tr.tokens,
          cost_usd: tr.cost_usd,
          workbench_id: tr.workbench_id,
          workspaceId: tr.workspace_id ?? undefined,
          journal_occurred_at: tr.started_at_ms ? new Date(tr.started_at_ms).toISOString() : undefined,
          title: tr.agent ? `${tr.agent} run` : (tr.workbench_id ? `${tr.workbench_id} run` : 'Background run'),
          findings: findingsByRun.get(tr.run_id) ?? [],
        });
      }
    }

    return Array.from(map.values()).sort((a, b) =>
      (b.journal_occurred_at || '').localeCompare(a.journal_occurred_at || '')
    );
  }, [sessionRuns, telemetryRuns, findingsByRun, scope, visibleSessionIds, indexed, remoteSessions, tasks, app.currentProject]);

  const taskIds = useMemo(() => new Set(items.map((i) => i.taskId).filter(Boolean)), [items]);
  const blockedTasks = useMemo(() => {
    return tasks.filter(
      (task) =>
        task.status.toLowerCase() === 'blocked' &&
        (scope === 'all' || taskIds.has(task.id)) &&
        !items.some((item) => item.taskId === task.id && supervisionBucket(item.status) === 'attention')
    );
  }, [tasks, scope, taskIds, items]);

  const counts = useMemo(
    () => ({
      attention:
        items.filter((item) => {
          const b = supervisionBucket(item.status);
          return b === 'attention' || (b === 'running' && item.findings && item.findings.length > 0);
        }).length +
        blockedTasks.length +
        botEscalations.length,
      running: items.filter((item) => supervisionBucket(item.status) === 'running').length,
      review: items.filter((item) => supervisionBucket(item.status) === 'review').length,
      history: items.filter((item) => supervisionBucket(item.status) === 'history').length,
    }),
    [items, blockedTasks, botEscalations.length]
  );

  React.useEffect(() => {
    if (searchParams.get('bucket')) return;
    if (bucket === 'attention' && counts.attention === 0) {
      if (counts.running > 0) setBucket('running');
      else if (counts.review > 0) setBucket('review');
      else if (counts.history > 0) setBucket('history');
      else if (scope === 'project') setScope('all');
    }
  }, [bucket, counts, scope, searchParams]);

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (workbenchFilter !== 'all') {
        const wb = (item.lens || item.workbench_id || '').toLowerCase();
        const target = workbenchFilter.toLowerCase();
        const matches = target === 'coding' ? (wb.includes('coding') || wb.includes('engineering')) : wb.includes(target);
        if (!matches) return false;
      }
      const itemBucket = supervisionBucket(item.status);
      const inBucket =
        bucket === 'attention'
          ? itemBucket === 'attention' || (itemBucket === 'running' && item.findings && item.findings.length > 0)
          : itemBucket === bucket;
      if (!inBucket) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        item.title.toLowerCase().includes(q) ||
        item.run_id.toLowerCase().includes(q) ||
        (item.model || '').toLowerCase().includes(q) ||
        (item.project || '').toLowerCase().includes(q)
      );
    });
  }, [items, workbenchFilter, bucket, search]);

  useEffect(() => {
    const requestedScope = searchParams.get('scope') === 'all' || searchParams.has('runId') || searchParams.has('taskId') ? 'all' : 'project';
    setScope(requestedScope);
  }, [searchParams]);

  const appliedUrlRef = useRef<string | null>(null);
  useEffect(() => {
    const taskId = searchParams.get('taskId');
    if (!taskId || loading || appliedUrlRef.current === `task:${taskId}`) return;
    const task = tasks.find((entry) => entry.id === taskId);
    if (!task) return;
    appliedUrlRef.current = `task:${taskId}`;
    setBucket('attention');
    setSelectedRun(null);
    setSelectedTask(task);
  }, [loading, scope, searchParams, tasks]);

  useEffect(() => {
    const runId = searchParams.get('runId');
    if (!runId || loading || appliedUrlRef.current === `run:${runId}`) return;
    const sessionId = searchParams.get('sessionId');
    const run = items.find((item) => item.run_id === runId && (!sessionId || item.sessionId === sessionId));
    if (!run) return;
    appliedUrlRef.current = `run:${runId}`;
    setBucket(supervisionBucket(run.status));
    setSelectedTask(null);
    setSelectedRun(run);
  }, [items, loading, searchParams]);

  const revealSession = (sessionId: string, _taskId?: string) => {
    const local = indexed.find((entry) => entry.session.id === sessionId);
    if (local?.project) app.setCurrentProject(local.project);
    const homeWorkbench = ['engineering', 'coding', 'code'].includes(local?.session.pack || '')
      ? 'engineering'
      : local?.session.pack === 'research'
      ? 'research'
      : local?.session.pack === 'quant'
      ? 'quant'
      : 'copilot';

    const isInstalled = homeWorkbench === 'copilot' || (app.installedWorkbenches || []).some((id) =>
      homeWorkbench === 'engineering' ? (id === 'coding' || id === 'engineering') : id === homeWorkbench
    );
    app.setActiveWorkbench(isInstalled ? homeWorkbench : 'copilot');
    app.setActiveSessionId(sessionId);
    navigate(`/studio/${encodeURIComponent(sessionId)}?view=chats`);
  };

  const handleCancelRun = async (runId: string) => {
    await daemonClient.cancelRun({ run_id: runId, reason: 'Cancelled from Supervision Console' });
    await refresh();
  };

  const totalRuns = items.length;
  const successRate = recordedSuccessRate(items);
  const liveFindings = items.filter((i) => supervisionBucket(i.status) === 'running' || supervisionBucket(i.status) === 'attention').flatMap((i) => i.findings || []);
  const openFindingsCount = liveFindings.length;
  const criticalFindingsCount = liveFindings.filter((f) => f.severity === 'critical').length;
  const currentWorkspace = app.workspaces.find((w) => w.id === selectedRun?.workspaceId);

  return (
    <main className="flex h-full min-h-0 flex-col bg-surface-0 text-fg-editor">
      <DashboardHeader
        currentProject={app.currentProject}
        scope={scope}
        workbenchFilter={workbenchFilter}
        bucket={bucket}
        search={search}
        loading={loading}
        overview={scope === 'all' ? overview : null}
        counts={counts}
        totalRuns={totalRuns}
        successRate={successRate}
        openFindingsCount={openFindingsCount}
        criticalFindingsCount={criticalFindingsCount}
        updatedAt={updatedAt}
        onBack={() => navigate('/studio')}
        onScopeChange={(nextScope) => {
          setScope(nextScope);
          setSearchParams((previous) => {
            const next = new URLSearchParams(previous);
            if (nextScope === 'all') next.set('scope', 'all');
            else {
              next.delete('scope');
              next.delete('runId');
              next.delete('taskId');
              next.delete('sessionId');
            }
            return next;
          }, { replace: true });
        }}
        onWorkbenchFilterChange={setWorkbenchFilter}
        onRefresh={() => void refresh()}
        onBucketChange={(id) => {
          setBucket(id);
          setSearchParams((previous) => {
            const next = new URLSearchParams(previous);
            next.set('bucket', id);
            return next;
          }, { replace: true });
        }}
        onSearchChange={setSearch}
      />

      {/* 4. Notification Alerts */}
      {error && (
        <div role="alert" className="border-b border-task-failed/30 bg-task-failed/10 px-4 py-1.5 text-xs text-task-failed">
          {error}
        </div>
      )}
      {failures.length > 0 && (
        <div role="alert" className="border-b border-task-blocked/30 bg-task-blocked/10 px-4 py-1.5 text-xs text-task-blocked">
          Partial coverage: could not read runs for {failures.length} session(s).
        </div>
      )}

      {/* 5. Master-Detail Split: Left Queue, Right Waterfall */}
      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden lg:grid-cols-[minmax(320px,380px)_minmax(0,1fr)]">
        {/* Left Master List */}
        <section
          aria-label="Supervised work and runs"
          className={`${selectedRun || selectedTask ? 'hidden lg:flex' : 'flex'} min-h-0 flex-col overflow-y-auto border-r border-border-subtle bg-surface-0 p-3 space-y-2`}
        >
          {bucket === 'attention' &&
            botEscalations
              .filter((e) => !search.trim() || `${e.title || ''} ${e.persona_id || ''}`.toLowerCase().includes(search.toLowerCase()))
              .map((e) => (
                <button
                  type="button"
                  key={`bot-${e.id}`}
                  onClick={() => navigate(buildBossRoomRoute({ personaId: e.persona_id || 'boss' }))}
                  className="w-full rounded-xl border border-workbench-accent/30 bg-surface-1 px-3 py-2 text-left text-xs hover:bg-surface-2 transition cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium text-fg-editor">{e.title || 'Bot escalation'}</span>
                    <span className="shrink-0 rounded bg-workbench-accent/15 px-1.5 py-0.5 text-[10px] font-medium text-workbench-accent">
                      @{e.persona_id || 'boss'}
                    </span>
                  </div>
                </button>
              ))}
          {bucket === 'attention' &&
            blockedTasks
              .filter((t) => t.title.toLowerCase().includes(search.toLowerCase()))
              .map((t) => (
                <button
                  type="button"
                  key={`task-${t.id}`}
                  onClick={() => {
                    setSelectedRun(null);
                    setSelectedTask(t);
                  }}
                  className={`block w-full rounded-lg border p-3 text-left transition ${
                    selectedTask?.id === t.id && !selectedRun
                      ? 'border-task-blocked bg-task-blocked/10'
                  : 'border-task-blocked/30 bg-surface-1 hover:bg-surface-2'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-xs text-fg-editor truncate">{t.title}</span>
                    <span className="rounded bg-task-blocked/20 px-1.5 py-0.5 font-mono text-[10px] uppercase font-bold text-task-blocked">
                      Blocked Task
                    </span>
                  </div>
                  <span className="mt-1 block text-[11px] text-fg-muted">
                    Needs review before continuing
                  </span>
                </button>
              ))}

          {filteredItems.map((item) => (
            <WorkQueueCard
              key={`${item.sessionId || 'nosess'}:${item.run_id}`}
              item={item}
              isSelected={selectedRun?.run_id === item.run_id}
              currentProject={app.currentProject}
              workspaceName={app.workspaces.find((w) => w.id === item.workspaceId)?.name}
              onSelect={() => {
                setSelectedTask(null);
                setSelectedRun(item);
              }}
            />
          ))}

          {loading && filteredItems.length === 0 && (
            <div role="status" className="p-6 text-center text-xs text-fg-subtle">
              Loading activity queue…
            </div>
          )}
          {!loading && !error && filteredItems.length === 0 && (bucket !== 'attention' || blockedTasks.length === 0) && (
            <div className="p-6 text-center text-xs text-fg-subtle">
              {failures.length
                ? 'No matching work in the sessions successfully read.'
                : 'No recorded work in this view.'}
              {bucket === 'attention' && counts.review > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setBucket('review');
                    setSearchParams((previous) => {
                      const next = new URLSearchParams(previous);
                      next.set('bucket', 'review');
                      return next;
                    }, { replace: true });
                  }}
                  className="mt-3 rounded-md border border-border-subtle bg-surface-1 px-3 py-1.5 text-fg-editor hover:bg-surface-2"
                >
                  View {counts.review} results to review
                </button>
              )}
            </div>
          )}
        </section>

        {/* Right Detail View */}
        <section aria-label="Work inspector" className={`${selectedRun || selectedTask ? 'flex' : 'hidden lg:flex'} min-h-0 min-w-0 flex-col overflow-hidden bg-surface-0`}>
          {(selectedRun || selectedTask) && (
            <div className="lg:hidden flex items-center justify-between border-b border-border-subtle bg-surface-1 px-3 py-2">
              <button
                type="button"
                onClick={() => { setSelectedRun(null); setSelectedTask(null); }}
                className="inline-flex items-center gap-1.5 rounded-md border border-border-subtle bg-surface-2 px-2.5 py-1 text-xs font-medium text-fg-editor"
              >
                <ArrowLeft size={13} />
                <span>Queue</span>
              </button>
            </div>
          )}
          {selectedRun ? (
            <RunWaterfallInspector
              key={selectedRun.run_id}
              runId={selectedRun.run_id}
              sessionId={selectedRun.sessionId}
              taskId={selectedRun.taskId}
              workspaceId={selectedRun.workspaceId}
              projectName={selectedRun.project}
              workspaceName={currentWorkspace?.name || selectedRun.workspaceId}
              worktreeBranch={currentWorkspace?.branch ?? undefined}
              onRevealSession={revealSession}
              onCancelRun={handleCancelRun}
              onClose={() => setSelectedRun(null)}
            />
          ) : selectedTask ? (
            <DashboardTaskDetail
              task={selectedTask}
              onDeleted={() => setSelectedTask(null)}
              onOpenTask={(taskId) => {
                const owner = indexed.find((entry) => entry.session.taskId === taskId);
                if (owner) app.setCurrentProject(owner.project);
                const raw = String(selectedTask.contract?.pack_id || selectedTask.metadata?.pack_id || 'coding').toLowerCase();
                studioHandoffRouter.dispatch({ workbench: raw === 'quant' ? 'quant' : raw === 'research' ? 'research' : raw === 'assistant' || raw === 'copilot' ? 'copilot' : 'engineering', tab: 'tasks', taskId, workspaceId: selectedTask.metadata?.workspace_id });
                navigate(`/studio?view=tasks&task=${encodeURIComponent(taskId)}`);
              }}
            />
          ) : (
            <div className="m-auto max-w-md p-8 text-center text-xs text-fg-muted">
              <Activity className="mx-auto mb-3 h-8 w-8 text-fg-subtle" />
              <h2 className="text-sm font-semibold text-fg-editor">
                {filteredItems.length === 0 && (bucket !== 'attention' || blockedTasks.length === 0) ? 'No work recorded yet' : 'Select Work to Inspect'}
              </h2>
              <p className="mt-2 leading-relaxed">
                {filteredItems.length === 0 && (bucket !== 'attention' || blockedTasks.length === 0)
                  ? 'Tasks and agent runs will appear here once you start working in a workbench.'
                  : 'Choose a run or task from the list to inspect its step-by-step timeline and logs.'}
              </p>
            </div>
          )}
        </section>
      </div>
    </main>
  );
};

export default DashboardPage;
