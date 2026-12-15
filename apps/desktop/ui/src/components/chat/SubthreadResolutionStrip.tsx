import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, GitBranch } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';

interface SubthreadItem {
  subthread_id: string;
  mode: string;
  status: string;
  resolution_summary_md?: string | null;
}

export const SubthreadResolutionStrip: React.FC<{ sessionId: string }> = ({ sessionId }) => {
  const [items, setItems] = useState<SubthreadItem[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () => {
      daemonClient.gateway
        .listReviewSubthreads(sessionId)
        .then((res) => {
          if (!alive) return;
          const resolved = (res.subthreads ?? []).filter(
            (s) => s.status === 'resolved' || s.status === 'applied' || Boolean(s.resolution_summary_md),
          );
          setItems(resolved);
        })
        .catch(() => {});
    };
    load();
    const unsub = daemonClient.subscribeGlobalEvents((ev) => {
      if (ev.type === 'domain_data_updated' || ev.type === 'lagged') load();
    });
    return () => {
      alive = false;
      unsub();
    };
  }, [sessionId]);

  if (items.length === 0) return null;

  return (
    <div className="max-w-[740px] mx-auto w-full mb-3 space-y-1.5">
      {items.map((item) => {
        const isOpen = expandedId === item.subthread_id;
        return (
          <div
            key={item.subthread_id}
            className="rounded-lg border border-border-subtle bg-surface-1/80 px-3 py-1.5 text-[11px]"
          >
            <button
              type="button"
              onClick={() => setExpandedId(isOpen ? null : item.subthread_id)}
              className="flex w-full items-center justify-between gap-2 text-left cursor-pointer"
            >
              <span className="flex items-center gap-1.5 font-medium text-fg-editor">
                <GitBranch className="h-3 w-3 text-task-active" />
                <span>Subthread {item.subthread_id.slice(0, 12)}</span>
                <span className="rounded bg-surface-2 px-1.5 py-0.5 text-[10px] font-mono text-fg-muted uppercase">
                  {item.status}
                </span>
              </span>
              {isOpen ? <ChevronDown className="h-3.5 w-3.5 text-fg-muted" /> : <ChevronRight className="h-3.5 w-3.5 text-fg-muted" />}
            </button>
            {isOpen && item.resolution_summary_md && (
              <p className="mt-1.5 whitespace-pre-wrap border-t border-border-muted pt-1.5 text-[11px] text-fg-muted">
                {item.resolution_summary_md}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
};
