import React, { useEffect, useState } from 'react';
import { ArrowUpRight, Sparkles } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { useStage } from '@/components/stage/StageContext';

export const TaskDeliverables: React.FC<{ taskId: string }> = ({ taskId }) => {
  const stage = useStage();
  const [items, setItems] = useState<any[]>([]);

  useEffect(() => {
    let active = true;
    const load = () => {
      daemonClient.shared
        .listScopedArtifacts({ task_id: taskId, limit: 24 })
        .then((rows) => {
          if (active) setItems(rows);
        })
        .catch(() => {
          if (active) setItems([]);
        });
    };
    load();
    const unsub = daemonClient.subscribeGlobalEvents((ev) => {
      if (ev.type === 'domain_data_updated') load();
    });
    return () => {
      active = false;
      unsub();
    };
  }, [taskId]);

  if (items.length === 0) return null;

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
    </div>
  );
};
