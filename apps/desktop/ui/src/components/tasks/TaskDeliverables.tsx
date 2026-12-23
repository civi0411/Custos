import React, { useEffect, useState } from 'react';
import { ArrowUpRight, RefreshCw, Sparkles } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { useStage } from '@/components/stage/StageContext';

export const TaskDeliverables: React.FC<{ taskId: string }> = ({ taskId }) => {
  const stage = useStage();
  type Deliverable = Awaited<ReturnType<typeof daemonClient.shared.listScopedArtifacts>>[number];
  const [snapshot, setSnapshot] = useState<{
    taskId: string;
    items: Deliverable[];
    failed: boolean;
    loading: boolean;
  }>();
  const [retryKey, setRetryKey] = useState(0);
  const current = snapshot?.taskId === taskId ? snapshot : undefined;
  const items = current?.items ?? [];

  useEffect(() => {
    let generation = 0;
    const load = async () => {
      const request = ++generation;
      setSnapshot((previous) => ({
        taskId,
        items: previous?.taskId === taskId ? previous.items : [],
        failed: false,
        loading: true,
      }));
      try {
        const rows = await daemonClient.shared.listScopedArtifacts({ task_id: taskId, limit: 24 });
        if (request === generation) setSnapshot({ taskId, items: rows, failed: false, loading: false });
      } catch {
        if (request === generation) {
          setSnapshot((previous) => ({
            taskId,
            items: previous?.taskId === taskId ? previous.items : [],
            failed: true,
            loading: false,
          }));
        }
      }
    };
    void load();
    const unsub = daemonClient.subscribeGlobalEvents((event) => {
      if (event.type === 'domain_data_updated' || event.type === 'lagged') void load();
    });
    return () => {
      generation++;
      unsub();
    };
  }, [taskId, retryKey]);

  if (items.length === 0 && !current?.failed) {
    return current?.loading ? (
      <p role="status" className="text-xs text-fg-muted">Loading deliverables…</p>
    ) : null;
  }

  return (
    <div className="rounded-xl border border-border-default bg-surface-1 p-5 shadow-xs">
      <div className="flex items-center justify-between pb-3 border-b border-border-muted/50">
        <div className="flex items-center gap-2">
          <Sparkles className="size-4 text-workbench-accent" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-fg-editor">
            Deliverables ({items.length})
          </h2>
        </div>
      </div>
      {current?.failed && (
        <div role="status" className="mt-3 flex items-center justify-between gap-3 text-xs text-fg-muted">
          <span>{items.length > 0 ? 'Could not refresh deliverables. Showing the last loaded list.' : 'Could not load deliverables.'}</span>
          <button
            type="button"
            onClick={() => setRetryKey((value) => value + 1)}
            className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-1 text-fg-editor hover:bg-surface-2 cursor-pointer"
          >
            <RefreshCw className="size-3" />
            Retry
          </button>
        </div>
      )}
      {items.length > 0 && (
        <div className="mt-3 divide-y divide-border-subtle/50 rounded-lg border border-border-subtle bg-surface-0">
          {items.map((rec) => (
            <button
              key={`${rec.artifact_id}:${rec.version}`}
              type="button"
              onClick={() =>
                void stage.open({
                  source: 'version',
                  id: rec.artifact_id,
                  version: rec.version,
                  title: rec.title,
                  kind: rec.kind,
                  domain: rec.domain,
                  workbenchId: rec.workbench_id,
                  workspaceId: rec.workspace_id,
                  taskId,
                })
              }
              className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition hover:bg-surface-2/60 cursor-pointer"
            >
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-medium text-fg-editor">{rec.title || rec.artifact_id}</div>
                <div className="flex items-center gap-1.5 font-mono text-[10px] text-fg-muted">
                  <span>{rec.domain || rec.kind}</span>
                  <span>·</span>
                  <span>v{rec.version ?? 1}</span>
                  {rec.authorPersonaId && <span>· @{rec.authorPersonaId}</span>}
                </div>
              </div>
              <span className="inline-flex items-center gap-1 rounded border border-workbench-accent/35 bg-workbench-accent/10 px-2 py-0.5 text-[10.5px] font-medium text-workbench-accent shrink-0">
                Open Stage
                <ArrowUpRight className="size-3" />
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
