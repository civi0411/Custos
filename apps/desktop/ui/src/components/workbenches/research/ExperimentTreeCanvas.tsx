import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Award, GitBranch, RotateCcw, XCircle } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { useAppContext } from '@/context/AppContext';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';
import { CompareToParentChart, type ExperimentNodeItem } from './CompareToParentChart';

interface ExperimentTreeCanvasProps {
  experimentId?: string;
  onShowToast?: (msg: string) => void;
}

export const ExperimentTreeCanvas: React.FC<ExperimentTreeCanvasProps> = ({
  experimentId,
  onShowToast,
}) => {
  const { activeWorkspaceId, workspaces } = useAppContext();
  const activeWorkspaceRoot = workspaces.find((w) => w.id === activeWorkspaceId)?.path;
  const [nodes, setNodes] = useState<ExperimentNodeItem[]>([]);
  const [winnerId, setWinnerId] = useState<string | null>(null);
  const [collectionId, setCollectionId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadTree = useCallback(() => {
    daemonClient.gateway
      .getExperimentTree(experimentId)
      .then((res) => {
        const list = res.nodes ?? [];
        setNodes(list);
        setCollectionId(res.collection?.attempt_id ?? null);
        setWinnerId(res.collection?.winner_attempt_id ?? null);
        setSelectedId((prev) => (prev && list.some((n) => n.id === prev) ? prev : list[0]?.id ?? null));
      })
      .catch(() => {});
  }, [experimentId]);

  useEffect(() => {
    loadTree();
    return daemonClient.subscribeGlobalEvents((ev) => {
      if (ev.type === 'domain_data_updated' || ev.type === 'lagged') loadTree();
    });
  }, [loadTree]);

  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const selectedNode = selectedId ? byId.get(selectedId) ?? null : null;
  const parentNode = selectedNode?.parent_checkpoint_id ? byId.get(selectedNode.parent_checkpoint_id) ?? null : null;

  const handleReproduce = async (id: string) => {
    setBusyId(id);
    try {
      const res = await daemonClient.gateway.reproduceExperimentAttempt(id, activeWorkspaceRoot);
      onShowToast?.(`Sealed reproduction attempt ${res.attempt.id} ready`);
      loadTree();
    } catch (err) {
      onShowToast?.(`Reproduce blocked: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleAbandon = async (id: string) => {
    setBusyId(id);
    try {
      await daemonClient.gateway.abandonExperimentAttempt(id);
      onShowToast?.(`Abandoned attempt ${id.slice(0, 12)}`);
      loadTree();
    } catch (err) {
      onShowToast?.(`Abandon failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyId(null);
    }
  };

  const handlePromote = async (id: string) => {
    const targetCollection = collectionId ?? byId.get(id)?.experiment_id;
    if (!targetCollection) return;
    setBusyId(id);
    try {
      const res = await daemonClient.gateway.promoteExperimentWinner(targetCollection, id);
      if (res?.promoted) {
        onShowToast?.(`Promoted ${id.slice(0, 12)} as study winner`);
      } else {
        onShowToast?.(`Could not promote ${id.slice(0, 12)}: collection unchanged`);
      }
      loadTree();
    } catch (err) {
      onShowToast?.(`Promote failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyId(null);
    }
  };

  if (nodes.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center p-8 text-center text-xs text-fg-muted">
        <GitBranch className="h-6 w-6 mb-2 opacity-50" />
        <p className="font-medium text-fg-editor">No branching experiment attempts recorded yet</p>
        <p className="mt-1 text-[11px]">Launch or reproduce an attempt to inspect its parent-child tree.</p>
      </div>
    );
  }

  return (
    <div className="p-4 space-y-3 max-w-5xl mx-auto w-full">
      {selectedNode && <CompareToParentChart node={selectedNode} parentNode={parentNode} />}

      <div className="space-y-2">
        {nodes.map((node) => {
          const isSelected = node.id === selectedId;
          const isWinner = node.id === winnerId;
          const canReproduce = Boolean(node.source_digest && node.env_receipt?.lockfile_digest);
          const isFrozen = ['completed', 'collected', 'done', 'succeeded', 'failed'].includes(
            (node.exec_state || '').toLowerCase(),
          );
          const srcShort = node.source_digest ? node.source_digest.replace(/^sha256:/, '').slice(0, 8) : null;
          const envShort = node.env_receipt?.lockfile_digest
            ? node.env_receipt.lockfile_digest.replace(/^sha256:/, '').slice(0, 8)
            : null;
          return (
            <div
              key={node.id}
              tabIndex={0}
              onClick={() => setSelectedId(node.id)}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                contextMenuService.open(e.clientX, e.clientY, [
                  { id: 'reproduce', label: 'Reproduce Attempt', isEnabled: () => canReproduce, execute: () => handleReproduce(node.id) },
                  { id: 'promote', label: 'Promote as Winner', execute: () => handlePromote(node.id) },
                  { id: 'copy-id', label: 'Copy Attempt ID', separatorBefore: true, execute: async () => {
                    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(node.id);
                  } },
                  { id: 'abandon', label: 'Abandon Attempt', danger: true, separatorBefore: true, isEnabled: () => !['abandoned', 'cancelled'].includes(node.exec_state), execute: () => handleAbandon(node.id) },
                ], node, e.currentTarget);
              }}
              onKeyDown={(e) => {
                if (e.key !== 'ContextMenu' && !(e.shiftKey && e.key === 'F10')) return;
                e.preventDefault();
                const rect = e.currentTarget.getBoundingClientRect();
                contextMenuService.open(rect.left, rect.bottom, [
                  { id: 'reproduce', label: 'Reproduce Attempt', isEnabled: () => canReproduce, execute: () => handleReproduce(node.id) },
                  { id: 'promote', label: 'Promote as Winner', execute: () => handlePromote(node.id) },
                  { id: 'copy-id', label: 'Copy Attempt ID', separatorBefore: true, execute: async () => {
                    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(node.id);
                  } },
                  { id: 'abandon', label: 'Abandon Attempt', danger: true, separatorBefore: true, isEnabled: () => !['abandoned', 'cancelled'].includes(node.exec_state), execute: () => handleAbandon(node.id) },
                ], node, e.currentTarget);
              }}
              className={`rounded-lg border p-3 text-xs transition cursor-pointer ${
                isSelected
                  ? 'border-workbench-accent/50 bg-surface-2'
                  : 'border-border-subtle bg-surface-1 hover:bg-surface-2/60'
              }`}
              style={{ marginLeft: `${Math.min(4, Math.max(0, node.generation)) * 16}px` }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <GitBranch className="h-3.5 w-3.5 text-workbench-accent shrink-0" />
                  <span className="font-mono font-semibold text-fg-editor truncate">{node.id}</span>
                  <span className="rounded bg-surface-3 px-1.5 py-0.5 font-mono text-[10px] text-fg-muted">
                    {node.exec_state}
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                      isFrozen
                        ? 'bg-workbench-accent/15 text-workbench-accent'
                        : 'bg-surface-3/70 text-fg-subtle'
                    }`}
                    title={isFrozen ? 'Immutable Frozen attempt — fork a child attempt to iterate' : 'Provisional attempt — eligible for infra retry'}
                  >
                    {isFrozen ? 'Frozen' : 'Provisional'}
                  </span>
                  {isWinner && (
                    <span className="inline-flex items-center gap-1 rounded bg-task-active/15 px-1.5 py-0.5 text-[10px] font-semibold text-task-active">
                      <Award className="h-3 w-3" /> Winner
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    disabled={busyId === node.id || !canReproduce}
                    onClick={() => void handleReproduce(node.id)}
                    title={canReproduce ? 'Reproduce sealed attempt' : 'Requires source_digest and env_receipt'}
                    className="inline-flex items-center gap-1 rounded border border-border-subtle bg-surface-2 px-2 py-0.5 text-[10px] font-medium text-fg-editor hover:bg-surface-3 disabled:opacity-40 cursor-pointer"
                  >
                    <RotateCcw className="h-3 w-3" /> Reproduce
                  </button>
                  <button
                    type="button"
                    disabled={busyId === node.id}
                    onClick={() => void handlePromote(node.id)}
                    className="inline-flex items-center gap-1 rounded border border-border-subtle bg-surface-2 px-2 py-0.5 text-[10px] font-medium text-fg-editor hover:bg-surface-3 disabled:opacity-40 cursor-pointer"
                  >
                    <Award className="h-3 w-3" /> Promote
                  </button>
                  <button
                    type="button"
                    disabled={busyId === node.id || ['abandoned', 'cancelled'].includes(node.exec_state)}
                    onClick={() => void handleAbandon(node.id)}
                    className="inline-flex items-center gap-1 rounded border border-border-subtle bg-surface-2 px-2 py-0.5 text-[10px] font-medium text-fg-muted hover:text-task-failed disabled:opacity-40 cursor-pointer"
                  >
                    <XCircle className="h-3 w-3" /> Abandon
                  </button>
                </div>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-2 font-mono text-[10px] text-fg-subtle">
                {node.parent_checkpoint_id && <span>parent: {node.parent_checkpoint_id}</span>}
                {srcShort && <span className="rounded bg-surface-3/60 px-1.5 py-0.5 text-fg-muted">src:{srcShort}</span>}
                {envShort && <span className="rounded bg-surface-3/60 px-1.5 py-0.5 text-fg-muted">env:{envShort}</span>}
                {!canReproduce && (
                  <span className="rounded bg-task-blocked/10 px-1.5 py-0.5 text-task-blocked">
                    Unsealed (missing {!srcShort ? 'source_digest' : 'env_receipt'})
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
