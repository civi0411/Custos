import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, GitBranch } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { ConversationMarkdown } from './ConversationMarkdown';

interface SubthreadItem {
  subthread_id: string;
  parent_turn_id?: string | null;
  anchor_json?: string | null;
  mode: string;
  status: string;
  resolution_summary_md?: string | null;
}

function formatAnchorLabel(item: SubthreadItem): string {
  if (item.anchor_json) {
    try {
      const a = JSON.parse(item.anchor_json);
      if (a.path) {
        const base = String(a.path).split('/').pop() || String(a.path);
        return a.start_line ? `${base}:${a.start_line}` : base;
      }
      if (a.claim_id) return `Claim ${String(a.claim_id).slice(0, 10)}`;
      if (a.metric_key) return `Metric ${String(a.metric_key)}`;
      if (a.run_id) return `Run ${String(a.run_id).slice(0, 10)}`;
      if (a.title) return String(a.title);
    } catch {
      // fall through to id label
    }
  }
  return `Subthread ${item.subthread_id.slice(0, 10)}`;
}

export const SubthreadResolutionStrip: React.FC<{ sessionId: string; turnId?: string }> = ({
  sessionId,
  turnId,
}) => {
  const [items, setItems] = useState<SubthreadItem[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () => {
      daemonClient.gateway
        .listReviewSubthreads(sessionId)
        .then((res) => {
          if (!alive) return;
          const resolved = (res.subthreads ?? []).filter((s) => {
            const isDone = s.status === 'resolved' || s.status === 'applied' || Boolean(s.resolution_summary_md);
            if (!isDone) return false;
            return turnId ? s.parent_turn_id === turnId : !s.parent_turn_id;
          });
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
  }, [sessionId, turnId]);

  if (items.length === 0) return null;

  return (
    <div className="max-w-[740px] mx-auto w-full my-2 space-y-1.5">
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
                <GitBranch className="h-3 w-3 text-task-active shrink-0" />
                <span className="truncate">{formatAnchorLabel(item)}</span>
                <span className="rounded bg-surface-2 px-1.5 py-0.5 text-[10px] font-mono text-fg-muted uppercase">
                  {item.status}
                </span>
              </span>
              {isOpen ? (
                <ChevronDown className="h-3.5 w-3.5 text-fg-muted shrink-0" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 text-fg-muted shrink-0" />
              )}
            </button>
            {isOpen && item.resolution_summary_md && (
              <div className="mt-1.5 border-t border-border-muted pt-1.5 text-[11px] text-fg-muted">
                <ConversationMarkdown text={item.resolution_summary_md} />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
