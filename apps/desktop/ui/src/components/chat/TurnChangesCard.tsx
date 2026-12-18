import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { FileDiff, History, ArrowUpRight } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { useAppContext } from '@/context/AppContext';
import { useAppEvent } from '@/lib/appEvents';
import { SPRING_POP } from '@/lib/motion';

interface TurnSnapshotSummary {
  turn_id: string;
  fileCount: number;
  label: string;
}

interface TurnChangesCardProps {
  sessionId?: string;
  onOpenDiff?: (turnId?: string) => void;
}

export const TurnChangesCard: React.FC<TurnChangesCardProps> = ({
  sessionId,
  onOpenDiff,
}) => {
  const { activeWorkbench } = useAppContext();
  const [turns, setTurns] = useState<TurnSnapshotSummary[]>([]);
  const [refreshTick, setRefreshTick] = useState(0);

  useAppEvent(
    'custos:workspace-mutated',
    useCallback(() => setRefreshTick((t) => t + 1), []),
  );

  useEffect(() => {
    if (!sessionId || activeWorkbench !== 'engineering') {
      setTurns([]);
      return;
    }
    let alive = true;
    daemonClient.gateway
      .listSessionFileHistory(sessionId)
      .then((res) => {
        if (!alive) return;
        const grouped = new Map<string, Set<string>>();
        for (const snap of res.snapshots ?? []) {
          if (!snap.turn_id) continue;
          const set = grouped.get(snap.turn_id) ?? new Set<string>();
          if (snap.rel_path) set.add(snap.rel_path);
          grouped.set(snap.turn_id, set);
        }
        const list: TurnSnapshotSummary[] = [];
        for (const [turn_id, files] of grouped.entries()) {
          list.push({
            turn_id,
            fileCount: files.size,
            label: `Turn #${list.length + 1}`,
          });
        }
        setTurns(list);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [sessionId, activeWorkbench, refreshTick]);

  if (activeWorkbench !== 'engineering' || turns.length === 0) return null;

  const latest = turns[turns.length - 1];

  return (
    <motion.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={SPRING_POP}
      className="flex items-center justify-between gap-3 rounded-xl border border-border-default bg-surface-1/80 px-3 py-2 text-xs hover:border-border-emphasis transition-colors"
    >
      <div className="flex items-center gap-2 min-w-0">
        <FileDiff className="size-3.5 shrink-0 text-workbench-accent" />
        <span className="font-medium tabular-nums text-fg-editor truncate">
          Changes ({latest.fileCount} {latest.fileCount === 1 ? 'file' : 'files'})
        </span>
        <span className="inline-flex items-center gap-1 rounded border border-border-subtle bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-fg-muted shrink-0">
          <History className="size-2.5" />
          {turns.length} {turns.length === 1 ? 'turn' : 'turns'}
        </span>
      </div>
      <button
        type="button"
        onClick={() => onOpenDiff?.(latest.turn_id)}
        className="inline-flex items-center gap-1 rounded-md border border-border-default bg-surface-2 px-2.5 py-1 text-[11px] font-medium text-fg-editor hover:bg-surface-3 active:scale-[0.98] transition cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-focus)]"
      >
        <span>Review Diff</span>
        <ArrowUpRight className="size-3" />
      </button>
    </motion.div>
  );
};
