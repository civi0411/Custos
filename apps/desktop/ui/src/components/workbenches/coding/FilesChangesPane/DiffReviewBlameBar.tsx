import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { GitBranch, History, Layers, ShieldAlert, Sparkles, X } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { emitAppEvent } from '@/lib/appEvents';
import { SPRING_POP, TRANSITION_DISMISS } from '@/lib/motion';
import { useSubthreadHost } from '@/components/common/SubthreadHostContext';
import { codingSelectionAdapter } from '@/architecture/spatialSelection';

interface ReviewUnitSummary {
  id: string;
  rel_path: string;
  symbol_name: string;
  priority: string;
  start_line: number;
  end_line: number;
  tampering_flags: string[];
}

interface BlameResult {
  match_tier: string;
  matched_line: number;
  hunk: {
    turn_id: string;
    author_model?: string | null;
    author_persona_id?: string | null;
    actor_kind?: string | null;
    permit_id?: string | null;
    prompt_snippet: string;
  };
}

interface SubthreadState {
  subthread_id: string;
  subthread_path: string;
  parent_root: string;
  mode?: string;
}

export const DiffReviewBlameBar: React.FC<{
  selectedPath: string;
  unifiedDiff: string;
  workspaceRoot?: string;
  activeLine?: number | null;
  queuedNotesCount?: number;
  sendingNotes?: boolean;
  onSendQueuedNotes?: () => void;
  onClearQueuedNotes?: () => void;
  onJumpToLine?: (line: number) => void;
  onShowToast?: (msg: string) => void;
}> = ({
  selectedPath,
  unifiedDiff,
  workspaceRoot,
  activeLine,
  queuedNotesCount = 0,
  sendingNotes = false,
  onSendQueuedNotes,
  onClearQueuedNotes,
  onJumpToLine,
  onShowToast,
}) => {
  const [units, setUnits] = useState<ReviewUnitSummary[] | null>(null);
  const [blame, setBlame] = useState<BlameResult | null>(null);
  const [blameHistoryDepth, setBlameHistoryDepth] = useState<number>(0);
  const [subthread, setSubthread] = useState<SubthreadState | null>(null);
  const [busy, setBusy] = useState(false);
  const { openSubthread: setPeekTarget } = useSubthreadHost();

  const handleLoadUnits = async () => {
    setBusy(true);
    try {
      const res = await daemonClient.gateway.listReviewUnits(
        unifiedDiff ? { unifiedDiff } : { workspaceRoot },
      );
      setUnits(res.units || []);
    } catch (err) {
      onShowToast?.(`Failed loading semantic units: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!unifiedDiff && !workspaceRoot) return;
    let alive = true;
    daemonClient.gateway
      .listReviewUnits(unifiedDiff ? { unifiedDiff } : { workspaceRoot })
      .then((res) => {
        if (alive) setUnits(res.units || []);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [selectedPath, unifiedDiff, workspaceRoot]);

  const handleBlameLine = async () => {
    const line = activeLine ?? 1;
    setBusy(true);
    try {
      const res = await daemonClient.gateway.resolveLineBlame({
        relPath: selectedPath,
        line,
        workspaceRoot,
        includeHistory: true,
      });
      if (!res.resolution) {
        onShowToast?.(`No agent blame recorded for ${selectedPath}:${line}`);
      }
      setBlame((res.resolution as BlameResult | null) ?? null);
      setBlameHistoryDepth(res.history_depth ?? res.history?.length ?? 0);
    } catch (err) {
      onShowToast?.(`Blame lookup failed: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const handlePromoteSubthread = async () => {
    if (!subthread) return;
    setBusy(true);
    try {
      const promoted = await daemonClient.gateway.promoteReviewSubthread(subthread.subthread_id);
      setSubthread({
        ...subthread,
        mode: promoted.mode,
        subthread_path: promoted.subthread_path ?? subthread.subthread_path,
      });
      onShowToast?.(`Promoted ${subthread.subthread_id} to writable CoW fork`);
    } catch (err) {
      onShowToast?.(`Promote failed: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleForkSubthread = async () => {
    if (!workspaceRoot) {
      onShowToast?.('Workspace root path unavailable for worktree fork');
      return;
    }
    setBusy(true);
    try {
      const forked = await daemonClient.gateway.forkReviewSubthread(workspaceRoot);
      setSubthread(forked);
      onShowToast?.(`Forked isolated CoW subthread at ${forked.subthread_id}`);
    } catch (err) {
      onShowToast?.(`Subthread fork failed: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleApplySubthread = async () => {
    if (!subthread) return;
    setBusy(true);
    try {
      const res = await daemonClient.gateway.applyReviewSubthread(
        subthread.parent_root,
        subthread.subthread_path,
        subthread.subthread_id,
      );
      setSubthread(null);
      emitAppEvent('custos:workspace-mutated');
      onShowToast?.(`Applied subthread patch (${res.patch_bytes} bytes) to main`);
    } catch (err) {
      onShowToast?.(`Apply failed: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleDiscardSubthread = async () => {
    if (!subthread) return;
    setBusy(true);
    try {
      await daemonClient.gateway.discardReviewSubthread(
        subthread.parent_root,
        subthread.subthread_path,
        subthread.subthread_id,
      );
      setSubthread(null);
      emitAppEvent('custos:workspace-mutated');
      onShowToast?.('Discarded isolated subthread worktree');
    } catch (err) {
      onShowToast?.(`Discard failed: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="border-b border-[var(--color-border-muted)] bg-[var(--color-surface-1)]/90 px-3 py-1.5 text-[11px] space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleLoadUnits()}
            className="inline-flex items-center gap-1 rounded-md border border-[var(--color-border-default)] bg-[var(--color-surface-2)] px-2 py-0.5 font-medium text-[var(--color-editor-fg)] hover:bg-[var(--color-surface-3)] cursor-pointer disabled:opacity-50"
          >
            <Layers className="h-3 w-3 text-workbench-accent" />
            <span>Semantic Units{units ? ` (${units.length})` : ''}</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleBlameLine()}
            className="inline-flex items-center gap-1 rounded-md border border-[var(--color-border-default)] bg-[var(--color-surface-2)] px-2 py-0.5 font-medium text-[var(--color-editor-fg)] hover:bg-[var(--color-surface-3)] cursor-pointer disabled:opacity-50"
          >
            <History className="h-3 w-3 text-workbench-accent" />
            <span>Agent Blame{activeLine ? ` :${activeLine}` : ''}</span>
          </button>
          {!subthread ? (
            <button
              type="button"
              disabled={busy || !workspaceRoot}
              onClick={() => void handleForkSubthread()}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--color-border-default)] bg-[var(--color-surface-2)] px-2 py-0.5 font-medium text-[var(--color-editor-fg)] hover:bg-[var(--color-surface-3)] cursor-pointer disabled:opacity-40"
              title="Fork an isolated CoW git worktree for verification"
            >
              <GitBranch className="h-3 w-3 text-task-active" />
              <span>Fork Subthread</span>
            </button>
          ) : (
            <div className="inline-flex items-center gap-1.5 rounded-md border border-task-active/40 bg-task-active/10 px-2 py-0.5">
              <Sparkles className="h-3 w-3 text-task-active" />
              <span className="font-mono text-[10px] text-fg-editor">{subthread.subthread_id}</span>
              {subthread.mode === 'virtual_peek' ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handlePromoteSubthread()}
                  className="rounded bg-workbench-accent px-1.5 py-0.5 text-[10px] font-semibold text-on-accent cursor-pointer"
                >
                  Promote to Fork
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleApplySubthread()}
                  className="rounded bg-task-active px-1.5 py-0.5 text-[10px] font-semibold text-on-accent cursor-pointer"
                >
                  Apply to Main
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDiscardSubthread()}
                className="rounded px-1.5 py-0.5 text-[10px] text-fg-muted hover:text-task-failed cursor-pointer"
              >
                Discard
              </button>
            </div>
          )}
          {queuedNotesCount > 0 && onSendQueuedNotes && (
            <div className="flex items-center gap-1">
              {onClearQueuedNotes && (
                <button
                  type="button"
                  disabled={sendingNotes}
                  onClick={onClearQueuedNotes}
                  className="rounded px-1.5 py-0.5 text-[10px] text-fg-muted hover:text-fg-editor cursor-pointer"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                disabled={sendingNotes}
                onClick={onSendQueuedNotes}
                className="rounded bg-workbench-accent px-2 py-0.5 text-[10px] font-semibold text-on-accent hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                {sendingNotes ? 'Sending…' : `Send ${queuedNotesCount} ${queuedNotesCount === 1 ? 'note' : 'notes'} →`}
              </button>
            </div>
          )}
        </div>
      </div>

      <AnimatePresence>
        {blame && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -2, transition: TRANSITION_DISMISS }}
            transition={SPRING_POP}
            className="flex items-start justify-between gap-2 rounded-lg border border-[var(--color-border-default)] bg-[var(--color-surface-2)] px-2.5 py-1.5"
          >
            <div className="space-y-0.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-fg-muted">
                <span>turn:{blame.hunk.turn_id}</span>
                <span>tier:{blame.match_tier}</span>
                {blame.hunk.actor_kind && <span>actor:{blame.hunk.actor_kind}</span>}
                {blame.hunk.permit_id && <span>permit:{blame.hunk.permit_id}</span>}
                {blame.hunk.author_model && <span>model:{blame.hunk.author_model}</span>}
                {blameHistoryDepth > 1 && <span>chain:{blameHistoryDepth}</span>}
                {!subthread && workspaceRoot && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setPeekTarget({
                        anchor: codingSelectionAdapter.toAnchorSelector({
                          relPath: selectedPath,
                          startLine: activeLine ?? 1,
                          endLine: activeLine ?? 1,
                          excerpt: blame.hunk.prompt_snippet,
                        }),
                        workspaceRoot,
                        parentTurnId: blame.hunk.turn_id,
                      });
                    }}
                    className="rounded border border-workbench-accent/40 bg-workbench-accent/10 px-1.5 py-0.5 text-[10px] font-medium text-workbench-accent hover:bg-workbench-accent/20 cursor-pointer"
                  >
                    Ask Why
                  </button>
                )}
              </div>
              <div className="text-[11px] text-fg-editor truncate">{blame.hunk.prompt_snippet}</div>
            </div>
            <button type="button" onClick={() => setBlame(null)} className="text-fg-muted hover:text-fg-editor cursor-pointer">
              <X className="h-3.5 w-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {units && units.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -2, transition: TRANSITION_DISMISS }}
            transition={SPRING_POP}
            className="flex flex-wrap gap-1.5"
          >
            {units.slice(0, 6).map((u) => (
              <button
                key={u.id}
                type="button"
                onClick={() => onJumpToLine?.(u.start_line)}
                title={u.tampering_flags.length > 0 ? `Tampering flags: ${u.tampering_flags.join(', ')}` : `Jump to ${u.rel_path}:${u.start_line}`}
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono text-[10px] border transition cursor-pointer hover:brightness-110 ${
                  u.tampering_flags.length > 0 || u.priority === 'trust_and_authority'
                    ? 'border-task-failed/40 bg-task-failed/10 text-task-failed'
                    : 'border-[var(--color-border-default)] bg-[var(--color-surface-2)] text-fg-muted hover:text-fg-editor'
                }`}
              >
                {u.tampering_flags.length > 0 && <ShieldAlert className="h-3 w-3" />}
                <span>{u.symbol_name}</span>
                <span className="opacity-70">L{u.start_line}</span>
              </button>
            ))}
            {units.length > 6 && (
              <span className="inline-flex items-center px-1.5 py-0.5 font-mono text-[10px] text-fg-subtle">
                +{units.length - 6} more
              </span>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
