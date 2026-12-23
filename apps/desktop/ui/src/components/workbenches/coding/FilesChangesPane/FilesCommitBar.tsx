import React, { useEffect, useRef, useState } from 'react';
import { GitCommitHorizontal, Rocket, Sparkles } from 'lucide-react';
import { useAppContext } from '@/context/AppContext';
import { getGitHeadSnapshot, shipCleanProjection, type GitHeadSnapshot } from '@/api/git_projection_client';
import { emitAppEvent } from '@/lib/appEvents';

interface FilesCommitBarProps {
  changedCount: number;
  workspaceId?: string;
  workspaceRoot?: string;
  onAskAgentReview?: () => void;
  onShipped?: () => Promise<void> | void;
  onShowToast?: (msg: string) => void;
}

export const FilesCommitBar: React.FC<FilesCommitBarProps> = ({
  changedCount,
  workspaceId,
  workspaceRoot,
  onAskAgentReview,
  onShipped,
  onShowToast,
}) => {
  const { openInspectorTab, activeSessionId } = useAppContext();
  const [shipping, setShipping] = useState(false);
  const [subject, setSubject] = useState('');
  const [approvalGrantId, setApprovalGrantId] = useState('');
  const [shipError, setShipError] = useState<string | null>(null);
  const [lastShipReceipt, setLastShipReceipt] = useState<{ commitOid: string; treeOid?: string | null } | null>(null);
  const [reviewSnapshot, setReviewSnapshot] = useState<GitHeadSnapshot | null>(null);
  const [snapshotLoading, setSnapshotLoading] = useState(false);
  const snapshotGeneration = useRef(0);

  const refreshReviewSnapshot = async () => {
    if (!workspaceRoot) return;
    const generation = ++snapshotGeneration.current;
    setSnapshotLoading(true);
    setShipError(null);
    try {
      const snapshot = await getGitHeadSnapshot(workspaceRoot);
      if (generation === snapshotGeneration.current) setReviewSnapshot(snapshot);
    } catch (error) {
      if (generation === snapshotGeneration.current) {
        setReviewSnapshot(null);
        setShipError(error instanceof Error ? error.message : String(error));
      }
    } finally {
      if (generation === snapshotGeneration.current) setSnapshotLoading(false);
    }
  };

  useEffect(() => {
    snapshotGeneration.current++;
    setReviewSnapshot(null);
    if (changedCount > 0 && workspaceRoot) void refreshReviewSnapshot();
    const onMutated = () => {
      if (changedCount > 0 && workspaceRoot) void refreshReviewSnapshot();
    };
    window.addEventListener('custos:workspace-mutated', onMutated);
    return () => {
      snapshotGeneration.current++;
      window.removeEventListener('custos:workspace-mutated', onMutated);
    };
  }, [changedCount, workspaceRoot]);

  if (changedCount === 0) return null;

  const handleShip = async () => {
    if (!workspaceRoot || !reviewSnapshot || shipping) return;
    setShipping(true);
    setShipError(null);
    try {
      const receipt = await shipCleanProjection({
        workspace_root: workspaceRoot,
        expected_head_oid: reviewSnapshot.head_oid,
        expected_tree_oid: reviewSnapshot.tree_oid,
        subject: subject.trim() || `Ship ${changedCount} changed file(s) via Custos`,
        ...(activeSessionId ? { session_id: activeSessionId } : {}),
        ...(approvalGrantId.trim() ? { approval_grant_id: approvalGrantId.trim() } : {}),
        actor_summary: 'human+agent',
      });
      setSubject('');
      setApprovalGrantId('');
      setLastShipReceipt({ commitOid: receipt.commit_oid, treeOid: receipt.tree_oid });
      emitAppEvent('custos:workspace-mutated', workspaceId ? { workspaceId } : undefined);
      const shortCommit = receipt.commit_oid.slice(0, 7);
      onShowToast?.(`Shipped clean commit ${shortCommit}`);
      try {
        await onShipped?.();
      } catch {
        setShipError(`Commit ${shortCommit} was created, but the Changes view could not refresh. Refresh the workspace before shipping again.`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setShipError(message);
      onShowToast?.(`Ship failed: ${message}`);
    } finally {
      setShipping(false);
    }
  };

  return (
    <div className="flex shrink-0 flex-col gap-1 border-t border-[var(--color-border-subtle)] bg-[var(--color-surface-1)] px-3 py-1.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 text-[11px] tabular-nums text-[var(--color-fg-muted)]">
          <GitCommitHorizontal className="h-3.5 w-3.5 shrink-0" />
          <span className="shrink-0">{changedCount} changed</span>
          {reviewSnapshot && <span className="shrink-0 font-mono text-[10px]" title={`Reviewed HEAD ${reviewSnapshot.head_oid}\nTree ${reviewSnapshot.tree_oid}`}>
            tree {reviewSnapshot.tree_oid.slice(0, 8)}
          </span>}
          {lastShipReceipt && (
            <span
              className="shrink-0 rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] text-emerald-400"
              title={`Last shipped commit ${lastShipReceipt.commitOid}${lastShipReceipt.treeOid ? `\nTree ${lastShipReceipt.treeOid}` : ''}`}
            >
              shipped {lastShipReceipt.commitOid.slice(0, 7)}
            </span>
          )}
          <input
            type="text"
            value={subject}
            onChange={(e) => {
              setSubject(e.target.value);
              setShipError(null);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing && workspaceRoot && reviewSnapshot && !shipping) {
                event.preventDefault();
                void handleShip();
              }
            }}
            placeholder={`Ship ${changedCount} changed file(s) via Custos`}
            aria-label="Commit subject"
            className="w-52 max-w-[32vw] rounded border border-[var(--color-border-subtle)] bg-[var(--color-surface-2)] px-2 py-0.5 text-[11px] text-[var(--color-fg-editor)] placeholder:text-[var(--color-fg-subtle)]"
          />
          <input
            type="text"
            value={approvalGrantId}
            onChange={(e) => setApprovalGrantId(e.target.value)}
            placeholder="Grant ID (opt.)"
            aria-label="Approval grant ID"
            className="w-28 rounded border border-[var(--color-border-subtle)] bg-[var(--color-surface-2)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--color-fg-editor)] placeholder:text-[var(--color-fg-subtle)]"
          />
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          {onAskAgentReview && (
            <button
              type="button"
              onClick={onAskAgentReview}
              className="inline-flex items-center gap-1 rounded border border-border-default px-2 py-1 text-[11px] text-fg-muted hover:text-fg-editor hover:bg-surface-2 active:scale-[0.98] transition cursor-pointer"
            >
              <Sparkles className="h-3 w-3 shrink-0 text-workbench-accent" />
              <span>Ask Agent Review</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => openInspectorTab('changes')}
            className="rounded border border-[var(--color-border-default)] px-2 py-1 text-[11px] text-[var(--color-fg-muted)] hover:text-[var(--color-fg-editor)] active:scale-[0.98] transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-focus)]"
          >
            Manual Stage
          </button>
          {workspaceRoot && (
            <button
              type="button"
              disabled={shipping || snapshotLoading || !reviewSnapshot}
              onClick={() => void handleShip()}
              className="inline-flex items-center gap-1 rounded bg-workbench-accent px-2.5 py-1 text-[11px] font-medium text-on-accent hover:opacity-90 active:scale-[0.98] transition disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-focus)]"
            >
              <Rocket className="h-3 w-3 shrink-0" />
              <span>{shipping ? 'Shipping…' : snapshotLoading ? 'Reading reviewed tree…' : 'Ship to Git'}</span>
            </button>
          )}
        </div>
      </div>
      {shipError && (
        <div role="alert" className="flex items-center justify-between gap-2 px-1 text-[11px] text-task-blocked">
          <span>{shipError}</span>
          <button type="button" onClick={() => void refreshReviewSnapshot()} disabled={snapshotLoading} className="shrink-0 underline underline-offset-2 disabled:opacity-50">
            {snapshotLoading ? 'Refreshing…' : 'Refresh reviewed tree'}
          </button>
        </div>
      )}
      {reviewSnapshot && <span className="sr-only">Reviewed HEAD {reviewSnapshot.head_oid}; tree {reviewSnapshot.tree_oid}</span>}
    </div>
  );
};
