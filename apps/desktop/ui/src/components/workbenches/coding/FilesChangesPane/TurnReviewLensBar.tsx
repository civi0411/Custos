import React, { useEffect, useState } from 'react';
import { Check, History, RotateCcw, ShieldAlert } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';

export type ReviewLensMode = 'working_tree' | 'since_last_review' | 'turn';

interface TurnReviewLensBarProps {
  sessionId?: string;
  workspaceId?: string;
  workspaceRoot?: string;
  onShowToast?: (msg: string) => void;
  onReloadDiff?: () => void;
}

export const TurnReviewLensBar: React.FC<TurnReviewLensBarProps> = ({
  sessionId,
  workspaceId,
  workspaceRoot,
  onShowToast,
  onReloadDiff,
}) => {
  const [lens, setLens] = useState<ReviewLensMode>('working_tree');
  const [turns, setTurns] = useState<Array<{ turn_id: string; label: string }>>([]);
  const [selectedTurnIdx, setSelectedTurnIdx] = useState<number>(0);
  const [lastReviewedIdx, setLastReviewedIdx] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(`custos.review.last_turn.${workspaceId || 'global'}`);
      return raw ? Number(raw) || 0 : 0;
    } catch {
      return 0;
    }
  });
  const [rewindGuard, setRewindGuard] = useState<{ turnId: string; conflicts: string[] } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!sessionId) {
      setTurns([]);
      return;
    }
    let alive = true;
    daemonClient.gateway
      .listSessionFileHistory(sessionId)
      .then((res) => {
        if (!alive) return;
        const seen = new Set<string>();
        const list: Array<{ turn_id: string; label: string }> = [];
        for (const s of res.snapshots ?? []) {
          if (!s.turn_id || seen.has(s.turn_id)) continue;
          seen.add(s.turn_id);
          list.push({ turn_id: s.turn_id, label: `Turn #${list.length + 1}` });
        }
        setTurns(list);
        if (list.length > 0) setSelectedTurnIdx(list.length - 1);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [sessionId]);

  const handleMarkReviewed = () => {
    const idx = turns.length;
    setLastReviewedIdx(idx);
    try {
      localStorage.setItem(`custos.review.last_turn.${workspaceId || 'global'}`, String(idx));
    } catch {
      // ignore storage errors
    }
    onShowToast?.(`Marked reviewed through ${idx > 0 ? `Turn #${idx}` : 'Working Tree'}`);
  };

  const handleRewindDryRun = async () => {
    const target = turns[selectedTurnIdx];
    if (!sessionId || !target || !workspaceRoot) return;
    setBusy(true);
    try {
      const res = await daemonClient.gateway.rewindSession(
        sessionId,
        [target.turn_id],
        { dryRun: true },
      );
      const conflicts = (res.conflicts ?? []).map((c) => `${c.rel_path} (${c.reason})`);
      setRewindGuard({ turnId: target.turn_id, conflicts });
    } catch (err) {
      onShowToast?.(`Rewind dry-run failed: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRewind = async () => {
    if (!sessionId || !rewindGuard || !workspaceRoot) return;
    setBusy(true);
    try {
      await daemonClient.gateway.rewindSession(
        sessionId,
        [rewindGuard.turnId],
        { dryRun: false },
      );
      setRewindGuard(null);
      onReloadDiff?.();
      onShowToast?.('Rewound turn cleanly');
    } catch (err) {
      onShowToast?.(`Rewind failed: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-surface-1/60 px-3 py-1 text-[10.5px]">
      <div className="flex items-center gap-1">
        <History className="size-3 text-fg-subtle mr-1" />
        {(
          [
            ['working_tree', 'Working Tree'],
            ['since_last_review', `Since Review (#${lastReviewedIdx})`],
            ['turn', turns[selectedTurnIdx]?.label || 'Turn #1'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setLens(id)}
            className={`rounded px-2 py-0.5 font-medium transition cursor-pointer ${
              lens === id
                ? 'bg-workbench-accent/15 text-workbench-accent'
                : 'text-fg-muted hover:bg-surface-2 hover:text-fg-editor'
            }`}
          >
            {label}
          </button>
        ))}
        {lens === 'turn' && turns.length > 1 && (
          <select
            aria-label="Select turn"
            value={selectedTurnIdx}
            onChange={(e) => setSelectedTurnIdx(Number(e.target.value))}
            className="ml-1 rounded border border-border-subtle bg-surface-2 px-1.5 py-0.5 text-[10px] text-fg-editor"
          >
            {turns.map((t, i) => (
              <option key={t.turn_id} value={i}>
                {t.label}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={handleMarkReviewed}
          className="inline-flex items-center gap-1 rounded border border-border-subtle bg-surface-2 px-2 py-0.5 text-[10px] text-fg-editor hover:bg-surface-3 cursor-pointer"
        >
          <Check className="size-2.5 text-task-active" />
          Mark Reviewed
        </button>
        {sessionId && turns.length > 0 && workspaceRoot && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleRewindDryRun()}
            className="inline-flex items-center gap-1 rounded border border-border-subtle bg-surface-2 px-2 py-0.5 text-[10px] text-fg-muted hover:text-fg-editor cursor-pointer disabled:opacity-45"
          >
            <RotateCcw className="size-2.5" />
            Rewind
          </button>
        )}
      </div>

      {rewindGuard && (
        <div className="w-full mt-1 flex items-center justify-between gap-2 rounded border border-task-blocked/40 bg-task-blocked/10 px-2.5 py-1 text-[10.5px]">
          <span className="inline-flex items-center gap-1.5 text-task-blocked">
            <ShieldAlert className="size-3.5 shrink-0" />
            {rewindGuard.conflicts.length > 0
              ? `Dirty-Human Guard: ${rewindGuard.conflicts.length} manually edited file(s) may conflict (${rewindGuard.conflicts.slice(0, 2).join(', ')})`
              : 'Dry-run clean: no human edit conflicts detected.'}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setRewindGuard(null)}
              className="rounded border border-border-subtle bg-surface-1 px-2 py-0.5 text-[10px] text-fg-muted cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleConfirmRewind()}
              className="rounded bg-task-blocked px-2 py-0.5 text-[10px] font-medium text-on-accent cursor-pointer"
            >
              Confirm Rewind
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
